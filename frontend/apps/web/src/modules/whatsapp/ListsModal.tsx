import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Checkbox, Modal, ModalActions } from '@orvya/ui';
import { usePerms } from '@/lib/auth';
import { useTags } from '@/modules/tags/api';
import { TagDot } from '@/modules/tags/TagChips';
import type { Conversation } from './api';

/** "Adicionar à lista": as listas são as etiquetas do escritório, e a conversa pode estar em várias. */
export function ListsModal({
  conversation,
  loading,
  onSave,
  onClose,
}: {
  conversation: Conversation;
  loading: boolean;
  onSave: (tagIds: string[]) => void;
  onClose: () => void;
}) {
  const perms = usePerms();
  const tags = useTags();
  const [chosen, setChosen] = useState(() => conversation.lists.map((l) => l.id));
  const list = tags.data ?? [];
  return (
    <Modal
      open
      size="narrow"
      className="wa-dialog"
      onClose={onClose}
      title="Adicionar à lista"
      footer={
        <ModalActions
          onCancel={onClose}
          cancelDisabled={loading}
          confirmLabel="Salvar"
          disabled={!list.length}
          loading={loading}
          onConfirm={() => onSave(chosen.filter((id) => list.some((tag) => tag.id === id)))}
        />
      }
    >
      <p className="mt-0 text-sm text-muted-foreground">
        As listas são as etiquetas do escritório e aparecem para todos que atendem este número.
      </p>
      {tags.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : (
        <div role="group" aria-label="Listas" className="flex max-h-72 flex-col gap-2 overflow-y-auto">
          {list.map((tag) => (
            <Checkbox
              key={tag.id}
              label={
                <span className="inline-flex items-center gap-1.5">
                  <TagDot color={tag.color} />
                  {tag.name}
                </span>
              }
              checked={chosen.includes(tag.id)}
              disabled={loading}
              onCheckedChange={(checked) =>
                setChosen((now) => (checked === true ? [...now, tag.id] : now.filter((id) => id !== tag.id)))
              }
            />
          ))}
          {!list.length && <p className="m-0 text-sm text-muted-foreground">Nenhuma etiqueta cadastrada.</p>}
        </div>
      )}
      {perms.can('admin.access') && (
        <p className="mb-0 text-sm">
          <Link to="/app/config/tags" className="text-primary-text hover:text-primary-text-hover">
            Cadastrar etiquetas
          </Link>
        </p>
      )}
    </Modal>
  );
}
