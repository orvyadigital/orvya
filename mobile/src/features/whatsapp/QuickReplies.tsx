import { cleanShortcut, fileProblem, matchReplies, SHORTCUT_MAX } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { SearchField, TextArea, TextField } from '@/components/Field';
import { Icon } from '@/components/Icon';
import type { MenuContent } from '@/components/Menu';
import { Row, RowText } from '@/components/Row';
import { Sheet } from '@/components/Sheet';
import { EmptyState, ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirm } from '@/lib/dialogs';
import { appendFile, pickDocuments, type PickedFile } from '@/lib/files';
import { colors, space } from '@/theme';
import { keys, useQuickReplies } from './api';
import { FormattedText } from './FormattedText';
import type { QuickReply } from './types';

const BODY_MAX = 4000;
const SHORTCUT = /^[\p{L}\p{N}_.-]+$/u;
const VARIABLES = [
  { token: '{{cliente.nome}}', label: 'Nome do cliente', sample: 'Maria Souza' },
  { token: '{{processo.titulo}}', label: 'Título do processo', sample: 'Ação de cobrança' },
  { token: '{{processo.numero}}', label: 'Número do processo', sample: '0000000-00.0000.0.00.0000' },
  { token: '{{escritorio.nome}}', label: 'Nome do escritório', sample: 'Nome do escritório' },
  { token: '{{data.hoje}}', label: 'Data de hoje', sample: new Date().toLocaleDateString('pt-BR') },
];

/** O que abre o formulário: uma nova (com o atalho digitado na conversa ou o texto de uma mensagem) ou uma existente. */
export interface ReplyDraft {
  reply?: QuickReply;
  shortcut?: string;
  body?: string;
}

export const replyName = ({ shortcut, name }: QuickReply) => (shortcut ? `/${shortcut}` : name);

const refresh = (client: ReturnType<typeof useQueryClient>) => {
  void client.invalidateQueries({ queryKey: keys.quickReplies });
  void client.invalidateQueries({ queryKey: ['messages', 'templates'] });
};

