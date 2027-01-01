import type { IconName, IconSet } from '@orvya/ui';
import type { ConnectionMode } from './api';

/** Um bloco das etapas: ícone, título e texto. */
export interface Fact {
  icon: IconName;
  title: string;
  text: string;
}

export interface ModeIntro {
  title: string;
  /** Arquivo em public/brand/integrations. */
  logo: string;
  /** Como a conexão funciona, em uma frase. */
  lead: string;
  /**
   * O desenho: de quem é o celular, o que o liga ao Orvya, o texto antes do logotipo e a descrição para os leitores de tela.
   */
  scene: { phone: string; link: 'logo' | IconName; before?: string; label: string };
  facts: Fact[];
  risk?: string;
}

/** As três formas de conectar um número: o nome, o ícone e a apresentação, a primeira etapa da janela de conexão. */
export const MODE_INTRO: Record<ConnectionMode, ModeIntro> = {
  CLOUD: {
    title: 'WhatsApp Cloud API',
    logo: 'whatsapp',
    lead: 'O número passa a funcionar só no Orvya, pela conexão oficial da Meta.',
    scene: {
      phone: 'Cliente',
      link: 'logo',
      before: 'Equipe no',
      label: 'O cliente escreve pelo WhatsApp e a equipe responde pelo Orvya.',
    },
    facts: [
      {
        icon: 'phone',
        title: 'Indicado para',
        text: 'Um número novo ou que não está em um aplicativo do WhatsApp.',
      },
      { icon: 'users', title: 'Como você usa', text: 'Várias pessoas atendem no mesmo número, pelo Orvya.' },
      { icon: 'clock', title: 'Conversas', text: 'Começam da data da conexão.' },
      {
        icon: 'dollar-sign',
        title: 'Custo',
        text: 'A Meta cobra do escritório os modelos e as respostas acima do limite grátis do mês.',
      },
    ],
  },
  COEXISTENCE: {
    title: 'WhatsApp Business App Coex',
    logo: 'whatsapp-coexistence',
    lead: 'O mesmo número no celular e no Orvya, pela conexão oficial da Meta.',
    scene: {
      phone: 'Seu celular',
      link: 'exchange',
      label: 'As mesmas conversas no WhatsApp Business do celular e no Orvya.',
    },
    facts: [
      {
        icon: 'phone',
        title: 'Indicado para',
        text: 'O número que o escritório já usa no WhatsApp Business.',
      },
      {
        icon: 'comments',
        title: 'Como você usa',
        text: 'Responda pelo celular ou pelo Orvya. As conversas aparecem nos dois.',
      },
      { icon: 'clock', title: 'O que vem junto', text: 'Os contatos e até 6 meses de conversas.' },
      {
        icon: 'dollar-sign',
        title: 'Custo',
        text: 'Pelo celular, grátis. Pelo Orvya, a Meta cobra os modelos e as respostas acima do limite grátis do mês.',
      },
    ],
  },
  QR: {
    title: 'WhatsApp por QR Code',
    logo: 'whatsapp-qr',
    lead: 'O Orvya entra como um aparelho conectado, igual ao WhatsApp Web.',
    scene: {
      phone: 'Seu celular',
      link: 'qrcode',
      label: 'O celular lê o QR Code e as conversas aparecem no Orvya.',
    },
    facts: [
      {
        icon: 'phone',
        title: 'Indicado para',
        text: 'Quem não pode usar as conexões oficiais. Serve o WhatsApp comum ou o Business.',
      },
      {
        icon: 'comments',
        title: 'Como você usa',
        text: 'Responda pelo celular ou pelo Orvya. As conversas aparecem nos dois.',
      },
      {
        icon: 'clock',
        title: 'O que vem junto',
        text: 'Contatos, fotos de perfil e até 6 meses de conversas.',
      },
      { icon: 'dollar-sign', title: 'Custo', text: 'Grátis, sem cobrança por mensagem.' },
    ],
    risk: 'Não é uma conexão oficial da Meta. O WhatsApp pode restringir a conta, principalmente em caso de uso indevido.',
  },
};

/**
 * Os passos na janela da Meta. Entrar pelo WhatsApp Business, sem Facebook, só aparece quando a Meta libera (teste fechado) e
 * na coexistência.
 */
export const META_STEPS: Record<'CLOUD' | 'COEXISTENCE', Fact[]> = {
  CLOUD: [
    { icon: 'circle-user', title: 'Entre na Meta', text: 'Com o Facebook de quem administra a empresa.' },
    { icon: 'check-circle', title: 'Confirme o acesso', text: 'O Orvya é o nosso aplicativo na Meta.' },
    {
      icon: 'phone',
      title: 'Informe o número',
      text: 'Ele não pode estar em uso em um aplicativo do WhatsApp.',
    },
  ],
  COEXISTENCE: [
    {
      icon: 'circle-user',
      title: 'Entre na Meta',
      text: 'Com o Facebook de quem administra a empresa ou, se a janela oferecer, com o WhatsApp Business.',
    },
    { icon: 'check-circle', title: 'Confirme o acesso', text: 'O Orvya é o nosso aplicativo na Meta.' },
    { icon: 'qrcode', title: 'Leia o código', text: 'No celular, com o WhatsApp Business atualizado.' },
    { icon: 'clock', title: 'Compartilhe o histórico', text: 'Aceite para trazer até 6 meses de conversas.' },
  ],
};

