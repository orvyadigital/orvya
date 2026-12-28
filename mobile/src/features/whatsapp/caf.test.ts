import { oggOpusToCaf, oggVoice, packetSamples } from './caf';

const letters = (text: string) => Array.from(text, (letter) => letter.charCodeAt(0));

/** Página de Ogg com os pacotes dados; o que passa de 255 bytes ocupa mais de um pedaço, como manda o formato. */
function page(packets: number[][], serial = 7): number[] {
  const sizes = packets.flatMap(({ length }) => [
    ...Array<number>(Math.floor(length / 255)).fill(255),
    length % 255,
  ]);
  const header = [...letters('OggS'), 0, 0, ...Array<number>(8).fill(0), serial, 0, 0, 0];
  return [...header, ...Array<number>(8).fill(0), sizes.length, ...sizes, ...packets.flat()];
}

const HEAD = [...letters('OpusHead'), 1, 1, 0x38, 0x01, ...Array<number>(8).fill(0)];
const TAGS = [...letters('OpusTags'), 0, 0, 0, 0];
/** Voz em quadros de 20 ms, um por pacote. */
const voice = (length: number, fill: number) => [0x08, ...Array<number>(length - 1).fill(fill)];

const chunksOf = (caf: Uint8Array) => {
  const view = new DataView(caf.buffer);
  const chunks: Record<string, { at: number; length: number }> = {};
  for (let at = 8; at < caf.length;) {
    const length = view.getUint32(at + 8);
    chunks[String.fromCharCode(...caf.subarray(at, at + 4))] = { at: at + 12, length };
    at += 12 + length;
  }
  return { view, chunks };
};

it('leva os pacotes do Ogg para o CAF, na ordem, também o que atravessa pedaços', () => {
  const caf = oggOpusToCaf(
    new Uint8Array([...page([HEAD]), ...page([TAGS]), ...page([voice(20, 1), voice(300, 2)])]),
  )!;
  const { view, chunks } = chunksOf(caf);
  expect(String.fromCharCode(...caf.subarray(0, 4))).toBe('caff');
  expect(view.getFloat64(chunks.desc.at)).toBe(48_000);
  expect(String.fromCharCode(...caf.subarray(chunks.desc.at + 8, chunks.desc.at + 12))).toBe('opus');
  // Amostras por pacote e canais.
  expect(view.getUint32(chunks.desc.at + 20)).toBe(960);
  expect(view.getUint32(chunks.desc.at + 24)).toBe(1);
  // Dois pacotes, e o que se ouve é o total menos o começo descartado (0x138 = 312).
  expect(view.getUint32(chunks.pakt.at + 4)).toBe(2);
  expect(view.getUint32(chunks.pakt.at + 12)).toBe(1920 - 312);
  expect(view.getUint32(chunks.pakt.at + 16)).toBe(312);
  // 20 cabe em sete bits; 300 = 2 × 128 + 44.
  expect([...caf.subarray(chunks.pakt.at + 24, chunks.pakt.at + chunks.pakt.length)]).toEqual([20, 0x82, 44]);
  expect([...caf.subarray(chunks.data.at + 4)]).toEqual([...voice(20, 1), ...voice(300, 2)]);
  expect(chunks.data.at + chunks.data.length).toBe(caf.length);
});

it('conta a duração pelo começo de cada pacote', () => {
  expect(packetSamples(new Uint8Array([0x08]))).toBe(960);
  expect(packetSamples(new Uint8Array([0x18]))).toBe(2880);
  expect(packetSamples(new Uint8Array([0x78]))).toBe(960);
  expect(packetSamples(new Uint8Array([0xf8]))).toBe(960);
  expect(packetSamples(new Uint8Array([0xf9]))).toBe(1920);
  expect(packetSamples(new Uint8Array([0xfb, 0x03]))).toBe(2880);
});

it('tira do tamanho dos pacotes a duração e o desenho das ondas', () => {
  const quiet = Array.from({ length: 20 }, () => voice(4, 1));
  const loud = Array.from({ length: 20 }, () => voice(80, 1));
  const { seconds, bars } = oggVoice(
    new Uint8Array([...page([HEAD]), ...page([TAGS]), ...page([...quiet, ...loud])]),
  )!;
  expect(seconds).toBeCloseTo(0.8);
  expect(bars).toHaveLength(40);
  expect(bars[0]).toBe(0);
  expect(bars[39]).toBe(1);
  expect(oggVoice(new Uint8Array(letters('não é áudio')))).toBeNull();
});

it('o que não é Ogg com Opus toca como está', () => {
  expect(oggOpusToCaf(new Uint8Array(letters('ID3 um mp3 qualquer, comprido o bastante')))).toBeNull();
  expect(oggOpusToCaf(new Uint8Array(page([[1, ...letters('vorbis')]])))).toBeNull();
  expect(oggOpusToCaf(new Uint8Array())).toBeNull();
});
