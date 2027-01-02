import { afterEach, expect, it } from 'vitest';
import { setTimeZone } from '@/lib/format';
import { peekWhen } from './RowPeek';

afterEach(() => setTimeZone());

it('o compromisso com hora mostra o dia e a hora do fuso da pessoa; o prazo, só o dia', () => {
  const event = { startAt: '2026-11-04T03:30:00.000Z', dueDate: '2026-11-04T00:00:00.000Z', allDay: false };
  expect(peekWhen(event)).toMatch(/^04\/11\/2026,? 00:30$/);
  setTimeZone('America/Rio_Branco');
  expect(peekWhen(event)).toMatch(/^03\/11\/2026,? 22:30$/);
  expect(peekWhen({ ...event, allDay: true })).toBe('04/11/2026');
  expect(peekWhen({ startAt: null, dueDate: '2026-11-04T00:00:00.000Z', allDay: false })).toBe('04/11/2026');
  expect(peekWhen({ startAt: null, dueDate: null, allDay: false })).toBe('Sem data');
});
