import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { Field, RadioGroup, TextField } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import type { ActivityStatus } from '@/features/atividades/types';
import { TagColorField } from '@/features/configuracoes/etiquetas/TagColorField';
import { api, ApiError } from '@/lib/api';
import { useRefreshAreas } from '@/lib/refresh';
import { space } from '@/theme';
import type { Stage } from './stages';

const SITUATIONS: { value: ActivityStatus; label: string }[] = [
  { value: 'OPEN', label: 'A concluir' },
  { value: 'DONE', label: 'Concluída' },
  { value: 'CANCELED', label: 'Cancelada' },
];

/** Cadastro e edição de um status do quadro. A situação a que ele pertence só se escolhe ao criar. */
export function StageSheet({ stage, onClose }: { stage: Stage | 'new' | null; onClose: () => void }) {
  // Os campos nascem com o status aberto e continuam à vista enquanto a folha se fecha.
  const [shown, setShown] = useState(stage);
  const [opening, setOpening] = useState(0);
  if (stage && stage !== shown) {
    setShown(stage);
    setOpening(opening + 1);
  }
  return <StageForm key={opening} open={!!stage} stage={shown === 'new' ? null : shown} onClose={onClose} />;
}

function StageForm({ open, stage, onClose }: { open: boolean; stage: Stage | null; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefreshAreas();
  const [name, setName] = useState(stage?.name ?? '');
  const [color, setColor] = useState(stage?.color ?? 'blue');
  const [status, setStatus] = useState<ActivityStatus>('OPEN');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) return setError('Obrigatório');
    setSaving(true);
    try {
      if (stage) await api.put(`/crm/stages/${stage.id}`, { name: name.trim(), color });
      else await api.post('/crm/stages', { name: name.trim(), color, status });
      // A atividade aberta também mostra o nome do status.
      void refresh('crm', 'activities');
      toast.success(stage ? 'Status atualizado.' : 'Status adicionado.');
      onClose();
      if (!stage) setName('');
    } catch (failure) {
      if (failure instanceof ApiError) setError(failure.fieldErrors.name);
      toast.error(failure);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={saving}
      title={stage ? 'Editar status' : 'Adicionar status'}
      footer={
        <Button title="Salvar" size="lg" style={styles.fill} loading={saving} onPress={() => void save()} />
      }
    >
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        <TextField
          label="Nome"
          required
          value={name}
          maxLength={40}
          error={error}
          hint="Ex.: Em revisão, Aguardando cliente, Protocolar."
          onChangeText={(text) => {
            setName(text);
            setError(undefined);
          }}
        />
        {!stage && (
          <Field
            label="Situação"
            hint="Como as atividades deste status contam na agenda, nos avisos e nos relatórios. Não muda depois."
          >
            <RadioGroup value={status} onChange={setStatus} options={SITUATIONS} />
          </Field>
        )}
        <TagColorField label="Cor" value={color} onChange={setColor} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fields: { gap: space.xl, paddingHorizontal: space.lg, paddingBottom: space.md },
});
