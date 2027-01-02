import { afterEach, describe, expect, it } from 'vitest';
import {
  bytes,
  combineDateTime,
  date,
  dayWithoutTime,
  isCivilDate,
  setTimeZone,
  splitDateTime,
} from './format';
afterEach(() => setTimeZone(null));
describe('datas civis, instantes e duração', () => {
  it.each(['America/Sao_Paulo', 'America/Manaus', 'Europe/Lisbon'])(
    'preserva o horário civil no roundtrip em %s',
    (zone) => {
      setTimeZone(zone);
      expect(splitDateTime(combineDateTime('2026-10-28', '23:30'))).toEqual({
        date: '2026-10-28',
        time: '23:30',
      });
      expect(date('2026-10-28T00:00:00.000Z')).toBe('28/10/2026');
    },
  );
  it('mostra o dia de um instante no fuso do usuário e o dia civil de uma data pura', () => {
    setTimeZone('America/Sao_Paulo');
    expect(date('2026-11-07T01:30:00.000Z')).toBe('06/11/2026');
    expect(date(new Date('2026-11-07T01:30:00.000Z'))).toBe('06/11/2026');
    expect(date('2026-11-07T15:00:00.000Z')).toBe('07/11/2026');
    expect(date('2026-11-07')).toBe('07/11/2026');
    expect(date(new Date('2026-11-07'))).toBe('07/11/2026');
    expect(date('inválida')).toBe('');
  });
  it('altera o horário do mesmo instante sem alterar data pura', () => {
    setTimeZone('America/Sao_Paulo');
    expect(splitDateTime('2026-10-29T02:30:00Z').time).toBe('23:30');
    setTimeZone('America/Manaus');
    expect(splitDateTime('2026-10-29T02:30:00Z').time).toBe('22:30');
  });
  it.each(['America/Sao_Paulo', 'America/Manaus'])(
    'reconhece o andamento sem hora, também no horário de verão antigo, em %s',
    (zone) => {
      setTimeZone(zone);
      expect(dayWithoutTime('2026-12-10T03:00:00.000Z')).toBe('2026-12-10');
      // 10/01/2018: o tribunal à meia-noite de São Paulo, em horário de verão, e o registro à mão à de UTC-3.
      expect(dayWithoutTime('2018-01-10T02:00:00.000Z')).toBe('2018-01-10');
      expect(dayWithoutTime('2018-01-10T03:00:00.000Z')).toBe('2018-01-10');
      expect(dayWithoutTime('2026-12-10T02:00:00.000Z')).toBeNull();
      expect(dayWithoutTime('2018-01-10T12:00:00.000Z')).toBeNull();
    },
  );
  it('rejeita datas impossíveis', () => {
    expect(isCivilDate('2026-02-31')).toBe(false);
    expect(isCivilDate('2024-02-29')).toBe(true);
    expect(() => combineDateTime('31/02/2026', '09:00')).toThrow();
  });
});

describe('tamanho de arquivo', () => {
  it('usa vírgula decimal e não mostra ",0"', () => {
    expect(bytes(25 * 1024 ** 2)).toBe('25 MB');
    expect(bytes(2.5 * 1024 ** 2)).toBe('2,5 MB');
    expect(bytes(1.25 * 1024 ** 3)).toBe('1,3 GB');
    expect(bytes(1536)).toBe('2 KB');
  });
});
