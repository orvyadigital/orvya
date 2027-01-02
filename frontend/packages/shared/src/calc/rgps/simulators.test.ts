import { describe, expect, it } from 'vitest';
import { ageAt, projectRma, simulateTc, type LimitRow, type ReadjustmentRow } from './simulators';

describe('Simulador TC', () => {
  it('conta a concomitância uma vez, com o período de maior fator, e a carência por competência', () => {
    const r = simulateTc(
      {
        sex: 'M',
        birth: '1960-05-10',
        target: 'COMUM',
        until: '2026-11-24',
        periods: [
          {
            start: '2000-01-01',
            end: '2000-12-31',
            description: 'Empresa comum',
            kind: 'COMUM',
            countsForGrace: true,
          },
          {
            start: '2000-07-01',
            end: '2001-06-30',
            description: 'Empresa especial',
            kind: 'ESPECIAL_25',
            countsForGrace: true,
          },
        ],
      },
      '2026-11-24',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 180 dias comuns + 360 especiais × 1,40.
    expect([r.simple, r.converted, r.grace]).toEqual([540, 684, 18]);
    expect(r.rows.map((row) => [row.simple, row.converted, row.concurrent])).toEqual([
      [360, 180, true],
      [360, 504, true],
    ]);
    expect(r.age).toEqual({ years: 66, months: 6, days: 14 });
  });

  it('não converte tempo especial depois da EC 103 e corta na data-limite', () => {
    const r = simulateTc(
      {
        sex: 'F',
        birth: '1970-01-01',
        target: 'COMUM',
        until: '2020-06-30',
        periods: [
          {
            start: '2019-01-01',
            end: '2021-12-31',
            description: 'Hospital',
            kind: 'ESPECIAL_25',
            countsForGrace: false,
          },
        ],
      },
      '2026-11-24',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Até 13/11/2019: 313 dias × 1,20 = 375; de 14/11/2019 a 30/06/2020: 227 dias sem conversão.
    expect([r.simple, r.converted, r.grace]).toEqual([540, 602, 0]);
    expect(r.notes.some((n) => n.includes('13/11/2019'))).toBe(true);
  });

  it('valida os períodos', () => {
    expect(simulateTc({ sex: 'M', birth: '', target: 'COMUM', periods: [] }, '2026-11-24')).toEqual({
      ok: false,
      error: 'Informe a data de nascimento.',
    });
    expect(
      simulateTc(
        {
          sex: 'M',
          birth: '1960-01-01',
          target: 'COMUM',
          periods: [
            { start: '2001-01-02', end: '2001-01-01', description: 'X', kind: 'COMUM', countsForGrace: true },
          ],
        },
        '2026-11-24',
      ),
    ).toEqual({ ok: false, error: 'Período 1: o término é anterior ao início.' });
  });

  it('a idade completa no dia 1º o mês que não tem o dia do nascimento, sem dias negativos', () => {
    const ages = (birth: string, ...dates: string[]) =>
      dates.map((at) => Object.values(ageAt(birth, at)).join(' '));
    expect(ages('2000-02-29', '2026-02-28', '2026-03-01')).toEqual(['25 11 30', '26 0 0']);
    expect(ages('1960-01-31', '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-30', '2026-03-31')).toEqual([
      '66 0 28',
      '66 1 0',
      '66 1 1',
      '66 1 29',
      '66 2 0',
    ]);
    expect(ages('1960-01-30', '2026-03-01')).toEqual(['66 1 0']);
    // Ano bissexto: só falta o dia 31.
    expect(ages('1960-01-31', '2024-03-01')).toEqual(['64 1 0']);
  });
});

describe('Simulador RMA', () => {
  const readjustments: ReadjustmentRow[] = [
    { competencia: '2023-02', dataBase: null, integral: null, proporcional: 0.0323 },
    {
      competencia: '2024-01',
      dataBase: '2024-01',
      integral: 0.0371,
      proporcional: 0.0477,
      fonte: 'PORTARIA INTERMINISTERIAL MPS/MF Nº 2/2024',
    },
    { competencia: '2025-01', dataBase: '2025-01', integral: 0.0477, proporcional: 0.0477 },
  ];
  const limits: LimitRow[] = [
    { competencia: '2023-01', salarioMinimo: 1302, tetoContribuicao: 7507.49, maiorTetoBeneficio: 7507.49 },
    { competencia: '2024-01', salarioMinimo: 1412, tetoContribuicao: 7786.02, maiorTetoBeneficio: 7786.02 },
    { competencia: '2025-01', salarioMinimo: 1518, tetoContribuicao: 8157.41, maiorTetoBeneficio: 8157.41 },
  ];

  it('aplica o proporcional no primeiro reajuste e o integral nos seguintes', () => {
    const r = projectRma(
      { dib: '2023-02-15', rmi: '2000.00', until: '2025-12', floor: true, ceiling: true },
      readjustments,
      limits,
    );
    expect(r.ok && r.rows.map((row) => [row.competencia, row.rate, row.after])).toEqual([
      ['2024-01', '3.23', '2064.60'],
      ['2025-01', '4.77', '2163.08'],
    ]);
    expect(r.ok && r.rma).toBe('2163.08');
  });

  it('eleva ao salário mínimo e respeita o limite da projeção', () => {
    const r = projectRma(
      { dib: '2023-02-15', rmi: '1302', until: '2024-06', floor: true, ceiling: true },
      readjustments,
      limits,
    );
    expect(r.ok && r.rows).toEqual([
      expect.objectContaining({
        competencia: '2024-01',
        after: '1412.00',
        note: 'Proporcional à DIB em 02/2023; elevada ao salário mínimo',
      }),
    ]);
    expect(
      projectRma(
        { dib: '1990-01-01', rmi: '1', until: '', floor: true, ceiling: true },
        readjustments,
        limits,
      ),
    ).toMatchObject({ ok: false });
  });

  it('sem reajuste no período, a renda também respeita o piso e o teto', () => {
    // O mínimo subiu em 05/2023, fora do reajuste.
    const raised = { ...limits[0], competencia: '2023-05', salarioMinimo: 1320 };
    const project = (rmi: string, until: string, floor = true) => {
      const input = { dib: '2023-02-01', rmi, until, floor, ceiling: true };
      const r = projectRma(input, readjustments, [...limits, raised]);
      return r.ok && [r.rma, ...r.rows.map((row) => [row.competencia, row.rate, row.before, row.note])];
    };
    const toFloor = 'elevada ao salário mínimo';
    expect(project('1302.00', '2023-04')).toEqual(['1302.00']);
    expect(project('1302.00', '2023-06')).toEqual(['1320.00', ['2023-06', '0', '1302.00', toFloor]]);
    expect(project('1302.00', '2023-06', false)).toEqual(['1302.00']);
    expect(project('1000.00', '2023-04')).toEqual(['1302.00', ['2023-02', '0', '1000.00', toFloor]]);
    expect(project('9000.00', '2023-12')).toEqual([
      '7507.49',
      ['2023-02', '0', '9000.00', 'limitada ao teto'],
    ]);
  });

  it('o mínimo que sobe fora do reajuste não entra na base do reajuste seguinte', () => {
    const limit = (competencia: string, salarioMinimo: number, teto: number) => ({
      competencia,
      salarioMinimo,
      tetoContribuicao: teto,
      maiorTetoBeneficio: teto,
    });
    const project = (until: string) =>
      projectRma(
        { dib: '2020-01-10', rmi: '1039.00', until, floor: true, ceiling: true },
        [
          { competencia: '2020-01', dataBase: null, integral: 0.0448, proporcional: 0.0545 },
          { competencia: '2021-01', dataBase: null, integral: 0.0545, proporcional: 0.0545 },
        ],
        [limit('2020-01', 1039, 6101.06), limit('2020-02', 1045, 6101.06), limit('2021-01', 1100, 6433.57)],
      );
    expect(project('2020-06')).toMatchObject({ rma: '1045.00' });
    // 1.039 × 1,0545 = 1.095,63, elevada a 1.100; sobre 1.045 passaria do mínimo.
    expect(project('2021-01')).toMatchObject({ rma: '1100.00', rows: [{ before: '1039.00' }] });
  });
});
