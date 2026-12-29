import { useLocalSearchParams } from 'expo-router';
import type { MenuAction } from '@/components/Menu';
import { openForm, useRecordContext, type RecordRef } from '@/features/comum/context';
import { useAssistant } from './status';
import type { Mention, PageContext } from './types';

/** Registro de que a pessoa quer falar com o Orvya IA. O atendimento não é citado com @: vai como página aberta. */
export interface Subject extends RecordRef {
  type: Mention['type'] | 'consultation';
}

/** Conversa nova por cima da tela atual. As de antes estão na lista de conversas. */
const NEW = '/assistente/nova';

/**
 * Abre uma conversa nova; com um registro, ela já começa com ele citado e com as perguntas prontas dele. Com `dictate`, a caixa
 * já abre com o teclado, para falar pelo microfone dele.
 */
export function openAssistant(subject?: Subject, { dictate }: { dictate?: boolean } = {}) {
  if (!subject) return openForm(NEW, {}, { ditar: dictate ? '1' : undefined });
  const { type, id, label } = subject;
  if (type === 'activity') return openForm(NEW, {}, { atividade: id, atividadeNome: label });
  if (type === 'document') return openForm(NEW, {}, { documento: id, documentoNome: label });
  openForm(NEW, { [type]: { id, label } });
}

/** "Perguntar ao Orvya IA", para o menu "…" de um registro. Some quando o escritório não tem o Orvya IA. */
export function useAskAssistant(): (subject: Subject) => MenuAction {
  const visible = useAssistant().visible('copilot');
  return (subject) => ({
    label: 'Perguntar ao Orvya IA',
    icon: 'assistant',
    hidden: !visible,
    onPress: () => openAssistant(subject),
  });
}

/** O registro com que a conversa nova foi aberta, lido do endereço. */
export function useSubject(): Subject | null {
  const { matter, contact, publication, consultation } = useRecordContext();
  const { atividade, atividadeNome, documento, documentoNome } =
    useLocalSearchParams<Record<'atividade' | 'atividadeNome' | 'documento' | 'documentoNome', string>>();
  if (matter) return { type: 'matter', ...matter };
  if (contact) return { type: 'contact', ...contact };
  if (publication) return { type: 'publication', ...publication };
  if (consultation) return { type: 'consultation', ...consultation };
  if (atividade) return { type: 'activity', id: atividade, label: atividadeNome ?? '' };
  if (documento) return { type: 'document', id: documento, label: documentoNome ?? '' };
  return null;
}

/** Página do web de cada registro: é por ela que o servidor sabe do que "este processo" fala. */
const PAGES: Record<Subject['type'], (id: string) => string> = {
  matter: (id) => `/app/matters/${id}`,
  contact: (id) => `/app/contacts/${id}`,
  publication: (id) => `/app/publications/${id}`,
  consultation: (id) => `/app/consultations/${id}`,
  document: (id) => `/app/documents/${id}/edit`,
  activity: (id) => `/app/calendar?activity=${id}`,
};

/** No celular a conversa cobre a tela de onde a pessoa veio, como a tela cheia do web. */
export const pageOf = (subject: Subject | null): PageContext | undefined =>
  subject ? { path: PAGES[subject.type](encodeURIComponent(subject.id)), full: true } : undefined;
