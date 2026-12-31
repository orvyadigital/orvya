/**
 * Ambiente de teste sem as credenciais do Google e da Apple: com `VITE_SIMULAR_LOGIN_SOCIAL=1` no servidor de
 * desenvolvimento, os botões aparecem nas telas de acesso e o clique só mostra o aviso, sem ir ao provedor nem à API.
 * No build de produção (`import.meta.env.DEV` falso) fica sempre desligado.
 */
export const SOCIAL_LOGIN_DEMO = import.meta.env.DEV && import.meta.env.VITE_SIMULAR_LOGIN_SOCIAL === '1';

export const socialLoginDemoNotice = (provider: string) =>
  `Simulação do ambiente de teste: aqui abriria a janela ${provider}.`;
