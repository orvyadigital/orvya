import { fileProblem } from '@orvya/shared/whatsapp';
import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { useToast } from '@/components/Toast';
import { shrinkPhoto } from '@/features/assistente/readFile';
import type { PickedDocument } from '@/features/documentos/DocumentPicker';
import { documentFileName } from '@/features/documentos/rules';
import { pickDocuments, pickMedia, takePhoto, type PickedFile } from '@/lib/files';
import { getDraft } from './drafts';
import { mentionsIn, type Mention } from './mentions';
import type { Content } from './outbox';

const MAX_FILES = 10;
/** Texto que acompanha foto, vídeo ou documento: a Meta aceita menos que numa mensagem comum. */
export const MAX_CAPTION = 1024;
const MEGA = 1_048_576;
const MAX_DOCUMENT_BYTES = 25 * MEGA;
const MAX_PHOTO_BYTES = 5 * MEGA;

/** Um arquivo a conferir: do aparelho (`file`) ou do cadastro do Orvya (`document`), que não passa pelo aparelho. */
export interface StageItem {
  id: string;
  name: string;
  size: number | null;
  file?: PickedFile;
  document?: PickedDocument;
}

const ofFile = (file: PickedFile): StageItem => ({ id: file.uri, name: file.name, size: file.size, file });
const ofDocument = (document: PickedDocument): StageItem => ({
  id: document.id,
  name: documentFileName(document) ?? document.description,
  size: document.sizeBytes,
  document,
});

/** O aparelho nem sempre diz o tipo de um áudio: o fim do nome também vale. */
const isAudio = ({ name, file, document }: StageItem) =>
  /^audio\//.test(file?.mime ?? document?.mimeType ?? '') || /\.(?:mp3|m4a|aac|amr|og[ga]|opus)$/i.test(name);

/**
 * O que sai da conferência: cada arquivo numa mensagem, com a própria legenda. Áudio não leva legenda, e a legenda não marca
 * ninguém: nesses casos, o texto vai antes, numa mensagem só dele.
 */
export function stageContents(
  items: StageItem[],
  captionOf: (id: string) => string,
  people: Mention[],
): Content[] {
  return items.flatMap((item): Content[] => {
    const text = captionOf(item.id).trim();
    const mentions = mentionsIn(text, people);
    const apart = !!text && (isAudio(item) || mentions.length > 0);
    const body = apart ? '' : text;
    const sent: Content = item.file
      ? { kind: 'file', body, file: item.file }
      : { kind: 'document', body, documentId: item.id, name: item.name, size: item.size };
    return apart ? [{ kind: 'text', body: text, ...(mentions.length > 0 && { mentions }) }, sent] : [sent];
  });
}

/**
 * Os arquivos escolhidos para uma conversa e a legenda de cada um. Com algum, a tela de conferência cobre a conversa
 * (SendStage.tsx), e nada sai antes de a pessoa tocar em enviar.
 */
export function useStage(conversationId: string) {
  const toast = useToast();
  const [items, setItems] = useState<StageItem[]>([]);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  /** O arquivo que leva na legenda o texto da caixa. */
  const [bearer, setBearer] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  /** O que há agora, para quem termina depois de uma espera (as fotos são reduzidas antes de entrar). */
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  }, [items]);

  const put = (fresh: StageItem[]) => {
    const now = latest.current;
    const novel = fresh.filter(({ id }) => !now.some((other) => other.id === id));
    const room = MAX_FILES - now.length;
    if (novel.length > room) toast.warning(`Envie até ${MAX_FILES} arquivos por vez.`);
    const added = novel.slice(0, Math.max(0, room));
    if (!added.length) return;
    Keyboard.dismiss();
    // O que já estava escrito na caixa vira a legenda do primeiro, como no WhatsApp.
    if (!now.length) {
      const written = getDraft(conversationId);
      setCaptions({ [added[0].id]: written });
      setBearer(written.trim() ? added[0].id : null);
    }
    latest.current = [...now, ...added];
    setItems(latest.current);
  };
  const add = async (pick: () => Promise<PickedFile[]>) => {
    try {
      const picked = await pick();
      const ready = await Promise.all(
        picked.map((file) =>
          /^image\/(jpeg|png)$/.test(file.mime) ? shrinkPhoto(file, MAX_PHOTO_BYTES) : file,
        ),
      );
      put(
        ready
          .filter(({ name, size, mime }) => {
            const problem = fileProblem({ name, size, type: mime });
            if (problem) toast.error(problem);
            return !problem;
          })
          .map(ofFile),
      );
    } catch (error) {
      toast.error(error);
    }
  };
  const close = () => {
    latest.current = [];
    setItems([]);
    setCaptions({});
  };
  return {
    items,
    full: items.length >= MAX_FILES,
    captionOf: (id: string) => captions[id] ?? '',
    /** O texto da caixa vai numa legenda. Quando não, ele continua na caixa depois do envio. */
    bearsText: bearer !== null,
    write: (id: string, caption: string) => setCaptions((now) => ({ ...now, [id]: caption })),
    gallery: () => void add(() => pickMedia({ limit: Math.max(1, MAX_FILES - latest.current.length) })),
    camera: () => void add(() => takePhoto({ purpose: 'enviar uma foto na conversa' })),
    files: () => void add(() => pickDocuments()),
    /** Documentos já guardados no Orvya. */
    browsing,
    browse: () => setBrowsing(true),
    stopBrowsing: () => setBrowsing(false),
    addDocuments: (picked: PickedDocument[]) =>
      put(
        picked
          .filter((one) => {
            const problem =
              one.kind === 'LINK'
                ? 'é um link, sem arquivo para enviar'
                : (one.sizeBytes ?? 0) > MAX_DOCUMENT_BYTES
                  ? 'passa de 25 MB'
                  : null;
            if (problem) toast.error(`“${one.description}” ${problem}.`);
            return !problem;
          })
          .map(ofDocument),
      ),
    remove: (id: string) => {
      latest.current = latest.current.filter((item) => item.id !== id);
      setItems(latest.current);
      // Escolhido de novo, o arquivo volta sem a legenda de antes: o texto pode já estar em outro.
      const { [id]: carried = '', ...rest } = captions;
      setCaptions(rest);
      // Legenda apagada, ou levada à mão para outro arquivo: o texto da caixa já teve o destino que a pessoa quis.
      if (id !== bearer || !carried.trim()) return;
      // O texto da caixa não sai com o arquivo tirado: passa para outro que ainda não tenha legenda. O que a pessoa
      // reescreveu para este arquivo não serve para outro, e na caixa continua o texto de antes.
      const heir =
        carried === getDraft(conversationId)
          ? latest.current.find((item) => !rest[item.id]?.trim())
          : undefined;
      if (heir) setCaptions({ ...rest, [heir.id]: carried });
      setBearer(heir?.id ?? null);
    },
    close,
  };
}

export type Stage = ReturnType<typeof useStage>;