/** Boas práticas do número por QR Code, no aceite antes de conectar e nas opções do número. */
export const QR_CARE: Fact[] = [
  {
    icon: 'users',
    title: 'Fale com quem conhece',
    text: 'Converse com quem já conhece o escritório ou espera a mensagem.',
  },
  {
    icon: 'bullhorn',
    title: 'Sem envio em massa',
    text: 'Evite enviar o mesmo texto para muitas pessoas.',
  },
  {
    icon: 'phone',
    title: 'Número já em uso',
    text: 'Use um número que já está em uso, sem selo de verificação azul e fora de outros programas.',
  },
  { icon: 'plug', title: 'Conexão estável', text: 'Evite conectar e desconectar várias vezes.' },
  {
    icon: 'mobile',
    title: 'Celular ativo',
    text: 'Abra o WhatsApp no celular pelo menos uma vez por semana, para manter a conexão.',
  },
];

/*! Material Icons (Google) - https://fonts.google.com/icons - License: Apache 2.0 */
/** Os ícones das etapas, preenchidos (01/01/2027, pedido do dono); os que faltam seguem o catálogo do app. */
export const INTRO_ICONS: IconSet = {
  viewBox: '1 1 22 22',
  paths: {
    'circle-user':
      'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 4c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm0 14c-2.03 0-4.43-.82-6.14-2.88a9.947 9.947 0 0 1 12.28 0C16.43 19.18 14.03 20 12 20z',
    'check-circle':
      'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
    qrcode:
      'M15 21h-2v-2h2v2zm-2-7h-2v5h2v-5zm8-2h-2v4h2v-4zm-2-2h-2v2h2v-2zM7 12H5v2h2v-2zm-2-2H3v2h2v-2zm7-5h2V3h-2v2zm-7.5-.5v3h3v-3h-3zM9 9H3V3h6v6zm-4.5 7.5v3h3v-3h-3zM9 21H3v-6h6v6zm7.5-16.5v3h3v-3h-3zM21 9h-6V3h6v6zm-2 10v-3h-4v2h2v3h4v-2h-2zm-2-7h-4v2h4v-2zm-4-2H7v2h2v2h2v-2h2v-2zm1-1V7h-2V5h-2v4h4zM6.75 5.25h-1.5v1.5h1.5v-1.5zm0 12h-1.5v1.5h1.5v-1.5zm12-12h-1.5v1.5h1.5v-1.5z',
    bullhorn:
      'M18 11v2h4v-2h-4zm-2 6.61c.96.71 2.21 1.65 3.2 2.39.4-.53.8-1.07 1.2-1.6-.99-.74-2.24-1.68-3.2-2.4-.4.54-.8 1.08-1.2 1.61zM20.4 5.6c-.4-.53-.8-1.07-1.2-1.6-.99.74-2.24 1.68-3.2 2.4.4.53.8 1.07 1.2 1.6.96-.72 2.21-1.65 3.2-2.4zM4 9c-1.1 0-2 .9-2 2v2c0 1.1.9 2 2 2h1v4h2v-4h1l5 3V6L8 9H4zm11.5 3c0-1.33-.58-2.53-1.5-3.35v6.69c.92-.81 1.5-2.01 1.5-3.34z',
    mobile:
      'M17 1.01 7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z',
    plug: 'M16.01 7 16 3h-2v4h-4V3H8v4h-.01C7 6.99 6 7.99 6 8.99v5.49L9.5 18v3h5v-3l3.5-3.51v-5.5c0-1-1-2-1.99-1.99z',
    'shield-check':
      'M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z',
    phone:
      'M20.01 15.38c-1.23 0-2.42-.2-3.53-.56a.977.977 0 0 0-1.01.24l-1.57 1.97c-2.83-1.35-5.48-3.9-6.89-6.83l1.95-1.66c.27-.28.35-.67.24-1.02-.37-1.11-.56-2.3-.56-3.53 0-.54-.45-.99-.99-.99H4.19C3.65 3 3 3.24 3 3.99 3 13.28 10.73 21 20.01 21c.71 0 .99-.63.99-1.18v-3.45c0-.54-.45-.99-.99-.99z',
    users:
      'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
    comments:
      'M21 6h-2v9H6v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zm-4 6V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z',
    clock:
      'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm4.2 14.2L11 13V7h1.5v5.2l4.5 2.7-.8 1.3z',
    'dollar-sign':
      'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1.41 16.09V20h-2.67v-1.93c-1.71-.36-3.16-1.46-3.27-3.4h1.96c.1 1.05.82 1.87 2.65 1.87 1.96 0 2.4-.98 2.4-1.59 0-.83-.44-1.61-2.67-2.14-2.48-.6-4.18-1.62-4.18-3.67 0-1.72 1.39-2.84 3.11-3.21V4h2.67v1.95c1.86.45 2.79 1.86 2.85 3.39H14.3c-.05-1.11-.64-1.87-2.22-1.87-1.5 0-2.4.68-2.4 1.64 0 .84.65 1.39 2.67 1.91s4.18 1.39 4.18 3.91c-.01 1.83-1.38 2.83-3.12 3.16z',
    user: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
    'exclamation-triangle': 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
  },
};
