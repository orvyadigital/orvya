import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { AppState } from 'react-native';
import { ApiError, isStale } from './errors';

/** Consultas com a mesma política do web: repete só falha de rede ou do servidor, nunca uma recusa. */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 10 * 60_000,
        retry: (count, error) =>
          count < 2 && (error instanceof ApiError ? error.status >= 500 : !isStale(error)),
        // Sem internet, a consulta falha na hora e a tela mostra o estado sem conexão, em vez de esperar em silêncio.
        networkMode: 'always',
      },
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}

/** Liga a atualização das telas à volta do app para a frente e à volta da internet. */
export function connectQueryManagers() {
  const appState = AppState.addEventListener('change', (state) =>
    focusManager.setFocused(state === 'active'),
  );
  onlineManager.setEventListener((setOnline) => {
    const update = (state: Network.NetworkState) => setOnline(state.isConnected !== false);
    const subscription = Network.addNetworkStateListener(update);
    // O Android só avisa o que muda: sem perguntar, quem abre o app sem internet não veria quando ela volta.
    Network.getNetworkStateAsync().then(update, () => undefined);
    return () => subscription.remove();
  });
  return () => appState.remove();
}
