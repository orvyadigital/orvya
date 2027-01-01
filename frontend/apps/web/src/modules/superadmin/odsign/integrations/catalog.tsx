import type { ReactNode } from 'react';
import { Icon, type IconName } from '@orvya/ui';
import { BrandIcon } from '@/components/BrandIcon';
import { relative } from '@/lib/format';
import { odsPath } from '../paths';
import type { OdsTone } from '../ui';
import type { IntegrationsProps, OdsIntegration } from './types';

interface CatalogEntry {
  type: string;
  name: string;
  title: string;
  description: string;
  icon: ReactNode;
  /** A integração tem página própria: aqui ficam só a situação, o teste e o liga e desliga. */
  page?: 'whatsapp' | 'sms';
}

const glyph = (name: IconName) => <Icon name={name} aria-hidden />;
const logo = (file: string) => <BrandIcon file={file} size={20} />;
const publicLogo = (src: string) => <img src={src} alt="" className="size-5 object-contain" />;

/** Na ordem em que aparecem: mensagens; cobrança, arquivos e login; provas; links; código; IA; anúncios. */
const CATALOG: CatalogEntry[] = [
  {
    type: 'mail',
    name: 'E-mail',
    title: 'E-mail (Hostinger, SMTP ou SES)',
    description: 'Convites de assinatura, lembretes, redefinição de senha e notificações.',
    icon: glyph('envelope'),
  },
  {
    type: 'whatsapp',
    name: 'WhatsApp Cloud API',
    title: 'WhatsApp (Cloud API da Meta)',
    description:
      'WhatsApp da plataforma: códigos, convites com link pessoal e lembretes. As credenciais ficam em WhatsApp › Conexão.',
    icon: logo('whatsapp.svg'),
    page: 'whatsapp',
  },
  {
    type: 'whatsapp_qr',
    name: 'WhatsApp por QR Code',
    title: 'WhatsApp por QR Code',
    description:
      'Número comum conectado pelo QR Code, no lugar da Cloud API (um por vez): as mesmas mensagens, como mensagens comuns. A configuração fica em WhatsApp › Conexão.',
    icon: logo('whatsapp-qr.svg'),
    page: 'whatsapp',
  },
  {
    type: 'smsmais',
    name: 'SMS Mais',
    title: 'SMS Mais (SMS)',
    description:
      'Provedor do SMS da plataforma: códigos, convites, avisos e lembretes de cobrança. As credenciais ficam em SMS › Conexão.',
    icon: glyph('sms'),
    page: 'sms',
  },
  {
    type: 'asaas',
    name: 'Asaas',
    title: 'Asaas (cobranças)',
    description: 'Assinaturas, cobranças avulsas, boleto, Pix e a parada dos envios por inadimplência.',
    icon: logo('asaas.ico'),
  },
  {
    type: 's3',
    name: 'Armazenamento',
    title: 'Armazenamento S3 ou compatível',
    description: 'Documentos e PDFs assinados em AWS S3, MinIO, Cloudflare R2, Wasabi e similares.',
    icon: logo('amazon-s3.svg'),
  },
  {
    type: 'google_drive',
    name: 'Google Drive',
    title: 'Google Drive',
    description:
      'Cada pessoa escolhe arquivos do próprio Drive e salva nele os documentos assinados. Usa o mesmo cliente OAuth da integração Login com Google.',
    icon: logo('google-drive.png'),
  },
  {
    type: 'onedrive',
    name: 'OneDrive',
    title: 'OneDrive',
    description:
      'Cada pessoa escolhe arquivos do próprio OneDrive e salva nele os documentos assinados. Usa um aplicativo registrado no Microsoft Entra.',
    icon: logo('onedrive.svg'),
  },
  {
    type: 'dropbox',
    name: 'Dropbox',
    title: 'Dropbox',
    description:
      'Cada pessoa escolhe arquivos do próprio Dropbox e salva nele os documentos assinados. Usa um aplicativo registrado no Dropbox.',
    icon: logo('dropbox.svg'),
  },
  {
    type: 'google',
    name: 'Login com Google',
    title: 'Login com Google',
    description: 'Entrar e criar conta com a conta Google: só nome e e-mail, e nenhum acesso fica guardado.',
    icon: publicLogo('/google.svg'),
  },
  {
    type: 'microsoft',
    name: 'Login com Microsoft',
    title: 'Login com Microsoft',
    description:
      'Entrar e criar conta com a conta da Microsoft, pessoal ou de empresa: só nome e e-mail, e nenhum acesso fica guardado.',
    icon: publicLogo('/microsoft.svg'),
  },
  {
    type: 'apple',
    name: 'Login com Apple',
    title: 'Login com Apple',
    description:
      'Entrar e criar conta com a Conta Apple no app do iPhone e no site: só nome e e-mail. O acesso é revogado na Apple quando a conta é excluída.',
    icon: glyph('mobile'),
  },
  {
    type: 'freetsa',
    name: 'FreeTSA',
    title: 'Carimbo do tempo: FreeTSA',
    description:
      'Carimbo do tempo independente sobre o PDF final de cada envelope concluído. O documento não sai do servidor, só o resumo dele.',
    icon: glyph('clock'),
  },
  {
    type: 'digicert',
    name: 'DigiCert',
    title: 'Carimbo do tempo: DigiCert (reserva da FreeTSA)',
    description:
      'Emite o carimbo do tempo quando a FreeTSA falha ou está desligada, com as mesmas conferências. O documento não sai do servidor, só o resumo dele.',
    icon: glyph('history'),
  },
  {
    type: 'icp_seal',
    name: 'Selo ICP-Brasil',
    title: 'Selo eletrônico ICP-Brasil do ODSign',
    description:
      'Assinatura digital da empresa operadora (certificado SE-S ou e-CNPJ A1) sobre o documento assinado e o comprovante de conclusão.',
    icon: glyph('shield-check'),
  },
  {
    type: 'web_risk',
    name: 'Google Web Risk',
    title: 'Google Web Risk (links curtos)',
    description:
      'Confere se o destino dos links curtos dos clientes está na lista de páginas de golpe ou vírus do Google.',
    icon: glyph('shield'),
  },
  {
    type: 'webhooks',
    name: 'Webhooks',
    title: 'Webhooks de saída',
    description: 'Tempo limite das chamadas enviadas aos sistemas dos clientes.',
    icon: glyph('webhooks-logo'),
  },
  {
    type: 'github',
    name: 'GitHub',
    title: 'GitHub (código-fonte)',
    description: 'Consulta do que há a enviar e a receber no GitHub antes da troca de versão.',
    icon: glyph('code-merge'),
  },
  {
    type: 'anthropic',
    name: 'Anthropic',
    title: 'Anthropic (Preencher com IA)',
    description:
      'Lê o documento do envelope e sugere quem assina, só quando quem envia escolhe Preencher com IA. Também escreve as notas da versão em Sistema › Versões.',
    icon: logo('claude.svg'),
  },
  {
    type: 'atende',
    name: 'Atende',
    title: 'Atende (atendimento com IA)',
    description:
      'Chat no app que tira dúvidas pela central de ajuda e, com a confirmação da pessoa, resolve pedidos na conta dela.',
    icon: glyph('user-headset'),
  },
  {
    type: 'google_ads',
    name: 'Google Ads',
    title: 'Google Ads (conversões offline)',
    description:
      'Cadastros, ativações e pagamentos de quem clicou num anúncio, por um arquivo que o Google busca, sem cookie no site.',
    icon: glyph('bullhorn'),
  },
];

