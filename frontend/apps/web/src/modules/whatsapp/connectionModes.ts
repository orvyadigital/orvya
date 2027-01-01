import type { IconName } from '@orvya/ui';
import type { ConnectionMode } from './api';

export interface ModeIntro {
  title: string;
  /** Arquivo em public/brand/integrations. */
  logo: string;
  /** Como a conexão funciona, em uma frase. */
  lead: string;
  /** O desenho: de quem é o celular, o que o liga ao Orvya e a descrição para os leitores de tela. */
  scene: { phone: string; link: 'logo' | IconName; orvya: string; label: string };
  facts: { icon: IconName; title: string; text: string }[];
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
      orvya: 'Equipe no Orvya',
      label: 'O cliente escreve pelo WhatsApp e a equipe responde pelo Orvya.',
    },
    facts: [
      {
        icon: 'phone',
        title: 'Indicado para',
        text: 'Um número novo ou que não está em um aplicativo do WhatsApp.',
      },
      { icon: 'users', title: 'Como você usa', text: 'Várias pessoas atendem no mesmo número, pelo Orvya.' },
      { icon: 'history', title: 'Conversas', text: 'Começam da data da conexão.' },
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
      orvya: 'Orvya',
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
      { icon: 'history', title: 'O que vem junto', text: 'Os contatos e até 6 meses de conversas.' },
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
      orvya: 'Orvya',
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
        icon: 'history',
        title: 'O que vem junto',
        text: 'Contatos, fotos de perfil e até 6 meses de conversas.',
      },
      { icon: 'dollar-sign', title: 'Custo', text: 'Grátis, sem cobrança por mensagem.' },
    ],
    risk: 'Não é uma conexão oficial da Meta. O WhatsApp pode restringir a conta, principalmente em caso de uso indevido.',
  },
};
