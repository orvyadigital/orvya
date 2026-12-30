import {
  fileSize,
  findSlash,
  matchReplies,
  missingVariables,
  variableLabel,
  type Slash,
} from '@orvya/shared/whatsapp';
import { useMutation } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeOut, ReduceMotion, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import type { TextInputRef } from '@/components/Field';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { Icon } from '@/components/Icon';
import { Menu } from '@/components/Menu';
import { PressScale } from '@/components/PressScale';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { previewFile } from '@/lib/files';
import { haptics } from '@/lib/haptics';
import { useBackClose } from '@/lib/useBackClose';
import { alpha, colors, column, radius, size, space, typography } from '@/theme';
import { useQuickReplies } from './api';
import { canShowDocument, DocumentView } from './DocumentView';
import { extensionOf } from './FileBadge';
import { Bar, Player } from './MediaViewer';
import { PlayMark } from './MessageMedia';
import type { ReplyDraft } from './QuickReplies';
import { ReplyList } from './ReplyList';
import { applyEdit, caretAfter, type Selection } from './textInput';
import type { QuickReply } from './types';
import { MAX_CAPTION, type Stage, type StageItem } from './useStage';
import { hasCover, usePdfCover } from './usePdfCover';
import { SendIcon } from './VoiceBar';

const ANDROID = Platform.OS === 'android';
/** A miniatura embaixo do arquivo grande. */
const THUMB = 48;

const isKind = ({ file }: StageItem, kind: 'image' | 'video') => !!file?.mime.startsWith(`${kind}/`);

/** O que impede o envio da legenda, ou `null`. */
function problemOf(caption: string): string | null {
  const missing = missingVariables(caption);
  const length = caption.trim().length;
  return missing.length
    ? `Complete antes de enviar: ${missing.map(variableLabel).join(', ')}.`
    : length > MAX_CAPTION
      ? `A legenda tem ${length.toLocaleString('pt-BR')} caracteres; o limite é ${MAX_CAPTION.toLocaleString('pt-BR')}.`
      : null;
}

/**
 * Conferir antes de enviar, como no WhatsApp: cobre a conversa com o arquivo grande, a legenda dele, as miniaturas, para quem é
 * e o enviar. Passa de um arquivo para outro com o dedo; tocar de novo na miniatura escolhida tira o arquivo. Cada um sai numa
 * mensagem, com a própria legenda.
 */
