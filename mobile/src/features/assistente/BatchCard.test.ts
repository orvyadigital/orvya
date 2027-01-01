import { exactValue } from './ApprovalCard';
import { batchEnding } from './BatchCard';
import { toSegments } from './message';
import type { Approval, Part } from './types';

const change = (callId: string, patch: Partial<Approval> = {}): Part => ({
  type: 'tool',
  name: 'editar_atividade',
  label: 'Preparando a alteração',
  summary: null,
  approval: { state: 'requested', callId, title: 'Editar tarefa', changes: [], ...patch },
});
const text: Part = { type: 'text', text: 'Mais uma coisa.' };

it('as alterações do mesmo grupo viram um bloco só, mesmo separadas por texto', () => {
  const segments = toSegments([change('1', { group: 'g' }), text, change('2', { group: 'g' })]);
  expect(segments.map(({ kind }) => kind)).toEqual(['approvals', 'text']);
  expect(segments[0]).toMatchObject({ items: [{ name: 'editar_atividade' }, { name: 'editar_atividade' }] });
});

it('sem grupo, junta só as que vieram em seguida', () => {
  const segments = toSegments([change('1'), change('2'), text, change('3')]);
  expect(segments.map((segment) => (segment.kind === 'approvals' ? segment.items.length : 0))).toEqual([
    2, 0, 1,
  ]);
});

it('diz como o bloco terminou', () => {
  expect(batchEnding(['done', 'done', 'done'])).toBe('Tudo feito');
  expect(batchEnding(['done', 'done', 'failed'])).toBe('2 de 3 feitas · 1 com erro');
  expect(batchEnding(['done', 'denied', 'skipped'])).toBe('1 de 3 feitas · 2 sem gravar');
  expect(batchEnding(['denied', 'denied'])).toBe('Nada foi gravado.');
});

it('mostra o texto exato que vai ser gravado ou enviado', () => {
  const after = 'Olá, (teste) Asaas.\n\nSegue o contrato.';
  expect(exactValue({ label: 'Mensagem', before: null, after })).toBe(after);
});
