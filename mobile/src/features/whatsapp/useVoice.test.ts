import { act, renderHook } from '@testing-library/react-native';
import { getRecordingPermissionsAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as files from '@/lib/files';
import { barsOf, levelOf, useVoice } from './useVoice';

it('transforma decibéis em altura, sem sair da faixa', () => {
  expect(levelOf(undefined)).toBe(0.08);
  expect(levelOf(-160)).toBe(0.08);
  expect(levelOf(0)).toBe(1);
});

it('resume a gravação no número pedido de barras, pelo ponto mais alto de cada trecho', () => {
  expect(barsOf([], 3)).toEqual([0.08, 0.08, 0.08]);
  expect(barsOf([0.1, 0.9, 0.2, 0.3, 0.4, 0.1], 3)).toEqual([0.9, 0.3, 0.4]);
  expect(barsOf([0.5], 4)).toEqual([0.5, 0.5, 0.5, 0.5]);
});

it('dois toques em enviar, enquanto o aparelho fecha a gravação, mandam uma mensagem só', async () => {
  let close = () => {};
  (getRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
  (useAudioRecorderState as jest.Mock).mockReturnValue({
    isRecording: true,
    metering: -20,
    durationMillis: 3000,
  });
  (useAudioRecorder as jest.Mock).mockReturnValue({
    prepareToRecordAsync: async () => undefined,
    record: () => undefined,
    stop: () => new Promise<void>((resolve) => (close = resolve)),
    currentTime: 3,
    uri: 'file:///voz.m4a',
  });
  const file = { uri: 'file:///voz.m4a', name: 'Mensagem de voz.m4a', mime: 'audio/mp4', size: 1000 };
  jest.spyOn(files, 'ownFile').mockResolvedValue(file);
  const onSend = jest.fn();
  const { result } = await renderHook(() => useVoice({ onSend, onHint: jest.fn(), onError: jest.fn() }));
  await act(async () => result.current.start('locked'));
  expect(result.current.phase).toBe('locked');

  let first: Promise<void> | undefined;
  await act(async () => {
    first = result.current.send();
  });
  expect(result.current.sending).toBe(true);
  await act(async () => {
    const second = result.current.send();
    close();
    await Promise.all([first, second]);
  });
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ file }));
  expect(result.current).toMatchObject({ phase: 'idle', sending: false });
});
