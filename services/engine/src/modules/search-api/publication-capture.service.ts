import type { Prisma, PublicationSearch } from '@prisma/client';
import type { CanceledPublication, RawPublication } from '../publications/publication.provider';
import { cleanHtml } from '../../core/sanitize';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../core/prisma.service';
import { JobsService } from '../../core/jobs.service';
import { AuditService } from '../../core/audit.service';
import { CryptoService } from '../../core/crypto.service';
import { Ctx } from '../../core/context';
import { DjenPublicationProvider } from './djen.provider';
import { DjenError } from './engine/server/cnj/djen';
import { withOperationLease, type OperationLease } from './engine/server/operationLease';
import { AppError, Errors } from '../../core/errors';
import { linkPublicationsToMatters } from '../publications/publications.service';

/**
 * Releitura dos últimos dias a cada rodada: o DJEN continua disponibilizando comunicações com data
 * de dias já consultados (em 29/10/2026, a OAB pesquisada tinha 208 no DJEN e 107 gravadas). Antes,
 * a consulta começava no dia da última rodada e essas comunicações nunca entravam. As repetidas
 * são descartadas pelo id (`skipDuplicates`), sem alerta.
 */
const RECAPTURE_DAYS = 7;

/**
 * Pausa pedida pelo DJEN (429) ou aberta por falhas seguidas: a rodada espera e segue de onde estava, desde que a espera
 * termine neste prazo, contado do início dela (o Laravel aguarda a rodada por 30 minutos). Antes, as pesquisas seguintes
 * falhavam em segundos e só voltavam na outra rodada, duas horas depois.
 */
const MAX_PAUSE_MS = 15 * 60_000;

/**
 * Vez de cada pesquisa: passado este tempo, a leitura para entre duas páginas e dá lugar à próxima. Antes, um nome com
 * milhares de publicações segurava a rodada, não terminava nunca e voltava em primeiro lugar na seguinte.
 */
const TURN_MS = 5 * 60_000;

/** Até quando, contado do início da rodada, quem não terminou ganha outra vez: a última cabe nos 30 minutos do Laravel. */
const MORE_TURNS_MS = 20 * 60_000;

/** Depois de um dia sem terminar, o escritório vê a falha: "Ativa" esconderia que as publicações mais novas não chegaram. */
const LATE_MS = 24 * 60 * 60_000;

/**
 * Escritórios em que a captura roda, como no Laravel (`Enums::TENANT_RUNNING_STATUSES`): com a fatura vencida ela segue,
 * e só para na suspensão por atraso.
 */
const RUNNING_STATUSES = ['TRIAL', 'ACTIVE', 'PAST_DUE'];

/** Leitura em andamento de uma pesquisa, em `GlobalSetting` até terminar: a próxima vez continua do dia em que ela parou. */
type Reading = {
  /** Última vez, gravada antes de ler: a pesquisa que derruba o serviço também vai para o fim da fila. */
  attemptedAt: number;
  /** Começo da leitura, que vira `lastSyncAt` quando ela termina. */
  startedAt: number;
  /** O que é pesquisado: com os termos trocados no meio, a leitura recomeça. */
  terms: string;
  /** Até que dia cada tribunal foi lido por inteiro. */
  through: Record<string, string>;
  /** Um dia passou do teto do DJEN, que não entrega o resto dele. */
  capped?: boolean;
};

const READING_KEY = 'searchApi.capture.';

/** Encerra a leitura entre duas páginas: a vez acabou ou (`gone`) a pesquisa foi desativada no meio. */
class TurnEnd extends Error {
  constructor(readonly gone = false) {
    super('Fim da vez da pesquisa.');
  }
}

function pauseOf(error: unknown): number | null {
  return error instanceof DjenError && (error.code === 'PAUSED' || error.code === 'CIRCUIT_OPEN') ? error.retryAfterMs : null;
}

