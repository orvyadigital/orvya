import { createAudioPlayer } from 'expo-audio';
import { isTurn, newTurn, play, stopPlayback } from './playback';

const created = createAudioPlayer as jest.Mock;
beforeEach(() => {
  stopPlayback();
  created.mockClear();
});

test('sair da conversa enquanto o áudio baixa não o deixa tocar depois', async () => {
  const mine = newTurn();
  stopPlayback();
  expect(isTurn(mine)).toBe(false);
  await play('m1', 'file:///voz.caf', { mine });
  expect(created).not.toHaveBeenCalled();
});

test('o áudio que não abre solta o tocador e avisa', async () => {
  const failed = jest.fn();
  await play('m1', 'file:///voz.caf', { failed });
  const player = created.mock.results[0].value;
  player.addListener.mock.calls[0][1]({ error: 'corrompido', isLoaded: false });
  expect(failed).toHaveBeenCalledTimes(1);
  expect(player.remove).toHaveBeenCalledTimes(1);
});
