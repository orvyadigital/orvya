import { afterEach, describe, expect, it } from 'vitest';
import { setTimeZone } from '@/lib/format';
import type { Activity } from '@/modules/activities/api';
import { dayOf, hasEnded, inPeriod, rangeOf, shiftDays, visibleDays, weekNumber } from './calendarDates';

afterEach(() => setTimeZone());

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

describe('dia da atividade', () => {
  const event = (startAt: string, endAt: string, dueDate: string, allDay = false) =>
    ({ type: 'EVENT', allDay, startAt, endAt, dueDate }) as Activity;
  const on = (a: Activity, day: string) => inPeriod(a, { from: day, to: day });

  it('com horário, é o do fuso da pessoa; sem horário, a data gravada', () => {
    // 00h30 do dia 4 em Brasília; em Rio Branco, 22h30 do dia 3.
    const late = event('2026-11-04T03:30:00.000Z', '2026-11-04T04:30:00.000Z', '2026-11-04');
    const allDay = event('2026-11-04T03:00:00.000Z', '2026-11-04T03:00:00.000Z', '2026-11-04', true);
    expect([dayOf(late), dayOf(allDay)]).toEqual(['2026-11-04', '2026-11-04']);
    setTimeZone('America/Rio_Branco');
    expect([dayOf(late), dayOf(allDay)]).toEqual(['2026-11-03', '2026-11-04']);
    expect(['2026-11-03', '2026-11-04'].filter((day) => on(late, day))).toEqual(['2026-11-03']);
  });

  it('o evento de vários dias conta até o último, e a meia-noite não abre outro', () => {
    const until = event('2026-11-03T17:00:00.000Z', '2026-11-05T03:00:00.000Z', '2026-11-03');
    expect(['2026-11-04', '2026-11-05'].filter((day) => on(until, day))).toEqual(['2026-11-04']);
    const allDay = event('2026-11-03T03:00:00.000Z', '2026-11-05T03:00:00.000Z', '2026-11-03', true);
    const days = ['2026-11-02', '2026-11-05', '2026-11-06'];
    expect(days.filter((day) => on(allDay, day))).toEqual(['2026-11-05']);
  });
});

it('só o evento e a audiência terminam: o prazo vencido continua em destaque', () => {
  const past = { startAt: '2020-01-02T13:00:00Z', endAt: '2020-01-02T14:00:00Z', dueDate: '2020-01-02' };
  expect(hasEnded({ ...past, type: 'HEARING', allDay: false } as Activity)).toBe(true);
  expect(hasEnded({ ...past, type: 'DEADLINE', allDay: false } as Activity)).toBe(false);
});
