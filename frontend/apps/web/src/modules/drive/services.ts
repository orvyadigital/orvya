import type { ComponentType } from 'react';
import { DriveIcon } from './DriveIcon';
import { OneDriveIcon } from './OneDriveIcon';
import type { DriveKey } from './formats';

export interface DriveService {
  key: DriveKey;
  /** Nome como aparece na tela. */
  name: string;
  /** Começo das rotas na API. */
  api: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  /** Nome do começo das pastas na janela de escolha. */
  root: string;
  /** Onde fica o que é salvo fora de uma pasta vinculada. */
  home: string;
  /** Até onde vai o acesso, na página da integração. */
  access: string[];
  /** Complemento da confirmação de desconectar. */
  leaving?: string;
}

/** Serviços de arquivos que cada pessoa pode conectar, na ordem em que aparecem. */
export const DRIVE_SERVICES: Record<DriveKey, DriveService> = {
  'google-drive': {
    key: 'google-drive',
    name: 'Google Drive',
    api: '/drive',
    Icon: DriveIcon,
    root: 'Meu Drive',
    home: 'Em Meu Drive',
    access: [
      'O Google pede a permissão para ler todos os seus arquivos. O Orvya só lista as pastas com a janela de escolha aberta, traz o que você escolher e grava o que você salvar.',
    ],
  },
  onedrive: {
    key: 'onedrive',
    name: 'OneDrive',
    api: '/onedrive',
    Icon: OneDriveIcon,
    root: 'Meus arquivos',
    home: 'Em Meus arquivos',
    access: [
      'A Microsoft pede a permissão para todos os seus arquivos. O Orvya só lista as pastas com a janela de escolha aberta, traz o que você escolher e grava o que você salvar.',
      'Itens de outras pessoas e do SharePoint não aparecem na janela de escolha.',
      'Numa conta de empresa, o administrador do Microsoft 365 pode precisar autorizar o Orvya antes.',
    ],
    leaving:
      'Para tirar o Orvya também da sua conta da Microsoft, abra account.live.com/consent/Manage (conta pessoal) ou myapps.microsoft.com (empresa).',
  },
};
