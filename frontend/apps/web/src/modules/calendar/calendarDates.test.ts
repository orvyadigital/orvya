import { describe, expect, it } from 'vitest';
import type { Activity } from '@/modules/activities/api';
import { hasEnded, rangeOf, shiftDays, visibleDays, weekNumber } from './calendarDates';

// 31/12/2026 é uma quinta-feira.
describe('dias do calendário', () => {
  it('mostra a semana inteira ou só os dias úteis', () => {
    expect(visibleDays('week', '2026-12-31', 3, true)).toHaveLength(7);
    expect(visibleDays('week', '2026-12-31', 3, false)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });

  it('conta só os dias visíveis e consulta também o fim de semana escondido entre eles', () => {
    expect(visibleDays('days', '2026-12-31', 3, false)).toEqual(['2026-12-31', '2027-01-01', '2027-01-04']);
    expect(rangeOf('days', '2026-12-31', 3, false)).toEqual({ from: '2026-12-31', to: '2027-01-04' });
    expect(shiftDays('2027-01-04', -3, false)).toBe('2026-12-30');
  });

  it('abre o sábado como dia único mesmo com os fins de semana ocultos', () => {
    expect(visibleDays('day', '2027-01-02', 3, false)).toEqual(['2027-01-02']);
  });

  it.each([
    ['2026-12-31', 53],
    ['2027-01-04', 1],
    ['2026-01-01', 1],
  ])('numera a semana de %s como %i', (day, week) => {
    expect(weekNumber(day)).toBe(week);
  });
});

it('só o evento e a audiência terminam: o prazo vencido continua em destaque', () => {
  const past = { startAt: '2020-01-02T13:00:00Z', endAt: '2020-01-02T14:00:00Z', dueDate: '2020-01-02' };
  expect(hasEnded({ ...past, type: 'HEARING', allDay: false } as Activity)).toBe(true);
  expect(hasEnded({ ...past, type: 'DEADLINE', allDay: false } as Activity)).toBe(false);
});
