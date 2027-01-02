import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '@orvya/ui';
import { contactDocument } from '@orvya/shared';
import { PreviewDrawer, PreviewLine } from '@/components/RecordPreview';
import { ContactPeek } from '@/components/RowPeek';
import { TagChips } from '../tags/TagChips';
import { ContactQuickActions } from './ContactQuickActions';
import { phoneLabel, type ContactListItem } from './types';

/** Prévia do contato numa gaveta, sem sair da lista: dados de contato, ações rápidas e o que está em aberto com ele. */
export function ContactPreview({ contact: c, onClose }: { contact: ContactListItem; onClose: () => void }) {
  const qc = useQueryClient();
  const email = c.emails[0]?.address;
  const doc = contactDocument(c.kind, c.documents);
  return (
    <PreviewDrawer
      name={c.name}
      badge={<Badge tone={c.isClient ? 'info' : 'neutral'}>{c.isClient ? 'Cliente' : 'Contato'}</Badge>}
      extra={c.tags?.length ? <TagChips tags={c.tags} max={3} /> : undefined}
      open={{ label: 'Abrir ficha', to: `/app/contacts/${c.id}` }}
      onClose={onClose}
    >
      <ContactQuickActions
        context={{
          contactId: c.id,
          contactLabel: c.name,
          onSaved: () => void qc.invalidateQueries({ queryKey: ['contacts'] }),
        }}
      />
      <dl className="m-0">
        <PreviewLine label="Telefone">{phoneLabel(c.phones[0]) || '—'}</PreviewLine>
        <PreviewLine label="Email">
          {email ? (
            <a href={`mailto:${email}`} title={email}>
              {email}
            </a>
          ) : (
            '—'
          )}
        </PreviewLine>
        {doc.value && <PreviewLine label={doc.label}>{doc.value}</PreviewLine>}
      </dl>
      <ContactPeek id={c.id} />
    </PreviewDrawer>
  );
}
