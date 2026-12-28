// Chat de atendimento do site (Libredesk, atende.orvyadigital.com.br).
// O serviço de atendimento grava cookies e recebe o endereço da página assim que carrega. Por isso o site mostra só o
// botão, com o símbolo do Orvya, igual ao do atendimento, e busca o serviço no clique; quem já conversou neste navegador volta à conversa.
(() => {
  if (window.__orvyaChatLoaded) return;
  window.__orvyaChatLoaded = true;

  const BASE = 'https://atende.orvyadigital.com.br';
  const INBOX = '4d9ee677-bf63-4e00-99ca-019bd1c1aea0';

  // O aviso de cookies informa a própria altura em --notice-space, e a barra fixa das campanhas, em --cta-space: o botão
  // do chat (e a janela, no computador) fica acima do que estiver na tela. Sem eles, vale a posição padrão do widget (20px).
  const lift = 'max(20px,calc(var(--notice-space,0px) + 8px),calc(var(--cta-space,0px) + 8px))';
  const style = document.createElement('style');
  style.textContent =
    `div:has(> [aria-controls^="libredesk-widget-"]){bottom:${lift}!important}` +
    `@media (min-width:601px){iframe[id^="libredesk-widget-"]{bottom:calc(${lift} + 72px)!important}}` +
    // Botão sem sombra e com o ícone sempre branco; a janela, no computador, com uma sombra bem leve.
    '[aria-controls^="libredesk-widget-"]{filter:none!important;box-shadow:none!important}' +
    '[aria-controls^="libredesk-widget-"] svg path{stroke:#fff!important}' +
    '[aria-controls^="libredesk-widget-"] img{filter:brightness(0) invert(1)}' +
    '@media (min-width:601px){iframe[id^="libredesk-widget-"]{box-shadow:0 0 0 1px rgba(9,14,21,.05),0 4px 20px rgba(9,14,21,.06)!important}}' +
    `.orvya-chat{position:fixed;right:20px;bottom:${lift};z-index:9998;display:flex;align-items:center;gap:12px}` +
    '.orvya-chat__button{width:48px;height:48px;padding:0;border:0;border-radius:50%;background:#006ed5;color:#fff;' +
    'display:grid;place-items:center;cursor:pointer}' +
    '.orvya-chat__button:focus-visible{outline:3px solid #0b1f3a;outline-offset:3px}' +
    '.orvya-chat__button[aria-busy]{opacity:.7;cursor:progress}' +
    '.orvya-chat__error{margin:0;max-width:260px;padding:12px 14px;border-radius:12px;background:#fff;color:#0b1f3a;' +
    'font-size:14px;line-height:1.4;box-shadow:0 4px 16px rgba(9,14,21,.16)}' +
    '@media print{.orvya-chat,div:has(> [aria-controls^="libredesk-widget-"]),iframe[id^="libredesk-widget-"]{display:none!important}}';
  document.head.append(style);

  const box = document.createElement('div');
  box.className = 'orvya-chat';
  box.innerHTML =
    '<button class="orvya-chat__button" type="button" data-chat-open aria-label="Abrir o chat de atendimento">' +
    '<svg width="48" height="48" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
    '<g transform="translate(27.283 27.000) scale(0.021241)"><path fill="currentColor" d="M1197.85 0c23.62,0 43.79,8.47 60.48,25.38 16.71,16.91 25.07,37.33 25.07,61.25l0 151.59c0,23.92 -8.36,44.34 -25.07,61.25 -16.7,16.92 -36.86,25.38 -60.48,25.38l-470.59 0c-106.32,0 -197.07,38.06 -272.25,114.18 -75.18,76.12 -112.77,167.99 -112.77,275.64l0 736.33c0,107.66 37.59,199.53 112.77,275.64 75.18,76.12 165.93,114.18 272.25,114.18l684.49 0c106.32,0 197.07,-38.05 272.25,-114.18 75.18,-76.11 112.77,-167.99 112.77,-275.64l0 -498.1c0,-23.92 8.36,-44.34 25.07,-61.24 16.69,-16.92 36.86,-25.38 60.49,-25.38l171.12 0c23.63,0 43.79,8.46 60.49,25.38 16.71,16.9 25.07,37.32 25.07,61.24l0 476.44c0,203.33 -71,376.89 -213,520.68 -142.02,143.77 -313.43,215.65 -514.26,215.65l-684.49 0c-200.82,0 -372.24,-71.89 -514.26,-215.65 -142,-143.79 -213,-317.35 -213,-520.68l0 -693.01c0,-203.33 71,-376.89 213,-520.67 142.02,-143.77 313.43,-215.67 514.26,-215.67l470.59 0z"/><path fill="currentColor" d="M1764.3 0l259.7 0c47.81,0.01 86.57,37.86 86.57,84.54l-0 253.62c0,46.68 -38.76,84.53 -86.56,84.53l-259.71 0c-47.79,0 -86.56,-37.85 -86.56,-84.53l-0.01 -253.62c0.01,-46.68 38.77,-84.53 86.57,-84.53l-0.01 -0.01z"/></g></svg></button>';
  const button = box.firstElementChild;
  document.body.append(box);

  let loading = false;
  let wanted = false; // a pessoa clicou, inclusive durante a carga silenciosa
  let timer;
  let current; // tentativa em andamento: a falha de uma anterior não a derruba

  /** Libera o botão. Só avisa quem pediu o chat: na volta de quem já conversou, a carga é silenciosa. */
  function fail(script) {
    const warn = wanted;
    loading = false;
    wanted = false;
    script.remove();
    button.removeAttribute('aria-busy');
    if (!warn || box.querySelector('[data-chat-error]')) return;
    const note = document.createElement('p');
    note.className = 'orvya-chat__error';
    note.dataset.chatError = '';
    note.setAttribute('role', 'status');
    note.innerHTML = 'O chat não abriu. Tente de novo ou <a href="/contato/">fale com a equipe</a>.';
    box.prepend(note);
  }

  /** Busca o atendimento. Com `open`, abre a janela assim que der; o botão daqui sai quando o do atendimento aparece. */
  function load(open) {
    wanted ||= open;
    if (loading) return;
    loading = true;
    button.setAttribute('aria-busy', 'true');
    box.querySelector('[data-chat-error]')?.remove();
    window.LibredeskSettings = { baseURL: BASE, inboxID: INBOX };
    const script = document.createElement('script');
    script.src = `${BASE}/widget.js`;
    script.async = true;
    current = script;
    script.addEventListener('error', () => {
      if (current !== script) return;
      clearInterval(timer);
      fail(script);
    });
    if (!window.__libredeskWidgetLoaded) document.head.append(script);
    else if (!window.Libredesk?.iframe) window.Libredesk?.init(); // nova tentativa depois de uma falha do serviço

    let shown = false;
    let tries = 0;
    clearInterval(timer);
    timer = setInterval(() => {
      const widget = window.Libredesk;
      if (widget?.iframe && wanted && !shown) {
        shown = true;
        widget.show();
      }
      if (widget?.widgetLoaded) {
        clearInterval(timer);
        box.remove();
      } else if (++tries === 200) {
        fail(script); // segue atento: se o atendimento chegar depois, o botão e o aviso daqui saem
      }
    }, 100);
  }

  button.addEventListener('click', () => load(true));
  if (new RegExp(`(?:^|; )libredesk-(?:session|visitor)-${INBOX}=`).test(document.cookie)) load(false);
})();