/**
 * Início do período lido no DJEN. A primeira leitura começa em `activeFrom`: 48 horas no futuro para os nomes cadastrados
 * à mão (a pesquisa só entra na rodada depois disso) e 15 dias no passado para a OAB das boas-vindas, que assim traz as
 * publicações recentes logo na primeira rodada. Depois, relê os últimos RECAPTURE_DAYS dias, nunca antes de `activeFrom`.
 *
 * Trocar os termos empurra `activeFrom` para 48 horas à frente numa pesquisa que já lia: a primeira leitura depois dessa
 * carência retoma de onde parou. Antes, começava em `activeFrom`, e o que saiu no DJEN no intervalo nunca era lido.
 */
export function captureSince(search: { lastSyncAt: Date | null; activeFrom: Date }): Date {
  if (!search.lastSyncAt) return search.activeFrom;
  const lookback = new Date(search.lastSyncAt.getTime() - RECAPTURE_DAYS * 86_400_000);
  if (search.lastSyncAt < search.activeFrom) return lookback;
  return lookback > search.activeFrom ? lookback : search.activeFrom;
}

@Injectable()
export class PublicationCaptureService {
  private readonly log = new Logger('DjenCapture');
  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: DjenPublicationProvider,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    jobs: JobsService,
  ) {
    jobs.cron('searchApi.publications', '0 */2 * * *', () => this.capture());
  }
  /**
   * Cada pesquisa tem a sua vez, e cada página é gravada assim que chega: a que falha ou não termina continua do dia em que
   * parou, depois de todas as outras.
   *
   * `synced` e `failed` (ids das pesquisas) deixam o Laravel mostrar ao escritório a situação da última captura. Só a
   * leitura que termina avança `lastSyncAt`. Pesquisa ocupada por outra captura (`BUSY`), desativada no meio, de escritório
   * inativo ou que continua na próxima rodada não entra em nenhuma das listas; em `failed` entram também a que passa de um
   * dia sem terminar e a que teve um dia acima do teto do DJEN.
   *
   * Aviso: cada publicação entra na fila (`alertPending`) com quem deve saber dela, no mesmo commit da gravação, e o Laravel
   * o entrega a partir do banco, com o total por pessoa. Assim ele não depende de a rodada inteira terminar, e a primeira
   * leitura de uma pesquisa avisa como as demais. A comunicação ilegível segue o mesmo caminho (`unreadablePending`).
   */
  async capture() {
    const startedAt = Date.now();
    // As lidas há mais tempo primeiro: com a ordem fixa, a rodada que para no meio deixava sempre as mesmas para trás.
    const searches = await this.prisma.admin.publicationSearch.findMany({
      where: { isActive: true, activeFrom: { lte: new Date() } },
      orderBy: [{ lastSyncAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
    });
    const unfinished = await this.unfinished(searches);
    const queue = [...searches].sort((a, b) => (unfinished.get(a.id) ?? 0) - (unfinished.get(b.id) ?? 0));
    const pausesUntil = startedAt + MAX_PAUSE_MS;
    const round = { added: 0 };
    const synced: string[] = [];
    const failed: string[] = [];
    for (let index = 0; index < queue.length; index++) {
      const search = queue[index];
      try {
        const outcome = await Ctx.runAsTenant(search.tenantId, () =>
          withOperationLease(
            `djen:${search.id}`,
            { maxMs: 20 * 60000, busy: () => Errors.rule('BUSY', 'Pesquisa em andamento.') },
            (lease) => this.read(search, lease, round),
          ),
        );
        if (outcome === 'DONE') synced.push(search.id);
        else if ((outcome === 'UNFINISHED' || outcome === 'LATE') && Date.now() < startedAt + MORE_TURNS_MS) queue.push(search);
        else if (outcome === 'LATE' || outcome === 'CAPPED') failed.push(search.id);
      } catch (error) {
        const pauseMs = pauseOf(error);
        if (pauseMs !== null && Date.now() + pauseMs <= pausesUntil) {
          await new Promise((resolve) => setTimeout(resolve, Math.max(1_000, pauseMs)));
          index--; // a mesma pesquisa, de onde parou
          continue;
        }
        if (!(error instanceof AppError && error.code === 'BUSY')) failed.push(search.id);
        this.log.warn({ searchId: search.id, error: error instanceof Error ? error.name : 'UnknownError' });
      }
    }
    return { searches: searches.length, added: round.added, synced, failed };
  }

  /** As pesquisas com leitura por terminar, pela última vez de cada uma; o andamento das que saíram da captura é apagado. */
  private async unfinished(searches: PublicationSearch[]): Promise<Map<string, number>> {
    const rows = await this.prisma.admin.globalSetting.findMany({ where: { key: { startsWith: READING_KEY } } });
    const current = new Set(searches.map((search) => READING_KEY + search.id));
    const left = rows.filter((row) => !current.has(row.key)).map((row) => row.key);
    if (left.length > 0) await this.prisma.admin.globalSetting.deleteMany({ where: { key: { in: left } } });
    return new Map(rows.map((row) => [row.key.slice(READING_KEY.length), (row.value as unknown as Reading).attemptedAt]));
  }

  /**
   * Uma vez da pesquisa. `CAPPED`: leu até o fim, com um dia acima do teto do DJEN; `UNFINISHED` ou, há mais de um dia,
   * `LATE`: a vez acabou antes; `null`: escritório inativo ou pesquisa desativada no meio.
   */
  private async read(
    search: PublicationSearch,
    lease: OperationLease,
    round: { added: number },
  ): Promise<'DONE' | 'CAPPED' | 'UNFINISHED' | 'LATE' | null> {
    const tenant = await this.prisma.admin.tenant.findUnique({
      where: { id: search.tenantId },
      select: { status: true, deletedAt: true, subscription: { select: { plan: { select: { features: true } } } } },
    });
    if (!tenant || tenant.deletedAt || !RUNNING_STATUSES.includes(tenant.status)) return null;
    const features = tenant.subscription?.plan.features;
    if (features && typeof features === 'object' && !Array.isArray(features) && features.publications === false) return null;

    const now = Date.now();
    const key = READING_KEY + search.id;
    const terms = this.crypto.sha256(JSON.stringify([search.personKind, search.name, search.oabNumber, search.oabUf]));
    const row = await this.prisma.admin.globalSetting.findUnique({ where: { key } });
    const last = row?.value as unknown as Reading | undefined;
    const reading: Reading =
      last?.terms === terms && Object.keys(last.through).length > 0
        ? { ...last, attemptedAt: now }
        : { attemptedAt: now, startedAt: now, terms, through: {} };
    const save = () => {
      const value = reading as Prisma.InputJsonValue;
      return this.prisma.admin.globalSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    };
    await save();

    const unreadable: string[] = [];
    const canceled: CanceledPublication[] = [];
    let added = 0;
    let advanced = false;
    let finished = false;
    const store = async (rows: RawPublication[], syncedAt: Date | null = null) => {
      const count = await this.store(search, rows, canceled.splice(0), unreadable.splice(0), syncedAt);
      added += count;
    };
    try {
      const rest = await this.provider.fetchNew(search, captureSince(search), {
        through: reading.through,
        beforePage: async () => {
          lease.signal?.throwIfAborted();
          // Cada vez confirma ao menos uma parte: a que só recomeçasse não terminaria nunca.
          if (advanced && Date.now() >= now + TURN_MS) throw new TurnEnd();
        },
        onUnreadable: (keys) => void unreadable.push(...keys),
        onCanceled: (items) => void canceled.push(...items),
        onPage: store,
        onPart: async (court, day, capped) => {
          await store([]);
          reading.through[court] = day;
          if (capped) reading.capped = true;
          await save();
          advanced = true;
        },
      });
      await store(rest, new Date(reading.startedAt));
      finished = true;
      return reading.capped ? 'CAPPED' : 'DONE';
    } catch (error) {
      if (!(error instanceof TurnEnd)) throw error;
      if (error.gone) return null;
      return Date.now() - reading.startedAt > LATE_MS ? 'LATE' : 'UNFINISHED';
    } finally {
      round.added += added;
      // As publicações já estão gravadas: uma falha no vínculo ou na auditoria não é falha do DJEN e não pode marcar a
      // pesquisa com "Falha na captura".
      const settle = async (step: string, task: () => Promise<unknown>) => {
        try {
          await task();
        } catch (error) {
          this.log.warn({ searchId: search.id, step, error: error instanceof Error ? error.name : 'UnknownError' });
        }
      };
      if (added > 0) await settle('link', () => linkPublicationsToMatters(this.prisma, search.tenantId));
      if (added > 0 || finished)
        await settle('audit', () =>
          this.audit.log({
            action: 'searchApi.publications.capture',
            entity: 'PublicationSearch',
            entityId: search.id,
            after: { added },
          }),
        );
    }
  }

  /**
   * Grava o que acabou de ser lido e devolve quantas são novas. A transação é curta: uma página por vez, com o texto limpo
   * antes dela. Com `syncedAt`, a leitura terminou: avança `lastSyncAt` e apaga o andamento.
   */
  private async store(
    search: PublicationSearch,
    rows: RawPublication[],
    canceled: CanceledPublication[],
    unreadable: string[],
    syncedAt: Date | null,
  ): Promise<number> {
    if (!syncedAt && !rows.length && !canceled.length && !unreadable.length) return 0;
    const publicationId = (p: { externalId?: string | null }) => `djen_${this.crypto.sha256(search.tenantId + ':' + p.externalId)}`;
    const contents = rows.map((p) => cleanHtml(p.content));
    return this.prisma.tx(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "PublicationSearch" WHERE "id" = ${search.id} AND "tenantId" = ${search.tenantId} FOR UPDATE`;
      const current = await tx.publicationSearch.findFirst({
        where: { id: search.id, tenantId: search.tenantId, isActive: true },
      });
      if (!current) throw new TurnEnd(true);
      const { count } = await tx.publication.createMany({
        data: rows.map((p, i) => ({
          id: publicationId(p),
          tenantId: search.tenantId,
          searchId: search.id,
          source: 'DJEN',
          publishedAt: p.publishedAt,
          journal: p.journal,
          content: contents[i],
          cnjNumber: p.cnjNumber,
          communicationType: p.communicationType ?? null,
          courtUnit: p.courtUnit ?? null,
          sourceUrl: p.sourceUrl ?? null,
          alertPending: true,
          alertUserIds: current.recipientIds,
          alertedUserIds: [],
        })),
        skipDuplicates: true,
      });
      // A que outra pesquisa já trouxe também interessa aos destinatários desta. Sem a lista (gravada antes da
      // fila de avisos), nenhuma das duas condições vale e ela fica como está.
      for (const userId of current.recipientIds)
        await tx.publication.updateMany({
          where: {
            id: { in: rows.map(publicationId) },
            tenantId: search.tenantId,
            status: 'RECEIVED',
            canceledAt: null,
            NOT: { alertUserIds: { has: userId } },
          },
          data: { alertUserIds: { push: userId }, alertPending: true },
        });
      // Cancelada depois de capturada: marcada e de volta à fila, para o Laravel avisar quem já sabia dela.
      for (const item of canceled)
        await tx.publication.updateMany({
          where: { id: publicationId(item), tenantId: search.tenantId, status: { not: 'EXCLUDED' }, canceledAt: null },
          data: { canceledAt: item.canceledAt ?? new Date(), cancelReason: item.reason, alertPending: true },
        });
      // Devolvida sem identificador ou data, a comunicação não tem como ser gravada, e quem recebe as publicações
      // precisa conferi-la na fonte. Ela volta em toda releitura do período: só a que ainda não foi contada avisa.
      const newlyUnreadable = [...new Set(unreadable)].filter((key) => !current.unreadableKeys.includes(key));
      if (syncedAt || newlyUnreadable.length)
        await tx.publicationSearch.updateMany({
          where: { id: search.id, tenantId: search.tenantId, isActive: true },
          data: {
            ...(syncedAt && { lastSyncAt: syncedAt }),
            ...(newlyUnreadable.length && {
              unreadableKeys: [...current.unreadableKeys, ...newlyUnreadable],
              unreadablePending: { increment: newlyUnreadable.length },
            }),
          },
        });
      if (syncedAt) await tx.globalSetting.deleteMany({ where: { key: READING_KEY + search.id } });
      return count;
    });
  }
}
