/**
 * Contrato da captura em diários oficiais, implementado por `DjenPublicationProvider`. A importação de CSV e JSON e o
 * provedor manual são do Laravel (`app/Modules/Publications`).
 */
export interface RawPublication {
  publishedAt: Date;
  journal: string | null;
  content: string;
  cnjNumber: string | null;
  /** Tipo da comunicação no DJEN ("Intimação", "Citação", "Edital"…); separa as abas Intimação e Publicação da lista. */
  communicationType?: string | null;
  /** Órgão que expediu a comunicação (vara, câmara, gabinete). */
  courtUnit?: string | null;
  /** Endereço do documento oficial: o caminho para ler a comunicação publicada sem o texto. */
  sourceUrl?: string | null;
  externalId?: string | null;
}

/** Comunicação cancelada na fonte: não é capturada, só marca a que já tinha sido. */
export interface CanceledPublication {
  externalId: string;
  canceledAt: Date | null;
  reason: string | null;
}

/** O que a leitura encontra além das publicações e, para quem as grava aos poucos, como parar no meio e continuar depois. */
export interface CaptureHooks {
  onCanceled?: (items: CanceledPublication[]) => void;
  /** Comunicações que o provedor não conseguiu ler, por chave estável (a mesma em toda releitura). */
  onUnreadable?: (keys: string[]) => void;
  /** As publicações de cada página assim que ela chega; com ele, o retorno vem vazio. */
  onPage?: (rows: RawPublication[]) => Promise<void>;
  /** Antes de cada página: o erro lançado aqui encerra a leitura. */
  beforePage?: () => Promise<void>;
  /** Parte lida por inteiro: o tribunal (`*` para todos juntos), até que dia e se ela bateu no teto da fonte. */
  onPart?: (court: string, day: string, capped: boolean) => Promise<void>;
  /** Até que dia cada tribunal já foi lido: a leitura continua do dia seguinte. */
  through?: Readonly<Record<string, string>>;
}

export interface PublicationSearchRef {
  personKind?: string;
  id: string;
  kind: string;
  name: string;
  oabNumber: string | null;
  oabUf: string | null;
  scope: string;
  states: string[];
}

export interface PublicationProvider {
  readonly name: string;
  /** Captura automática habilitada? (false = somente importação manual). */
  readonly automatic: boolean;
  fetchNew(search: PublicationSearchRef, since: Date | null, hooks?: CaptureHooks): Promise<RawPublication[]>;
}
