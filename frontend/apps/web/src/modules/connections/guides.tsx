import type { ReactNode } from 'react';
import type { ConnectGuide } from './ConnectDialog';
import { ChatScene, ChargesScene, CopyScene, FilesScene, SignatureScene, WindowScene } from './scenes';
import type { Fact } from './Stage';

/**
 * Os textos da janela de conexão de cada integração. Os do WhatsApp estão em modules/whatsapp/connectionModes.ts e os das
 * agendas, em modules/profile/calendars.tsx.
 */
const BACK: Fact = {
  icon: 'check-circle',
  title: 'Volte ao Orvya',
  text: 'A janela se fecha e a conexão termina sozinha.',
};

/** Google Drive, OneDrive, Dropbox e Box. `access` é o que o serviço pede e o que o Orvya faz com isso. */
export const filesGuide = (name: string, icon: ReactNode, access: string[]): ConnectGuide => ({
  name,
  icon,
  intro: {
    scene: <FilesScene icon={icon} name={name} />,
    lead: `Seus arquivos do ${name} em todo o Orvya.`,
    facts: [
      {
        icon: 'paperclip',
        title: 'Como você usa',
        text: `Escolha arquivos em qualquer campo de anexo e salve no ${name} os documentos do Orvya e os envelopes assinados.`,
      },
      {
        icon: 'folder',
        title: 'Pastas vinculadas',
        text: 'Ligue uma pasta a cada processo, contato e atendimento.',
      },
      {
        icon: 'user',
        title: 'Só para você',
        text: 'Cada pessoa conecta a própria conta, e ninguém mais a usa.',
      },
      { icon: 'shield-check', title: 'Acesso', text: access[0] },
    ],
  },
  steps: {
    scene: <WindowScene icon={icon} name={name} />,
    lead: `A conexão é feita em uma janela do ${name}.`,
    facts: [
      {
        icon: 'circle-user',
        title: 'Entre na sua conta',
        text: 'Use a conta em que estão os seus arquivos.',
      },
      {
        icon: 'shield-check',
        title: 'Permita o acesso',
        text: 'Se houver opções para marcar, deixe todas marcadas.',
      },
      BACK,
    ],
    notes: access.slice(1),
  },
});

/** `ia` é o nome da IA do Orvya na tela. */
export const chatgptGuide = (icon: ReactNode, ia: string): ConnectGuide => ({
  name: 'ChatGPT',
  icon,
  intro: {
    scene: <ChatScene icon={icon} name="ChatGPT" />,
    lead: `A sua assinatura do ChatGPT no lugar do ${ia}.`,
    facts: [
      {
        icon: 'comments',
        title: 'Como você usa',
        text: 'O chat continua no Orvya, e quem responde é o ChatGPT.',
      },
      { icon: 'user', title: 'Só para você', text: 'Cada pessoa conecta a própria conta.' },
      { icon: 'dollar-sign', title: 'Custo', text: 'O uso sai do seu plano do ChatGPT.' },
      {
        icon: 'undo',
        title: 'Para voltar atrás',
        text: `Ao desconectar, quem responde volta a ser o ${ia}. Suas conversas continuam.`,
      },
    ],
  },
  steps: {
    scene: <WindowScene icon={icon} name="ChatGPT" />,
    lead: 'A conexão é feita em uma janela do ChatGPT.',
    facts: [
      { icon: 'circle-user', title: 'Entre na sua conta', text: 'Use a conta que tem a assinatura.' },
      { icon: 'shield-check', title: 'Permita o acesso', text: 'Confirme o que a janela pedir.' },
      BACK,
    ],
  },
});

export const claudeGuide = (icon: ReactNode, ia: string): ConnectGuide => ({
  name: 'Claude',
  icon,
  intro: {
    scene: <ChatScene icon={icon} name="Claude" team />,
    lead: `O ${ia} de toda a equipe pelo plano do Claude do escritório.`,
    facts: [
      {
        icon: 'landmark',
        title: 'Indicado para',
        text: 'O escritório que tem uma conta do Claude com assinatura.',
      },
      {
        icon: 'users',
        title: 'Como vocês usam',
        text: 'Uma pessoa conecta, e a conta vale para todos deste escritório.',
      },
      {
        icon: 'dollar-sign',
        title: 'Custo',
        text: `O uso sai do plano do Claude, sem gastar créditos do ${ia}.`,
      },
      {
        icon: 'undo',
        title: 'Para voltar atrás',
        text: `Ao desconectar, o ${ia} volta a usar os créditos do plano. As conversas continuam.`,
      },
    ],
  },
  steps: {
    scene: <CopyScene icon={icon} name="Claude" what="O código" />,
    lead: 'A conexão é feita em uma janela do Claude, que mostra um código.',
    facts: [
      {
        icon: 'circle-user',
        title: 'Entre na conta',
        text: 'Use a conta do Claude do escritório e autorize o acesso.',
      },
      { icon: 'copy', title: 'Copie o código', text: 'Ele aparece na página do Claude, no fim.' },
      {
        icon: 'paste',
        title: 'Cole no Orvya',
        text: 'Volte para esta tela, que já estará esperando o código.',
      },
    ],
  },
});

