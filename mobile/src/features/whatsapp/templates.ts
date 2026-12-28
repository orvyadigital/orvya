import type { MetaTemplate } from './types';

const VARIABLE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export const templateVariables = (body: string) => [
  ...new Set([...body.matchAll(VARIABLE)].map(([, name]) => name)),
];

export const fillTemplate = (body: string, values: Record<string, string>) =>
  body.replace(VARIABLE, (token, name: string) => values[name]?.trim() || token);

/** Nome do campo como a pessoa o lê: "Campo 1" ou "data da audiencia". */
export const fieldLabel = (name: string) => (/^\d+$/.test(name) ? `Campo ${name}` : name.replace(/_/g, ' '));

/** O nome do cliente é o campo mais comum: já vem preenchido quando o modelo o pede pelo nome. */
export const firstValues = ({ variables }: Pick<MetaTemplate, 'variables'>, contactName: string) =>
  Object.fromEntries(
    variables.map((name) => [name, /^(nome|cliente|nome_cliente)$/i.test(name) ? contactName : '']),
  );
