import { cleanShortcut, fileProblem, replyMax, replyTooLong, SHORTCUT_MAX } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { IconButton } from '@/components/Button';
import { CardAction } from '@/components/FieldCard';
import { Confirm } from '@/components/FormScreen';
import { floatingIcons } from '@/components/Header';
import { Glyph, Icon, type IconName } from '@/components/Icon';
import { Menu, type MenuContent } from '@/components/Menu';
import { Row } from '@/components/Row';
import { Sheet } from '@/components/Sheet';
import { EmptyState, ErrorState } from '@/components/States';
import { Block, Divider } from '@/components/Surface';
import { SwipeRow } from '@/components/SwipeRow';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { shrinkPhoto } from '@/features/assistente/readFile';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirm, confirmDiscard } from '@/lib/dialogs';
import { appendFile, pickDocuments, pickMedia, type PickedFile } from '@/lib/files';
import { colors, size, space, typography } from '@/theme';
import { keys, useQuickReplies } from './api';
import { InfoGroup, InfoScreen } from './InfoParts';
import type { QuickReply } from './types';

const BODY_MAX = replyMax(false);
const MAX_PHOTO_BYTES = 5 * 1_048_576;
const SHORTCUT = /^[\p{L}\p{N}_.-]+$/u;
const VARIABLES = [
  { token: '{{cliente.nome}}', label: 'Nome do cliente' },
  { token: '{{processo.titulo}}', label: 'Título do processo' },
  { token: '{{processo.numero}}', label: 'Número do processo' },
  { token: '{{escritorio.nome}}', label: 'Nome do escritório' },
  { token: '{{data.hoje}}', label: 'Data de hoje' },
];

/** O que abre o formulário: uma nova (com o atalho digitado na conversa ou o texto de uma mensagem) ou uma existente. */
export interface ReplyDraft {
  reply?: QuickReply;
  shortcut?: string;
  body?: string;
}

/** O atalho, sem a barra, como o WhatsApp o mostra. */
export const replyName = ({ shortcut, name }: QuickReply) => shortcut || name;

/** Abre a tela em que elas são criadas, editadas e excluídas. */
export const manageReplies = () => router.push('/conversas/respostas' as Href);

const refresh = (client: ReturnType<typeof useQueryClient>) => {
  void client.invalidateQueries({ queryKey: keys.quickReplies });
  void client.invalidateQueries({ queryKey: ['messages', 'templates'] });
};

/** Pergunta e exclui. `true` quando ela saiu. */
function useRemoveReply() {
  const client = useQueryClient();
  const toast = useToast();
  return async (reply: QuickReply) => {
    const confirmed = await confirm({
      title: 'Excluir resposta rápida?',
      message: `“${replyName(reply)}” sai para todo o escritório. As mensagens já enviadas continuam.`,
      confirmLabel: 'Excluir',
      destructive: true,
    });
    if (!confirmed) return false;
    try {
      await api.del(`/quick-replies/${reply.id}`);
      toast.success('Resposta rápida excluída.');
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      refresh(client);
    }
  };
}

/**
 * As respostas rápidas do escritório, na tela do WhatsApp Business: num cartão, cada atalho numa etiqueta com o texto embaixo.
 * O toque edita, arrastar para a esquerda exclui e o "+" cria.
 */
export function QuickRepliesScreen() {
  const perms = usePerms();
  const canCreate = !perms.readOnly && perms.can('records.create');
  const replies = useQuickReplies();
  const remove = useRemoveReply();
  const [editing, setEditing] = useState<ReplyDraft | null>(null);
  const items = replies.data ?? [];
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
            shortcut: cleanShortcut(`${replyName(reply).slice(0, SHORTCUT_MAX - 2)}-2`),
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
    <InfoScreen
      title="Respostas rápidas"
      onRefresh={() => replies.refetch()}
      action={
        canCreate ? { title: 'Nova resposta rápida', icon: 'plus', onPress: () => setEditing({}) } : undefined
      }
    >
      {items.length > 0 ? (
        <InfoGroup footer="Crie atalhos para as mensagens que o escritório mais envia. Na conversa, digite “/” e escolha o atalho na lista.">
          {items.map((reply, index) => {
            const own = canCreate && reply.canEdit;
            return (
              <SwipeRow
                key={reply.id}
                enabled={own}
                trailing={[
                  {
                    label: 'Excluir',
                    icon: 'trash-alt',
                    color: colors.danger,
                    onPress: () => void remove(reply),
                  },
                ]}
              >
                <Row
                  last={index === items.length - 1}
                  menu={menuOf(reply)}
                  onPress={own ? () => setEditing({ reply }) : undefined}
                  accessibilityLabel={`${replyName(reply)}: ${reply.body || (reply.attachment?.name ?? '')}`}
                  trailing={
                    reply.attachment && (
                      <Icon name="paperclip" size="small" color={colors.muted} label="Com anexo" />
                    )
                  }
                >
                  <View style={styles.reply}>
                    <View style={styles.tag}>
                      <Text variant="input" tone="inverse" numberOfLines={1}>
                        {replyName(reply)}
                      </Text>
                    </View>
                    <Text variant="input" numberOfLines={2}>
                      {reply.body || (reply.attachment?.name ?? '')}
                    </Text>
                  </View>
                </Row>
              </SwipeRow>
            );
          })}
        </InfoGroup>
      ) : replies.error ? (
        <ErrorState error={replies.error} onRetry={() => void replies.refetch()} />
      ) : replies.isPending ? (
        <ActivityIndicator color={colors.muted} style={styles.loading} />
      ) : (
        <EmptyState
          title="Nenhuma resposta rápida"
          description="Guarde os textos que o escritório mais repete."
        />
      )}
      <QuickReplyForm draft={editing} onClose={() => setEditing(null)} />
    </InfoScreen>
  );
}