/** Integração nova do ODSign que o console ainda não conhece: aparece mesmo assim, com o nome que veio. */
const unknown = (type: string): CatalogEntry => {
  const name = type.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return { type, name, title: name, description: 'Integração do ODSign.', icon: glyph('plug') };
};

export const integrationName = (type: string) => (CATALOG.find((c) => c.type === type) ?? unknown(type)).name;

export interface IntegrationItem extends CatalogEntry {
  i: OdsIntegration;
  situation: Situation;
  to: string;
}
export function integrationItems(
  p: Pick<IntegrationsProps, 'integrations' | 'envFallback'>,
): IntegrationItem[] {
  const known = CATALOG.filter((c) => p.integrations[c.type]);
  const others = Object.keys(p.integrations)
    .filter((type) => !CATALOG.some((c) => c.type === type))
    .map(unknown);
  return [...known, ...others].map((c) => {
    const i = p.integrations[c.type];
    return { ...c, i, situation: situationOf(i, !!p.envFallback[c.type]), to: integrationTo(c) };
  });
}
const integrationTo = (c: CatalogEntry) =>
  c.page ? odsPath[c.page]({ tab: 'conexao' }) : odsPath.integrations({ tab: c.type });
/** Endereço antigo de uma integração que hoje tem página própria. */
export const channelPage = (type: string) => CATALOG.find((c) => c.type === type && c.page)?.page ?? null;

