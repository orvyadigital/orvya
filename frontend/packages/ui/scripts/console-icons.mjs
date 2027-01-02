// Uso: node scripts/console-icons.mjs <pasta do pacote de ícones do dono> <pasta filled/ do @material-design-icons/svg 0.14.15>
// Gera apps/web/src/layouts/superAdminIcons.ts: os ícones do Console Admin (01/01/2027, pedido do dono). O que o pacote não
// tem, como a casa do Início, vem do Material preenchido, reduzido à mesma grade de 16. As marcas (WhatsApp, ODSign e Orvya IA)
// e o que não está aqui seguem o catálogo do app.
// Gera também apps/web/src/layouts/appIcons.ts: o mesmo conjunto no app dos escritórios, mais os nomes que só ele usa (`APP`).
// Depois, rodar scripts/icon-scale.mjs, que iguala o tamanho deles à vista.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Nome do app -> arquivo do pacote. `flip` espelha na vertical, `mirror` na horizontal e `turn` troca os eixos; `ring`
// espelha só o primeiro traçado, o círculo de fora, para o que há dentro dele continuar vazado.
const PACK = {
  'address-book': 'interface-icon-93',
  analytics: 'interface-icon-25',
  'angle-down': 'interface-icon-70',
  'angle-left': 'sidebar-sheet-container',
  'angle-right': 'interface-icon-2',
  'angle-up': ['interface-icon-70', 'flip'],
  'arrow-down': ['interface-icon-32', 'turn'],
  'arrow-left': ['interface-icon-32', 'mirror'],
  'arrow-right': 'interface-icon-32',
  'arrow-up': ['interface-icon-32', 'turn', 'flip'],
  bell: 'interface-icon-136',
  bolt: 'interface-icon-117',
  'book-open': 'interface-icon-7',
  building: 'interface-icon-125',
  bullhorn: 'interface-icon-134',
  'bullseye-pointer': 'interface-icon-75',
  calendar: 'interface-icon-68',
  'calendar-alt': 'interface-icon-68',
  'chart-bar': 'interface-icon-25',
  'chart-column': 'interface-icon-25',
  'chart-line': 'interface-icon-89',
  check: 'interface-icon-46',
  clock: 'interface-icon-94',
  'cloud-download': 'interface-icon-61',
  code: 'interface-icon-121',
  cog: 'interface-icon-16',
  'comment-alt': 'interface-icon-80',
  'comment-alt-lines': 'interface-icon-80',
  'comment-lines': 'interface-icon-80',
  comments: 'interface-icon-80',
  computer: 'interface-icon-119',
  'contact-book': 'interface-icon-93',
  'credit-card': 'interface-icon-99',
  edit: 'left-nav-row-2',
  'ellipsis-h': 'interface-icon-52',
  'ellipsis-v': 'interface-icon-63',
  envelope: 'interface-icon-100',
  'exclamation-triangle': 'interface-icon-17',
  expand: 'composer-expand-toggle',
  'external-link': 'tooltip-trigger-7',
  eye: 'interface-icon-137',
  'file-alt': 'interface-icon-53',
  folder: 'interface-icon-34',
  globe: 'interface-icon-108',
  history: 'interface-icon-28',
  inbox: 'interface-icon-5',
  info: ['interface-icon-71', 'ring'],
  'info-circle': ['interface-icon-71', 'ring'],
  kanban: 'interface-icon-84',
  language: 'interface-icon-98',
  'layer-group': 'interface-icon-133',
  lightbulb: 'interface-icon-59',
  list: 'interface-icon-65',
  'list-ul': 'interface-icon-65',
  lock: 'interface-icon-47',
  mobile: 'channel-tooltip',
  'paper-plane': 'interface-icon-73',
  paperclip: 'interface-icon-54',
  'pen-to-square': 'left-nav-row-2',
  phone: 'interface-icon-101',
  pin: 'interface-icon-18',
  plus: 'interface-icon-132',
  'question-circle': 'interface-icon-19',
  'rocket-launch': 'interface-icon-24',
  search: 'interface-icon-12',
  'search-field': 'interface-icon-12',
  'shield-check': 'interface-icon-96',
  sidebar: 'interface-icon-40',
  sitemap: 'interface-icon-29',
  smile: 'pinned-inserter-emoji',
  sms: 'interface-icon-103',
  star: 'interface-icon-60',
  stopwatch: 'interface-icon-114',
  tag: 'interface-icon-123',
  tasks: 'interface-icon-86',
  'th-large': 'interface-icon-131',
  'thumbs-up': 'interface-icon-67',
  times: 'interface-icon-44',
  undo: 'reply-avatar',
  user: 'interface-icon-87',
  'user-plus': 'interface-icon-15',
  'user-tag': 'interface-icon-124',
  users: 'interface-icon-10',
  wrench: 'left-nav-issues',
};

