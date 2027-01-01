import type { ComponentType } from 'react';
import { BoxIcon } from './BoxIcon';
import { DriveIcon } from './DriveIcon';
import { DropboxIcon } from './DropboxIcon';
import { OneDriveIcon } from './OneDriveIcon';
import {
  boxFormat,
  dropboxFormat,
  googleFormat,
  oneDriveFormat,
  type DriveKey,
  type Format,
} from './formats';

export interface DriveService {
  key: DriveKey;
  /** Nome como aparece na tela. */
  name: string;
  /** Começo das rotas na API. */
  api: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  /** Como cada arquivo escolhido chega à tela. */
  format: Format;
  /** Nome do começo das pastas na janela de escolha. */
  root: string;
  /** Onde fica o que é salvo fora de uma pasta vinculada. */
  home: string;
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
    format: googleFormat,
    root: 'Meu Drive',
    home: 'Em Meu Drive',
  },
  onedrive: {
    key: 'onedrive',
    name: 'OneDrive',
    api: '/onedrive',
    Icon: OneDriveIcon,
    format: oneDriveFormat,
    root: 'Meus arquivos',
    home: 'Em Meus arquivos',
    leaving:
      'Para tirar o Orvya também da sua conta da Microsoft, abra account.live.com/consent/Manage (conta pessoal) ou myapps.microsoft.com (empresa).',
  },
  dropbox: {
    key: 'dropbox',
    name: 'Dropbox',
    api: '/dropbox',
    Icon: DropboxIcon,
    format: dropboxFormat,
    root: 'Meu Dropbox',
    home: 'No início do seu Dropbox',
  },
  box: {
    key: 'box',
    name: 'Box',
    api: '/box',
    Icon: BoxIcon,
    format: boxFormat,
    root: 'Todos os arquivos',
    home: 'Em Todos os arquivos',
  },
};
