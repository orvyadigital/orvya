import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Banner } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { date, dateTime, money } from '@/lib/format';
import {
  STATUS_KEY,
  useCaptainFeature,
  type CaptainFeature,
  type CaptainTaskResponse,
  type ContactInsights,
  type MatterCaptainResult,
  type PublicationCaptainResult,
} from './api';
import { AssistantMark, useEngineNames, engineOf, type AssistantEngine, useIaName } from './brand';
import { CaptainButton } from './CaptainButton';
import { CaptainChatLink } from './CaptainChatButton';

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <strong className="text-sm">{title}</strong>
      <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5 text-sm">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

/** Observações do que o Orvya IA leu ou deixou de fora. */
function Notes({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="m-0 list-none space-y-0.5 p-0 text-xs text-muted-foreground">
      {items.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  );
}

function Footer({ data }: { data: CaptainTaskResponse<unknown> }) {
  const names = useEngineNames();
  const ia = useIaName();
  return (
    <>
      <Notes items={data.notes} />
      <p className="m-0 text-xs text-muted-foreground">
        {data.automatic
          ? `Triagem automática do ${ia}${data.at ? `, ${dateTime(data.at)}` : ''}. Confira antes de usar.`
          : `Gerado pelo ${names[engineOf(data.model)]}. Confira antes de usar.`}
      </p>
    </>
  );
}

/** O que o Orvya IA (ou o ChatGPT da pessoa) escreveu, num quadro no fim do bloco da página. */
function CaptainResult({ engine, children }: { engine: AssistantEngine; children: ReactNode }) {
  const names = useEngineNames();
  return (
    <div className="captain-generated flex flex-col gap-2 rounded-lg border px-4 py-3 text-sm [overflow-wrap:anywhere]">
      <span className="flex items-center gap-2">
        <AssistantMark engine={engine} /> <span className="captain-text">{names[engine]}</span>
      </span>
      {children}
    </div>
  );
}

/**
 * Antes da leitura, só o botão, no fim do bloco a que ele se refere (30/12/2026, pedido do dono); o que ele faz, ou por que
 * está desligado, fica na dica.
 */
function CaptainAsk({
  label,
  hint,
  off,
  error,
  loading,
  onClick,
}: {
  label: string;
  hint: string;
  /** Por que está desligado; `null` quando pode ser usado. */
  off: string | null;
  error: string | null;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      {error && (
        <Banner tone="danger" className="w-full">
          {error}
        </Banner>
      )}
      <CaptainButton loading={loading} disabled={off !== null} title={off ?? hint} onClick={onClick}>
        {label}
      </CaptainButton>
    </div>
  );
}

/** Motivo de a funcionalidade estar desligada, com um texto de reserva para o botão nunca ficar mudo. */
const offReason = (f: { usable: boolean; reason?: string | null }) =>
  f.usable ? null : (f.reason ?? 'A IA não está disponível agora.');

/**
 * O pedido de uma leitura. O andamento, o erro e o resultado ficam com o registro (`key`), e não com a tela: ele continua
 * quando a pessoa sai da ficha, e quem volta o encontra, em vez de pedir, e gastar, de novo. É o `useAssistantTask` do app.
 */
function useCaptainRun<T>(key: readonly unknown[], path: string) {
  const qc = useQueryClient();
  const { mutate } = useMutation({
    mutationKey: key,
    mutationFn: () => api.post<T>(path, {}),
    // Sem internet, falha na hora: o pedido não sai sozinho quando ela volta.
    networkMode: 'always',
    onSuccess: (data) => qc.setQueryData(key, data),
    // O saldo de créditos do cabeçalho principal muda a cada análise.
    onSettled: () => void qc.invalidateQueries({ queryKey: STATUS_KEY }),
  });
  const last = useMutationState({
    filters: { mutationKey: key, exact: true },
    select: ({ state }) => ({ busy: state.status === 'pending', error: state.error }),
  }).at(-1);
  return {
    busy: !!last?.busy,
    error: last?.error ? errorMessage(last.error) : null,
    run: () => {
      if (!last?.busy) mutate();
    },
  };
}

/**
 * Pedido de uma tarefa do Orvya IA (publicação ou processo): o resultado fica na sessão (cache do React Query) e só
 * é pedido pelo botão de analisar (o "Refazer" saiu em 11/12/2026). Cada pedido conta uma ação do Orvya IA. Com
 * `storedPath` (a publicação), a análise já guardada — automática ou de um pedido anterior — é lida ao abrir, sem gastar
 * resposta.
 */
function useCaptainTask<T>(
  feature: CaptainFeature,
  path: string,
  key: readonly unknown[],
  storedPath?: string,
) {
  const f = useCaptainFeature(feature);
  const request = useCaptainRun<CaptainTaskResponse<T>>(key, path);
  const cached = useQuery({
    queryKey: key,
    queryFn: async () =>
      storedPath
        ? (await api.get<{ triage: CaptainTaskResponse<T> | null }>(storedPath)).triage
        : (null as CaptainTaskResponse<T> | null),
    enabled: !!storedPath && f.visible,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  });
  return { feature: f, data: cached.data ?? null, loading: cached.isLoading, ...request };
}

interface PublicationCardProps {
  publicationId: string;
  label?: string;
  canAssign: boolean;
  onAssign: (r: PublicationCaptainResult) => void;
}

/**
 * Orvya IA no fim do bloco Texto da publicação: resumo, ato, providência, prazo e audiência sugeridos (o vencimento vem calculado
 * pelo servidor, com os feriados do escritório) e pontos de atenção. "Adicionar atividades" abre o formulário de
 * sempre com as sugestões preenchidas; nada é criado sem salvar.
 */
export function PublicationCaptainCard(props: PublicationCardProps) {
  // Um cartão por publicação: o que foi pedido numa não aparece na seguinte.
  return <PublicationReading key={props.publicationId} {...props} />;
}

function PublicationReading({ publicationId, label, canAssign, onAssign }: PublicationCardProps) {
  const t = useCaptainTask<PublicationCaptainResult>(
    'publications',
    `/captain/tasks/publications/${publicationId}`,
    ['captain', 'publication', publicationId],
    `/captain/publications/${publicationId}/triage`,
  );
  // A triagem guardada é lida antes: o botão só aparece quando não há nenhuma.
  if (!t.feature.visible || t.loading) return null;
  const r = t.data?.result;
  if (!r)
    return (
      <CaptainAsk
        label="Resumir e sugerir prazo"
        hint="Resumo, providência e prazo sugerido, para você conferir."
        off={offReason(t.feature)}
        error={t.error}
        loading={t.busy}
        onClick={t.run}
      />
    );
  return (
    <CaptainResult engine={engineOf(t.data?.model)}>
      {t.data && (
        <>
          {r.actDescription && <p className="m-0 text-sm font-medium">{r.actDescription}</p>}
          {r.summary && <p className="m-0 text-sm">{r.summary}</p>}
          {r.action && (
            <p className="m-0 text-sm">
              <strong>Providência: </strong>
              {r.action}
            </p>
          )}
          {r.suggestions.length > 0 && (
            <div>
              <strong className="text-sm">Sugestões para a agenda</strong>
              <ul className="m-0 mt-1 list-none space-y-1 p-0 text-sm">
                {r.suggestions.map((s, i) => (
                  <li key={i}>
                    {s.title}
                    {s.dueDate
                      ? ` · vence em ${date(s.dueDate)}`
                      : s.startAt
                        ? ` · ${dateTime(s.startAt)}`
                        : ''}
                    {s.reason && <span className="block text-xs text-muted-foreground">{s.reason}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <List title="Pontos de atenção" items={r.attention} />
          <div className="flex flex-wrap items-center gap-2">
            {canAssign && r.suggestions.length > 0 && (
              <CaptainButton onClick={() => onAssign(r)}>
                {r.suggestions.length > 1 ? 'Adicionar atividades' : 'Adicionar atividade'}
              </CaptainButton>
            )}
            <CaptainChatLink
              prefill={{ mention: { type: 'publication', id: publicationId, label: label ?? 'Publicação' } }}
            >
              Conversar sobre esta publicação
            </CaptainChatLink>
          </div>
          <Footer data={t.data} />
        </>
      )}
    </CaptainResult>
  );
}

interface MatterSummaryProps {
  matterId: string;
  title?: string;
  secret?: boolean;
}

/**
 * Orvya IA no fim do bloco Dados processuais: o botão e, depois da leitura, o quadro com resumo, situação atual, linha do
 * tempo, próximos passos e pontos de atenção.
 */
export function MatterCaptainSummary(props: MatterSummaryProps) {
  // Um cartão por processo: o que foi pedido num não aparece no outro.
  return <MatterReading key={props.matterId} {...props} />;
}

function MatterReading({ matterId, title, secret }: MatterSummaryProps) {
  const t = useCaptainTask<MatterCaptainResult>('matters', `/captain/tasks/matters/${matterId}`, [
    'captain',
    'matter',
    matterId,
  ]);
  if (!t.feature.visible) return null;
  const r = t.data?.result;
  if (secret || !r)
    return (
      <CaptainAsk
        label="Resumir processo"
        hint="Situação, linha do tempo e próximos passos, a partir dos andamentos e publicações."
        off={secret ? 'Processo em segredo de justiça: a IA fica desligada para ele.' : offReason(t.feature)}
        error={t.error}
        loading={t.busy}
        onClick={t.run}
      />
    );
  return (
    <CaptainResult engine={engineOf(t.data?.model)}>
      {t.data && (
        <>
          {r.summary && <p className="m-0 text-sm">{r.summary}</p>}
          {r.current && (
            <p className="m-0 text-sm">
              <strong>Situação atual: </strong>
              {r.current}
            </p>
          )}
          {r.timeline.length > 0 && (
            <div>
              <strong className="text-sm">Linha do tempo</strong>
              <ol className="m-0 mt-1 list-none space-y-1 border-l pl-3 text-sm">
                {r.timeline.map((e, i) => (
                  <li key={i}>
                    <span className="text-muted-foreground">{e.date ? date(e.date) : 'Sem data'}</span> ·{' '}
                    {e.event}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <List title="Próximos passos" items={r.nextSteps} />
          <List title="Pontos de atenção" items={r.attention} />
          <CaptainChatLink
            prefill={{ mention: { type: 'matter', id: matterId, label: title ?? 'Processo' } }}
          >
            Conversar sobre este processo
          </CaptainChatLink>
          <Footer data={t.data} />
        </>
      )}
    </CaptainResult>
  );
}

/**
 * Orvya IA no fim do bloco Identificação do contato: de 3 a 6 tópicos para falar com o cliente, cada um com a ação sugerida e as fontes
 * (processo, atendimento ou atividade). Gerado sob demanda (uma ação do Orvya IA) e guardado por pessoa; "Refazer" gera
 * de novo. Pendências e cobranças vencidas vêm da leitura, sem gastar resposta, e aparecem junto dos tópicos.
 */
export function ContactCaptainCard({ contactId }: { contactId: string }) {
  // Um cartão por cliente: o que foi pedido numa ficha não aparece na outra.
  return <ContactReading key={contactId} contactId={contactId} />;
}

function ContactReading({ contactId }: { contactId: string }) {
  const names = useEngineNames();
  const f = useCaptainFeature('matters');
  const key = ['captain', 'contact-insights', contactId];
  const stored = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api.get<ContactInsights>(`/captain/contacts/${contactId}/insights`, undefined, { signal }),
    enabled: f.visible,
    retry: false,
  });
  const { busy, error, run } = useCaptainRun<ContactInsights>(key, `/captain/tasks/contacts/${contactId}`);
  if (!f.visible) return null;
  const data = stored.data;
  const insight = data?.insight ?? null;
  const pending = data?.pending ?? [];
  const charges = data?.overdueCharges ?? [];
  // Espera a leitura guardada: o botão só aparece quando não há nenhuma.
  if (stored.isLoading) return null;
  if (!insight)
    return (
      <CaptainAsk
        label="Gerar insights do cliente"
        hint={
          data?.stale
            ? 'Os processos ou atendimentos deste cliente mudaram desde a última vez. Gere de novo.'
            : 'Tópicos para falar com o cliente, com a ação sugerida e a fonte.'
        }
        off={offReason(f)}
        error={error ?? (stored.isError ? errorMessage(stored.error) : null)}
        loading={busy}
        onClick={run}
      />
    );
  return (
    <CaptainResult engine={engineOf(insight.model)}>
      {error && <Banner tone="danger">{error}</Banner>}
      {stored.isError && <Banner tone="danger">{errorMessage(stored.error)}</Banner>}
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {insight.topics.map((t, i) => (
          <li key={i} className="text-sm">
            <strong>{t.title}</strong>
            {t.detail && <p className="m-0 mt-0.5">{t.detail}</p>}
            {t.action && (
              <p className="m-0 mt-0.5">
                <strong>Ação sugerida: </strong>
                {t.action}
              </p>
            )}
            {t.sources.length > 0 && (
              <p className="m-0 mt-0.5 flex flex-wrap gap-x-3 text-xs">
                {t.sources.map((s) => (
                  <Link key={`${s.type}:${s.id}`} to={s.link} className="text-primary hover:underline">
                    {s.label}
                  </Link>
                ))}
              </p>
            )}
          </li>
        ))}
      </ol>
      <Notes items={insight.notes} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          Gerado pelo {names[engineOf(insight.model)]}
          {insight.at ? ` em ${dateTime(insight.at)}` : ''}. Confira antes de usar.
        </span>
        <CaptainButton
          loading={busy}
          disabled={!f.usable}
          title={offReason(f) ?? undefined}
          onClick={run}
        >
          Refazer
        </CaptainButton>
      </div>
      {pending.length > 0 && (
        <div>
          <strong className="text-sm">Pendências</strong>
          <ul className="m-0 mt-1 list-none space-y-1 p-0 text-sm">
            {pending.slice(0, 8).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <Link to={p.link} className="hover:underline">
                  {p.title}
                </Link>
                {p.date && <span className="text-muted-foreground">{date(p.date)}</span>}
                {p.overdue && (
                  <Badge status tone="danger">
                    Vencida
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {charges.length > 0 && (
        <div>
          <strong className="text-sm">Cobranças vencidas</strong>
          <ul className="m-0 mt-1 list-none space-y-1 p-0 text-sm">
            {charges.map((b) => (
              <li key={b.id}>
                <Link to={b.link} className="hover:underline">
                  Fatura {b.number}
                </Link>{' '}
                · {money(b.value)}
                {b.dueDate ? ` · venceu em ${date(b.dueDate)}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </CaptainResult>
  );
}
