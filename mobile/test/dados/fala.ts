import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { act, waitFor } from '../telas';

/** O reconhecimento de fala do dublê (test/preparo.ts): o teste decide o que o aparelho ouviu. */
export const speech = ExpoSpeechRecognitionModule as unknown as {
  start: jest.Mock;
  stop: jest.Mock;
  abort: jest.Mock;
  getPermissionsAsync: jest.Mock;
  requestPermissionsAsync: jest.Mock;
  __emit: (name: string, event: unknown) => void;
};

const emit = (name: string, event: unknown = null) => act(async () => speech.__emit(name, event));

/** O microfone abriu. */
export async function startsListening() {
  await waitFor(() => expect(speech.start).toHaveBeenCalled());
  await emit('audiostart', { uri: null, timestamp: 0 });
}
/** O aparelho entendeu um trecho, que ainda pode mudar ou já está fechado. */
export const says = (transcript: string, isFinal = false) =>
  emit('result', { isFinal, results: [{ transcript, confidence: 1, segments: [] }] });
export const stopsListening = () => emit('end');
export async function fails(error: string) {
  await emit('error', { error, message: '' });
  await emit('end');
}
