/*
 * Notificações das conversas do WhatsApp no navegador (backend: WhatsApp/BrowserPush). Só recebe e abre notificações:
 * não guarda nem intercepta as páginas do app.
 */
const HOME = '/app/crm/conversas';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
const pathOf = (client) => new URL(client.url).pathname;
const isApp = (client) => /^\/app(\/|$)/.test(pathOf(client));
const linkOf = (data) => (typeof data?.link === 'string' && data.link.startsWith(HOME) ? data.link : HOME);

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    /* conteúdo que não é do Orvya */
  }
  event.waitUntil(show(data));
});

async function show(data) {
  const link = linkOf(data);
  const open = await windows();
  // A pessoa já está lendo esta conversa.
  if (!data.test && open.some((w) => w.focused && pathOf(w) === link)) return;
  const title = data.title || 'Orvya';
  const id = link.match(/^\/app\/crm\/conversas\/([\w-]+)$/)?.[1];
  const face = id && !data.test ? await avatar(id, title, open.some(isApp)).catch(() => null) : null;
  await self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.tag || 'whatsapp',
    renotify: true,
    silent: data.silent === true,
    icon: face ?? '/apple-touch-icon.png',
    badge: '/favicon.png',
    dir: 'auto',
    lang: 'pt-BR',
    data: { link },
  });
}

// ---------------------------------------------------------------- foto do contato

/** O lado da imagem e a espera pela foto são os do WhatsApp Web. */
const SIDE = 192;
const PHOTO_MS = 1500;
/** As cores das iniciais na lista de conversas (ContactAvatar.tsx), na mesma ordem. Mudou lá? Mude aqui. */
const COLORS = [
  ['#DAEAFD', '#206ACA'],
  ['#CCE5D6', '#046A41'],
  ['#FFDAB7', '#874100'],
  ['#F6D3CE', '#A82E28'],
  ['#CCCCCC', '#4D4D4D'],
];
/** Pessoa, do Material (Apache 2.0): o contato que só tem o telefone. */
const PERSON =
  'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z';

/** Redonda: a foto ou, sem ela, as iniciais. */
async function avatar(id, name, appOpen) {
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const draw = canvas.getContext('2d');
  draw.beginPath();
  draw.arc(SIDE / 2, SIDE / 2, SIDE / 2, 0, Math.PI * 2);
  draw.clip();
  // Cada pedido renova a sessão: com o Orvya fechado, buscar a foto manteria conectado quem já saiu do computador.
  const photo = appOpen ? await photoOf(id).catch(() => null) : null;
  if (photo) {
    const scale = Math.max(SIDE / photo.width, SIDE / photo.height);
    const width = photo.width * scale;
    const height = photo.height * scale;
    draw.drawImage(photo, (SIDE - width) / 2, (SIDE - height) / 2, width, height);
    photo.close();
  } else {
    drawInitials(draw, id, name);
  }
  return dataUrl(await canvas.convertToBlob({ type: 'image/png' }));
}

async function photoOf(id) {
  const response = await fetch(`/api/v1/whatsapp/conversations/${id}/photo`, {
    credentials: 'same-origin',
    signal: AbortSignal.timeout(PHOTO_MS),
  });
  return response.ok ? createImageBitmap(await response.blob()) : null;
}

function drawInitials(draw, id, name) {
  const [back, ink] = COLORS[[...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0) % 5];
  draw.fillStyle = back;
  draw.fillRect(0, 0, SIDE, SIDE);
  draw.fillStyle = ink;
  const letters = name
    .normalize('NFC')
    .split(/\s+/)
    .flatMap((word) => word.match(/\p{L}/u) ?? []);
  if (letters.length) {
    const text = letters[0] + (letters.length > 1 ? letters[letters.length - 1] : '');
    draw.font = "500 72px Inter, 'Segoe UI', system-ui, sans-serif";
    draw.textAlign = 'center';
    draw.textBaseline = 'middle';
    draw.fillText(text.toLocaleUpperCase('pt-BR'), SIDE / 2, SIDE / 2 + 5);
  } else {
    draw.translate(SIDE / 2 - 54, SIDE / 2 - 54);
    draw.scale(4.5, 4.5);
    draw.fill(new Path2D(PERSON));
  }
}

async function dataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/png;base64,${btoa(text)}`;
}

// ---------------------------------------------------------------- clique

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open(linkOf(event.notification.data)));
});

async function open(link) {
  const app = (await windows()).filter(isApp);
  const target = app.find((w) => pathOf(w) === link) ?? app.find((w) => w.focused) ?? app[0];
  if (!target) return self.clients.openWindow(link);
  await target.focus();
  // O app troca de tela sem recarregar, para não perder o que a pessoa escrevia.
  target.postMessage({ type: 'orvya:open', link });
}
