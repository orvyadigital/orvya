import { onlineManager } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { connectQueryManagers } from './query';

test('quem abre o app sem internet é avisado disso e de quando ela volta', async () => {
  jest.mocked(Network.getNetworkStateAsync).mockResolvedValueOnce({ isConnected: false });
  const seen: boolean[] = [];
  const stop = onlineManager.subscribe((online) => seen.push(online));
  const disconnect = connectQueryManagers();
  await jest.mocked(Network.getNetworkStateAsync).mock.results.at(-1)?.value;
  expect(seen).toEqual([false]);
  // No Android, é o primeiro aviso que chega.
  jest.mocked(Network.addNetworkStateListener).mock.lastCall![0]({ isConnected: true });
  expect(seen).toEqual([false, true]);
  stop();
  disconnect();
});