// Nome do app -> arquivo do Material preenchido.
const MATERIAL = {
  'align-center': 'format_align_center',
  'align-justify': 'format_align_justify',
  'align-left': 'format_align_left',
  'align-right': 'format_align_right',
  archive: 'archive',
  ban: 'block',
  bars: 'menu',
  'bell-slash': 'notifications_off',
  bold: 'format_bold',
  box: 'inventory_2',
  briefcase: 'work',
  calculator: 'calculate',
  'calendar-check': 'event_available',
  'calendar-plus': 'edit_calendar',
  camera: 'photo_camera',
  'check-circle': 'check_circle',
  'check-double': 'done_all',
  'check-square': 'check_box',
  'circle-user': 'account_circle',
  'clipboard-list': 'assignment',
  clone: 'content_copy',
  cloud: 'cloud',
  'cloud-upload-alt': 'cloud_upload',
  'code-merge': 'merge',
  compress: 'close_fullscreen',
  copy: 'content_copy',
  'copy-check': 'library_add_check',
  database: 'storage',
  desktop: 'desktop_windows',
  'dollar-sign': 'attach_money',
  download: 'file_download',
  'envelope-circle-check': 'mark_email_read',
  'envelope-open': 'drafts',
  exchange: 'swap_horiz',
  'exclamation-circle': 'error',
  'eye-slash': 'visibility_off',
  'file-check': 'task',
  'file-edit': 'edit_note',
  'file-image': 'image',
  'file-pdf': 'picture_as_pdf',
  'file-signature': 'draw',
  'file-upload': 'upload_file',
  'file-word': 'description',
  filter: 'filter_alt',
  flag: 'flag',
  'folder-open': 'folder_open',
  'funnel-x': 'filter_alt_off',
  gavel: 'gavel',
  'grip-vertical': 'drag_indicator',
  'hand-holding-usd': 'handshake',
  hdd: 'sd_storage',
  highlighter: 'border_color',
  home: 'home',
  'id-card': 'badge',
  image: 'image',
  italic: 'format_italic',
  key: 'key',
  landmark: 'account_balance',
  'layout-dashboard': 'dashboard',
  link: 'link',
  'list-ol': 'format_list_numbered',
  'list-plus': 'playlist_add',
  'map-marker-alt': 'place',
  memory: 'memory',
  microchip: 'developer_board',
  microphone: 'mic',
  minus: 'remove',
  'money-bill': 'payments',
  'monitor-heart-rate': 'monitor_heart',
  moon: 'dark_mode',
  newspaper: 'newspaper',
  palette: 'palette',
  paste: 'content_paste',
  play: 'play_arrow',
  'play-circle': 'play_circle',
  plug: 'power',
  plugs: 'power',
  print: 'print',
  qrcode: 'qr_code_2',
  receipt: 'receipt',
  repeat: 'repeat',
  server: 'dns',
  'share-alt': 'share',
  shield: 'shield',
  'sign-in': 'login',
  'sign-out': 'logout',
  'sliders-h': 'tune',
  sort: 'unfold_more',
  'sort-asc': 'arrow_drop_up',
  'sort-desc': 'arrow_drop_down',
  sparkles: 'auto_awesome',
  sun: 'light_mode',
  'sync-alt': 'sync',
  table: 'table_chart',
  'tachometer-alt': 'speed',
  terminal: 'terminal',
  th: 'apps',
  'thumbs-down': 'thumb_down',
  'times-circle': 'cancel',
  'trash-alt': 'delete',
  'trend-up': 'trending_up',
  underline: 'format_underlined',
  'undo-alt': 'replay',
  upload: 'file_upload',
  'usd-circle': 'monetization_on',
  'user-calendar': 'perm_contact_calendar',
  'user-check': 'how_to_reg',
  'user-clock': 'work_history',
  'user-edit': 'manage_accounts',
  'user-headset': 'support_agent',
  'user-slash': 'person_off',
  'user-times': 'person_remove',
  video: 'videocam',
  wallet: 'account_balance_wallet',
  'webhooks-logo': 'webhook',
};