export const odsignGuide = (icon: ReactNode): ConnectGuide => ({
  name: 'ODSign',
  icon,
  intro: {
    scene: <SignatureScene icon={icon} name="ODSign" />,
    lead: 'Assinatura eletrônica dos documentos do escritório.',
    facts: [
      {
        icon: 'file-signature',
        title: 'Como vocês usam',
        text: 'Envie contratos e procurações para assinar e acompanhe cada pessoa pelo Orvya.',
      },
      {
        icon: 'file-alt',
        title: 'Documento assinado',
        text: 'O PDF vai sozinho para os documentos do contato e do processo vinculados.',
      },
      {
        icon: 'users',
        title: 'Uma conta do escritório',
        text: 'Um administrador conecta, e a conexão vale para a equipe.',
      },
      { icon: 'dollar-sign', title: 'Custo', text: 'Vale o plano da conta no ODSign.' },
    ],
  },
  steps: {
    scene: <WindowScene icon={icon} name="ODSign" />,
    lead: 'A conexão é feita em uma janela do ODSign.',
    facts: [
      { icon: 'circle-user', title: 'Entre no ODSign', text: 'Ou crie a conta, na mesma janela.' },
      { icon: 'shield-check', title: 'Permita o acesso', text: 'Confira a conta e clique em Permitir.' },
      BACK,
    ],
  },
});

/** Asaas e Efí Bank: na segunda etapa, as credenciais são preenchidas no próprio Orvya. */
export const chargesGuide = (provider: 'ASAAS' | 'EFI', name: string, icon: ReactNode): ConnectGuide => ({
  name,
  icon,
  intro: {
    scene: <ChargesScene icon={icon} name={name} />,
    lead: `Boletos e Pix dos clientes pela conta do escritório no ${name}.`,
    facts: [
      {
        icon: 'receipt',
        title: 'Como vocês usam',
        text: 'Emita o boleto ou o Pix pelo Orvya e mande ao cliente.',
      },
      {
        icon: 'check-circle',
        title: 'Baixa automática',
        text: 'O cliente pagou, o lançamento é baixado sozinho.',
      },
      {
        icon: 'key',
        title: 'O que é preciso',
        text:
          provider === 'EFI'
            ? 'Uma conta na Efí e as credenciais da API Cobranças: Client_Id e Client_Secret.'
            : 'Uma conta no Asaas e a chave de API dela.',
      },
      { icon: 'dollar-sign', title: 'Custo', text: `As tarifas são as da conta do escritório no ${name}.` },
    ],
  },
  steps: {
    scene: (
      <CopyScene icon={icon} name={name} what={provider === 'EFI' ? 'A credencial' : 'A chave de API'} />
    ),
    lead: `Copie ${provider === 'EFI' ? 'as credenciais' : 'a chave'} do painel do ${name} e cole aqui.`,
    facts:
      provider === 'EFI'
        ? [
            {
              icon: 'external-link',
              title: 'Abra a sua aplicação',
              text: 'Na conta Efí, em API › Aplicações, com os escopos da API Cobranças.',
            },
            { icon: 'copy', title: 'Copie as credenciais', text: 'O Client_Id e o Client_Secret.' },
          ]
        : [
            {
              icon: 'external-link',
              title: 'Abra o painel do Asaas',
              text: 'Em Integrações › Chaves de API.',
            },
            { icon: 'copy', title: 'Copie a chave', text: 'O Asaas só mostra a chave ao criá-la.' },
          ],
    notes: [
      provider === 'EFI'
        ? 'Não há aviso de pagamento a cadastrar no painel da Efí. Para o boleto sair com QR Code Pix, ative o Bolix nas configurações de boletos da conta.'
        : 'O Orvya cadastra sozinho, na conta Asaas, o aviso que dá a baixa nos pagamentos.',
      'Multa, juros e desconto ficam em Padrões de cobrança, depois de conectar.',
    ],
  },
});
