import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import { SETTINGS, THIS_DEVICE } from '@/lib/device';
import { ownFile, type PickedFile } from '@/lib/files';
import { haptics } from '@/lib/haptics';
import { useHandler } from '@/lib/useHandler';
import type { Sound } from './media';
import { stopPlayback } from './playback';

/** O limite do servidor para uma mensagem de voz. */
export const MAX_SECONDS = 240;
/** Mais curto que isto foi um toque sem querer. */
const MIN_SECONDS = 0.7;
const BARS = 40;

/** Voz em AAC mono, que a Meta aceita e que cabe com folga no limite de tamanho. */
const OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: '.m4a',
  numberOfChannels: 1,
  sampleRate: 44_100,
  bitRate: 48_000,
  isMeteringEnabled: true,
};

/** De decibéis (silêncio em −50) para a altura da barra. */
export const levelOf = (metering: number | undefined) =>
  Math.min(1, Math.max(0.08, ((metering ?? -50) + 50) / 45));

/** As ondas da gravação inteira em poucas barras: o ponto mais alto de cada trecho. */
export function barsOf(levels: number[], count = BARS): number[] {
  if (!levels.length) return Array<number>(count).fill(0.08);
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor((index * levels.length) / count);
    const to = Math.max(from + 1, Math.floor(((index + 1) * levels.length) / count));
    return Math.max(...levels.slice(from, to));
  });
}

/**
 * `held`: grava enquanto o dedo está no microfone. `locked`: grava com as mãos livres. `review`: gravada, para ouvir antes de
 * enviar.
 */
export type VoicePhase = 'idle' | 'asking' | 'held' | 'locked' | 'review';
export interface VoiceNote {
  file: PickedFile;
  sound: Sound;
}

async function allowed(): Promise<'yes' | 'just-granted' | 'no'> {
  if ((await getRecordingPermissionsAsync()).granted) return 'yes';
  if ((await requestRecordingPermissionsAsync()).granted) return 'just-granted';
  Alert.alert(
    'Microfone sem permissão',
    `Para gravar uma mensagem de voz, permita o uso do microfone pelo Orvya ${SETTINGS.inside} do ${THIS_DEVICE}.`,
    [
      { text: 'Cancelar', style: 'cancel' },
      { text: SETTINGS.open, onPress: () => void Linking.openSettings().catch(() => undefined) },
    ],
  );
  return 'no';
}

