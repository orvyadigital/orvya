import type { SmsMeasure } from './types';

// Texto das mensagens com {{variáveis}}, com as mesmas regras do ODSign (PlainTexts::fill e SmsText), para a prévia.

const VAR = /\{\{\s*([a-z_]+)\s*\}\}/gi;
type Values = Record<string, string | null | undefined>;

export const tag = (key: string) => `{{${key}}}`;

export const textVariables = (template: string) => [
  ...new Set([...template.matchAll(VAR)].map((m) => m[1].toLowerCase())),
];

/** WhatsApp comum: a linha com variáveis que ficaram todas vazias não sai. */
export function renderText(template: string, values: Values): string {
  const lines: string[] = [];
  for (const raw of template.split(/\r\n|\r|\n/)) {
    const used = textVariables(raw);
    if (used.length && used.every((k) => !values[k])) continue;
    lines.push(
      raw
        .replace(VAR, (_, k: string) => values[k.toLowerCase()] ?? '')
        .replace(/\s*\(\s*\)/g, '')
        .replace(/,\s*([.!?])/g, '$1')
        .replace(/[ \t]{2,}/g, ' ')
        .trimEnd(),
    );
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Variáveis usadas, as que a ação não oferece e as obrigatórias que faltam (o código ou o link). */
export function textProblems(text: string, available: string[], required: string[]) {
  const used = textVariables(text);
  return {
    used,
    unknown: used.filter((k) => !available.includes(k)),
    missing: required.filter((k) => !used.includes(k)),
  };
}

export const renderSms = (template: string, values: Values) =>
  template
    .replace(VAR, (_, k: string) => values[k.toLowerCase()] ?? '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.!?;:])/g, '$1')
    .trim();

const PLAIN: Record<string, string> = {
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '–': '-',
  '—': '-',
  '…': '...',
  '•': '*',
  '\u00a0': ' ',
  º: 'o',
  ª: 'a',
  '°': 'o',
  '`': "'",
};
export const withoutAccents = (text: string) =>
  [...text]
    .map((ch) => PLAIN[ch] ?? ch)
    .join('')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXTENDED = '^{}\\[~]|€\f';

/** Tamanho e partes, como as operadoras cobram: 160 por parte sem acentos e 70 com eles (153 e 67 em textos longos). */
export function measureSms(text: string): SmsMeasure {
  let units = 0;
  let unicode = false;
  for (const ch of text) {
    if (GSM_EXTENDED.includes(ch)) units += 2;
    else if (GSM_BASIC.includes(ch)) units += 1;
    else unicode = true;
  }
  if (unicode) units = text.length;
  const [single, multi] = unicode ? [70, 67] : [160, 153];
  const segments = units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multi);
  return { chars: units, segments, unicode, per_segment: segments > 1 ? multi : single };
}
