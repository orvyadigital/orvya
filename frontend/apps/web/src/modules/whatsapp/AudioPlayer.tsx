import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Icon, IconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { duration } from './format';

const BARS = 48;
/** Acima disso, a linha simples: decodificar um arquivo longo só para o desenho travaria a tela. */
const MAX_DECODE = 2 * 1_048_576;
const RATES = [1, 1.5, 2];

/** Só um áudio toca por vez, como no WhatsApp. */
let playing: HTMLAudioElement | null = null;

/** As ondas do próprio áudio e a duração dele (a gravação do navegador não traz). Se não der para ler, fica a linha simples. */
function useWaveform(blob: Blob | null | undefined) {
  const [wave, setWave] = useState<{ bars: number[]; seconds: number } | null>(null);
  useEffect(() => {
    setWave(null);
    if (!blob || blob.size > MAX_DECODE || typeof OfflineAudioContext === 'undefined') return;
    let gone = false;
    void (async () => {
      try {
        const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await blob.arrayBuffer());
        const data = audio.getChannelData(0);
        const size = Math.max(1, Math.floor(data.length / BARS));
        const peaks = Array.from({ length: BARS }, (_, n) => {
          let peak = 0;
          for (let i = n * size; i < Math.min(data.length, (n + 1) * size); i++)
            peak = Math.max(peak, Math.abs(data[i]));
          return peak;
        });
        const top = Math.max(...peaks) || 1;
        if (!gone) setWave({ bars: peaks.map((p) => p / top), seconds: audio.duration });
      } catch {
        // Formato que o navegador toca, mas não decodifica: segue sem as ondas.
      }
    })();
    return () => {
      gone = true;
    };
  }, [blob]);
  return wave;
}

/** Áudio no desenho do WhatsApp: tocar, as ondas com a posição e a duração. Tocando, o avatar dá lugar à velocidade. */
export function AudioPlayer({
  url,
  blob,
  seconds,
  label,
  avatar,
  avatarEnd,
  file,
  className,
}: {
  url: string;
  blob?: Blob | null;
  /** Duração conhecida (gravação), enquanto o arquivo não informa a dele. */
  seconds?: number;
  label: string;
  avatar?: ReactNode;
  /** Avatar depois do áudio, como nas mensagens recebidas. */
  avatarEnd?: boolean;
  /** Arquivo de áudio, e não gravação: sem o microfone no canto. */
  file?: boolean;
  className?: string;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const wave = useWaveform(blob);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState<number | null>(null);
  const [rate, setRate] = useState(1);
  const total = length ?? wave?.seconds ?? seconds ?? 0;
  const done = total ? Math.min(1, at / total) : 0;

  useEffect(() => {
    const el = audio.current;
    return () => {
      if (playing === el) playing = null;
    };
  }, []);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setOn(false));
    else el.pause();
  };
  const nextRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(next);
    if (audio.current) audio.current.playbackRate = next;
  };
  const side = avatar && (
    <span className="wa-audio-side" data-end={avatarEnd || undefined}>
      {on ? (
        <Button
          variant="secondary"
          size="xs"
          className="wa-rate"
          aria-label={`Velocidade: ${rate.toLocaleString('pt-BR')}×. Mudar`}
          onClick={nextRate}
        >
          {rate.toLocaleString('pt-BR')}×
        </Button>
      ) : (
        <span className="relative">
          {avatar}
          {!file && <Icon name="microphone" className="wa-audio-mic" aria-hidden />}
        </span>
      )}
    </span>
  );

  return (
    <div role="group" aria-label={label} className={cn('flex min-w-0 items-center', className)}>
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onPlay={(e) => {
          if (playing && playing !== e.currentTarget) playing.pause();
          playing = e.currentTarget;
          setOn(true);
        }}
        onPause={() => setOn(false)}
        onEnded={() => setAt(0)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onDurationChange={(e) =>
          setLength(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null)
        }
      />
      {!avatarEnd && side}
      <IconButton label={on ? 'Pausar' : 'Tocar'} className="no-fill wa-play" onClick={toggle}>
        <Icon name={on ? 'pause' : 'play'} />
      </IconButton>
      <span className="wa-track">
        <span aria-hidden className="wa-wave" data-line={!wave || undefined}>
          {wave ? (
            wave.bars.map((bar, n) => (
              <span
                key={n}
                data-done={n / BARS < done || undefined}
                style={{ height: `${Math.max(10, Math.round(bar * 100))}%` }}
              />
            ))
          ) : (
            <span style={{ width: `${done * 100}%` }} />
          )}
        </span>
        <span aria-hidden className="wa-knob" style={{ left: `${done * 100}%` }} />
        <input
          type="range"
          min={0}
          max={total || 1}
          step={0.1}
          value={Math.min(at, total || 1)}
          disabled={!total}
          aria-label="Posição do áudio"
          aria-valuetext={`${duration(at)} de ${duration(total)}`}
          onChange={(e) => {
            const to = Number(e.target.value);
            setAt(to);
            if (audio.current) audio.current.currentTime = to;
          }}
        />
        <span className="wa-audio-time">{duration(on || at > 0 ? at : total)}</span>
      </span>
      {avatarEnd && side}
    </div>
  );
}
