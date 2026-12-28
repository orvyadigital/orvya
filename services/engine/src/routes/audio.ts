import { z } from 'zod';
import { toVoiceNote } from '../modules/audio/voice';
import { base64 } from '../http/schema';
import { Binary, table } from '../http/types';

export const dispatch = table({
  '/v1/audio/voice': async ({ body }) => new Binary(await toVoiceNote(z.object({ fileBase64: base64 }).parse(body).fileBase64), 'audio/ogg'),
});