export interface Situation {
  label: string;
  tone: OdsTone;
  detail: string;
}
/** `fallback`: há uma configuração no servidor do ODSign, que vale com a integração desligada aqui. */
export function situationOf(i: OdsIntegration, fallback: boolean): Situation {
  if (!i.active)
    return fallback
      ? {
          label: 'Definida no servidor',
          tone: 'neutral',
          detail: 'Desligada aqui, usa a configuração do servidor',
        }
      : { label: 'Desligada', tone: 'neutral', detail: 'Sem configuração ativa' };
  if (i.last_test_ok)
    return {
      label: 'Funcionando',
      tone: 'success',
      detail: i.last_tested_at ? `Testada ${relative(i.last_tested_at)}` : 'Aprovada no último teste',
    };
  if (i.last_test_ok === false)
    return {
      label: 'Falhou no último teste',
      tone: 'danger',
      detail: i.last_error || 'Sem o motivo da falha',
    };
  return { label: 'Não testada', tone: 'warning', detail: 'Ativa, mas ainda sem teste' };
}

/** Carimbo, selo e webhooks não têm segredos nem configuração no servidor. */
export const NO_SECRETS = ['freetsa', 'digicert', 'icp_seal', 'webhooks'];

const driveOff = (name: string) =>
  `o ${name} some do app: ninguém escolhe arquivos dele nem salva nele os documentos assinados. As conexões ficam guardadas e voltam ao religar.`;
const loginOff = (button: string) =>
  `o botão ${button} some do login e do cadastro. Quem entrava por ele usa a senha (ou Esqueci minha senha) ou o código por SMS.`;
/** O que deixa de funcionar ao desligar cada integração sem configuração no servidor. */
const OFF_IMPACT: Record<string, string> = {
  mail: 'nenhum e-mail da plataforma sai: convites, lembretes, códigos, redefinição de senha e avisos.',
  whatsapp: 'nada mais sai pelo WhatsApp: códigos, convites, lembretes e avisos de todas as contas.',
  whatsapp_qr:
    'as mensagens do WhatsApp voltam a sair pela Cloud API da Meta (o número do QR Code continua conectado).',
  smsmais:
    'nenhum SMS da plataforma sai: códigos de acesso e de assinatura, convites, lembretes e cobranças.',
  asaas:
    'param as cobranças, os links de pagamento, a contratação online e a parada dos envios por inadimplência. O que já está no Asaas continua cobrando lá, e o que for cancelado aqui só sai de lá quando você ligar de novo.',
  s3: 'os documentos voltam para o disco do servidor, e os que já estão no S3 ficam inacessíveis pelo ODSign.',
  google: loginOff('Continuar com o Google'),
  microsoft: loginOff('Continuar com a Microsoft'),
  apple:
    'o botão da Apple some do app do iPhone, do login e do cadastro do site. Quem entrava por ele usa a senha (ou Esqueci minha senha).',
  freetsa:
    'o carimbo do tempo passa a sair pela DigiCert, se ela estiver ligada. Com as duas desligadas, os envelopes concluídos a partir de agora saem sem ele (os já carimbados não mudam).',
  digicert:
    'com a FreeTSA fora do ar, o carimbo volta a ficar pendente até ela responder e, com ela desligada, os envelopes saem sem ele (os já carimbados não mudam).',
  icp_seal:
    'os envelopes concluídos a partir de agora saem sem o selo ICP-Brasil da operadora, e a trilha diz só "eletronicamente" (os já selados não mudam).',
  webhooks: 'o tempo limite das chamadas aos sistemas dos clientes volta ao padrão, de 10 segundos.',
  github: 'a consulta do repositório no GitHub, antes da troca de versão, para de funcionar.',
  google_ads: 'o arquivo de conversões do Google Ads deixa de ser entregue e nada novo entra nele.',
  anthropic:
    'a pergunta do Preencher com IA deixa de aparecer em Preparar. O envio segue como sempre, sem IA.',
  atende: 'o chat some do app, e o atendimento deixa de consultar e de fazer qualquer coisa nas contas.',
  google_drive: driveOff('Google Drive'),
  onedrive: driveOff('OneDrive'),
  dropbox: driveOff('Dropbox'),
  web_risk:
    'os links curtos dos clientes deixam de ser conferidos no Google: ficam só as regras do ODSign e o bloqueio pela equipe.',
};
export function offText(type: string, fallback: boolean): string {
  if (type === 'mail' && fallback)
    return 'Os e-mails da plataforma (convites, lembretes, códigos e redefinição de senha) passam a sair pela configuração do servidor. Confira se ela entrega de verdade antes de desligar.';
  if (fallback && !NO_SECRETS.includes(type))
    return 'As credenciais desta tela deixam de valer, e o ODSign volta a usar a configuração do servidor.';
  return `${NO_SECRETS.includes(type) ? 'Ao desligar,' : 'Sem configuração no servidor,'} ${OFF_IMPACT[type] ?? 'ela para de funcionar até você ligar de novo.'}`;
}
