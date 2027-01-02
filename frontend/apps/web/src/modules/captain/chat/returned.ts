import type { ComposerSubmit } from './Composer';

/**
 * Perguntas recusadas depois de a pessoa trocar de conversa: esperam, por conversa, a caixa dela voltar à tela. Ficam só na
 * memória da página.
 */
const kept = new Map<string, ComposerSubmit[]>();
const listeners = new Set<() => void>();

export function keepQuestion(key: string, question: ComposerSubmit) {
  kept.set(key, [...(kept.get(key) ?? []), question]);
  listeners.forEach((listener) => listener());
}

/** A mais nova primeiro: a caixa põe cada uma antes do que já tem. */
export function takeQuestion(key: string): ComposerSubmit | undefined {
  const questions = kept.get(key);
  const question = questions?.pop();
  if (!questions?.length) kept.delete(key);
  return question;
}

export function onKeptQuestion(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
