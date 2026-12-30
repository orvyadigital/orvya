import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';

/** Só um áudio toca por vez no app inteiro, como no WhatsApp: este módulo é o dono dele. */
export interface Playback {
  /** O que está carregado: o id da mensagem ou da gravação. */
  id: string | null;
  playing: boolean;
  /** Segundos. */
  at: number;
  total: number;
}

export const RATES = [1, 1.5, 2] as const;

const IDLE: Playback = { id: null, playing: false, at: 0, total: 0 };
let state = IDLE;
/** Os áudios que já tocaram desde que o app abriu: o WhatsApp não conta ao Orvya o que foi ouvido no celular. */
const heard = new Set<string>();
let rate = 1;
let player: AudioPlayer | null = null;
/** Chamado quando um áudio chega ao fim: a conversa toca a voz seguinte. */
let onEnd: ((id: string) => void) | null = null;
const listeners = new Set<() => void>();
/** O áudio atual não abriu. */
let onFail: (() => void) | null = null;
/** O último pedido de tocar ou de parar: o que ficou baixando antes dele não começa mais. */
let turn = 0;
export const newTurn = () => ++turn;
export const isTurn = (mine: number) => mine === turn;

const notify = () => listeners.forEach((listener) => listener());
function set(next: Partial<Playback>) {
  state = { ...state, ...next };
  notify();
}

function ready(): AudioPlayer {
  if (player) return player;
  player = createAudioPlayer(null, { updateInterval: 100 });
  player.addListener('playbackStatusUpdate', (status) => {
    if (!state.id) return;
    if (status.didJustFinish) {
      const { id } = state;
      player?.pause();
      void player?.seekTo(0);
      set({ playing: false, at: 0 });
      onEnd?.(id);
      return;
    }
    if (status.error) {
      const failed = onFail;
      stopPlayback();
      failed?.();
      return;
    }
    // Carregando, o tocador ainda diz que está parado: o botão não pisca de volta.
    if (!status.isLoaded) return;
    set({
      playing: status.playing || status.isBuffering,
      at: status.currentTime,
      total: status.duration || state.total,
    });
  });
  return player;
}

interface PlayOptions {
  /** Segundos. */
  from?: number;
  /** O pedido, feito antes de baixar o arquivo. */
  mine?: number;
  failed?: () => void;
}

/** Toca do começo, ou de onde parou se já é o áudio carregado. */
export async function play(
  id: string,
  uri: string,
  { from = state.id === id ? state.at : 0, mine = newTurn(), failed }: PlayOptions = {},
) {
  // No silencioso, a voz de uma mensagem toca do mesmo jeito: foi a pessoa que pediu.
  await setAudioModeAsync({
    playsInSilentMode: true,
    allowsRecording: false,
    interruptionMode: 'doNotMix',
  }).catch(() => undefined);
  if (!isTurn(mine)) return;
  const audio = ready();
  onFail = failed ?? null;
  if (state.id !== id) {
    audio.replace({ uri });
    set({ id, at: from, total: 0 });
  }
  if (from) await audio.seekTo(from).catch(() => undefined);
  if (!isTurn(mine)) return;
  audio.setPlaybackRate(rate, 'high');
  audio.play();
  heard.add(id);
  set({ playing: true });
}

export function pause() {
  newTurn();
  player?.pause();
  set({ playing: false });
}

/** Anda até um ponto. Fora do áudio carregado, quem chama toca a partir dele. */
export function seek(seconds: number) {
  void player?.seekTo(seconds);
  set({ at: seconds });
}

/** A velocidade vale para os próximos também. */
export function nextRate() {
  rate = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length];
  player?.setPlaybackRate(rate, 'high');
  notify();
}

/** Para e solta o arquivo: ao sair da conversa ou começar uma gravação. */
export function stopPlayback() {
  newTurn();
  if (!state.id) return;
  player?.pause();
  player?.remove();
  player = null;
  state = IDLE;
  notify();
}

export function onPlaybackEnd(next: (id: string) => void) {
  onEnd = next;
  return () => {
    if (onEnd === next) onEnd = null;
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** O que está acontecendo com um áudio; parado, os outros não são redesenhados a cada instante. */
export const usePlayback = (id: string): Playback =>
  useSyncExternalStore(subscribe, () => (state.id === id ? state : IDLE));
export const useHeard = (id: string) => useSyncExternalStore(subscribe, () => heard.has(id));
export const usePlaybackRate = () => useSyncExternalStore(subscribe, () => rate);
