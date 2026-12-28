/*
 * Notificações das conversas do WhatsApp no navegador (backend: WhatsApp/BrowserPush). Só recebe e abre notificações:
 * não guarda nem intercepta as páginas do app.
 */
const HOME = '/app/crm/conversas';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });
const pathOf = (client) => new URL(client.url).pathname;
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
  // A pessoa já está lendo esta conversa.
  if (!data.test && (await windows()).some((w) => w.focused && pathOf(w) === link)) return;
  await self.registration.showNotification(data.title || 'Orvya', {
    body: data.body || '',
    tag: data.tag || 'whatsapp',
    renotify: true,
    silent: data.silent === true,
    icon: '/apple-touch-icon.png',
    badge: '/favicon.png',
    lang: 'pt-BR',
    data: { link },
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open(linkOf(event.notification.data)));
});

async function open(link) {
  const app = (await windows()).filter((w) => /^\/app(\/|$)/.test(pathOf(w)));
  const target = app.find((w) => pathOf(w) === link) ?? app.find((w) => w.focused) ?? app[0];
  if (!target) return self.clients.openWindow(link);
  await target.focus();
  // O app troca de tela sem recarregar, para não perder o que a pessoa escrevia.
  target.postMessage({ type: 'orvya:open', link });
}
