import { useCallback, useEffect, useRef, useState } from 'react';

/** Duração máxima da gravação, a mesma aceita na conversão do servidor. */
export const MAX_SECONDS = 240;

const TYPES = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export interface Recording {
  file: File;
  url: string;
  seconds: number;
}

type State = 'idle' | 'asking' | 'recording' | 'ready';

/**
 * Gravação da mensagem de voz: gravar, parar para ouvir, descartar ou enviar. O microfone é solto assim que a gravação
 * para, é descartada ou a pessoa sai da conversa. O servidor converte para o formato de mensagem de voz.
 */
export function useRecorder(onError: (message: string) => void) {
  const [state, setState] = useState<State>('idle');
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState<Recording | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const url = useRef<string | null>(null);
  // Muda a cada gravação descartada: a resposta atrasada da permissão ou do gravador é ignorada.
  const session = useRef(0);
  const report = useRef(onError);
  report.current = onError;

  const release = useCallback(() => {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  const discard = useCallback(() => {
    session.current++;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    release();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setRecording(null);
    setSeconds(0);
    setState('idle');
  }, [release]);

  useEffect(
    () => () => {
      session.current++;
      release();
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [release],
  );

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      report.current('Este navegador não grava áudio. Atualize o navegador ou anexe um arquivo.');
      return;
    }
    const mine = ++session.current;
    setState('asking');
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (mine !== session.current) return mic.getTracks().forEach((t) => t.stop());
      stream.current = mic;
      const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(mic, { mimeType, audioBitsPerSecond: 32_000 });
      const chunks: Blob[] = [];
      const began = Date.now();
      const elapsed = () => Math.min(MAX_SECONDS, (Date.now() - began) / 1000);
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        if (mine !== session.current) return;
        const length = elapsed();
        release();
        const type = (rec.mimeType || mimeType || 'audio/webm').split(';')[0];
        const file = new File(chunks, `voz.${type.split('/')[1]}`, { type });
        if (length < 0.7 || !file.size) {
          setState('idle');
          setSeconds(0);
          report.current('A gravação ficou curta demais. Grave de novo.');
          return;
        }
        url.current = URL.createObjectURL(file);
        setSeconds(length);
        setRecording({ file, url: url.current, seconds: length });
        setState('ready');
      };
      recorder.current = rec;
      rec.start(1000);
      setSeconds(0);
      setState('recording');
      timer.current = setInterval(() => {
        setSeconds(elapsed());
        if (elapsed() >= MAX_SECONDS) stop();
      }, 250);
    } catch (e) {
      if (mine !== session.current) return;
      release();
      setState('idle');
      const name = e instanceof DOMException ? e.name : '';
      report.current(
        name === 'NotAllowedError'
          ? 'Libere o microfone para o Orvya nas permissões do navegador.'
          : name === 'NotFoundError'
            ? 'Nenhum microfone foi encontrado.'
            : 'Não foi possível usar o microfone.',
      );
    }
  }, [release, stop]);

  return { state, seconds, recording, start, stop, discard };
}
