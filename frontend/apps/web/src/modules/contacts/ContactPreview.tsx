import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Modal } from '@orvya/ui';
import { ContactPeek } from '@/components/RowPeek';
import { TagChips } from '../tags/TagChips';
import { ContactQuickActions } from './ContactQuickActions';
import { docLabel, phoneLabel, type ContactListItem } from './types';

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-baseline justify-between gap-4 py-1 text-sm">
    <dt className="shrink-0 text-muted-foreground">{label}</dt>
    <dd className="m-0 min-w-0 truncate text-right text-foreground">{children}</dd>
  </div>
);

/** Prévia do contato numa gaveta, sem sair da lista: dados de contato, ações rápidas e o que está em aberto com ele. */
export function ContactPreview({ contact: c, onClose }: { contact: ContactListItem; onClose: () => void }) {
  const qc = useQueryClient();
  const href = `/app/contacts/${c.id}`;
  const email = c.emails[0]?.address;
  const doc = docLabel(c.documents);
  return (
    <Modal
      open
      placement="drawer"
      size="narrow"
      onClose={onClose}
      // O selo vem depois do nome, na mesma linha, como na ficha; o nome acessível da gaveta é só o do contato.
      ariaLabel={c.name}
      title={
        <>
          {c.name}{' '}
          <Badge tone={c.isClient ? 'info' : 'neutral'} className="ml-1 align-text-bottom">
            {c.isClient ? 'Cliente' : 'Contato'}
          </Badge>
        </>
      }
      smallTitle
      headerExtra={c.tags?.length ? <TagChips tags={c.tags} max={3} /> : undefined}
      footer={
        <Button asChild>
          <Link to={href}>Abrir ficha</Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <ContactQuickActions
          context={{
            contactId: c.id,
            contactLabel: c.name,
            onSaved: () => void qc.invalidateQueries({ queryKey: ['contacts'] }),
          }}
        />
        <dl className="m-0">
          <Line label="Telefone">{phoneLabel(c.phones[0]) || '—'}</Line>
          <Line label="Email">
            {email ? (
              <a href={`mailto:${email}`} title={email}>
                {email}
              </a>
            ) : (
              '—'
            )}
          </Line>
          {doc && <Line label={c.documents?.cpf ? 'CPF' : 'CNPJ'}>{doc}</Line>}
        </dl>
        <ContactPeek id={c.id} />
      </div>
    </Modal>
  );
}