// Só no app dos escritórios, também do Material: nomes que o console não usa (nele, seguem o catálogo). Os indicadores de
// carregamento (`spinner`, `spinner-third`) ficam de fora, nos dois: são um traço que gira.
const APP = {
  binoculars: 'travel_explore',
  'brackets-curly': 'data_object',
  cast: 'cast',
  'chart-area': 'area_chart',
  'chart-no-axes-gantt': 'view_timeline',
  circle: 'circle',
  'circle-user-round': 'account_circle',
  'comment-dot': 'mark_unread_chat_alt',
  'comment-plus': 'add_comment',
  exclamation: 'priority_high',
  'file-csv': 'table_view',
  'file-excel': 'table_view',
  'file-slash': 'content_paste_off',
  'file-zipper': 'folder_zip',
  house: 'home',
  'life-ring': 'support',
  'message-dots': 'sms',
  'minus-square': 'indeterminate_check_box',
  'monitor-cloud': 'screen_search_desktop',
  'network-wired': 'lan',
  outdent: 'format_indent_decrease',
  pause: 'pause',
  'plug-slash': 'power_off',
  'power-off': 'power_settings_new',
  'preview-panel': 'view_sidebar',
  quote: 'format_quote',
  'remove-format': 'format_clear',
  robot: 'smart_toy',
  rss: 'rss_feed',
  'search-minus': 'zoom_out',
  signature: 'gesture',
  'sort-alt': 'import_export',
  square: 'stop',
  'star-half-alt': 'star_half',
  stars: 'stars',
  'stop-circle': 'stop_circle',
  strikethrough: 'strikethrough_s',
  'times-octagon': 'dangerous',
  'user-sound': 'record_voice_over',
  'web-traffic': 'ads_click',
  wifi: 'wifi',
  'wifi-1': 'wifi_1_bar',
  'wifi-2': 'wifi_2_bar',
  'wifi-slash': 'wifi_off',
  'window-minimize': 'minimize',
};

// Só no app, no lugar do desenho do pacote, já na grade de 16: o "+" de braços com 2,6, mais grossos que os 1,7 do pacote
// (01/01/2027, pedido do dono). O do chat do WhatsApp, na grade de 24, fica em modules/whatsapp/icons.ts. E a Assinatura digital: a
// marca do ODSign cheia, como os demais ícones (02/01/2027, pedido do dono), com as proporções de modules/odsign/OdsignSymbol.tsx.
// E o WhatsApp: a marca vazada num círculo cheio (02/01/2027, pedido do dono), igual à da caixa de entrada.
const DRAWN = {
  odsign:
    'M1.333 1.333H8a6.667 6.667 0 1 1 -6.667 6.667zM4.667 8a3.333 3.333 0 1 0 6.666 0a3.333 3.333 0 1 0 -6.666 0z',
  plus: 'M6.7 2h2.6v4.7H14v2.6H9.3V14H6.7V9.3H2V6.7h4.7z',
  whatsapp:
    'M8 1.333a6.667 6.667 0 1 1 0 13.333 6.667 6.667 0 0 1 0-13.333zM6.033 11.507A4.2 4.2 0 1 0 4.493 9.967L3.8 12.2zM5.187 9.567A3.4 3.4 0 1 1 6.433 10.813L4.833 11.167zM10.06 8.713c-.107-.047-.62-.307-.72-.34c-.093-.033-.167-.053-.233 .053c-.073 .107-.273 .34-.333 .413c-.06 .067-.127 .08-.227 .027c-.107-.053-.447-.167-.847-.52c-.313-.28-.52-.627-.587-.727c-.06-.107-.007-.167 .047-.22c.047-.047 .107-.12 .16-.18c.053-.06 .067-.107 .107-.18c.033-.067 .013-.127-.013-.18c-.027-.053-.233-.573-.32-.78c-.087-.207-.173-.18-.24-.18c-.06-.007-.127-.007-.2-.007c-.067 0-.18 .027-.28 .133c-.093 .107-.367 .36-.367 .873c0 .52 .38 1.02 .427 1.087c.053 .073 .74 1.133 1.793 1.587c.253 .107 .447 .173 .6 .22c.253 .08 .48 .073 .66 .047c.207-.033 .627-.253 .713-.5c.087-.247 .087-.46 .06-.5c-.027-.047-.1-.073-.2-.127z',
};

