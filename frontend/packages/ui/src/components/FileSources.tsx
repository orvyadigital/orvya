import { createContext, useContext, type ReactNode } from 'react';

/** O que a tela aceita: a fonte só mostra e entrega o que serve. */
export interface FileSourceRequest {
  multiple: boolean;
  /** Formatos no mesmo texto do `accept` do campo (".pdf,.docx" ou "image/*"). */
  accept?: string;
  /** Documentos editáveis da fonte chegam em PDF (ex.: para assinatura). */
  asPdf?: boolean;
}

/** Outro lugar de onde vêm arquivos, além do computador (ex.: Google Drive). */
export interface FileSource {
  key: string;
  /** Ação completa, começando pelo verbo (ex.: "Escolher no Google Drive"). */
  label: string;
  icon: ReactNode;
  /** A conta ainda não está conectada: aparece bloqueada, e o clique leva a conectar. */
  locked?: boolean;
  /** Abre a escolha da fonte. Lista vazia: a pessoa desistiu, ou a falha já foi avisada. */
  pick: (request: FileSourceRequest) => Promise<File[]>;
}

/** Aspecto de bloqueado: sem cor e apagado, com o cadeado no fim quando há texto. O clique continua valendo. */
export const LOCKED_LOOK = 'opacity-60 grayscale';

const FileSourcesContext = createContext<FileSource[]>([]);

/** Fontes que o `FileDrop` e os menus de anexo oferecem em todo o app. */
export const FileSourcesProvider = FileSourcesContext.Provider;
export const useFileSources = () => useContext(FileSourcesContext);
