import { date } from './format';
import type { PublicationSuggestion } from './schemas/publications';

// Leitura das publicações, comum ao app web e ao app móvel.

/**
 * Dia da publicação ('AAAA-MM-DD'), no horário de Brasília, seja qual for o fuso da pessoa. A que está gravada à meia-noite
 * UTC é data pura, de importação antiga, e vale como está (PublicationRules::baseDate).
 */
export function publicationDay(publishedAt: string): string {
  const at = new Date(publishedAt);
  const pure = at.toISOString().slice(11, 19) === '00:00:00';
  return (pure ? at : new Date(at.getTime() - 3 * 3_600_000)).toISOString().slice(0, 10);
}

/**
 * O que a leitura destaca no texto da publicação: as expressões que as regras do servidor leem para sugerir atividades
 * (PublicationRules::suggestFromText). "Prazo de 15 (quinze) dias úteis", com as variações da redação, e datas dd/mm/aaaa,
 * com o horário quando vem logo depois (e não a duração nem a antecedência). Também a data por extenso.
 */
export const DEADLINE_IN_TEXT =
  /prazo(?:[\s,]+(?:e\s+)?(?:legal|comum|sucessivo|improrrogável|improrrogavel|máximo|maximo|peremptório|peremptorio|preclusivo|fatal|impreterível|impreterivel|simples|razoável|razoavel|suplementar|adicional|derradeiro|último|ultimo|final|processual|novo))*[\s,]+de\s+(?:até\s+|ate\s+)?(?:\d{1,3}|[a-zà-ü]+(?:\s+e\s+[a-zà-ü]+){0,2})\s*(?:\(\s*(?:\d{1,3}|[a-zà-ü\s]+)\s*\)\s*)?dias?(?![a-zà-ü])(?:[\s,–—-]*\(?(?:contad[oa]s?\s+)?(?:em\s+dias\s+)?(?:úteis|uteis|corridos|contínuos|continuos|consecutivos|ininterruptos)\)?)?/giu;
export const DATE_IN_TEXT =
  /\b\d{2}\/\d{2}\/\d{4}(?:(?:(?!anteced|prazo|dura[çc]|toler)[^\d.;]){1,40}?(?:[01]?\d|2[0-3])\s*(?::\s*[0-5]\d(?!\d)|h(?:oras?|rs|s)?(?:[\s:]*(?:e\s+)?[0-5]\d(?:\s*m(?:in(?:utos)?)?)?)?(?![a-z0-9]))(?!(?:\s*(?:e\s+)?(?:\d{1,2}|meia))?(?:\s*m(?:in(?:utos)?)?)?\s+(?:de\s+(?:anteced|dura[çc])|antes|mais\s+cedo|reservad)))?/giu;
export const LONG_DATE_IN_TEXT =
  /\b\d{1,2}\s+de\s+(?:janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+\d{4}/giu;

const suggestedDay = (x: PublicationSuggestion) => x.dueDate ?? x.startAt?.slice(0, 10) ?? '';

/** Atos dos prazos sugeridos pelas regras (PublicationRules::DEADLINE_TOPICS). */
const ACTS = [
  /contesta/,
  /replica/,
  /contrarraz/,
  /embargos/,
  /apela/,
  /recurso|agravo/,
  /provas/,
  /pagamento|pagar|deposit/,
  /emenda/,
  /documento/,
  /manifest/,
];
const GENERIC_ACT = ACTS.length - 1;

/** Ato do título: o primeiro que ele cita ("Réplica à contestação" é réplica). */
function actOf({ title }: PublicationSuggestion) {
  const text = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const [first] = ACTS.map((act, i) => ({ i, at: text.search(act) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at);
  return first?.i;
}

/** Tamanho do prazo, na explicação da sugestão. */
export const suggestionDays = ({ reason }: PublicationSuggestion) =>
  /prazo de (\d+) dias?/i.exec(reason ?? '')?.[1];

/** Indício de que são o mesmo prazo: igual número de dias, sem atos conhecidos diferentes; sem os dias, o mesmo ato. */
function sameDeadline(a: PublicationSuggestion, b: PublicationSuggestion) {
  const [actA, actB] = [actOf(a), actOf(b)];
  const [daysA, daysB] = [suggestionDays(a), suggestionDays(b)];
  if (!daysA || !daysB) return actA !== undefined && actA === actB;
  // "Manifestação" é o título de quando não se reconhece o ato.
  const unknown = (act?: number) => act === undefined || act === GENERIC_ACT;
  return daysA === daysB && (actA === actB || unknown(actA) || unknown(actB));
}

/**
 * Sugestões do Orvya IA e das regras numa lista só. As das regras que repetem o mesmo tipo e data ficam de fora. Prazo
 * dos dois lados com datas diferentes: havendo indício de ser o mesmo, contado de dois jeitos, só o de data mais próxima
 * vem marcado; sem indício, os dois vêm, porque desmarcar um prazo de verdade é pior que repetir. O aviso sai nos dois casos.
 */
export function mergeSuggestions(assistant: PublicationSuggestion[], rules: PublicationSuggestion[]) {
  const same = (a: PublicationSuggestion, b: PublicationSuggestion) =>
    a.type === b.type && suggestedDay(a) === suggestedDay(b);
  const extra = rules.filter((x) => !assistant.some((y) => same(x, y)));
  const dated = (x: PublicationSuggestion) => x.type === 'DEADLINE' && !!x.dueDate;
  const ours = extra.filter(dated);
  const unchecked = new Set<PublicationSuggestion>();
  const notes = new Map<PublicationSuggestion, string>();
  for (const x of assistant.filter((c) => dated(c) && !rules.some((y) => same(c, y)))) {
    const distance = (y: PublicationSuggestion) => Math.abs(Date.parse(y.dueDate!) - Date.parse(x.dueDate!));
    const byDate = ours.filter((y) => !notes.has(y)).sort((a, b) => distance(a) - distance(b));
    const pair = byDate.find((y) => sameDeadline(x, y));
    const y = pair ?? byDate[0];
    if (!y) continue;
    if (pair) unchecked.add(x.dueDate! <= y.dueDate! ? y : x);
    const note = pair
      ? `A IA e as regras chegaram a datas diferentes para este prazo: ${date(x.dueDate)} e ${date(y.dueDate)}. Confira no texto e marque só a certa.`
      : `A IA indicou ${date(x.dueDate)} e as regras, ${date(y.dueDate)}: podem ser prazos distintos. Confira no texto e, se for o mesmo, desmarque a data errada.`;
    notes.set(x, note);
    notes.set(y, note);
  }
  return [...assistant, ...extra].map((suggestion) => ({
    suggestion,
    checked: !unchecked.has(suggestion),
    note: notes.get(suggestion),
  }));
}
