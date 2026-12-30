import { ACTIVITY_TYPES } from '@orvya/shared';
import { expect, it } from 'vitest';
import { countLabel, CRM_MENU, CRM_PAGES } from './pages';

it('os subitens do CRM seguem a ordem pedida, sem a Caixa de entrada', () => {
  expect(CRM_MENU.map(({ label }) => label)).toEqual(['Tarefas', 'Audiências', 'Prazos', 'Eventos']);
});

it('cada tipo agendável tem uma página só dele', () => {
  expect(CRM_PAGES.map(({ type }) => type).sort()).toEqual([...ACTIVITY_TYPES].sort());
  expect(countLabel(1, CRM_PAGES[2])).toBe('1 prazo');
  expect(countLabel(3245, CRM_PAGES[2])).toBe('3.245 prazos');
});