const [pack, material] = process.argv.slice(2);
if (!pack || !material)
  throw new Error('Informe a pasta do pacote e a pasta filled/ do @material-design-icons/svg.');

const GRID = 16;
const round = (value) => String(Number(value.toFixed(3)));
const SIZE = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 };
/** Cada comando do traçado com os números dele; no arco, as duas chaves podem vir coladas ao número seguinte. */
function parse(d) {
  return [...d.matchAll(/([a-z])([^a-z]*)/gi)].flatMap(([, letter, text]) => {
    const size = SIZE[letter.toLowerCase()];
    if (!size) return [[letter, []]];
    const values = [];
    let rest = text;
    while ((rest = rest.replace(/^[\s,]+/, ''))) {
      const flag = size === 7 && [3, 4].includes(values.length % 7);
      const [token] = (flag ? /^[01]/ : /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i).exec(rest);
      values.push(Number(token));
      rest = rest.slice(token.length);
    }
    // Depois do primeiro par, o `m` vale como `l`.
    const next = { m: 'l', M: 'L' }[letter] ?? letter;
    return Array.from({ length: values.length / size }, (_, n) => [
      n ? next : letter,
      values.slice(n * size, (n + 1) * size),
    ]);
  });
}
/** Aplica `point(x, y)` a um traçado; `turned` inverte o lado dos arcos e `swap` troca os eixos. */
function transform(d, { scale = 1, flip = false, mirror = false, swap = false }) {
  const turned = (flip !== mirror) !== swap;
  return parse(d)
    .map(([letter, values]) => {
      const kind = letter.toLowerCase();
      const relative = letter === kind;
      const x = (value) => round(mirror ? (relative ? 0 : GRID) - value * scale : value * scale);
      const y = (value) => round(flip ? (relative ? 0 : GRID) - value * scale : value * scale);
      if (kind === 'z') return letter;
      if (kind === 'h') return swap ? `${relative ? 'v' : 'V'}${y(values[0])}` : letter + x(values[0]);
      if (kind === 'v') return swap ? `${relative ? 'h' : 'H'}${x(values[0])}` : letter + y(values[0]);
      const pair = (a, b) => (swap ? `${x(b)} ${y(a)}` : `${x(a)} ${y(b)}`);
      if (kind === 'a') {
        const [rx, ry, angle, large, sweep, a, b] = values;
        if (rx !== ry && swap) throw new Error('Arco oval não troca de eixo.');
        return `${letter}${round(rx * scale)} ${round(ry * scale)} ${angle} ${large} ${turned ? 1 - sweep : sweep} ${pair(a, b)}`;
      }
      const pairs = [];
      for (let n = 0; n < values.length; n += 2) pairs.push(pair(values[n], values[n + 1]));
      return letter + pairs.join(' ');
    })
    .join('');
}

