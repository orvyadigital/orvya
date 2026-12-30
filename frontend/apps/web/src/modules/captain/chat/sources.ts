import type { ChatMessage } from './api';

/** Página consultada na pesquisa em sites oficiais e citada na resposta. */
export interface Source {
  title: string;
  url: string;
  /** "stj.jus.br". */
  host: string;
}

/** O bloco que o servidor põe no fim da resposta (OfficeLlmClient::sourcesText): "**Fontes:**" e um link por linha. */
const BLOCK = /\n*\*\*Fontes:\*\*\n((?:- \[[^\]\n]*\]\([^)\s]+\)(?:\n|$))+)\s*$/;
const LINK = /^- \[([^\]\n]*)\]\((https?:\/\/[^)\s]+)\)$/gim;

/** Os links que `pattern` acha no texto, com o site de cada um; `clean` tira do título o que for marcação. */
function linksIn(text: string, pattern: RegExp, clean = (title: string) => title): Source[] {
  const found: Source[] = [];
  for (const [, title, url] of text.matchAll(pattern)) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      found.push({ title: clean(title).trim() || host, url, host });
    } catch {
      /* endereço malformado: fica de fora */
    }
  }
  return found;
}

/** Separa o texto da resposta das fontes do fim dele: elas aparecem em "Ver fontes", no painel ao lado. */
export function splitSources(text: string): { text: string; sources: Source[] } {
  const block = BLOCK.exec(text);
  if (!block) return { text, sources: [] };
  const sources = linksIn(block[1], LINK);
  return sources.length ? { text: text.slice(0, block.index), sources } : { text, sources };
}

const INLINE = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

/** Links de fora do Orvya no meio do texto: na resposta com pesquisa, o Orvya IA às vezes cita a fonte ali. */
const inlineSources = (text: string): Source[] =>
  linksIn(text, INLINE, (title) => title.replace(/[*_`]/g, '')).filter(
    (source) => source.host !== window.location.hostname,
  );

/** Todas as fontes de uma resposta, sem repetir o endereço. */
export function messageSources(message: ChatMessage): Source[] {
  const found = new Map<string, Source>();
  const researched = message.parts.some((p) => p.type === 'tool' && /^web_(search|fetch)$/.test(p.name));
  for (const part of message.parts) {
    if (part.type !== 'text') continue;
    const { text, sources } = splitSources(part.text);
    for (const source of [...sources, ...(researched ? inlineSources(text) : [])])
      if (!found.has(source.url)) found.set(source.url, source);
  }
  return [...found.values()];
}
