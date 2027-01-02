// Uso: node scripts/console-icons.mjs <pasta do pacote de ícones do dono> <pastas filled/ e outlined/ do @material-design-icons/svg 0.14.15>
// Gera apps/web/src/layouts/superAdminIcons.ts: os ícones do Console Admin (01/01/2027, pedido do dono). O que o pacote não
// tem, como a casa do Início, vem do Material preenchido, reduzido à mesma grade de 16. As marcas (WhatsApp, ODSign e Orvya IA)
// e o que não está aqui seguem o catálogo do app.
// Gera também apps/web/src/layouts/appIcons.ts: o conjunto do app dos escritórios, regular (`OUTLINED`), com os nomes que só ele
// usa (`APP`).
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

// O app usa os ícones regulares, de contorno (02/01/2027, pedido do dono). Os do Material, aqui e em `MATERIAL`, vêm da pasta
// outlined/, com o mesmo nome. Aqui ficam os que no pacote são cheios e os que no Material têm o contorno com outro nome. O que no
// pacote já parece regular (o "+", as setas, o X, a lupa, o globo, a bandeja da Caixa de entrada) fica fora e não muda.
const OUTLINED = {
  'address-book': 'account_box',
  analytics: 'leaderboard',
  bell: 'notifications',
  briefcase: 'work_outline',
  bullhorn: 'campaign',
  calendar: 'calendar_today',
  'calendar-alt': 'calendar_today',
  'chart-bar': 'leaderboard',
  'chart-column': 'leaderboard',
  clock: 'schedule',
  'cloud-download': 'cloud_download',
  cog: 'settings',
  'comment-alt': 'chat',
  'comment-alt-lines': 'chat',
  'comment-lines': 'chat',
  comments: 'chat',
  computer: 'devices',
  'contact-book': 'account_box',
  'credit-card': 'credit_card',
  edit: 'edit',
  envelope: 'mail',
  'exclamation-circle': 'error_outline',
  'exclamation-triangle': 'warning_amber',
  eye: 'visibility',
  'file-alt': 'description',
  folder: 'folder',
  info: 'info',
  'info-circle': 'info',
  kanban: 'view_week',
  key: 'vpn_key',
  'layer-group': 'layers',
  lightbulb: 'lightbulb',
  lock: 'lock',
  microphone: 'mic_none',
  mobile: 'smartphone',
  'pen-to-square': 'edit',
  phone: 'phone',
  pin: 'push_pin',
  'question-circle': 'help_outline',
  'rocket-launch': 'rocket_launch',
  'shield-check': 'verified_user',
  sitemap: 'account_tree',
  smile: 'mood',
  sms: 'sms',
  star: 'star_outline',
  stopwatch: 'timer',
  tag: 'sell',
  tasks: 'library_add_check',
  'th-large': 'grid_view',
  'thumbs-up': 'thumb_up',
  user: 'person',
  'user-plus': 'person_add',
  'user-tag': 'contact_page',
  wrench: 'build',
};

