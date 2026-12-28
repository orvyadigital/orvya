import { blockedReason, boxCount, canSend, canStart } from './labels';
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

it('começa conversa só por número conectado, dentro do plano e com o PIN informado', () => {
  expect(canStart(connection)).toBe(true);
  expect(canStart({ ...connection, suspended: true })).toBe(false);
  expect(canStart({ ...connection, needsPin: true })).toBe(false);
  expect(canStart({ ...connection, status: 'DISCONNECTED' })).toBe(false);
});

it('número por QR Code responde, mas não começa conversa', () => {
  expect(canSend({ ...connection, mode: 'QR' })).toBe(true);
  expect(canStart({ ...connection, mode: 'QR' })).toBe(false);
});

it('conta só as caixas que pedem atenção', () => {
  const summary = { unread: 3, mine: 2, unassigned: 1 } as Summary;
  expect(
    (['UNREAD', 'MINE', 'UNASSIGNED', 'ALL', 'CLOSED'] as const).map((box) => boxCount(summary, box)),
  ).toEqual([3, 2, 1, 0, 0]);
});
