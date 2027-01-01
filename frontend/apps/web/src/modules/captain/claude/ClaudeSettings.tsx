import { useMutation } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { date } from '@/lib/format';
import { PersonalAccountCard } from '@/modules/connections/PersonalAccountCard';
import { useClaudeConnection, type ClaudeConnection } from './api';
import { ClaudeIcon } from './ClaudeIcon';
import { useClaudeConnect, useSaveClaude } from './useClaudeConnect';

/** Integrações › Claude: a conta do Claude do escritório, que responde pelo Orvya IA de toda a equipe. */
export function ClaudeSettings() {
  const toast = useToast();
  const save = useSaveClaude();
  const account = useClaudeConnection().data;
  const { connect, busy, dialog } = useClaudeConnect();
  const disconnect = useMutation({
    mutationFn: () => api.del<ClaudeConnection>('/captain/claude/connection'),
    onSuccess: (data) => {
      save(data);
      toast.success('Claude desconectado.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="flex max-w-[960px] flex-col gap-6">
      <PersonalAccountCard
        icon={<ClaudeIcon size={32} />}
        account={account && { ...account, name: 'Conta do Claude' }}
        emptyText="Use uma conta do Claude com assinatura. Ela vale só para este escritório."
        connectedText={`Em uso por todo o escritório desde ${date(account?.connectedAt)}. Chave com final ${account?.tokenLast4}.`}
        connectLabel="Conectar o Claude"
        connecting={busy}
        onConnect={connect}
        disconnect={{
          title: 'Desconectar o Claude?',
          message: 'O Orvya IA do escritório volta a usar os créditos do plano. As conversas continuam.',
          run: () => disconnect.mutate(),
          loading: disconnect.isPending,
        }}
      />
      {dialog}
    </div>
  );
}
