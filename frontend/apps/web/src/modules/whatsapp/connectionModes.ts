import type { IconName } from '@orvya/ui';
import type { Fact } from '@/modules/connections/Stage';
import type { ConnectionMode } from './api';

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
