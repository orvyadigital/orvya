import { Icon, useIconBase, useIconSet, type IconName } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

// Ícones do Orvya IA no formato do Breeze do HubSpot (16/12/2026): os traços do Lucide, que é o desenho do
// app, nos símbolos que o catálogo não tem, como os três layouts.

const PATHS = {
  chevron: 'm6 9 6 6 6-6',
  // Os três layouts (23/12/2026, pedido do dono): o painel com a faixa à esquerda, a janela sobreposta no canto e os quatro
  // cantos com a tela no meio (picture-in-picture-2 e fullscreen do Lucide).
  side: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 4v16',
  floating:
    'M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14 13h6a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z',
  full: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M8 8h8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z',
  search: 'M11 3a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm10 18-4.3-4.3',
  newChat:
    'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z',
  chats:
    'M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2zM18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1',
  skills: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z',
  knowledge: 'M3 5a9 3 0 1 0 18 0 9 3 0 1 0-18 0M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0',
  forward: 'M7 17 17 7M7 7h10v10',
  doc: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7ZM14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8',
  write:
    'M12 20h9M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z',
  calc: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM8 6h8M16 14v4M16 10h.01M12 10h.01M8 10h.01M12 14h.01M8 14h.01M12 18h.01M8 18h.01',
  user: 'M12 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM20 21a8 8 0 0 0-16 0',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  check: 'M20 6 9 17l-5-5',
  settings:
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
} as const;

export type BreezeGlyphName = keyof typeof PATHS;

/*! Material Icons (Google) - https://fonts.google.com/icons - License: Apache 2.0 */
/** Os mesmos símbolos dentro de uma lista suspensa, no desenho dos menus do app (MenuIcons): os do catálogo, pelo nome. */
const MENU_NAMES: Partial<Record<BreezeGlyphName, IconName>> = {
  newChat: 'comment-plus',
  chats: 'comments',
  knowledge: 'database',
  settings: 'cog',
  check: 'check',
};
/** E os que o catálogo não tem. */
const MENU_PATHS: Partial<Record<BreezeGlyphName, string>> = {
  side: 'M3 13h8v2H3zm0 4h8v2H3zm0-8h8v2H3zm0-4h8v2H3zm16 2v10h-4V7h4m2-2h-8v14h8V5z',
  floating:
    'M19 11h-8v6h8v-6zm-2 4h-4v-2h4v2zm4-12H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V4.98C23 3.88 22.1 3 21 3zm0 16.02H3V4.97h18v14.05z',
  full: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  skills: 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15-5-2.18L7 18V5h10v13z',
};

/** No app dos escritórios, os do pacote do console (01/01/2027, pedido do dono); os demais ficam no traço. */
const BASE_NAMES: Partial<Record<BreezeGlyphName, IconName>> = {
  chevron: 'angle-down',
  side: 'preview-panel',
  full: 'expand',
  search: 'search',
  newChat: 'edit',
  chats: 'comments',
  knowledge: 'database',
  doc: 'file-alt',
  write: 'edit',
  calc: 'calculator',
  user: 'user',
  message: 'comment-alt',
  check: 'check',
  settings: 'cog',
};

/** 16 px, o `md` dos ícones do app; sem classe `size-*`, segue o contexto, como nos menus. */
export function Glyph({ name, className }: { name: BreezeGlyphName; className?: string }) {
  const inMenu = useIconSet()?.menu;
  const base = useIconBase();
  const known = (inMenu && MENU_NAMES[name]) || (base && BASE_NAMES[name]);
  if (known) return <Icon name={known} className={className} />;
  const path = inMenu && MENU_PATHS[name];
  if (path)
    return (
      <svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden
        className={cn('shrink-0', className)}
      >
        <path d={path} />
      </svg>
    );
  return (
    <svg
      width={16}
      height={16}
      // A mesma moldura e o mesmo traço dos ícones do app (SymbolIcon, packages/ui/src/icons.tsx).
      viewBox="1 1 22 22"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn('shrink-0', className)}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
