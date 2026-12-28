let context: AudioContext | undefined;

/** Toque curto de mensagem enviada, gerado aqui mesmo. Sem som disponível, o envio segue em silêncio. */
export function playSent() {
  try {
    context ??= new AudioContext();
    const start = context.currentTime;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.setValueAtTime(520, start);
    tone.frequency.exponentialRampToValueAtTime(880, start + 0.08);
    volume.gain.setValueAtTime(0.08, start);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.12);
  } catch {
    /* sem áudio */
  }
}
