import { toNameKey } from './text';

/**
 * Número CNJ `NNNNNNN-DD.AAAA.J.TR.OOOO`: validação pelo ISO 7064 módulo 97 e
 * tabela `J.TR` → sigla do tribunal. Reutilizado pelos cadastros e pela importação.
 */

export const CNJ_INVALID_MESSAGE = 'Número CNJ inválido. Confira os dígitos.';

/** Válido quando `BigInt(NNNNNNN + AAAA + J + TR + OOOO + DD) % 97n === 1n`. */
export { isValidCnj as isValidCnjNumber } from '@orvya/shared';
/** Máscara de exibição `0000000-00.0000.0.00.0000` (só com 20 dígitos). */
export { formatCnj as formatCnjNumber } from '@orvya/shared';

// ---------- Grau ----------

/** Graus judiciais que aparecem na tela: "1º grau", "2º grau", "Tribunal Superior". */
export type DegreeCode = 'G1' | 'G2' | 'SUP';

/** Tribunais em que todo processo é de Tribunal Superior. */
const SUPERIOR_COURTS = new Set(['STF', 'STJ', 'TST', 'TSE', 'STM']);

const SECOND_DEGREE =
  /(^|[^A-Z0-9])(G2|TR|TRU|TEU|TNU)([^A-Z0-9]|$)|TURMA|RECURSAL|UNIFORMIZACAO|(^|[^0-9])2\S*\s*(GRAU|INSTANCIA)|SEGUND/;
const SUPERIOR_DEGREE = /(^|[^A-Z0-9])(SUP|CJF|CSJT)([^A-Z0-9]|$)|SUPERIOR|CONSELHO/;
const FIRST_DEGREE =
  /(^|[^A-Z0-9])(G1|JE)([^A-Z0-9]|$)|JUIZADO|ESTADUAL|(^|[^0-9])1\S*\s*(GRAU|INSTANCIA)|PRIMEIR/;

/**
 * Grau normalizado a partir do `grau` e do `tribunal` (sigla) informados pela fonte:
 * tribunais superiores → SUP; G2, TR, TRU, TEU, TNU, turma, recursal, uniformização ou 2º grau →
 * G2; SUP → SUP; G1, JE, Justiça Estadual ou 1ª instância → G1. Valor desconhecido → G1, com um
 * aviso no log.
 */
export function normalizeDegree(
  grau: string | null | undefined,
  tribunal: string | null | undefined,
): DegreeCode {
  const court = toNameKey(tribunal ?? '').replace(/[^A-Z]/g, '');
  if (SUPERIOR_COURTS.has(court)) return 'SUP';
  const key = toNameKey(grau ?? '');
  if (SECOND_DEGREE.test(key)) return 'G2';
  if (SUPERIOR_DEGREE.test(key)) return 'SUP';
  if (FIRST_DEGREE.test(key)) return 'G1';
  console.warn(`[cnj] Grau desconhecido "${grau ?? ''}" (tribunal "${tribunal ?? ''}"): usado 1º grau.`);
  return 'G1';
}
