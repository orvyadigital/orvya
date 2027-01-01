import { describe, expect, it } from 'vitest';
import { groupErrors, type RecentError } from './errors';

const error = (at: string | null, patch: Partial<RecentError> = {}): RecentError => ({
  at,
  level: 'ERROR',
  message: 'Falha ao gerar relatório',
  ...patch,
});

describe('últimos erros', () => {
  it('o mesmo erro fica numa linha só, com a hora da última vez', () => {
    const groups = groupErrors([
      error('2026-12-30T10:00:00Z'),
      error('2026-12-31T10:00:00Z'),
      error('2026-12-29T10:00:00Z'),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ count: 3, at: '2026-12-31T10:00:00Z' });
  });

  it('do mais novo para o mais antigo; sem a hora, por último', () => {
    const groups = groupErrors([
      error(null, { message: 'sem hora' }),
      error('2026-12-30T10:00:00Z', { message: 'antigo' }),
      error('2026-12-31T10:00:00Z', { message: 'novo' }),
    ]);
    expect(groups.map((g) => g.message)).toEqual(['novo', 'antigo', 'sem hora']);
  });

  it('não mistura o mesmo texto de apps, níveis ou exceções diferentes', () => {
    const at = '2026-12-31T10:00:00Z';
    const groups = groupErrors([
      error(at, { source: 'Orvya' }),
      error(at, { source: 'ODSign' }),
      error(at, { source: 'ODSign', level: 'CRITICAL' }),
      error(at, { source: 'ODSign', exception: 'RuntimeException' }),
    ]);
    expect(groups).toHaveLength(4);
    expect(new Set(groups.map((g) => g.key)).size).toBe(4);
  });
});
