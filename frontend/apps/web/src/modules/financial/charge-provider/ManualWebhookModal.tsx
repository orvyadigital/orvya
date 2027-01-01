import { Button, CopyButton, Field, Modal, TextInput } from '@orvya/ui';
import { useVerifyWebhook } from './api';

/** O Asaas não aceitou o webhook: os dados para cadastrá-lo à mão. O token só aparece aqui. */
export function ManualWebhookModal({
  accountId,
  setup,
  onClose,
}: {
  accountId: string;
  setup: { url: string; token: string };
  onClose: () => void;
}) {
  const verify = useVerifyWebhook(accountId);
  return (
    <Modal
      open
      onClose={onClose}
      title="Cadastre o webhook manualmente"
      accent="var(--muted-foreground)"
      footer={
        <Button loading={verify.isPending} onClick={() => verify.mutate(undefined, { onSettled: onClose })}>
          Já cadastrei — verificar
        </Button>
      }
    >
      <div className="stack-sm">
        <p style={{ margin: 0 }}>
          Não foi possível cadastrar o webhook automaticamente (por exemplo, limite de 10 webhooks na conta).
          No painel do Asaas, em Integrações › Webhooks, crie um webhook com os dados abaixo.{' '}
          <strong>O token é exibido somente agora.</strong>
        </p>
        <Field label="URL">
          <div className="flex min-w-0 items-center gap-2">
            <TextInput readOnly value={setup.url} aria-label="URL do webhook" />
            <CopyButton text={setup.url} message="Endereço copiado." />
          </div>
        </Field>
        <Field label="Token de autenticação">
          <div className="flex min-w-0 items-center gap-2">
            <TextInput readOnly value={setup.token} aria-label="Token de autenticação do webhook" />
            <CopyButton text={setup.token} message="Token copiado." />
          </div>
        </Field>
      </div>
    </Modal>
  );
}