/** As respostas rápidas do escritório, sem sair da conversa: usar, criar, editar, duplicar e excluir. */
export function QuickRepliesSheet({
  open,
  onClose,
  onUse,
}: {
  open: boolean;
  onClose: () => void;
  /** Põe a resposta na caixa. */
  onUse: (reply: QuickReply) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const canCreate = !perms.readOnly && perms.can('records.create');
  const replies = useQuickReplies(open);
  const [term, setTerm] = useState('');
  const [editing, setEditing] = useState<ReplyDraft | null>(null);
  const items = matchReplies(replies.data ?? [], term.trim().replace(/^\//, ''));
  const remove = async (reply: QuickReply) => {
    const confirmed = await confirm({
      title: 'Excluir resposta rápida?',
      message: `${replyName(reply)} sai para todo o escritório. As mensagens já enviadas continuam.`,
      confirmLabel: 'Excluir',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await api.del(`/quick-replies/${reply.id}`);
      toast.success('Resposta rápida excluída.');
    } catch (error) {
      toast.error(error);
    }
    refresh(client);
  };
  const menuOf = (reply: QuickReply): MenuContent => ({
    actions: [
      {
        label: 'Editar',
        icon: 'edit',
        hidden: !canCreate || !reply.canEdit,
        onPress: () => setEditing({ reply }),
      },
      {
        label: 'Duplicar',
        icon: 'clone',
        hidden: !canCreate,
        onPress: () =>
          setEditing({
            shortcut: cleanShortcut(`${(reply.shortcut ?? reply.name).slice(0, SHORTCUT_MAX - 2)}-2`),
            body: reply.body,
          }),
      },
      {
        label: 'Excluir',
        icon: 'trash-alt',
        destructive: true,
        hidden: !canCreate || !reply.canEdit,
        onPress: () => void remove(reply),
      },
    ],
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => setTerm('')}
      tall
      title="Respostas rápidas"
      description="São do escritório inteiro. Na conversa, digite / para usar."
      footer={
        canCreate && (
          <Button
            title="Nova resposta rápida"
            icon="plus"
            size="lg"
            style={styles.fill}
            onPress={() => setEditing({})}
          />
        )
      }
    >
      <SearchField value={term} onSearch={setTerm} label="Pesquisar" style={styles.search} />
      <FlatList
        data={items}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item, index }) => (
          <Row
            last={index === items.length - 1}
            menu={menuOf(item)}
            onPress={() => {
              onUse(item);
              onClose();
            }}
            accessibilityHint="Coloca o texto na caixa de mensagem"
            trailing={
              <>
                {item.attachment && (
                  <Icon name="paperclip" size="small" color={colors.muted} label="Com anexo" />
                )}
                <IconButton
                  small
                  variant="plain"
                  icon="ellipsis-h"
                  label={`Opções de ${replyName(item)}`}
                  menu={menuOf(item)}
                />
              </>
            }
          >
            <Text variant="strong" numberOfLines={1}>
              {replyName(item)}
            </Text>
            <RowText muted lines={2}>
              {item.body || (item.attachment?.name ?? '')}
            </RowText>
          </Row>
        )}
        ListEmptyComponent={
          replies.error ? (
            <ErrorState compact error={replies.error} onRetry={() => void replies.refetch()} />
          ) : replies.isPending ? (
            <ActivityIndicator color={colors.muted} style={styles.message} />
          ) : (
            <EmptyState
              compact
              title={term.trim() ? 'Nenhuma resposta encontrada' : 'Nenhuma resposta rápida'}
              description={term.trim() ? undefined : 'Guarde os textos que o escritório mais repete.'}
            />
          )
        }
      />
      <QuickReplyForm draft={editing} onClose={() => setEditing(null)} />
    </Sheet>
  );
}

const EMPTY = { shortcut: '', body: '' };

/** Cria ou edita uma resposta rápida. Fechada com `draft` nulo. */
export function QuickReplyForm({ draft, onClose }: { draft: ReplyDraft | null; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const [shown, setShown] = useState<ReplyDraft | null>(null);
  const [{ shortcut, body }, setFields] = useState(EMPTY);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [removed, setRemoved] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const caret = useRef<{ start: number; end: number } | null>(null);
  if (draft && draft !== shown) {
    const { reply } = draft;
    setShown(draft);
    setFields({
      shortcut: reply ? (reply.shortcut ?? cleanShortcut(reply.name)) : cleanShortcut(draft.shortcut ?? ''),
      body: (reply?.body ?? draft.body ?? '').slice(0, BODY_MAX),
    });
    setFile(null);
    setRemoved(false);
    setErrors({});
  }
  const reply = shown?.reply;
  const kept = !file && !removed ? reply?.attachment : null;
  const preview = VARIABLES.reduce((text, { token, sample }) => text.split(token).join(sample), body.trim());
  const change = (patch: Partial<typeof EMPTY>) => setFields((now) => ({ ...now, ...patch }));

  const insert = (token: string) => {
    const { start, end } = caret.current ?? { start: body.length, end: body.length };
    change({ body: (body.slice(0, start) + token + body.slice(end)).slice(0, BODY_MAX) });
    caret.current = { start: start + token.length, end: start + token.length };
  };
  const attach = async () => {
    try {
      const [picked] = await pickDocuments({ multiple: false });
      if (!picked) return;
      const problem = fileProblem({ name: picked.name, size: picked.size, type: picked.mime });
      if (problem) toast.error(problem);
      else setFile(picked);
    } catch (error) {
      toast.error(error);
    }
  };
  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('shortcut', shortcut);
      form.append('body', body.trim());
      if (removed && !file) form.append('removeAttachment', '1');
      if (file) appendFile(form, 'file', file);
      return api.upload<QuickReply>(
        reply ? `/quick-replies/${reply.id}` : '/quick-replies',
        form,
        file?.size ?? 0,
      );
    },
    onSuccess: () => {
      refresh(client);
      toast.success(`Resposta rápida /${shortcut} salva.`);
      onClose();
    },
    onError: (error) => {
      const fields = error instanceof ApiError ? error.fieldErrors : {};
      setErrors(fields);
      if (!Object.keys(fields).length) toast.error(error);
    },
  });
  const submit = () => {
    const next: Record<string, string> = {};
    if (!shortcut) next.shortcut = 'Obrigatório';
    else if (!SHORTCUT.test(shortcut)) next.shortcut = 'Use letras, números, hífen, ponto ou sublinhado.';
    if (!body.trim() && !file && !kept) next.body = 'Escreva a mensagem ou anexe um arquivo.';
    setErrors(next);
    if (!Object.keys(next).length) save.mutate();
  };
  return (
    <Sheet
      open={!!draft}
      onClose={onClose}
      onClosed={() => setShown(null)}
      locked={save.isPending}
      tall
      title={reply ? 'Editar resposta rápida' : 'Nova resposta rápida'}
      footer={
        <Button title="Salvar" size="lg" style={styles.fill} loading={save.isPending} onPress={submit} />
      }
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        <TextField
          label="Atalho"
          required
          prefix="/"
          value={shortcut}
          maxLength={SHORTCUT_MAX}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="boasvindas"
          hint="Sem espaço. Cada atalho é único no escritório."
          error={errors.shortcut}
          onChangeText={(text) => change({ shortcut: cleanShortcut(text) })}
        />
        <TextArea
          label="Mensagem"
          required
          value={body}
          maxLength={BODY_MAX}
          error={errors.body}
          onChangeText={(text) => change({ body: text })}
          onSelectionChange={({ nativeEvent }) => {
            caret.current = nativeEvent.selection;
          }}
        />
        <View style={styles.tools}>
          <Button
            size="sm"
            variant="neutral"
            icon="brackets-curly"
            title="Dados do cliente"
            menu={{
              actions: VARIABLES.map(({ token, label }) => ({ label, onPress: () => insert(token) })),
            }}
          />
          <Button
            size="sm"
            variant="neutral"
            icon="paperclip"
            title={file || kept ? 'Trocar anexo' : 'Anexar arquivo'}
            onPress={() => void attach()}
          />
        </View>
        {(file || kept) && (
          <View style={styles.file}>
            <Icon name="paperclip" size="small" color={colors.muted} />
            <Text numberOfLines={1} style={styles.fill}>
              {file?.name ?? kept?.name ?? ''}
            </Text>
            <IconButton
              small
              variant="plain"
              icon="times"
              label="Tirar o anexo"
              onPress={() => (file ? setFile(null) : setRemoved(true))}
            />
          </View>
        )}
        {!!preview && (
          <View style={styles.previewArea}>
            <Text variant="small" tone="muted">
              Prévia, com dados de exemplo
            </Text>
            <View style={styles.preview}>
              <FormattedText text={preview} />
            </View>
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  message: { padding: space.xl },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.lg },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  file: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  previewArea: { gap: space.sm },
  preview: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
    padding: space.md,
    borderRadius: 17,
    borderCurve: 'continuous',
    backgroundColor: colors.primary100,
  },
});