export function SendStage({
  conversationId,
  contactName,
  stage,
  onCreateReply,
  onSend,
}: {
  conversationId: string;
  contactName: string;
  stage: Stage;
  onCreateReply: (draft: ReplyDraft) => void;
  onSend: () => void;
}) {
  const { items, captionOf, write } = stage;
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const pages = useRef<FlatList<StageItem>>(null);
  const input = useRef<TextInputRef>(null);
  const [width, setWidth] = useState(window.width);
  const [index, setIndex] = useState(0);
  const [slash, setSlash] = useState<Slash | null>(null);
  // A tela das respostas rápidas abre por cima desta, e a hora e a bateria voltam à cor delas.
  const focused = useIsFocused();
  const replies = useQuickReplies();
  // O último saiu, ou a lista encurtou: vale o que ficou no fim.
  const at = Math.min(index, items.length - 1);
  const current = items[at];
  const caption = captionOf(current.id);
  const problem = problemOf(caption);
  useBackClose(true, stage.close);

  const show = (next: number) => {
    setIndex(next);
    setSlash(null);
    pages.current?.scrollToOffset({ offset: next * width, animated: true });
  };
  const onChangeText = (next: string) => {
    write(current.id, next);
    setSlash(findSlash(next, caretAfter(caption, next)));
  };
  const insert = useMutation({
    mutationFn: async ({ reply }: { reply: QuickReply; to: Selection & { id: string; before: string } }) =>
      /\{\{/.test(reply.body)
        ? (
            await api.post<{ body: string }>(`/whatsapp/conversations/${conversationId}/fill`, {
              body: reply.body,
            })
          ).body
        : reply.body,
    onSuccess: (body, { reply, to }) => {
      // A legenda mudou enquanto os dados chegavam: não escreve por cima do que a pessoa digitou.
      if (captionOf(to.id) !== to.before) return;
      write(to.id, applyEdit(to.before, { from: to.start, to: to.end, insert: body }));
      // A legenda é só texto: o anexo da resposta não tem como ir junto com o arquivo da pessoa.
      if (reply.attachment) toast.info('Só o texto da resposta rápida entrou. O anexo dela não vai junto.');
      input.current?.focus();
    },
    onError: (error) => void toast.error(error),
  });
  const choose = (reply: QuickReply, { start, end }: Selection) => {
    if (insert.isPending) return;
    // O cursor guardado pode ser o da legenda de outro arquivo.
    const room = caption.length;
    insert.mutate({
      reply,
      to: { start: Math.min(start, room), end: Math.min(end, room), id: current.id, before: caption },
    });
    setSlash(null);
  };
  const send = () => {
    if (insert.isPending) return;
    const wrong = items.findIndex(({ id }) => problemOf(captionOf(id)) || captionOf(id).trim() === '/');
    if (wrong >= 0) return show(wrong);
    haptics.tap();
    onSend();
  };
  const more = {
    actions: [
      { label: 'Fotos e vídeos', icon: 'image' as const, onPress: stage.gallery },
      { label: 'Câmera', icon: 'camera' as const, onPress: stage.camera },
      { label: 'Arquivo', icon: 'paperclip' as const, onPress: stage.files },
      { label: 'Documento do Orvya', icon: 'folder' as const, onPress: stage.browse },
    ],
  };

  return (
    <Animated.View
      entering={SlideInDown.duration(280).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(160).reduceMotion(ReduceMotion.System)}
      accessibilityViewIsModal
      onAccessibilityEscape={stage.close}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={styles.screen}
    >
      {focused && <StatusBar style="light" />}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={[styles.top, { paddingTop: insets.top + space.xs }]}>
          <Bar icon="times" label="Descartar arquivos" onPress={stage.close} />
          <View style={styles.titles}>
            <Text variant="strong" tone="inverse" align="center" numberOfLines={1}>
              {isKind(current, 'image') || isKind(current, 'video')
                ? items.length > 1
                  ? `${at + 1} de ${items.length}`
                  : ''
                : current.name}
            </Text>
            {!isKind(current, 'image') && !isKind(current, 'video') && (
              <Text variant="small" tone="inverse" align="center" numberOfLines={1}>
                {[current.size != null && fileSize(current.size), extensionOf(current.name)?.toLowerCase()]
                  .filter(Boolean)
                  .join(' • ')}
              </Text>
            )}
          </View>
          <Bar icon="trash-alt" label={`Tirar ${current.name}`} onPress={() => stage.remove(current.id)} />
        </View>
        <FlatList
          ref={pages}
          data={items}
          extraData={[at, width]}
          horizontal
          pagingEnabled
          keyExtractor={({ id }) => id}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          getItemLayout={(_data, position) => ({ length: width, offset: width * position, index: position })}
          onMomentumScrollEnd={({ nativeEvent }) => {
            setIndex(Math.max(0, Math.round(nativeEvent.contentOffset.x / width)));
            setSlash(null);
          }}
          renderItem={({ item, index: position }) => (
            <View style={[styles.page, { width }]}>
              <Preview item={item} active={position === at} />
            </View>
          )}
          style={styles.fill}
        />
        <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
          {items.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
              contentContainerStyle={styles.thumbs}
            >
              {items.map((item, position) => (
                <Thumb
                  key={item.id}
                  item={item}
                  current={position === at}
                  onPress={() => (position === at ? stage.remove(item.id) : show(position))}
                />
              ))}
            </ScrollView>
          )}
          {slash && (
            <ReplyList
              query={slash.query}
              options={matchReplies(replies.data ?? [], slash.query)}
              empty={!replies.data?.length}
              maxHeight={window.height * 0.24}
              onChoose={(reply) => choose(reply, slash)}
              onCreate={(shortcut) => onCreateReply({ shortcut })}
              style={styles.replies}
            />
          )}
          {!!problem && (
            <Text variant="small" tone="inverse" align="center" accessibilityLiveRegion="polite">
              {problem}
            </Text>
          )}
          <View style={styles.caption}>
            <Menu
              menu={more}
              disabled={stage.full}
              accessibilityLabel="Adicionar outro arquivo"
              style={[styles.more, stage.full && styles.off]}
            >
              <Icon name="photos-full" size="button" color={colors.inverse} />
            </Menu>
            <TextInput
              ref={input}
              multiline
              value={caption}
              onChangeText={onChangeText}
              placeholder="Adicione uma legenda…"
              placeholderTextColor={alpha(colors.inverse, 0.6)}
              selectionColor={colors.inverse}
              keyboardAppearance="dark"
              maxFontSizeMultiplier={1.4}
              accessibilityLabel="Legenda"
              accessibilityHint="Digite / para usar uma resposta rápida"
              style={styles.input}
            />
          </View>
          <View style={styles.actions}>
            <View style={styles.who}>
              <Text variant="medium" tone="inverse" numberOfLines={1}>
                {contactName}
              </Text>
            </View>
            <PressScale
              to={0.9}
              accessibilityRole="button"
              accessibilityLabel={items.length > 1 ? `Enviar ${items.length} arquivos` : 'Enviar'}
              accessibilityState={{ busy: insert.isPending }}
              onPress={send}
              style={styles.send}
            >
              <SendIcon />
              {items.length > 1 && (
                <View style={styles.count}>
                  <Text variant="tiny" maxFontSizeMultiplier={1}>
                    {String(items.length)}
                  </Text>
                </View>
              )}
            </PressScale>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

/**
 * O arquivo grande: a foto, o vídeo, o documento inteiro, que rola pelas páginas, ou, no que o aparelho não desenha, a primeira
 * página do PDF ou o ícone do tipo.
 */
function Preview({ item, active }: { item: StageItem; active: boolean }) {
  const toast = useToast();
  const { file, name } = item;
  const [unshown, setUnshown] = useState(false);
  const whole = !!file && canShowDocument(name) && !unshown;
  const cover = usePdfCover(
    item.id,
    file && !whole && hasCover(name, file.mime, item.size) ? { uri: file.uri } : null,
  );
  const [broken, setBroken] = useState(false);
  /** Proporção da página, para o papel branco ter o tamanho dela. Até a imagem chegar, a do A4. */
  const [ratio, setRatio] = useState(210 / 297);
  if (file && isKind(item, 'image'))
    return (
      <Image
        source={file.uri}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        cachePolicy="memory"
        accessibilityLabel={name}
      />
    );
  if (file && isKind(item, 'video'))
    return active ? (
      <Player paused uri={file.uri} label={name} style={styles.video} />
    ) : (
      <PlayMark side={72} />
    );
  if (whole)
    return (
      <View style={styles.whole}>
        {active && <DocumentView uri={file.uri} name={name} onError={() => setUnshown(true)} />}
      </View>
    );
  const open = () => file && void previewFile(file).catch((error: unknown) => void toast.error(error));
  return (
    <View style={styles.document}>
      {cover.data && !broken ? (
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={`Abrir ${name}`}
          onPress={open}
          style={styles.sheet}
        >
          <Image
            source={cover.data.uri}
            style={[styles.paper, { aspectRatio: ratio }]}
            contentFit="contain"
            cachePolicy="memory"
            onLoad={({ source }) => source.height > 0 && setRatio(source.width / source.height)}
            onError={() => setBroken(true)}
          />
        </Pressable>
      ) : (
        <View style={styles.card}>
          <FileTypeIcon name={name} mime={file?.mime ?? item.document?.mimeType} size={72} />
        </View>
      )}
      {file && <Button title="Abrir o arquivo" size="sm" variant="neutral" hug onPress={open} />}
    </View>
  );
}

function Thumb({ item, current, onPress }: { item: StageItem; current: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={current ? `Tirar ${item.name}` : item.name}
      accessibilityState={{ selected: current }}
      onPress={onPress}
      style={[styles.thumb, current && styles.chosen]}
    >
      {item.file && isKind(item, 'image') ? (
        <Image
          source={item.file.uri}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory"
        />
      ) : isKind(item, 'video') ? (
        <PlayMark side={24} />
      ) : (
        <FileTypeIcon name={item.name} mime={item.file?.mime ?? item.document?.mimeType} />
      )}
      {current && (
        <View style={styles.remove}>
          <Icon name="trash-alt" color={colors.inverse} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { ...StyleSheet.absoluteFill, zIndex: 5, backgroundColor: colors.media },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  titles: { flex: 1, minWidth: 0 },
  video: { width: '100%', height: '100%' },
  page: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  document: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.lg,
  },
  whole: { flex: 1, width: '100%' },
  sheet: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  paper: { height: '100%', maxWidth: '100%', backgroundColor: colors.inverse },
  card: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 128,
    height: 128,
    marginBottom: space.sm,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    backgroundColor: colors.inverse,
  },
  replies: { marginTop: 0, overflow: 'hidden', borderRadius: radius.card, borderCurve: 'continuous' },
  foot: { ...column, gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm },
  thumbs: { flexGrow: 1, justifyContent: 'center', gap: space.xs },
  thumb: {
    width: THUMB,
    height: THUMB,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 8,
    borderCurve: 'continuous',
    backgroundColor: alpha(colors.inverse, 0.16),
  },
  chosen: { borderWidth: 2, borderColor: colors.primary },
  remove: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: alpha(colors.media, 0.45),
  },
  caption: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: size.touch,
    borderRadius: size.touch / 2,
    borderCurve: 'continuous',
    backgroundColor: alpha(colors.inverse, 0.16),
  },
  more: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  input: {
    ...typography.input,
    flex: 1,
    maxHeight: 120,
    paddingRight: space.lg,
    paddingVertical: (size.touch - typography.input.lineHeight) / 2,
    color: colors.inverse,
  },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  who: {
    flexShrink: 1,
    minHeight: size.small,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: size.small / 2,
    backgroundColor: alpha(colors.inverse, 0.16),
  },
  send: {
    width: ANDROID ? 52 : 48,
    height: ANDROID ? 52 : 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
    backgroundColor: colors.primary,
  },
  count: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
    borderRadius: 10,
    backgroundColor: colors.inverse,
  },
});
