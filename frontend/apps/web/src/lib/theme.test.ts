import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import themeInit from '../../public/theme-init.js?raw';
import { DARK_MODE_ENABLED, initializeAppTheme, setAppTheme, syncAppThemeRoute } from './theme';

beforeEach(() => {
  window.history.replaceState(null, '', '/app/workspace');
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem('orvya.theme');
  initializeAppTheme();
});

const isDark = () => document.documentElement.classList.contains('dark');

it('o modo escuro está desligado', () => {
  expect(DARK_MODE_ENABLED).toBe(false);
});

it('padroniza o tema claro mesmo com a preferência escura salva, sem apagá-la', () => {
  localStorage.setItem('orvya.theme', 'dark');
  initializeAppTheme();
  expect(isDark()).toBe(false);
  expect(document.documentElement.style.colorScheme).toBe('light');
  expect(localStorage.getItem('orvya.theme')).toBe('dark');
  for (const path of ['/app/workspace', '/portal', '/superadmin', '/dev/styleguide']) {
    act(() => syncAppThemeRoute(path));
    expect(isDark()).toBe(false);
  }
});

it('a página já abre no tema que o aplicativo vai aplicar', () => {
  localStorage.setItem('orvya.theme', 'dark');
  new Function(themeInit)();
  expect(isDark()).toBe(DARK_MODE_ENABLED);
});

it('continua claro ao receber a preferência escura de outra aba ou por código', () => {
  initializeAppTheme();
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'orvya.theme', newValue: 'dark' })));
  expect(isDark()).toBe(false);
  act(() => setAppTheme('dark'));
  expect(isDark()).toBe(false);
  expect(document.documentElement.style.colorScheme).toBe('light');
});
