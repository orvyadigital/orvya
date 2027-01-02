export { cn } from 'cn';

/**
 * Botão "X" (fechar) de modais, diálogos e painéis laterais: o mesmo botão só de ícone do app (redondo, sem caixa,
 * com o círculo cinza no hover, como o "+" do topo; desde 31/12/2026). Nas telas de toque, a área
 * de toque cresce por uma camada invisível, sem mudar o desenho. No app, o ícone tem o tamanho dos demais (`--close-icon`).
 */
export const closeButtonClass =
  'close-button relative rounded-full! border-transparent! bg-transparent! hover:bg-secondary! [&_:is(svg,[data-symbol])]:size-[var(--close-icon,27px)]! pointer-coarse:before:absolute pointer-coarse:before:-inset-1.5';
