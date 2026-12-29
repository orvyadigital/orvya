import { ACTIVITY_TYPES } from '@orvya/shared';
import { expect, it } from 'vitest';
import { countLabel, CRM_PAGES, crmMenu } from './pages';

it('os subitens do CRM seguem a ordem pedida, e a Caixa de entrada depende do WhatsApp', () => {
  const labels = (inbox: Parameters<typeof crmMenu>[0]) => crmMenu(inbox).map(({ label }) => label);
  const types = ['Tarefas', 'Audiências', 'Prazos', 'Eventos'];
  expect(labels({ count: 2, countLabel: 'não lidas' })).toEqual(['Caixa de entrada', ...types]);
  expect(labels(null)).toEqual(types);
});

it('cada tipo agendável tem uma página só dele', () => {
  expect(CRM_PAGES.map(({ type }) => type).sort()).toEqual([...ACTIVITY_TYPES].sort());
  expect(countLabel(1, CRM_PAGES[2])).toBe('1 prazo');
  expect(countLabel(3245, CRM_PAGES[2])).toBe('3.245 prazos');
});
