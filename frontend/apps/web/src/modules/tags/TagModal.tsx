import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { TAGGED_KEYS, tagsKey, type Tag } from './api';
import { NameColorModal } from './NameColorModal';

/** Cadastro e edição de uma etiqueta: nome curto e cor da paleta. */
export function TagModal({ tag, onClose }: { tag?: Tag; onClose: () => void }) {
  const qc = useQueryClient();
  return (
    <NameColorModal
      initial={tag}
      title={tag ? 'Editar etiqueta' : 'Nova etiqueta'}
      inputId="tag-name"
      hint="Ex.: VIP, Indicação, Inadimplente."
      savingText={tag ? 'Salvando etiqueta…' : 'Cadastrando etiqueta…'}
      savedText={tag ? 'Etiqueta atualizada.' : 'Etiqueta cadastrada.'}
      save={(values) => (tag ? api.put(`/tags/${tag.id}`, values) : api.post('/tags', values))}
      onSaved={() => {
        void qc.invalidateQueries({ queryKey: tagsKey });
        // Listas e fichas mostram o nome e a cor da etiqueta.
        for (const key of Object.values(TAGGED_KEYS)) void qc.invalidateQueries({ queryKey: [key] });
      }}
      onClose={onClose}
    />
  );
}
