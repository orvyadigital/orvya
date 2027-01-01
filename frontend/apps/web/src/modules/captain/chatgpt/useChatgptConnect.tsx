import { useMemo } from 'react';
import { api } from '@/lib/api';
import { useIaName } from '@/modules/captain/brand';
import { chatgptGuide } from '@/modules/connections/guides';
import { usePersonalConnect } from '@/modules/connections/usePersonalConnect';
import { fetchChatgptStatus, useChatgptStatus, useRefreshChatgpt } from './api';
import { ChatgptIcon } from './ChatgptIcon';

const start = () => api.post<{ url: string }>('/chatgpt/connect');
const check = async () => (await fetchChatgptStatus()).connected;

/** A janela que conecta a conta do ChatGPT da pessoa. `enabled`: o ChatGPT está ligado, e a situação pode ser consultada. */
export function useChatgptConnect(enabled = true) {
  const ia = useIaName();
  const refresh = useRefreshChatgpt();
  const status = useChatgptStatus(enabled).data;
  const guide = useMemo(() => chatgptGuide(<ChatgptIcon size={24} />, ia), [ia]);
  return usePersonalConnect({
    service: 'chatgpt',
    guide,
    known: !!status?.status,
    start,
    check,
    onConnected: refresh,
  });
}
