import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { OptionRow } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { Text } from '@/components/Text';
import { useTags } from '@/features/etiquetas/api';
import { TagDot } from '@/features/etiquetas/TagDot';
import { usePerms } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { colors, space } from '@/theme';
import type { Conversation } from './types';

/** Em que listas a conversa entra. As listas são as etiquetas do escritório. */
export function ListsSheet({
  conversation,
  onClose,
  onSave,
}: {
  /** `null`: a folha fica fechada. */
  conversation: Conversation | null;
  onClose: () => void;
  /** Devolve se deu certo; com erro, a folha segue aberta. */
  onSave: (conversation: Conversation, tagIds: string[]) => Promise<boolean>;
}) {
  const perms = usePerms();
  const tags = useTags(!!conversation);
  const [chosen, setChosen] = useState<string[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = conversation?.id ?? null;
  if (id !== shown) {
    setShown(id);
    if (conversation) setChosen(conversation.lists.map((tag) => tag.id));
  }
  const list = tags.data ?? [];
  const save = async () => {
    if (!conversation) return;
    setSaving(true);
    // Uma etiqueta excluída nesse meio-tempo não volta para o servidor.
    const saved = await onSave(
      conversation,
      chosen.filter((tagId) => list.some((tag) => tag.id === tagId)),
    );
    setSaving(false);
    if (saved) onClose();
  };
  return (
    <Sheet
      open={!!conversation}
      onClose={onClose}
      locked={saving}
      title="Adicionar à lista"
      description="As listas são as etiquetas do escritório e aparecem para todos que atendem este número."
      footer={
        list.length ? (
          <Button title="Salvar" size="lg" loading={saving} style={styles.fill} onPress={() => void save()} />
        ) : perms.can('admin.access') && tags.data ? (
          <Button
            title="Cadastrar etiquetas"
            size="lg"
            style={styles.fill}
            onPress={() => {
              onClose();
              router.push('/configuracoes/etiquetas');
            }}
          />
        ) : undefined
      }
    >
      <ScrollView bounces={false}>
        {list.map((tag, index) => (
          <OptionRow
            key={tag.id}
            label={tag.name}
            leading={<TagDot color={tag.color} />}
            last={index === list.length - 1}
            selected={chosen.includes(tag.id)}
            onPress={() =>
              setChosen((now) =>
                now.includes(tag.id) ? now.filter((other) => other !== tag.id) : [...now, tag.id],
              )
            }
          />
        ))}
        {!list.length && (
          <View style={styles.message}>
            {tags.isPending ? (
              <ActivityIndicator color={colors.muted} />
            ) : (
              <Text tone="muted" align="center">
                {tags.error ? errorMessage(tags.error) : 'Nenhuma etiqueta cadastrada.'}
              </Text>
            )}
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  message: { padding: space.xl },
});
