/// <reference types="vite/client" />

/** Variáveis lidas no build. Ver `lib/siteLinks.ts`. */
interface ImportMetaEnv {
  /** Domínio do site público e da central de ajuda (padrão https://orvya.net). */
  readonly VITE_SITE_ORIGIN?: string;
  /** "1" mostra o Google e a Apple simulados no ambiente de teste (`lib/socialLoginDemo.ts`). */
  readonly VITE_SIMULAR_LOGIN_SOCIAL?: string;
  readonly VITE_SIMULAR_WHATSAPP?: string;
}
