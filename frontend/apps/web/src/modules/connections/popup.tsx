import { Modal, ModalActions } from '@orvya/ui';

/** Janela de 520 × 720, centralizada sobre a do Orvya. */
export function popupFeatures() {
  const [width, height] = [520, 720];
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  return `popup,width=${width},height=${height},left=${left},top=${top}`;
}

/** Espera enquanto a pessoa conclui a conexão na outra janela, aberta com o nome `windowName`. */
export function ConnectWaitModal({
  name,
  description,
  url,
  windowName,
  canceling,
  onCancel,
}: {
  /** Nome do serviço como aparece na tela. */
  name: string;
  description: string;
  /** Endereço da janela; null: nada em andamento. */
  url: string | null;
  windowName: string;
  canceling?: boolean;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={!!url}
      onClose={onCancel}
      title={`Conclua a conexão na janela do ${name}`}
      description={`${description} Esta tela segue sozinha quando você terminar.`}
      size="narrow"
      footer={
        <ModalActions
          onCancel={onCancel}
          cancelLoading={canceling}
          confirmLabel="Abrir de novo"
          onConfirm={() => {
            if (url) window.open(url, windowName, popupFeatures());
          }}
        />
      }
    >
      <p className="m-0 text-sm text-muted-foreground">
        Não encontrou a janela? Ela pode ter ficado atrás desta.
      </p>
    </Modal>
  );
}
