import { setAudioModeAsync } from 'expo-audio';
import {
  ExpoSpeechRecognitionModule as Speech,
  type ExpoSpeechRecognitionErrorCode as ErrorCode,
} from 'expo-speech-recognition';
import { Platform } from 'react-native';

/**
 * A fala vira texto no reconhecimento do próprio aparelho, sem passar pelo servidor do Orvya. O áudio não é guardado: o que
 * vai para o Orvya IA é o texto.
 */

/** Por que a gravação parou sem a pessoa pedir. */
export type SpeechProblem = 'microphone' | 'network' | 'unsupported' | 'interrupted';

export interface Listening {
  /** Para de ouvir e entrega o que falta, por `onEnd`. */
  finish: () => void;
  /** Desiste: nada mais é avisado. */
  cancel: () => void;
}

const PROBLEMS: Partial<Record<ErrorCode, SpeechProblem>> = {
  network: 'network',
  'not-allowed': 'unsupported',
  'service-not-allowed': 'unsupported',
  'language-not-supported': 'unsupported',
  interrupted: 'interrupted',
  'audio-capture': 'microphone',
  busy: 'microphone',
  client: 'microphone',
  'too-many-requests': 'microphone',
  unknown: 'microphone',
};
/** Palavras do dia a dia do escritório, que o reconhecimento erra sem ajuda. */
const HINTS = [
  'Orvya',
  'CNJ',
  'OAB',
  'agravo',
  'apelação',
  'contestação',
  'embargos',
  'honorários',
  'intimação',
  'litisconsórcio',
  'petição inicial',
  'segredo de justiça',
  'trânsito em julgado',
  'tutela de urgência',
];

/** Quanto se espera pelas últimas palavras depois de parar. */
const LAST_WORDS = 2500;
/** O reconhecimento avisa o erro e, logo depois, o fim. Sem o fim, vale o erro. */
const AFTER_ERROR = 800;
/** Tempo para o microfone ser solto antes de ouvir de novo. */
const AGAIN = 80;
/** Sessões seguidas sem nenhuma palavra: a pessoa não está falando. */
const SILENT_SESSIONS = 2;

/** Primeiro no aparelho, sem mandar a voz pela internet. Sem o português instalado nele, fica com o serviço do sistema. */
let onDevice = true;
const tryOnDevice = () => onDevice && (Platform.OS === 'ios' || Speech.supportsOnDeviceRecognition());

/** Junta dois trechos com um espaço só. */
export const joined = (before: string, after: string) => {
  const next = after.trim();
  return before && next && !/\s$/.test(before) ? `${before} ${next}` : before + next;
};

/** Do volume medido (de −2 a 10) para a altura da onda. */
export const waveOf = (volume: number) => Math.min(1, Math.max(0.08, (volume + 2) / 12));

/** O aparelho tem reconhecimento de fala: falta em alguns Android sem os serviços do Google. */
export const canListen = () => Platform.OS === 'ios' || Speech.isRecognitionAvailable();

/** Pede o microfone e, no iPhone, também o reconhecimento de fala. */
export async function allowSpeech(): Promise<boolean> {
  if ((await Speech.getPermissionsAsync()).granted) return true;
  return (await Speech.requestPermissionsAsync()).granted;
}

/**
 * Ouve até a pessoa parar. O sistema encerra a escuta quando há silêncio, e ela recomeça sozinha; depois de um tempo sem
 * nenhuma palavra, para de vez.
 */
export function listen({
  onStart,
  onText,
  onVolume,
  onEnd,
}: {
  /** O microfone abriu. */
  onStart: () => void;
  /** Tudo o que foi entendido até agora. */
  onText: (text: string) => void;
  onVolume: (volume: number) => void;
  onEnd: (result: { text: string; problem: SpeechProblem | null }) => void;
}): Listening {
  /** Trechos fechados, e o que ainda pode mudar. */
  let kept = '';
  let partial = '';
  let last = '';
  let error: ErrorCode | null = null;
  let local = tryOnDevice();
  let running = false;
  let opened = false;
  let heard = false;
  let silent = 0;
  let wanted = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const later = (action: () => void, delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(action, delay);
  };
  const text = () => joined(kept, partial);
  const leave = () => {
    clearTimeout(timer);
    subscriptions.forEach((subscription) => subscription.remove());
    if (running) Speech.abort();
    running = false;
    // O som volta ao alto-falante, e a música de antes continua.
    void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  };
  const close = (problem: SpeechProblem | null = null) => {
    leave();
    onEnd({ text: text(), problem });
  };
  const begin = () => {
    error = null;
    heard = false;
    opened = false;
    running = true;
    Speech.start({
      lang: 'pt-BR',
      interimResults: true,
      continuous: true,
      maxAlternatives: 1,
      addsPunctuation: true,
      requiresOnDeviceRecognition: local,
      contextualStrings: HINTS,
      androidAudioFocus: true,
      iosTaskHint: 'dictation',
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    });
  };
  const ended = () => {
    clearTimeout(timer);
    running = false;
    kept = text();
    partial = '';
    last = '';
    if (!wanted) return close();
    const problem = error && PROBLEMS[error];
    if (problem === 'unsupported' && local) {
      local = onDevice = false;
      return later(begin, AGAIN);
    }
    if (problem) return close(problem);
    silent = heard ? 0 : silent + 1;
    if (silent >= SILENT_SESSIONS) return close();
    later(begin, AGAIN);
  };

  const subscriptions = [
    Speech.addListener('audiostart', () => {
      opened = true;
      onStart();
    }),
    Speech.addListener('volumechange', ({ value }) => onVolume(value)),
    Speech.addListener('result', ({ isFinal, results }) => {
      const said = results[0]?.transcript.trim() ?? '';
      // Ao parar, o iPhone pode repetir o último trecho já fechado.
      if (isFinal && !partial && said === last) return;
      if (said) {
        heard = true;
        partial = said;
      }
      if (isFinal) {
        last = partial;
        kept = text();
        partial = '';
      }
      onText(text());
    }),
    Speech.addListener('error', ({ error: code }) => {
      if (code === 'aborted' || !running) return;
      error = code;
      later(ended, AFTER_ERROR);
    }),
    // O fim da escuta anterior ainda pode chegar quando esta já começou.
    Speech.addListener('end', () => {
      if (running && (opened || error)) ended();
    }),
  ];

  try {
    begin();
  } catch (failure) {
    running = false;
    leave();
    throw failure;
  }

  return {
    finish: () => {
      if (!wanted) return;
      wanted = false;
      if (!running) return close();
      Speech.stop();
      later(close, LAST_WORDS);
    },
    cancel: () => {
      wanted = false;
      leave();
    },
  };
}
