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
  /** O que o serviço pede e o que o Orvya faz com isso, na janela de conexão (connections/guides.tsx). */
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
    format: googleFormat,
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
    format: oneDriveFormat,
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
  dropbox: {
    key: 'dropbox',
    name: 'Dropbox',
    api: '/dropbox',
    Icon: DropboxIcon,
    format: dropboxFormat,
    root: 'Meu Dropbox',
    home: 'No início do seu Dropbox',
    access: [
      'O Dropbox pede a permissão para todos os seus arquivos. O Orvya só lista as pastas com a janela de escolha aberta, traz o que você escolher e grava o que você salvar.',
      'Documentos do Dropbox Paper não aparecem na janela de escolha.',
    ],
  },
  box: {
    key: 'box',
    name: 'Box',
    api: '/box',
    Icon: BoxIcon,
    format: boxFormat,
    root: 'Todos os arquivos',
    home: 'Em Todos os arquivos',
    access: [
      'O Box pede a permissão para todos os seus arquivos. O Orvya só lista as pastas com a janela de escolha aberta, traz o que você escolher e grava o que você salvar.',
      'Numa conta de empresa, o administrador do Box pode precisar autorizar o Orvya antes.',
    ],
  },
};
