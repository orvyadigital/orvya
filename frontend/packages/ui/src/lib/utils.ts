export { cn } from 'cn';

/**
 * Botão "X" (fechar) de modais, diálogos e painéis laterais: o mesmo botão só de ícone do app (redondo, no cinza dos
 * secundários, hover um pouco mais escuro; desde 17/12/2026, antes um ícone solto sem fundo). Nas telas de toque, a área
 * de toque cresce por uma camada invisível, sem mudar o desenho.
 */
export const closeButtonClass =
  'close-button relative rounded-full! border-transparent! bg-transparent! hover:bg-secondary! [&_:is(svg,[data-symbol])]:size-[27px]! pointer-coarse:before:absolute pointer-coarse:before:-inset-1.5';
