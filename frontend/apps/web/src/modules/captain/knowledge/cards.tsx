// As listas da base de conhecimento, no formato do Chatwoot: em vez de uma tabela com colunas, cada item é um cartão
// com o nome em cima, o menu ⋮ no canto e, embaixo, uma linha de informações miúdas com ícones
// (`components-next/CardLayout.vue` e os cartões de `components-next/captain/assistant/`). Cabe melhor em telas
// estreitas e deixa o nome do item em primeiro plano.

import type { ReactNode } from 'react';
import { Icon, RowMenu, type IconName, type MenuItem } from '@orvya/ui';

/** A pilha de cartões de uma seção. */
export function CardList({
  label,
  empty,
  children,
}: {
  label: string;
  empty: ReactNode;
  children: ReactNode[];
}) {
  if (!children.length) return empty;
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col gap-4 p-0">
      {children}
    </ul>
  );
}

/**
 * Um item da base: o nome, o menu de ações e a linha de informações. `onOpen` deixa o nome clicável, como no Chatwoot,
 * para abrir os detalhes.
 */
export function KnowledgeCard({
  title,
  onOpen,
  menu,
  menuLabel,
  body,
  meta,
}: {
  title: ReactNode;
  onOpen?: () => void;
  menu: MenuItem[];
  menuLabel: string;
  /** Texto do item, quando ele tem um (a resposta de uma pergunta, por exemplo). */
  body?: ReactNode;
  /** A linha miúda de baixo: quem é o assistente, de onde veio, quando foi. */
  meta?: ReactNode;
}) {
  return (
    <li className="flex w-full flex-col sa-block rounded-xl border border-border bg-card">
      <div className="flex w-full flex-col gap-3 px-6 py-5">
        <div className="flex w-full items-start justify-between gap-2">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              className="m-0 min-w-0 border-0 bg-transparent p-0 text-left text-base font-normal text-primary cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none"
            >
              {title}
            </button>
          ) : (
            <span className="min-w-0 text-base font-normal text-primary">{title}</span>
          )}
          <RowMenu items={menu} label={menuLabel} />
        </div>
        {body}
        {meta && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
            {meta}
          </div>
        )}
      </div>
    </li>
  );
}

/** Um dado na linha de baixo do cartão: ícone e texto, como no Chatwoot. */
export function CardMeta({ icon, children, title }: { icon: IconName; children: ReactNode; title?: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" title={title}>
      <Icon name={icon} size="xs" aria-hidden className="shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  );
}
