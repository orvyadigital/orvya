import { blockedReason, boxCount, boxesOf, canSend } from './labels';
import type { ConnectionLite, Summary } from './types';

const connection: ConnectionLite = {
  id: 'n1',
  name: 'Recepção',
  displayPhone: null,
  mode: 'CLOUD',
  status: 'ACTIVE',
  suspended: false,
  aiMode: 'OFF',
  needsPin: false,
  historySync: null,
  historyProgress: null,
};

it('só escreve com permissão, contato liberado e número em ordem', () => {
  expect(blockedReason(connection, true, false)).toBeNull();
  expect(blockedReason(connection, false, false)).toMatch(/só de leitura/);
  expect(blockedReason(connection, true, true)).toMatch(/bloqueado/);
  expect(blockedReason(undefined, true, false)).toMatch(/desconectado/);
  expect(blockedReason({ ...connection, status: 'RECONNECT_REQUIRED' }, true, false)).toMatch(
    /conectar de novo/,
  );
  expect(blockedReason({ ...connection, suspended: true }, true, false)).toMatch(/limite do plano/);
  expect(blockedReason({ ...connection, needsPin: true }, true, false)).toMatch(/PIN/);
});

it('num grupo, diz quando o número saiu e quando só os administradores escrevem', () => {
  const group = { size: 4, left: false, admin: false, canSend: true };
  expect(blockedReason(connection, true, false, group)).toBeNull();
  expect(blockedReason(connection, true, false, { ...group, canSend: false })).toMatch(/administradores/);
  expect(blockedReason(connection, true, false, { ...group, left: true, canSend: false })).toMatch(
    /não faz mais parte/,
  );
  // Sem permissão ou sem conexão, o motivo é esse, e não o grupo.
  expect(blockedReason(connection, false, false, { ...group, left: true })).toMatch(/só de leitura/);
  expect(blockedReason(undefined, true, false, { ...group, canSend: false })).toMatch(/desconectado/);
});

it('o filtro de grupos só existe com um número que os atende', () => {
  const values = (summary: Partial<Summary>) => boxesOf(summary as Summary).map(({ value }) => value);
  expect(values({ groups: true })).toContain('GROUPS');
  expect(values({ groups: false })).not.toContain('GROUPS');
  // Uma API anterior não diz nada.
  expect(values({})).not.toContain('GROUPS');
});

it('começa conversa só por número conectado, dentro do plano e com o PIN informado', () => {
  expect(canSend(connection)).toBe(true);
  expect(canSend({ ...connection, suspended: true })).toBe(false);
  expect(canSend({ ...connection, needsPin: true })).toBe(false);
  expect(canSend({ ...connection, status: 'DISCONNECTED' })).toBe(false);
});

it('número por QR Code também começa conversa', () => {
  expect(canSend({ ...connection, mode: 'QR' })).toBe(true);
});

it('conta só as caixas que pedem atenção', () => {
  const summary = { unread: 3, mine: 2, unassigned: 1 } as Summary;
  expect(
    (['UNREAD', 'MINE', 'UNASSIGNED', 'ALL', 'CLOSED'] as const).map((box) => boxCount(summary, box)),
  ).toEqual([3, 2, 1, 0, 0]);
});