// Só no app, desenho do Orvya na grade de 24, no lugar dos que não têm versão de contorno: as marcas do ODSign (proporções de
// modules/odsign/OdsignSymbol.tsx) e do WhatsApp, e o "+" de braços grossos (01/01/2027, pedido do dono), que no chat do
// WhatsApp fica em modules/whatsapp/icons.ts.
const DRAWN = {
  bolt: 'M13.6 2L4 13.6L10.6 13.6L9.9 22L20 9.9L13 9.9zM11.112 11.65L16.26 11.65L12.104 16.629L12.502 11.85L7.72 11.85L11.438 7.357z',
  building:
    'M3 3h11v5h7v13H3zM5 5v14h2.6v-3.4h1.8V19H12V5zM14 10v9h5v-9zM6.8 7.2h1.5v1.7H6.8zM9 7.2h1.5v1.7H9zM6.8 11h1.5v1.7H6.8zM9 11h1.5v1.7H9zM15.7 12h1.6v1.6h-1.6zM15.7 15.4h1.6V17h-1.6z',
  database:
    'M12 2.2c5 0 8.3 1.5 8.3 3.8v12c0 2.3-3.3 3.8-8.3 3.8S3.7 20.3 3.7 18V6c0-2.3 3.3-3.8 8.3-3.8zM12 4.1C8 4.1 5.6 5.2 5.6 6S8 7.9 12 7.9S18.4 6.8 18.4 6S16 4.1 12 4.1zM5.6 8.5V12c0 .8 2.4 1.9 6.4 1.9s6.4-1.1 6.4-1.9V8.5C16.9 9.4 14.7 9.8 12 9.8S7.1 9.4 5.6 8.5zM5.6 14.5V18c0 .8 2.4 1.9 6.4 1.9s6.4-1.1 6.4-1.9v-3.5c-1.5.9-3.7 1.3-6.4 1.3S7.1 15.4 5.6 14.5z',
  gavel:
    'M9.885 0.751L16.249 7.115L14.905 8.459L8.541 2.095zM1.895 8.741L8.259 15.105L6.915 16.449L0.551 10.085zM9.461 2.872L14.128 7.539L7.339 14.328L2.672 9.661zM3.945 10.933L6.067 13.055L12.855 6.267L10.733 4.145zM11.441 10.085L21.623 20.267L20.067 21.823L9.885 11.641zM2 20h10v2H2z',
  odsign:
    'M2 2h10a10 10 0 1 1-10 10zM4 4v8a8 8 0 1 0 8-8zM12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
  plus: 'M10.05 3h3.9v7.05H21v3.9h-7.05V21h-3.9v-7.05H3v-3.9h7.05z',
  'preview-panel':
    'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 6v12h10V6zM16 6v12h4V6z',
  sidebar:
    'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 6v12h10V6zM4 6v12h4V6z',
  users:
    'M8.5 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM8.5 5.9a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2zM8.5 13C5.83 13 .5 14.34 .5 17v3h16v-3c0-2.66-5.33-4-8-4zM14.6 18.1H2.4V17c0-.64 3.13-2.1 6.1-2.1s6.1 1.46 6.1 2.1zM14.3 4.13A4 4 0 1 1 14.3 11.87V9.83A2.1 2.1 0 1 0 14.3 6.17zM16.9 13.25C19.9 13.8 23.5 15.05 23.5 17v3H18.5V18.1H21.6V17C21.6 16.55 20.1 15.75 18.1 15.25C17.85 14.5 17.45 13.85 16.9 13.25z',
  whatsapp:
    'M7.111 20.585A10.08 10.08 0 1 0 3.415 16.889L1.752 22.248zM5.081 15.929A8.16 8.16 0 1 1 8.071 18.919L4.231 19.769zM16.776 13.879c-0.257 -0.113 -1.488 -0.737 -1.728 -0.816c-0.223 -0.079 -0.401 -0.127 -0.559 0.127c-0.175 0.257 -0.655 0.816 -0.799 0.991c-0.144 0.161 -0.305 0.192 -0.545 0.065c-0.257 -0.127 -1.073 -0.401 -2.033 -1.248c-0.751 -0.672 -1.248 -1.505 -1.409 -1.745c-0.144 -0.257 -0.017 -0.401 0.113 -0.528c0.113 -0.113 0.257 -0.288 0.384 -0.432c0.127 -0.144 0.161 -0.257 0.257 -0.432c0.079 -0.161 0.031 -0.305 -0.031 -0.432c-0.065 -0.127 -0.559 -1.375 -0.768 -1.872c-0.209 -0.497 -0.415 -0.432 -0.576 -0.432c-0.144 -0.017 -0.305 -0.017 -0.48 -0.017c-0.161 0 -0.432 0.065 -0.672 0.319c-0.223 0.257 -0.881 0.864 -0.881 2.095c0 1.248 0.912 2.448 1.025 2.609c0.127 0.175 1.776 2.719 4.303 3.809c0.607 0.257 1.073 0.415 1.44 0.528c0.607 0.192 1.152 0.175 1.584 0.113c0.497 -0.079 1.505 -0.607 1.711 -1.2c0.209 -0.593 0.209 -1.104 0.144 -1.2c-0.065 -0.113 -0.24 -0.175 -0.48 -0.305z',
};

const [pack, material, outlined] = process.argv.slice(2);
if (!pack || !material || !outlined)
  throw new Error('Informe a pasta do pacote e as pastas filled/ e outlined/ do @material-design-icons/svg.');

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
const inConsole = new Map(entries);
const extras = Object.entries({
  ...Object.fromEntries(
    Object.entries({ ...MATERIAL, ...APP, ...OUTLINED }).map(([name, file]) => [
      name,
      transform(load(outlined, file), { scale: GRID / 24 }),
    ]),
  ),
  ...Object.fromEntries(Object.entries(DRAWN).map(([name, d]) => [name, transform(d, { scale: GRID / 24 })])),
})
  // O que o contorno não muda vem do console.
  .filter(([name, d]) => inConsole.get(name) !== d)
  .sort(byName);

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
  '// Gerado por packages/ui/scripts/console-icons.mjs: os ícones regulares do app, do',
  '/*! Material Icons (Google) - https://fonts.google.com/icons - License: Apache 2.0 */',
  "import type { IconSet } from '@orvya/ui';",
  "import { APP_ICON_SCALE } from './iconScale';",
  "import { CONSOLE_ICONS } from './superAdminIcons';",
  '',
  '/** Ícones do app dos escritórios, regulares (02/01/2027, pedido do dono), também nas listas suspensas. */',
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
  `${entries.length} ícones do console, ${Object.keys(PACK).length} do pacote, e ${extras.length} do app`,
);
