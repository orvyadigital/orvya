import type { IconName } from '@orvya/ui';
import type { DriveKey } from '@/modules/drive/formats';
import type { ConnectionMode } from '@/modules/whatsapp/api';

/**
 * Primeiros passos (docs/modulos/primeiros-passos.md): os textos de cada passo. Quais aparecem e quais estão feitos vem do
 * servidor (App\Modules\FirstSteps\FirstStepsService); o que cada um abre está em useOpenStep.ts.
 */
export type ListStepKey =
  'matters' | 'contacts' | 'activity' | 'publications' | 'odsign' | 'team' | 'phone' | 'photo';
export type StepKey = 'cloud' | DriveKey | 'whatsapp' | 'charges' | ListStepKey;
export interface Step {
  key: StepKey;
  done: boolean;
}
export type StepGroup = 'connect' | 'start' | 'prepare' | 'account';

/** O fundo azul-claro, a borda e os cantos do cartão do menu lateral e do bloco das conexões (31/12/2026, pedido do dono). */
export const STEPS_SURFACE = 'rounded-lg border border-primary/20 bg-primary/5';

export const GROUPS: Record<StepGroup, string> = {
  connect: 'Conecte o Orvya ao que você já usa',
  start: 'Traga o seu trabalho',
  prepare: 'Prepare o escritório',
  account: 'Complete a sua conta',
};

/** Os cards do bloco das conexões. */
export const SERVICES = {
  cloud: { title: 'Nuvem', text: 'Anexe arquivos e vincule pastas aos processos.' },
  whatsapp: { title: 'WhatsApp', text: 'Responda aos clientes pela Caixa de entrada.' },
  charges: { title: 'Cobranças', text: 'Boletos e Pix, com baixa automática.' },
};

/** As três formas de conectar um número; o que muda em cada uma está em Integrações › WhatsApp. */
export const WHATSAPP_MODES: { key: ConnectionMode; name: string; logo: string }[] = [
  { key: 'CLOUD', name: 'Business API', logo: 'whatsapp.svg' },
  { key: 'COEXISTENCE', name: 'Coexistência', logo: 'whatsapp-coexistence.svg' },
  { key: 'QR', name: 'QR Code', logo: 'whatsapp-qr.svg' },
];

export const CHARGE_PROVIDERS = [
  { key: 'efi', provider: 'EFI', name: 'Efí Bank', logo: 'efi.png' },
  { key: 'asaas', provider: 'ASAAS', name: 'Asaas', logo: 'asaas.ico' },
] as const;

/** Na página: a frase, com a parte importante em negrito (`lead` + `strong`), por que vale a pena e o botão. */
export const STEPS: Record<
  ListStepKey,
  { lead: string; strong: string; why: string; action: string; icon: IconName }
> = {
  matters: {
    lead: 'Adicione o',
    strong: 'primeiro processo',
    why: 'Pela OAB, os processos em que você atua chegam sozinhos.',
    action: 'Adicionar processo',
    icon: 'folder',
  },
  contacts: {
    lead: 'Cadastre o',
    strong: 'primeiro contato',
    why: 'Clientes e partes, com os processos, as conversas e os documentos de cada um.',
    action: 'Cadastrar contato',
    icon: 'contact-book',
  },
  activity: {
    lead: 'Crie a',
    strong: 'primeira atividade',
    why: 'Ela aparece no Início e no Calendário, e você é avisado na hora certa.',
    action: 'Criar tarefa',
    icon: 'calendar-alt',
  },
  publications: {
    lead: 'Acompanhe as',
    strong: 'publicações',
    why: 'O que sai em seu nome nos diários chega ao Orvya, pronto para virar prazo.',
    action: 'Configurar',
    icon: 'bullhorn',
  },
  odsign: {
    lead: 'Ligue a',
    strong: 'assinatura digital',
    why: 'Envie contratos e procurações para assinar sem sair do processo.',
    action: 'Conectar',
    icon: 'odsign',
  },
  team: {
    lead: 'Convide a',
    strong: 'sua equipe',
    why: 'Cada pessoa entra com o próprio acesso e vê o que você permitir.',
    action: 'Convidar',
    icon: 'users',
  },
  phone: {
    lead: 'Informe o',
    strong: 'seu celular',
    why: 'Para falarmos com você sobre a sua conta.',
    action: 'Informar',
    icon: 'mobile',
  },
  photo: {
    lead: 'Escolha a',
    strong: 'sua foto',
    why: 'A equipe reconhece você nas atividades e nos comentários.',
    action: 'Escolher',
    icon: 'camera',
  },
};
