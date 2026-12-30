/** A pessoa pediu menos movimento no aparelho. */
export const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
