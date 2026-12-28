/**
 * O WhatsApp grava a voz em Ogg com Opus. O iPhone toca Opus, mas não abre o Ogg: aqui os mesmos pacotes passam para o CAF, o
 * formato da Apple, sem recodificar. O Android abre o Ogg direto.
 */

const ascii = (text: string) => Array.from(text, (letter) => letter.charCodeAt(0));
const startsWith = (bytes: Uint8Array, text: string) =>
  ascii(text).every((code, index) => bytes[index] === code);

/** Duração de um quadro, em amostras de 48 kHz, pelo tipo que abre cada pacote (RFC 6716, 3.1). */
function frameSamples(toc: number): number {
  const config = toc >> 3;
  if (config < 12) return [480, 960, 1920, 2880][config & 3];
  if (config < 16) return [480, 960][config & 1];
  return [120, 240, 480, 960][config & 3];
}

/** Amostras do pacote inteiro, que pode trazer vários quadros. */
export function packetSamples(packet: Uint8Array): number {
  if (!packet.length) return 0;
  const code = packet[0] & 3;
  const frames = code === 0 ? 1 : code < 3 ? 2 : (packet[1] ?? 0) & 0x3f;
  return frameSamples(packet[0]) * frames;
}

/** Pacotes do primeiro áudio do arquivo; `null` quando não é Ogg. */
function packetsOf(ogg: Uint8Array): Uint8Array[] | null {
  const packets: Uint8Array[] = [];
  const view = new DataView(ogg.buffer, ogg.byteOffset, ogg.byteLength);
  let pieces: Uint8Array[] = [];
  let serial: number | null = null;
  let at = 0;
  while (at + 27 <= ogg.length) {
    if (!startsWith(ogg.subarray(at), 'OggS')) return at ? packets : null;
    const page = view.getUint32(at + 14, true);
    serial ??= page;
    const count = ogg[at + 26];
    let from = at + 27 + count;
    for (let index = 0; index < count; index++) {
      const length = ogg[at + 27 + index];
      if (page === serial) {
        pieces.push(ogg.subarray(from, from + length));
        // Um pedaço menor que 255 termina o pacote; senão, ele continua no seguinte, mesmo em outra página.
        if (length < 255) {
          packets.push(joined(pieces));
          pieces = [];
        }
      }
      from += length;
    }
    at = from;
  }
  return packets;
}

function joined(pieces: Uint8Array[]): Uint8Array {
  if (pieces.length === 1) return pieces[0];
  const all = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

/** Os pacotes de voz, sem os dois do cabeçalho; `null` quando o arquivo não é Ogg com Opus. */
function opusOf(ogg: Uint8Array): { head: Uint8Array; packets: Uint8Array[] } | null {
  const [head, tags, ...rest] = packetsOf(ogg) ?? [];
  if (!head || !tags || !startsWith(head, 'OpusHead') || !startsWith(tags, 'OpusTags')) return null;
  const packets = rest.filter(({ length }) => length > 0);
  return packets.length ? { head, packets } : null;
}

const BARS = 40;

/**
 * Duração da voz e um desenho das ondas. O Opus gasta mais bytes onde há fala e quase nenhum no silêncio: o tamanho dos pacotes
 * já dá o desenho, sem decodificar o áudio.
 */
export function oggVoice(ogg: Uint8Array): { seconds: number; bars: number[] } | null {
  const opus = opusOf(ogg);
  if (!opus) return null;
  const { packets } = opus;
  const group = packets.length / BARS;
  const weights = Array.from({ length: BARS }, (_, index) => {
    const from = Math.floor(index * group);
    const part = packets.slice(from, Math.max(from + 1, Math.floor((index + 1) * group)));
    return part.reduce((sum, { length }) => sum + length, 0) / Math.max(1, part.length);
  });
  const top = Math.max(...weights);
  const low = Math.min(...weights);
  return {
    seconds: packets.reduce((sum, packet) => sum + packetSamples(packet), 0) / 48_000,
    // Tudo igual (taxa constante) vira uma linha média, e não uma parede de barras cheias.
    bars: weights.map((weight) => (top - low < 2 ? 0.4 : (weight - low) / (top - low))),
  };
}

/** Inteiro de tamanho variável do CAF: sete bits por byte, do maior para o menor, com o bit alto dizendo que continua. */
function variable(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest; rest >>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

/** O áudio em CAF; `null` quando o arquivo não é Ogg com Opus e deve tocar como está. */
export function oggOpusToCaf(ogg: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const opus = opusOf(ogg);
  if (!opus) return null;
  const { head, packets } = opus;
  const channels = head[9] === 2 ? 2 : 1;
  const skipped = head[10] | (head[11] << 8);
  const samples = packets.map(packetSamples);
  const total = samples.reduce((sum, count) => sum + count, 0);
  // Com todos os pacotes iguais, a tabela só leva o tamanho deles; senão, leva também a duração de cada um.
  const even = samples.every((count) => count === samples[0]);
  const table = packets.flatMap(({ length }, index) =>
    even ? variable(length) : [...variable(length), ...variable(samples[index])],
  );
  const audio = packets.reduce((sum, { length }) => sum + length, 0);

  const file = new Uint8Array(8 + (12 + 32) + (12 + 12) + (12 + 24 + table.length) + (12 + 4 + audio));
  const view = new DataView(file.buffer);
  let at = 0;
  const text = (value: string) => {
    file.set(ascii(value), at);
    at += value.length;
  };
  const int32 = (value: number) => {
    view.setUint32(at, value);
    at += 4;
  };
  /** Os números daqui cabem em 32 bits: os de 64 levam zeros na frente. */
  const int64 = (value: number) => {
    int32(0);
    int32(value);
  };
  const chunk = (type: string, length: number) => {
    text(type);
    int64(length);
  };

  text('caff');
  int32(0x00010000);

  chunk('desc', 32);
  view.setFloat64(at, 48_000);
  at += 8;
  text('opus');
  int32(0);
  int32(0);
  int32(even ? samples[0] : 0);
  int32(channels);
  int32(0);

  chunk('chan', 12);
  int32(channels === 2 ? (101 << 16) | 2 : (100 << 16) | 1);
  int32(0);
  int32(0);

  chunk('pakt', 24 + table.length);
  int64(packets.length);
  int64(Math.max(0, total - skipped));
  int32(skipped);
  int32(0);
  file.set(table, at);
  at += table.length;

  chunk('data', 4 + audio);
  int32(0);
  for (const packet of packets) {
    file.set(packet, at);
    at += packet.length;
  }
  return file;
}
