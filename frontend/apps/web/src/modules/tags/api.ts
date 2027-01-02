import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { FilterGroup } from '@orvya/ui';
import { api } from '@/lib/api';

/** Registros que recebem etiquetas (backend: Tags\Schemas::ENTITIES). */
export type TagEntity = 'CONTACT' | 'MATTER' | 'CONSULTATION';

/**
 * Paleta fixa das etiquetas (backend: Tags\Schemas::COLORS): as famílias de cor da marca. O tema do app prende as demais
 * paletas do Tailwind a estas (roxo vira cinza, rosa vira vermelho…), então só elas saem diferentes entre si.
 */
export const TAG_COLORS = [
  { value: 'gray', label: 'Cinza' },
  { value: 'red', label: 'Vermelho' },
  { value: 'amber', label: 'Laranja' },
  { value: 'yellow', label: 'Amarelo' },
  { value: 'green', label: 'Verde' },
  { value: 'blue', label: 'Azul' },
] as const;
export type TagColor = (typeof TAG_COLORS)[number]['value'];

/** Etiqueta aplicada, como vem nas listas e fichas. */
export interface TagRef {
  id: string;
  name: string;
  color: TagColor;
}
/** Etiqueta do cadastro, com o uso de cada tipo de registro (só para administradores; os demais recebem zero). */
export interface Tag extends TagRef {
  /** `CONVERSATION`: conversas do WhatsApp, em que as etiquetas são as listas da Caixa de entrada. */
  usage: Record<TagEntity | 'CONVERSATION', number>;
}

/**
 * Cor de cada etiqueta: o fundo da badge (e a bolinha dos filtros e seletores) e o texto, claro ou escuro, o que der
 * mais contraste nesse fundo (ao menos 4,5:1, o mínimo de leitura). Classes escritas por extenso, para o Tailwind
 * gerá-las; uma cor desconhecida cai no cinza. O `hover` repete o fundo: numa etiqueta clicável (o status da atividade), o
 * hover do selo comum trocaria a cor por um véu quase transparente, e o texto branco sumia sobre o fundo branco.
 */
const TAG_STYLE: Record<TagColor, { bg: string; hover: string; text: string }> = {
  gray: { bg: 'bg-slate-600', hover: '[&:is(a,button):hover]:bg-slate-600', text: 'text-white' },
  red: { bg: 'bg-red-600', hover: '[&:is(a,button):hover]:bg-red-600', text: 'text-white' },
  amber: { bg: 'bg-amber-400', hover: '[&:is(a,button):hover]:bg-amber-400', text: 'text-black' },
  // O amarelo do Tailwind está preso ao âmbar no tema (shadcn.css): o dourado da identidade (16/12/2026, "Em análise").
  yellow: {
    bg: 'bg-[color:var(--identity-priority-gold)]',
    hover: '[&:is(a,button):hover]:bg-[color:var(--identity-priority-gold)]',
    text: 'text-black',
  },
  green: { bg: 'bg-green-600', hover: '[&:is(a,button):hover]:bg-green-600', text: 'text-white' },
  blue: { bg: 'bg-blue-700', hover: '[&:is(a,button):hover]:bg-blue-700', text: 'text-white' },
};
const styleOf = (color: string) => TAG_STYLE[color as TagColor] ?? TAG_STYLE.gray;
export const tagDotClass = (color: string) => styleOf(color).bg;
export const tagBadgeClass = (color: string) => {
  const { bg, hover, text } = styleOf(color);
  return `${bg} ${hover} ${text}`;
};

export const tagsKey = ['tags'] as const;
export function useTags(enabled = true) {
  return useQuery({
    queryKey: tagsKey,
    enabled,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<Tag[]>('/tags', undefined, { signal }),
  });
}

/**
 * Grupo "Etiquetas" do botão de filtros das listas (várias, separadas por vírgula na URL). A aplicada que já foi excluída
 * continua entre as opções: ela ainda filtra a lista, e é por aqui que a pessoa a tira.
 */
export function tagFilterGroup(tags: TagRef[] | undefined, applied = ''): FilterGroup | null {
  if (!tags) return null;
  const removed = applied.split(',').filter((id) => id && !tags.some((tag) => tag.id === id));
  if (!tags.length && !removed.length) return null;
  return {
    key: 'tagIds',
    title: 'Etiquetas',
    multiple: true,
    options: [
      ...tags.map((tag) => ({ value: tag.id, label: tag.name })),
      ...removed.map((id) => ({ value: id, label: 'etiqueta removida' })),
    ],
  };
}

/** Chave das consultas das listas e fichas que mostram etiquetas. */
export const TAGGED_KEYS: Record<TagEntity, string> = {
  CONTACT: 'contacts',
  MATTER: 'matters',
  CONSULTATION: 'consultations',
};

/** Atualiza as listas e as fichas depois de etiquetar. */
export function invalidateTagged(qc: QueryClient, entity: TagEntity) {
  void qc.invalidateQueries({ queryKey: tagsKey });
  void qc.invalidateQueries({ queryKey: [TAGGED_KEYS[entity]] });
}
