import { normalizeMatterCourt, type SearchProvenance } from '@orvya/shared';

/**
 * Provedor de dados judiciais (doc 04 Parte C / doc 01 §8): busca automática por CNJ/OAB e andamentos.
 * A produção usa `RealCourtDataProvider` (fontes configuradas em Super Admin › API Buscas). `MockCourtDataProvider`
 * é uma fixture para testes e para o seed de demonstração. O token é exportado por MattersModule.
 */
export interface CourtLawsuit {
  cnjNumber: string;
  courtCode: string | null;
  instance: 'FIRST' | 'SECOND' | 'SUPERIOR' | 'SUPREME' | 'OTHER';
  title: string;
  actionType: string;
  courtBranch: string;
  courtForum: string;
  subject: string;
  claimValue: string;
  distributedAt: string; // YYYY-MM-DD
  provenance?: SearchProvenance;
  movements?: CourtMovement[];
  parties: CourtParty[];
  /** Último andamento (AAAA-MM-DD), só das fontes que leem andamentos: JUS.BR e conectores dos tribunais. */
  lastMovementAt?: string | null;
  /**
   * Publicação mais recente do processo no DJEN (AAAA-MM-DD). Não é o último andamento: muitos andamentos
   * não geram publicação, e um processo ativo pode passar meses sem nenhuma.
   */
  lastPublicationAt?: string | null;
  /**
   * Busca por OAB: último andamento há mais de dois anos e nenhuma publicação nesse período (acervo antigo
   * que o JUS.BR lista). Aparece no resultado, mas fica fora da importação automática.
   */
  stale?: boolean;
}

export interface CourtParty {
  name: string;
  role: string;
  pole: 'ACTIVE' | 'PASSIVE' | 'THIRD';
  /**
   * CPF (11 dígitos) ou CNPJ (14) completo e válido, quando o tribunal mostra (sessão autenticada do
   * Projudi e do eproc do TJPR, desde 16/12/2026): o Laravel grava no contato da parte.
   */
  document?: string;
}

/**
 * Processo apto a cadastro na busca em lote: ao menos dois polos distintos identificados (ativo e passivo,
 * ativo e terceiro interessado ou passivo e terceiro). Só um polo (apenas ativo ou apenas passivo) não basta.
 */
export function hasRegistrablePoles(parties: readonly Pick<CourtParty, 'name' | 'pole'>[]): boolean {
  return new Set(parties.filter((party) => party.name?.trim()).map((party) => party.pole)).size >= 2;
}

/** Une as partes de várias fontes sem repetir o mesmo nome no mesmo polo (o documento de uma completa a outra). */
export function mergeCourtParties(...lists: readonly (readonly CourtParty[] | undefined)[]): CourtParty[] {
  const key = (party: CourtParty) =>
    `${party.pole}:${party.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()}`;
  const merged = new Map<string, CourtParty>();
  for (const list of lists)
    for (const party of list ?? []) {
      if (!party.name?.trim()) continue;
      const known = merged.get(key(party));
      if (!known) merged.set(key(party), party);
      // A mesma parte de outra fonte completa o documento que faltava.
      else if (!known.document && party.document) merged.set(key(party), { ...known, document: party.document });
    }
  return [...merged.values()];
}

/**
 * Juízo no formato do app ("3º Juizado Especial Cível de Cascavel/PR", `normalizeMatterCourt` de @orvya/shared): vara e
 * foro num campo só, com a competência pela classe processual. Vale para tudo o que o provedor entrega ao Laravel
 * (busca por número, busca em lote e capa da coleta), e o que fica guardado nos resultados das buscas já sai assim.
 */
export function withCourtName(lawsuit: CourtLawsuit): CourtLawsuit {
  const courtBranch = normalizeMatterCourt([lawsuit.courtBranch, lawsuit.courtForum], {
    actionType: lawsuit.actionType,
    cnjNumber: lawsuit.cnjNumber,
    courtCode: lawsuit.courtCode,
    instance: lawsuit.instance,
  });
  return { ...lawsuit, courtBranch: courtBranch ?? '', courtForum: '' };
}

export interface CourtMovement {
  sourceKey?: string;
  source?: string;
  provisional?: boolean;
  loadedAt?: string | null;
  occurredAt: string; // ISO UTC
  text: string;
}

/** O que ficou de fora de uma busca por OAB que terminou. */
export interface OabSearchGaps {
  /** Uma fonte falhou ou o prazo acabou antes do fim da leitura: pode haver processo que a lista não tem. */
  incomplete: boolean;
  /** Processos achados sem dois polos identificados (`hasRegistrablePoles`), que não entram no resultado. */
  withoutParties: string[];
}

/** Identidade durável da consulta para retomada pelo worker. */
export interface CourtSearchOptions {
  idempotencyKey: string;
  selectedSource?: boolean;
  parameters?:Record<string,string>;
  modalityId?: string | null;
  resumeSearchId?: string | null;
  onAccepted: (searchId: string) => Promise<void>;
  /** Lotes elegíveis persistidos assim que disponíveis, sem aguardar a pesquisa inteira. */
  onResults?: (lawsuits: CourtLawsuit[]) => Promise<void>;
  /** Busca por OAB concluída com algo de fora; não é chamado quando a leitura foi inteira. */
  onGaps?: (gaps: OabSearchGaps) => void;
  /** Revalida a execução antes de novas páginas/fontes, inclusive em outro processo worker. */
  assertActive?: () => Promise<void>;
}

export interface CourtCollectionOptions extends Pick<CourtSearchOptions, 'selectedSource' | 'modalityId' | 'parameters' | 'assertActive'> {
  /** Identidade da coleta: as leituras de cada grau do mesmo processo contam como uma só no teto diário dele. */
  idempotencyKey?: string;
  grade?: 'G1' | 'G2' | 'TR' | 'SUP';
  /**
   * Coleta automática (monitoramento e importação em segundo plano): a recusa por capacidade do
   * conector (teto diário, vagas, espera do login) adia a coleta em vez de gastar o JUS.BR, e o
   * JUS.BR só usa a parte da cota diária que não fica reservada à busca manual.
   */
  automatic?: boolean;
  /** Capa obtida na mesma coleta, para complementar cadastros ainda não inicializados. */
  onSnapshot?: (lawsuit: CourtLawsuit) => void;
}

export interface CourtDataProvider {
  readonly name: string;
  searchByCnj(cnjNumber: string, courtCode?: string | null, options?: CourtSearchOptions): Promise<CourtLawsuit | null>;
  /** `since`: só processos com comunicações a partir dessa data (releitura incremental). */
  searchByOab(oabNumber: string, oabUf: string, courtCode?: string | null, since?: Date | null, options?: CourtSearchOptions): Promise<CourtLawsuit[]>;
  fetchMovements(cnjNumber: string, courtCode?: string | null, since?: Date | null, options?: CourtCollectionOptions): Promise<CourtMovement[]>;
}