const EMPTY = { shortcut: '', body: '' };

/** Cria ou edita uma resposta rápida, na folha do WhatsApp Business. Fechada com `draft` nulo. */
export function QuickReplyForm({ draft, onClose }: { draft: ReplyDraft | null; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const remove = useRemoveReply();
  const [shown, setShown] = useState<ReplyDraft | null>(null);
  const [{ shortcut, body }, setFields] = useState(EMPTY);
  /** Como a folha abriu, para saber se há algo a perder ao fechar. */
  const [first, setFirst] = useState(EMPTY);
  const [file, setFile] = useState<PickedFile | null>(null);
  /** A mídia escolhida ainda está chegando: salvar agora a deixaria de fora. */
  const [attaching, setAttaching] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const caret = useRef<{ start: number; end: number } | null>(null);
  if (draft && draft !== shown) {
    const { reply } = draft;
    const fields = {
      shortcut: reply ? (reply.shortcut ?? cleanShortcut(reply.name)) : cleanShortcut(draft.shortcut ?? ''),
      body: (reply?.body ?? draft.body ?? '').slice(0, BODY_MAX),
    };
    setShown(draft);
    setFields(fields);
    setFirst(fields);
    setFile(null);
    setRemoved(false);
    setErrors({});
  }
  const reply = shown?.reply;
  const kept = !file && !removed ? reply?.attachment : null;
  const attached = file?.name ?? kept?.name;
  const change = (patch: Partial<typeof EMPTY>) => {
    setFields((now) => ({ ...now, ...patch }));
    setErrors({});
  };
  const changed = shortcut !== first.shortcut || body !== first.body || !!file || removed;
  const dismiss = async () => {
    if (changed && !(await confirmDiscard())) return;
    onClose();
  };

  const insert = (token: string) => {
    const { start, end } = caret.current ?? { start: body.length, end: body.length };
    change({ body: (body.slice(0, start) + token + body.slice(end)).slice(0, BODY_MAX) });
    caret.current = { start: start + token.length, end: start + token.length };
  };
  const attach = async (pick: () => Promise<PickedFile[]>) => {
    setAttaching(true);
    try {
      const [picked] = await pick();
      if (!picked) return;
      const ready = /^image\/(jpeg|png)$/.test(picked.mime)
        ? await shrinkPhoto(picked, MAX_PHOTO_BYTES)
        : picked;
      const problem = fileProblem({ name: ready.name, size: ready.size, type: ready.mime });
      if (problem) toast.error(problem);
      else {
        setFile(ready);
        setErrors({});
      }
    } catch (error) {
      toast.error(error);
    } finally {
      setAttaching(false);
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
      toast.success(`Resposta rápida “${shortcut}” salva.`);
      onClose();
    },
    onError: (error) => {
      const fields = error instanceof ApiError ? error.fieldErrors : {};
      setErrors(fields);
      if (!Object.keys(fields).length) toast.error(error);
    },
  });
  const submit = () => {
    const tooLong = replyTooLong(body, !!attached);
    if (!SHORTCUT.test(shortcut)) setErrors({ shortcut: 'Use letras, números, hífen, ponto ou sublinhado.' });
    else if (tooLong) setErrors({ body: tooLong });
    else save.mutate();
  };
  return (
    <Sheet
      open={!!draft}
      onClose={() => void dismiss()}
      onClosed={() => setShown(null)}
      locked={save.isPending}
      tall
    >
      <View style={styles.bar}>
        {floatingIcons([
          { icon: 'times', label: 'Cancelar', disabled: save.isPending, onPress: () => void dismiss() },
        ])}
        <Text
          variant="heading"
          align="center"
          numberOfLines={1}
          accessibilityRole="header"
          maxFontSizeMultiplier={1.2}
          style={styles.fill}
        >
          {reply ? 'Editar resposta rápida' : 'Nova resposta rápida'}
        </Text>
        <Confirm
          label="Salvar"
          loading={save.isPending}
          // Cinza enquanto falta o atalho ou o que enviar.
          disabled={attaching || !shortcut || (!body.trim() && !attached)}
          onPress={submit}
        />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        <Group label="Atalho" error={errors.shortcut}>
          <TextInput
            value={shortcut}
            maxLength={SHORTCUT_MAX}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Atalho"
            placeholderTextColor={colors.muted}
            selectionColor={colors.link}
            accessibilityLabel="Atalho"
            onChangeText={(text) => change({ shortcut: cleanShortcut(text) })}
            style={[styles.input, styles.shortcut]}
          />
        </Group>
        <Group label="Mensagem" error={errors.body ?? errors.file}>
          <TextInput
            multiline
            value={body}
            maxLength={BODY_MAX}
            placeholder="Insira a mensagem"
            placeholderTextColor={colors.muted}
            selectionColor={colors.link}
            accessibilityLabel="Mensagem"
            onChangeText={(text) => change({ body: text })}
            onSelectionChange={({ nativeEvent }) => {
              caret.current = nativeEvent.selection;
            }}
            style={[styles.input, styles.body]}
          />
          <Tool
            icon="brackets-curly"
            title="Dados do cliente"
            menu={{ actions: VARIABLES.map(({ token, label }) => ({ label, onPress: () => insert(token) })) }}
          />
          {attached ? (
            <View style={styles.tool}>
              <Icon name="paperclip" color={colors.action} />
              <Text variant="input" numberOfLines={1} style={styles.fill}>
                {attached}
              </Text>
              <IconButton
                small
                variant="plain"
                icon="times"
                label="Tirar o anexo"
                onPress={() => {
                  setFile(null);
                  setRemoved(true);
                }}
              />
              <Line />
            </View>
          ) : (
            <Tool
              icon="shoot"
              title="Anexar mídia"
              loading={attaching}
              menu={{
                actions: [
                  {
                    label: 'Fotos e vídeos',
                    icon: 'image',
                    onPress: () => void attach(() => pickMedia({ limit: 1 })),
                  },
                  {
                    label: 'Arquivo',
                    icon: 'file-alt',
                    onPress: () => void attach(() => pickDocuments({ multiple: false })),
                  },
                ],
              }}
            />
          )}
        </Group>
        {reply && (
          <CardAction
            danger
            label="Excluir resposta rápida"
            disabled={save.isPending}
            onPress={() => void remove(reply).then((gone) => gone && onClose())}
          />
        )}
      </ScrollView>
    </Sheet>
  );
}

