import type { IconName } from '@orvya/ui';

/**
 * Ícones do menu principal do escritório, todos regulares (contorno) e sem repetir o desenho de outro destino nem o de
 * outra função no menu do Console Admin. Atendimentos é a pessoa com uma agenda pequena, desenho próprio (24/12/2026).
 * Assinatura digital (pela conta ODSign do escritório) usa a marca do ODSign (desde 10/12/2026; antes o `file-signature`), no app
 * cheia, como os demais ícones dele (02/01/2027).
 */
export const APP_NAV_ICONS = {
  // Início (antiga Área de trabalho): a casa, `home` (desde 17/12/2026; de 15/12 a 17/12 o `layout-dashboard`, antes o
  // `computer`, o monitor do Lucide).
  workspace: 'home',
  calendar: 'calendar-alt',
  // Caixa de entrada (30/12/2026; antes, um subitem do CRM): as conversas do WhatsApp, na bandeja `inbox` do Lucide.
  inbox: 'inbox',
  // CRM (27/12/2026): o quadro com as colunas, `square-kanban` do Lucide.
  crm: 'kanban',
  // Contatos (30/12/2026; antes, o `user`): a agenda com espiral e uma pessoa, desenho próprio.
  contacts: 'contact-book',
  consultations: 'user-calendar',
  matters: 'folder',
  financial: 'dollar-sign',
  charges: 'hand-holding-usd',
  calculations: 'calculator',
  documents: 'file-alt',
  publications: 'bullhorn',
  // Monitor de buscas (botão do cabeçalho): o `globe` (desde 15/12/2026; antes o `monitor-cloud` desde 11/12/2026, o
  // `cast` de transmissão, o wifi do monitoramento do processo e binóculos até 29/11/2026). Os avisos de movimentação do
  // processo seguem este mesmo ícone (alerts/alertIcons.ts).
  searches: 'globe',
  reports: 'analytics',
  settings: 'cog',
  signatures: 'odsign',
} as const satisfies Record<string, IconName>;