/** Os traçados do arquivo num só; os círculos viram arco e o quadro transparente da grade sai. */
function load(folder, file) {
  const number = (tag, name) => Number(new RegExp(` ${name}="([^"]+)"`).exec(tag)?.[1] ?? 0);
  const svg = readFileSync(join(folder, `${file}.svg`), 'utf8');
  return [...svg.matchAll(/<(\w+)([^>]*?)\/?>/g)]
    .filter(([, tag, attributes]) => tag !== 'svg' && tag !== 'g' && !attributes.includes('fill="none"'))
    .map(([, tag, attributes]) => {
      if (tag === 'path') return / d="([^"]+)"/.exec(attributes)[1].trim();
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((name) => number(attributes, name));
      const [cx, cy, r] = ['cx', 'cy', 'r'].map((name) => number(attributes, name));
      if (tag === 'circle') return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
      if (tag === 'rect' && !attributes.includes('transform')) return `M${x} ${y}h${w}v${h}h${-w}z`;
      throw new Error(`${file}: <${tag}> sem conversão.`);
    })
    .join('');
}

const fromMaterial = ([name, file]) => [name, transform(load(material, file), { scale: GRID / 24 })];
const byName = ([a], [b]) => (a < b ? -1 : 1);
const line = ([name, d]) => `    ${/^\w+$/.test(name) ? name : `'${name}'`}: '${d}',`;
/** Grava pelo arquivo temporário, para o servidor de desenvolvimento nunca ler pela metade. */
function write(file, lines) {
  const target = new URL(`../../../apps/web/src/layouts/${file}`, import.meta.url);
  const temporary = new URL(`${target.href}.tmp`);
  writeFileSync(temporary, lines.join('\n'));
  renameSync(temporary, target);
}

const entries = [
  ...Object.entries(PACK).map(([name, entry]) => {
    const [file, ...steps] = [entry].flat();
    // Os do pacote em `viewBox` de 24 também são desenhados na grade de 16, no canto.
    const d = load(pack, file);
    const [swap, flip, mirror] = ['turn', 'flip', 'mirror'].map((step) => steps.includes(step));
    if (steps.includes('ring')) {
      const end = d.search(/z/i) + 1;
      return [name, transform(d.slice(0, end), { mirror: true }) + d.slice(end)];
    }
    return [name, steps.length ? transform(d, { swap, flip, mirror }) : d];
  }),
  ...Object.entries(MATERIAL).map(fromMaterial),
].sort(byName);
const extras = [...Object.entries(APP).map(fromMaterial), ...Object.entries(DRAWN)].sort(byName);

write('superAdminIcons.ts', [
  '// Gerado por packages/ui/scripts/console-icons.mjs: o pacote de ícones enviado pelo dono em 01/01/2027 e, no que ele não tem,',
  '/*! Material Icons (Google) - https://fonts.google.com/icons - License: Apache 2.0 */',
  "import type { IconSet } from '@orvya/ui';",
  '',
  '/** Ícones do Console Admin, preenchidos, na grade de 16. Valem também nas listas suspensas dele. */',
  'export const CONSOLE_ICONS: IconSet = {',
  `  viewBox: '0 0 ${GRID} ${GRID}',`,
  '  everywhere: true,',
  '  paths: {',
  ...entries.map(line),
  '  },',
  '};',
  '',
]);
write('appIcons.ts', [
  '// Gerado por packages/ui/scripts/console-icons.mjs: os ícones do console e os nomes que só o app usa, do',
  '/*! Material Icons (Google) - https://fonts.google.com/icons - License: Apache 2.0 */',
  "import type { IconSet } from '@orvya/ui';",
  "import { APP_ICON_SCALE } from './iconScale';",
  "import { CONSOLE_ICONS } from './superAdminIcons';",
  '',
  '/** Ícones do app dos escritórios (01/01/2027, pedido do dono): o pacote do console, também nas listas suspensas. */',
  'export const APP_ICONS: IconSet = {',
  '  ...CONSOLE_ICONS,',
  '  scale: APP_ICON_SCALE,',
  '  paths: {',
  '    ...CONSOLE_ICONS.paths,',
  ...extras.map(line),
  '  },',
  '};',
  '',
]);
console.log(
  `${entries.length} ícones do console, ${Object.keys(PACK).length} do pacote, e ${extras.length} só do app`,
);
