import 'react-native-gesture-handler/jestSetup';
import { configure } from '@testing-library/react-native';
import { resetWindow } from './janela';
import { resetMenus } from './menu';
import { server } from './servidor';

// Numa máquina ocupada, a primeira tela de cada arquivo demora mais de um segundo para compilar e aparecer.
configure({ asyncUtilTimeout: 10_000 });

// Preparo comum dos testes: substitui o que só existe no aparelho e a ida à internet.
jest.mock('@/lib/transport', () => jest.requireActual('./servidor'));

jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
// O dublê que o expo-router usa nas telas devolve um número em `bezierFn`, que no aparelho devolve a curva.
jest.requireActual<{ Easing: Record<string, unknown> }>('react-native-reanimated/mock').Easing.bezierFn =
  () => (part: number) =>
    part;
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest'),
);
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaFrame: () => jest.requireActual<typeof import('./janela')>('./janela').windowFrame(),
}));

// O arrasto depende da camada nativa de gestos. Nos testes a linha fica parada: as mesmas ações estão no toque longo e nas
// ações do VoiceOver.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
}));

// O menu do iPhone é do sistema: nos testes, as opções aparecem na própria tela (ver test/menu.tsx).
jest.mock('@react-native-menu/menu', () => jest.requireActual('./menu'));

// A pesquisa do menu cresce até a tela inteira com a passagem do próprio iOS: nos testes, sobra o botão.
jest.mock('expo-router/build/link/preview/native', () => ({
  ...jest.requireActual('expo-router/build/link/preview/native'),
  LinkZoomTransitionSource: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void values.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void values.delete(key)),
    __values: values,
  };
});

jest.mock('@/lib/storage', () => {
  const store = () => {
    const values = new Map<string, unknown>();
    return {
      get: (key: string) => values.get(key),
      set: (key: string, value: unknown) => void values.set(key, value),
      remove: (key: string) => void values.delete(key),
      values,
    };
  };
  const { values, ...storage } = store();
  return { storage, cacheStorage: store(), __values: values };
});

// A rede do aparelho, sempre ligada.
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true })),
  addNetworkStateListener: jest.fn(() => ({ remove: () => undefined })),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Soft: 'soft' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// Som e vídeo são do aparelho: nos testes, um tocador parado e um microfone sem permissão.
jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(async () => undefined),
    setPlaybackRate: jest.fn(),
    replace: jest.fn(),
    remove: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  })),
  setAudioModeAsync: jest.fn(async () => undefined),
  getRecordingPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: true })),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: false })),
  useAudioRecorder: jest.fn(() => ({
    prepareToRecordAsync: jest.fn(async () => undefined),
    record: jest.fn(),
    pause: jest.fn(),
    stop: jest.fn(async () => undefined),
    getStatus: jest.fn(() => ({ metering: -60, durationMillis: 0 })),
    uri: null,
  })),
  useAudioRecorderState: jest.fn(() => ({ isRecording: false, metering: -60, durationMillis: 0 })),
  RecordingPresets: { HIGH_QUALITY: {}, LOW_QUALITY: {} },
}));
// A fala: nos testes, um microfone liberado que só diz o que o teste mandar (test/dados/fala.ts).
jest.mock('expo-speech-recognition', () => {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  return {
    ExpoSpeechRecognitionModule: {
      start: jest.fn(),
      stop: jest.fn(),
      abort: jest.fn(),
      isRecognitionAvailable: jest.fn(() => true),
      supportsOnDeviceRecognition: jest.fn(() => true),
      getPermissionsAsync: jest.fn(async () => ({ granted: true })),
      requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
      addListener: (name: string, listener: (event: unknown) => void) => {
        const group = listeners.get(name) ?? new Set();
        listeners.set(name, group.add(listener));
        return { remove: () => void group.delete(listener) };
      },
      __emit: (name: string, event: unknown) =>
        [...(listeners.get(name) ?? [])].forEach((listener) => listener(event)),
    },
  };
});
jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn() })),
  VideoView: () => null,
}));
// O documento inteiro, na conferência antes de enviar, é desenhado pelo aparelho.
jest.mock('react-native-webview', () => ({ WebView: () => null }));

beforeEach(() => {
  server.reset();
  resetMenus();
  resetWindow();
});