/** Gravador das mensagens de voz, com o comportamento do WhatsApp: segurar, travar, cancelar e ouvir antes. */
export function useVoice({
  onSend,
  onHint,
  onError,
}: {
  onSend: (note: VoiceNote) => void;
  /** Toque curto demais, ou a permissão acabou de ser dada: explica o gesto. */
  onHint: (text: string) => void;
  onError: (error: unknown) => void;
}) {
  const recorder = useAudioRecorder(OPTIONS);
  const live = useAudioRecorderState(recorder, 100);
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [levels, setLevels] = useState<number[]>([]);
  const [note, setNote] = useState<VoiceNote | null>(null);
  /** O que a pessoa quer agora: a permissão e o preparo do microfone levam um instante, e ela pode já ter soltado. */
  const wanted = useRef<'held' | 'locked' | null>(null);
  /** O fim da gravação em andamento: quem mais pedir (soltar o dedo, o limite de tempo, uma ligação) recebe o mesmo arquivo. */
  const ending = useRef<Promise<VoiceNote | null> | null>(null);
  /** Cada gravação é enviada uma vez só: enquanto o aparelho fecha o arquivo, outro toque em enviar não conta. */
  const sent = useRef(false);
  const [sending, setSending] = useState(false);
  const recording = phase === 'held' || phase === 'locked';
  const seconds = live.durationMillis / 1000;

  const [measured, setMeasured] = useState(0);
  if (recording && live.durationMillis !== measured) {
    setMeasured(live.durationMillis);
    setLevels([...levels, levelOf(live.metering)]);
  }

  const reset = () => {
    wanted.current = null;
    setPhase('idle');
    setNote(null);
    setLevels([]);
    setSending(false);
    // O som volta ao alto-falante: com o microfone ligado, o iPhone toca pelo fone de ouvido do aparelho.
    void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  };

  /** O Android não prepara o microfone outra vez sem antes soltar o anterior, mesmo que nada tenha sido gravado. */
  const release = () => recorder.stop().catch(() => undefined);

  const start = async (mode: 'held' | 'locked') => {
    if (phase !== 'idle') return;
    wanted.current = mode;
    ending.current = null;
    sent.current = false;
    setPhase('asking');
    try {
      const permission = await allowed();
      if (permission === 'no') return reset();
      // A pergunta do sistema tirou o dedo do botão.
      if (permission === 'just-granted' && mode === 'held') {
        reset();
        return onHint('Agora segure o microfone para gravar e solte para enviar.');
      }
      stopPlayback();
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
      });
      await recorder.prepareToRecordAsync();
      const now = wanted.current as 'held' | 'locked' | null;
      if (!now) {
        await release();
        return reset();
      }
      setLevels([]);
      recorder.record();
      haptics.tap();
      setPhase(now);
    } catch (error) {
      await release();
      reset();
      onError(error);
    }
  };

  /** Encerra a gravação e devolve o arquivo, ou nada se ela foi curta demais. */
  const save = async (): Promise<VoiceNote | null> => {
    const length = Math.max(seconds, recorder.currentTime);
    await recorder.stop();
    if (length < MIN_SECONDS || !recorder.uri) return null;
    const file = await ownFile(recorder.uri, 'Mensagem de voz.m4a', 'audio/mp4');
    return { file, sound: { uri: file.uri, seconds: length, bars: barsOf(levels) } };
  };

  const finish = () => (ending.current ??= save());

  const discard = () => {
    wanted.current = null;
    // Ainda preparando: `start` percebe a desistência, solta o microfone e volta ao começo.
    if (phase === 'asking') return;
    stopPlayback();
    if (recording) void release();
    reset();
  };
  /** Solta o dedo, ou toca em enviar. */
  const send = async () => {
    wanted.current = null;
    // Ainda preparando: `start` percebe que a pessoa soltou e desiste.
    if (phase === 'asking') return onHint('Segure o microfone para gravar e solte para enviar.');
    if (sent.current) return;
    sent.current = true;
    setSending(true);
    try {
      const ready = note ?? (recording ? await finish() : null);
      stopPlayback();
      reset();
      if (ready) onSend(ready);
      else onHint('Segure o microfone para gravar e solte para enviar.');
    } catch (error) {
      reset();
      onError(error);
    }
  };
  /** Tira o dedo da gravação, que continua. */
  const lock = () => {
    if (wanted.current !== 'held') return;
    wanted.current = 'locked';
    haptics.tap();
    setPhase((now) => (now === 'held' ? 'locked' : now));
  };
  const review = async () => {
    // Já terminando: quem pediu primeiro decide se envia ou se espera.
    if (!recording || ending.current) return;
    try {
      const ready = await finish();
      if (!ready) return reset();
      wanted.current = null;
      setNote(ready);
      setPhase('review');
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    } catch (error) {
      reset();
      onError(error);
    }
  };

  // No limite de tempo, ou com o app fora da tela, a gravação para e espera a decisão.
  const stop = useHandler(() => void review());
  const full = recording && seconds >= MAX_SECONDS;
  useEffect(() => {
    if (full) stop();
  }, [full, stop]);
  useEffect(() => {
    if (!recording) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') stop();
    });
    return () => subscription.remove();
  }, [recording, stop]);
  // Uma ligação, um alarme ou a Siri param o microfone sem tirar o app da tela.
  const heard = useRef(false);
  useEffect(() => {
    if (!recording) heard.current = false;
    else if (live.isRecording) heard.current = true;
    else if (heard.current) stop();
  }, [recording, live.isRecording, stop]);
  // A pessoa soltou o dedo no instante em que a gravação começava: nada fica gravando sozinho.
  const abandon = useEffectEvent(() => {
    if (!wanted.current) discard();
  });
  useEffect(() => {
    if (phase === 'held') abandon();
  }, [phase]);
  // Sair da conversa no meio descarta; o gravador é solto pelo próprio hook dele.
  useEffect(
    () => () => {
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    },
    [],
  );

  return { phase, seconds, levels, note, sending, start, send, lock, review, discard };
}

export type Voice = ReturnType<typeof useVoice>;