/** O nome em cima, o cartão e, embaixo, o que há para corrigir. */
function Group({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Text variant="heading" tone={error ? 'danger' : 'muted'} style={styles.aside}>
        {label}
      </Text>
      <Block style={styles.card}>{children}</Block>
      {!!error && (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite" style={styles.aside}>
          {error}
        </Text>
      )}
    </View>
  );
}

const Line = () => <Divider inset={space.xl} end={space.xl} style={styles.line} />;

/** Uma linha do cartão que abre um menu, com o ícone antes do nome. */
const Tool = ({
  icon,
  title,
  menu,
  loading,
}: {
  icon: IconName;
  title: string;
  menu: MenuContent;
  loading?: boolean;
}) => (
  <Menu menu={menu} disabled={loading} busy={loading} accessibilityLabel={title}>
    <View style={styles.tool}>
      {loading ? (
        <ActivityIndicator size="small" color={colors.action} style={styles.spinner} />
      ) : (
        <Glyph name={icon} size={26} stroke={1.8} color={colors.action} />
      )}
      <Text variant="input">{title}</Text>
      <Line />
    </View>
  </Menu>
);

const CARD = 26;

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  loading: { padding: space.xxl },
  reply: { alignItems: 'flex-start', gap: space.sm, paddingVertical: space.xs },
  tag: {
    maxWidth: '100%',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: colors.gray,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
  },
  fields: { gap: space.xxl, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xxl },
  group: { gap: space.sm },
  aside: { paddingHorizontal: space.xl },
  card: { borderRadius: CARD },
  input: { ...typography.input, color: colors.text, paddingHorizontal: space.xl },
  shortcut: { minHeight: CARD * 2, paddingVertical: space.md },
  body: {
    minHeight: 128,
    maxHeight: 260,
    paddingTop: space.lg,
    paddingBottom: space.md,
    textAlignVertical: 'top',
  },
  tool: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    minHeight: size.touch + space.sm,
    paddingHorizontal: space.xl,
  },
  // Do tamanho do ícone, para o nome não andar.
  spinner: { width: 26, height: 26 },
  line: { position: 'absolute', top: 0, left: 0, right: 0 },
});
