import { describe, expect, it } from 'vitest';
import { recordingFormat, toVoiceNote } from './voice';

const padded = (head: number[] | string) => Buffer.concat([Buffer.from(head as string, 'latin1'), Buffer.alloc(16)]);

describe('gravação do navegador', () => {
  it('reconhece os formatos do Chrome, do Safari e do Firefox', () => {
    expect(recordingFormat(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(16)]))).toBe('webm');
    expect(recordingFormat(padded('\0\0\0\x1cftypiso5'))).toBe('mp4');
    expect(recordingFormat(padded('OggS'))).toBe('ogg');
  });

  it('recusa o que não é gravação, inclusive lista de reprodução', async () => {
    expect(recordingFormat(Buffer.from('OggS'))).toBeNull();
    const playlist = Buffer.from('#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n');
    expect(recordingFormat(playlist)).toBeNull();
    await expect(toVoiceNote(playlist)).rejects.toMatchObject({ code: 'INVALID_AUDIO' });
  });
});
