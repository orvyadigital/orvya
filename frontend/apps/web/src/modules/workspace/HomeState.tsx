import type { ReactNode } from 'react';

/** Aviso do Início no lugar da lista ou acima dela: a cena (`HomeScenes`), o título com o emoji, o texto e a ação. */
export function HomeState({
  scene,
  title,
  emoji,
  description,
  action,
}: {
  scene: ReactNode;
  title: string;
  emoji?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center px-4 pt-4 pb-8 text-center">
      {scene}
      <h2 className="m-0 mt-5 font-heading text-xl leading-7 font-semibold text-balance text-foreground">
        {title}
        {emoji && <span aria-hidden> {emoji}</span>}
      </h2>
      {description && <p className="m-0 mt-1 text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
