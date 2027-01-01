import { Icon, type IconName } from '@orvya/ui';

/** Símbolo de cada assunto da central de ajuda na página Suporte, no pacote de ícones do app. */
const HELP_ICONS = {
  agenda: 'calendar-alt',
  contatos: 'contact-book',
  equipe: 'users',
  calculos: 'calculator',
  documentos: 'file-alt',
  financeiro: 'wallet',
  recebidas: 'inbox',
  planos: 'layer-group',
  acesso: 'lock',
  processos: 'folder-open',
  publicacoes: 'newspaper',
  relatorios: 'analytics',
  ajuda: 'question-circle',
} as const satisfies Record<string, IconName>;

export type HelpIconName = keyof typeof HELP_ICONS;

/** Ícone de um assunto da central de ajuda no quadro do site: 42 px, fundo cinza claro e ícone azul de 22 px. */
export function HelpTopicIcon({ name }: { name: HelpIconName }) {
  return (
    <span
      aria-hidden
      className="inline-grid size-[42px] shrink-0 place-items-center rounded-(--rhea-radius) bg-muted text-primary [&_:is(svg,[data-symbol])]:size-[22px]!"
    >
      <Icon name={HELP_ICONS[name]} />
    </span>
  );
}
