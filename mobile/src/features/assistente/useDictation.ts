import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import { stopPlayback } from '@/features/whatsapp/playback';
import { SETTINGS, SYSTEM, THIS_DEVICE } from '@/lib/device';
import { haptics } from '@/lib/haptics';
import { useHandler } from '@/lib/useHandler';
import { allowSpeech, canListen, listen, waveOf, type Listening, type SpeechProblem } from './speech';

/** Quantas ondas cabem na caixa. */
const WAVES = 64;

/** `asking`: a permissão e o preparo do microfone. `ending`: a pessoa já parou, e faltam as últimas palavras. */
export type DictationPhase = 'idle' | 'asking' | 'listening' | 'ending';

export interface Dictated {
  text: string;
  problem: SpeechProblem | null;
  /** A pessoa tocou em enviar, e não em pôr na caixa. */
  send: boolean;
}

function explainPermission() {
  Alert.alert(
    'Microfone sem permissão',
    `Para falar com o Orvya IA, permita o uso do microfone${SYSTEM === 'iOS' ? ' e o reconhecimento de fala' : ''} pelo Orvya ${SETTINGS.inside} do ${THIS_DEVICE}.`,
    [
      { text: 'Cancelar', style: 'cancel' },
      { text: SETTINGS.open, onPress: () => void Linking.openSettings().catch(() => undefined) },
    ],
  );
}

/** A gravação da caixa do Orvya IA: as palavras aparecem enquanto a pessoa fala e, no fim, ficam na caixa ou já são enviadas. */
export function useDictation({ onEnd }: { onEnd: (dictated: Dictated) => void }) {
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [text, setText] = useState('');
  const [levels, setLevels] = useState<number[]>([]);
  const session = useRef<Listening | null>(null);
  /** Muda a cada começo e a cada desistência: a permissão pode chegar depois de a pessoa ter desistido. */
  const turn = useRef(0);
  const sending = useRef(false);

  const reset = () => {
    turn.current++;
    session.current = null;
    setPhase('idle');
    setText('');
    setLevels([]);
  };
  const ended = useHandler((result: { text: string; problem: SpeechProblem | null }) => {
    const send = sending.current;
    reset();
    onEnd({ ...result, send });
  });

  /** `after`: espera a tela terminar de entrar, já mostrando que vai gravar. */
  const start = async (after = 0) => {
    if (phase !== 'idle') return;
    const mine = ++turn.current;
    sending.current = false;
    setPhase('asking');
    try {
      if (after) await new Promise((resolve) => setTimeout(resolve, after));
      if (mine !== turn.current) return;
      if (!canListen()) return ended({ text: '', problem: 'unsupported' });
      const allowed = await allowSpeech();
      if (mine !== turn.current) return;
      if (!allowed) {
        reset();
        return explainPermission();
      }
      stopPlayback();
      let first = true;
      session.current = listen({
        onStart: () => {
          if (!first) return;
          first = false;
          haptics.tap();
          setPhase((now) => (now === 'asking' ? 'listening' : now));
        },
        onText: setText,
        onVolume: (volume) => setLevels((list) => [...list.slice(1 - WAVES), waveOf(volume)]),
        onEnd: ended,
      });
    } catch {
      if (mine === turn.current) ended({ text: '', problem: 'microphone' });
    }
  };

  /** Para de gravar: o texto fica na caixa ou, com `send`, vai para o Orvya IA. */
  const finish = (send: boolean) => {
    if (phase === 'idle' || phase === 'ending') return;
    // Ainda pedindo a permissão: não há o que aproveitar.
    if (!session.current) return reset();
    sending.current = send;
    setPhase('ending');
    session.current.finish();
  };
  const cancel = () => {
    session.current?.cancel();
    reset();
  };

  // Com o app fora da tela, o microfone não fica aberto: o que foi dito vai para a caixa.
  const keep = useHandler(() => finish(false));
  const active = phase === 'listening';
  useEffect(() => {
    if (!active) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') keep();
    });
    return () => subscription.remove();
  }, [active, keep]);

  // Sair da conversa no meio descarta a gravação.
  const leave = useHandler(() => {
    turn.current++;
    session.current?.cancel();
    session.current = null;
  });
  useEffect(() => leave, [leave]);

  return { phase, text, levels, start, finish, cancel };
}

export type Dictation = ReturnType<typeof useDictation>;
