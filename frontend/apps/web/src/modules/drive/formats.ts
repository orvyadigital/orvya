/** Formatos do campo de arquivos traduzidos para o Google Drive, onde os documentos do próprio Google não têm extensão. */
const GOOGLE = 'application/vnd.google-apps.';
const OFFICE = 'application/vnd.openxmlformats-officedocument.';

const MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': `${OFFICE}wordprocessingml.document`,
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': `${OFFICE}spreadsheetml.sheet`,
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': `${OFFICE}presentationml.presentation`,
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.rtf': 'application/rtf',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};
const IMAGES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Documento do Google e o formato do Office em que ele sai. */
const NATIVE: Record<string, string> = {
  [`${GOOGLE}document`]: '.docx',
  [`${GOOGLE}spreadsheet`]: '.xlsx',
  [`${GOOGLE}presentation`]: '.pptx',
};

const rulesOf = (accept?: string) =>
  accept
    ?.toLowerCase()
    .split(',')
    .map((rule) => rule.trim())
    .filter(Boolean) ?? [];
const accepts = (rules: string[], ext: string) =>
  !rules.length || rules.includes(ext) || rules.includes(MIME[ext]);

/** Tipos que a janela do Google mostra; vazio quando o campo aceita tudo ou um formato que o Google não descreve. */
export function pickerMimeTypes(accept?: string): string[] {
  const rules = rulesOf(accept);
  if (!rules.length) return [];
  const types = new Set<string>();
  for (const rule of rules) {
    if (rule === 'image/*') IMAGES.forEach((type) => types.add(type));
    else if (MIME[rule]) types.add(MIME[rule]);
    else if (/^[a-z]+\/[a-z0-9.+-]+$/.test(rule)) types.add(rule);
    else return [];
  }
  const pdf = accepts(rules, '.pdf');
  for (const [type, ext] of Object.entries(NATIVE)) if (pdf || accepts(rules, ext)) types.add(type);
  return [...types];
}

/** Um documento do Google chega em PDF quando a tela pede, ou quando ela não aceita o formato do Office dele. */
export function formatOf(mimeType: string, accept?: string, asPdf = false): 'office' | 'pdf' {
  const ext = NATIVE[mimeType];
  return asPdf || (!!ext && !accepts(rulesOf(accept), ext)) ? 'pdf' : 'office';
}

/** Endereço de arquivo ou pasta do Google Drive (inclui Documentos, Planilhas e Apresentações). */
export function isDriveUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    return ['drive.google.com', 'docs.google.com'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}
