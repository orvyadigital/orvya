import { useState, type ReactNode } from 'react';
import { useCaptainStatus } from '@/modules/captain/api';
import { useChatgptStatus } from '@/modules/captain/chatgpt/api';
import { useChatgptConnect } from '@/modules/captain/chatgpt/useChatgptConnect';
import { useClaudeConnection } from '@/modules/captain/claude/api';
import { useClaudeConnect } from '@/modules/captain/claude/useClaudeConnect';
import { useDrives } from '@/modules/drive/DriveProvider';
import type { ChargeProviderKey } from '@/modules/financial/charge-provider/api';
import { ChargeConnectModal } from '@/modules/financial/charge-provider/ChargeConnectModal';
import { useOdsignConnection, useOdsignEnabled } from '@/modules/odsign/api';
import { useOdsignConnect } from '@/modules/odsign/useOdsignConnect';
import { CALENDARS, CalendarConnectModal, type CalendarKey } from '@/modules/profile/calendars';
import type { IntegrationKey } from './catalog';

/**
 * O que abre a janela de conexão de cada integração, para quem ainda não a conectou. Fica de fora o que se resolve na página:
 * o WhatsApp, em que a pessoa escolhe entre três formas; a conta que precisa reconectar; e o ODSign que ela não pode conectar.
 */
export function useIntegrationConnect(): {
  connect: Partial<Record<IntegrationKey, () => void>>;
  dialogs: ReactNode;
} {
  const captain = useCaptainStatus().data;
  const claudeOn = !!captain?.available;
  const chatgptOn = !!captain?.chatgptEnabled;
  const claude = useClaudeConnection(claudeOn).data;
  const chatgpt = useChatgptStatus(chatgptOn).data;
  const claudeConnect = useClaudeConnect(claudeOn);
  const chatgptConnect = useChatgptConnect(chatgptOn);
  const odsign = useOdsignConnection(useOdsignEnabled()).data;
  const odsignConnect = useOdsignConnect();
  const drives = useDrives();
  const [charge, setCharge] = useState<ChargeProviderKey | null>(null);
  const [calendar, setCalendar] = useState<CalendarKey | null>(null);

  const connect: Partial<Record<IntegrationKey, () => void>> = {
    asaas: () => setCharge('ASAAS'),
    efi: () => setCharge('EFI'),
  };
  for (const key of Object.keys(CALENDARS) as CalendarKey[]) connect[key] = () => setCalendar(key);
  // Antes de saber a situação, o card segue como link para a página.
  for (const { service, status, connect: open } of drives)
    if (status && !status.status) connect[service.key] = () => void open();
  if (claude && !claude.status) connect.claude = claudeConnect.connect;
  if (chatgpt && !chatgpt.status) connect.chatgpt = () => void chatgptConnect.connect();
  if (odsign && !odsign.status && odsign.canManage && odsign.oauthAvailable !== false && !odsign.provision)
    connect.odsign = () => odsignConnect.start('connect');

  return {
    connect,
    dialogs: (
      <>
        {claudeConnect.dialog}
        {chatgptConnect.dialog}
        {odsignConnect.dialogs}
        {charge && <ChargeConnectModal provider={charge} onClose={() => setCharge(null)} />}
        {calendar && <CalendarConnectModal calendar={calendar} onClose={() => setCalendar(null)} />}
      </>
    ),
  };
}
