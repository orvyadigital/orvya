import { describe, expect, it } from 'vitest';
import { mergeByDate } from './merge';

const row = (id: string, sortAt: string | null) => ({ id, sortAt });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).join();

describe('lista conjunta dos dois apps', () => {
  it('ordena da mais nova para a mais antiga, com os sem data no fim', () => {
    expect(
      ids(
        mergeByDate([
          { rows: [row('a', '2026-12-03'), row('b', null)], hasMore: false },
          { rows: [row('c', '2026-12-04T10:00:00Z'), row('d', '2026-12-01')], hasMore: false },
        ]),
      ),
    ).toBe('c,a,d,b');
  });

  it('segura o que passaria à frente de uma página ainda não lida', () => {
    const first = { rows: [row('a', '2026-12-05'), row('b', '2026-12-04')], hasMore: true };
    const second = { rows: [row('c', '2026-12-06'), row('d', '2026-12-01')], hasMore: false };
    expect(ids(mergeByDate([first, second]))).toBe('c,a,b');
    expect(ids(mergeByDate([{ ...first, hasMore: false }, second]))).toBe('c,a,b,d');
  });

  it('sem registros, fica vazia', () => {
    expect(mergeByDate([{ rows: [], hasMore: true }])).toEqual([]);
  });
});
