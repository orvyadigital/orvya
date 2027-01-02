// Síncrono no head: evita pintar a preferência incorreta antes do bundle/CSS.
(() => {
  // O mesmo valor de DARK_MODE_ENABLED (src/lib/theme.ts): desligado, a página já abre clara.
  const darkModeEnabled = false;
  const path = location.pathname;
  const internal = /^\/(app|superadmin|portal)(\/|$)/.test(path) || path === '/dev/styleguide';
  let dark = false;
  try {
    dark = darkModeEnabled && internal && localStorage.getItem('orvya.theme') === 'dark';
  } catch {
    /* Claro sem armazenamento. */
  }
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
})();
