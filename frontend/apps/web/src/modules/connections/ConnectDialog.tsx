import { useId, type ReactNode } from 'react';
import { Modal, ModalActions } from '@orvya/ui';
import { Facts, Stage, StageTitle, StepMark, type Fact } from './Stage';

/** Os textos e os desenhos da conexão de um serviço (guides.tsx). */
export interface ConnectGuide {
  /** Nome do serviço como aparece na tela. */
  name: string;
  icon: ReactNode;
  /** Etapa 1: o que a conexão faz, para quem é, como se usa e quanto custa. */
  intro: { scene: ReactNode; lead: string; facts: Fact[] };
  /** Etapa 2: o que fazer para conectar. */
  steps: { scene: ReactNode; lead: string; facts: Fact[]; notes?: string[] };
}

/** Apresentação, passos e, com a janela do serviço aberta, a espera. `null`: fechada. */
export type ConnectPhase = 'intro' | 'steps' | 'waiting' | null;

/**
 * A janela de conexão de todas as integrações (01/01/2027, pedido do dono): a apresentação ilustrada e, depois, os passos
 * com o botão que conecta. Quem reconecta (`known`) começa nos passos. Onde a conexão termina no próprio Orvya (o código do
 * Claude), `finish` entra no lugar da espera, como mais uma etapa.
 */
export function ConnectDialog({
  guide: { name, icon, intro, steps },
  phase,
  known,
  onPhase,
  onClose,
  launch,
  waiting,
  finish,
  children,
}: {
  guide: ConnectGuide;
  phase: ConnectPhase;
  known?: boolean;
  onPhase: (phase: ConnectPhase) => void;
  /** Fecha sem conectar; na espera, desiste da tentativa. */
  onClose: () => void;
  /** O botão dos passos. Chamado no próprio clique: é ele que abre a janela do serviço. */
  launch: { label?: string; loading?: boolean; disabled?: boolean; run: () => void };
  waiting?: { text: string; canceling?: boolean; reopen: () => void };
  finish?: {
    title: string;
    content: ReactNode;
    label: string;
    loading?: boolean;
    disabled?: boolean;
    run: () => void;
  };
  /** O que vem depois dos passos: um campo, um aviso. */
  children?: ReactNode;
}) {
  const formId = useId();
  if (!phase) return null;
  const total = finish ? 3 : 2;
  const mark = (step: number) => !known && <StepMark step={step} total={total} />;

  if (phase === 'intro')
    return (
      <Modal
        open
        size="medium"
        onClose={onClose}
        title={<StageTitle icon={icon}>{name}</StageTitle>}
        footer={
          <ModalActions
            start={mark(1)}
            onCancel={onClose}
            confirmLabel="Continuar"
            onConfirm={() => onPhase('steps')}
          />
        }
      >
        <Stage scene={intro.scene} lead={intro.lead}>
          <Facts facts={intro.facts} />
        </Stage>
      </Modal>
    );

  if (phase === 'waiting' && finish)
    return (
      <Modal
        open
        size="medium"
        onClose={onClose}
        dismissible={!finish.loading}
        title={<StageTitle icon={icon}>{finish.title}</StageTitle>}
        footer={
          <ModalActions
            start={mark(3)}
            onCancel={onClose}
            cancelDisabled={finish.loading}
            confirmLabel={finish.label}
            form={formId}
            loading={finish.loading}
            disabled={finish.disabled}
          />
        }
      >
        <form
          id={formId}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!finish.loading && !finish.disabled) finish.run();
          }}
        >
          {finish.content}
        </form>
      </Modal>
    );

  if (phase === 'waiting' && waiting)
    return (
      <Modal
        open
        size="medium"
        onClose={onClose}
        title={<StageTitle icon={icon}>Conclua a conexão na janela do {name}</StageTitle>}
        footer={
          <ModalActions
            start={mark(2)}
            onCancel={onClose}
            cancelLoading={waiting.canceling}
            confirmLabel="Abrir de novo"
            onConfirm={waiting.reopen}
          />
        }
      >
        <Stage scene={steps.scene} lead={`${waiting.text} Esta tela segue sozinha quando você terminar.`}>
          <p className="m-0 text-sm text-muted-foreground">
            Não encontrou a janela? Ela pode ter ficado atrás desta.
          </p>
        </Stage>
      </Modal>
    );

  return (
    <Modal
      open
      size="medium"
      onClose={onClose}
      dismissible={!launch.loading}
      title={<StageTitle icon={icon}>{name}</StageTitle>}
      footer={
        <ModalActions
          start={mark(2)}
          onCancel={known ? onClose : () => onPhase('intro')}
          cancelLabel={known ? 'Cancelar' : 'Voltar'}
          cancelDisabled={launch.loading}
          confirmLabel={launch.label ?? `Continuar no ${name}`}
          loading={launch.loading}
          disabled={launch.disabled}
          onConfirm={launch.run}
        />
      }
    >
      <Stage scene={steps.scene} lead={steps.lead}>
        <Facts ordered label="Passos da conexão" facts={steps.facts} />
        {children}
        {!!steps.notes?.length && (
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-xs text-muted-foreground">
            {steps.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </Stage>
    </Modal>
  );
}
