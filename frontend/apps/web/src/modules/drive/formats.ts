export type DriveKey = 'google-drive' | 'onedrive' | 'dropbox' | 'box';

/** Arquivo ou pasta escolhido num serviço de arquivos. */
export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  url: string;
  size?: number;
}

/** Como o arquivo chega à tela (como é ou em PDF); `null`: não serve a ela. */
export type Format = (
  item: Pick<DriveItem, 'name' | 'mimeType' | 'size'>,
  accept?: string,
  asPdf?: boolean,
) => 'office' | 'pdf' | null;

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

/** Tipos do Google Drive que o campo aceita; vazio quando o campo aceita tudo ou um formato que o Google não descreve. */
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

export const googleFormat: Format = ({ mimeType }, accept, asPdf = false) => {
  const types = pickerMimeTypes(accept);
  return types.length && !types.includes(mimeType) ? null : formatOf(mimeType, accept, asPdf);
};

const TEXTS_AND_SLIDES = ['.doc', '.docx', '.odt', '.rtf', '.ppt', '.pptx', '.odp'];
const OFFICE_FILES = [...TEXTS_AND_SLIDES, '.xls', '.xlsx', '.ods'];
/** Acima disto, a Microsoft não converte em PDF. */
export const ONEDRIVE_CONVERT_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Formatos dos serviços em que todo arquivo tem extensão: chega como é, ou em PDF, quando a tela pede ou não aceita o formato do
 * Office. Grande demais para a conversão pedida, vai como é, se a tela aceitar.
 */
const fileFormat =
  (convertible: string[], maxBytes = Infinity): Format =>
  ({ name, mimeType, size = 0 }, accept, asPdf = false) => {
    const rules = rulesOf(accept);
    const ext = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? '';
    const asIs =
      !rules.length ||
      rules.some(
        (rule) =>
          rule === ext ||
          rule === mimeType ||
          (rule.endsWith('/*') && mimeType.startsWith(rule.slice(0, -1))),
      );
    const converts = convertible.includes(ext) && accepts(rules, '.pdf');
    if (converts && (!asIs || (asPdf && size <= maxBytes))) return 'pdf';
    return asIs ? 'office' : null;
  };
export const oneDriveFormat = fileFormat(OFFICE_FILES, ONEDRIVE_CONVERT_MAX_BYTES);
/** O Dropbox não converte planilhas em PDF. */
export const dropboxFormat = fileFormat(TEXTS_AND_SLIDES);
export const boxFormat = fileFormat(OFFICE_FILES);

/** De qual serviço é o endereço de um arquivo ou pasta (no Google, inclui Documentos, Planilhas e Apresentações). */
export function driveOfUrl(url?: string | null): DriveKey | null {
  if (!url) return null;
  try {
    const { hostname } = new URL(url);
    if (['drive.google.com', 'docs.google.com'].includes(hostname)) return 'google-drive';
    if (['www.dropbox.com', 'dropbox.com'].includes(hostname)) return 'dropbox';
    // As empresas têm endereço próprio no Box (`escritorio.app.box.com`).
    if (hostname === 'box.com' || hostname.endsWith('.box.com')) return 'box';
    // `-my.sharepoint.com`: o OneDrive de uma conta de empresa.
    return ['onedrive.live.com', '1drv.ms'].includes(hostname) || hostname.endsWith('-my.sharepoint.com')
      ? 'onedrive'
      : null;
  } catch {
    return null;
  }
}
