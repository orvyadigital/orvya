import { useId, type ReactNode } from 'react';
import { Button, FormModal, Modal, useToast } from '@orvya/ui';
import { api } from '@/lib/api';
import { odsData, useOds, type OdsQuery } from '../client';

// Peças das páginas de Planos e de Origem do ODSign.

/** Mês "aaaa-mm" por extenso ("Dezembro de 2026") ou abreviado ("Dez. de 2026"). */
export function monthLabel(month: string, size: 'long' | 'short' = 'long') {
  const [year, m] = month.split('-').map(Number);
  const label = new Date(year, m - 1, 1).toLocaleDateString('pt-BR', { month: size, year: 'numeric' });
  return label[0].toUpperCase() + label.slice(1);
}

/** O erro de um campo de lista: o dela ou o do primeiro item recusado (`plan_ids.0`). */
export const listError = (errors: Record<string, string>, key: string): string | undefined =>
  errors[key] ?? Object.entries(errors).find(([k]) => k.startsWith(`${key}.`))?.[1];

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
/** A busca de uma lista que já veio inteira: sem diferença de acento nem de maiúscula; vazia, tudo serve. */
export const matches = (search: string, ...texts: (string | null | undefined)[]) =>
  !search.trim() || texts.some((text) => !!text && fold(text).includes(fold(search.trim())));

/** Campo de número em branco vai como nulo (sem limite). */
export const numberOrNull = (value: string) => (value.trim() === '' ? null : Number(value));

/** Baixa um arquivo gerado pelo ODSign; `name` é o nome dele no computador. */
export function DownloadButton({
  path,
  query,
  name,
  label,
  size,
}: {
  path: string;
  query?: OdsQuery;
  name: string;
  label: string;
  size?: 'sm';
}) {
  const toast = useToast();
  return (
    <Button
      variant="outline"
      size={size}
      onClick={() =>
        toast
          .promise(api.download(odsData(path), query, name), {
            loading: 'Gerando o arquivo…',
            success: 'Arquivo baixado.',
          })
          .catch(() => undefined)
      }
    >
      {label}
    </Button>
  );
}

/** Bloco de um cadastro longo: título, explicação e campos, com divisória entre um e outro. */
export function FormSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 border-0 border-t border-solid border-border pt-5 first:border-t-0 first:pt-0"
    >
      <div>
        <h3 id={id} className="m-0 text-sm font-semibold">
          {title}
        </h3>
        {hint && <p className="m-0 mt-1 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Rótulo de um interruptor com a explicação embaixo. */
export const SwitchText = ({ label, hint }: { label: string; hint: string }) => (
  <span className="flex flex-col gap-0.5">
    <span>{label}</span>
    <span className="text-xs text-muted-foreground">{hint}</span>
  </span>
);

/**
 * Gaveta de cadastro. Quem só consulta vê os mesmos dados com os campos travados e sem o botão de salvar. `after` fica
 * fora da trava (ex.: o link para copiar).
 */
export function RecordDrawer({
  title,
  confirmLabel,
  loading,
  onSave,
  onClose,
  children,
  after,
}: {
  title: string;
  confirmLabel: string;
  loading: boolean;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
  after?: ReactNode;
}) {
  const { canWrite } = useOds();
  if (canWrite)
    return (
      <FormModal
        open
        placement="drawer"
        onClose={onClose}
        title={title}
        confirmLabel={confirmLabel}
        onConfirm={onSave}
        loading={loading}
      >
        {children}
        {after}
      </FormModal>
    );
  return (
    <Modal
      open
      placement="drawer"
      onClose={onClose}
      title={title}
      footer={
        <Button variant="outline" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <fieldset disabled className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          {children}
        </fieldset>
        {after}
      </div>
    </Modal>
  );
}

/** Nome do registro que abre a gaveta dele. */
export const OpenButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    className="max-w-full cursor-pointer border-0 bg-transparent p-0 text-left text-sm font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
  >
    {children}
  </button>
);
