import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Errors } from '../../core/errors';

const exec = promisify(execFile);
const binary = () => process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';

/** A 16 kbit/s, quatro minutos ficam abaixo dos 512 KB em que o WhatsApp mostra o áudio como mensagem de voz. */
const MAX_SECONDS = 240;

/** O que o gravador do navegador produz: WebM (Chrome, Edge), MP4 (Safari) ou Ogg (Firefox). */
export function recordingFormat(bytes: Buffer): 'webm' | 'mp4' | 'ogg' | null {
  if (bytes.length < 12) return null;
  if (bytes.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (bytes.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  if (bytes.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg';
  return null;
}

let converting = 0;

/** Converte a gravação para a mensagem de voz do WhatsApp: Ogg com Opus, um canal. */
export async function toVoiceNote(bytes: Buffer): Promise<Buffer> {
  const format = recordingFormat(bytes);
  if (!format) throw Errors.rule('INVALID_AUDIO', 'A gravação não foi reconhecida. Grave de novo.');
  try {
    await access(binary());
  } catch {
    throw Errors.rule('AUDIO_UNAVAILABLE', 'A mensagem de voz está indisponível no momento. Envie o áudio como arquivo.');
  }
  if (converting >= 4) throw Errors.rateLimited('Há gravações sendo preparadas. Tente de novo em instantes.');
  converting++;
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), 'orvya-voice-'));
    const input = join(dir, 'in');
    const output = join(dir, 'out.ogg');
    await writeFile(input, bytes, { mode: 0o600 });
    // O formato é o que os primeiros bytes dizem, e só arquivo local é lido: lista de reprodução não abre outro arquivo.
    await exec(
      binary(),
      ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'file', '-f', { webm: 'matroska', mp4: 'mp4', ogg: 'ogg' }[format], '-i', input, '-map', '0:a:0', '-map_metadata', '-1', '-t', String(MAX_SECONDS), '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '16k', '-application', 'voip', '-f', 'ogg', output],
      { timeout: 45_000, maxBuffer: 256 * 1024, env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: dir, TMPDIR: dir } },
    );
    const result = await readFile(output);
    if (recordingFormat(result) !== 'ogg') throw new Error('Ogg inválido');
    return result;
  } catch (e) {
    // A causa (tempo esgotado, falta de memória, gravação ruim) fica no registro; a tela mostra só o aviso geral.
    console.error('[voice] O conversor falhou', { code: e.code, signal: e.signal, detail: String(e.stderr || e.message).slice(0, 500) });
    throw Errors.rule('AUDIO_CONVERSION_FAILED', 'Não foi possível preparar a mensagem de voz. Grave de novo.');
  } finally {
    converting--;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
