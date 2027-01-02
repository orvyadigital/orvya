import { act, renderHook } from '@testing-library/react-native';
import { fillDraft, getDraft, getDraftReply, setDraft, useDraft, watchDraft } from './drafts';
import type { QuickReply } from './types';

it('o texto pronto entra depois do que a pessoa já escrevia, e não se repete', () => {
  setDraft('d1', 'Olá, Ana.\n');
  fillDraft('d1', 'Segue o link.');
  fillDraft('d1', 'Segue o link.');
  expect(getDraft('d1')).toBe('Olá, Ana.\n\nSegue o link.');
  fillDraft('d2', 'Segue o link.');
  expect(getDraft('d2')).toBe('Segue o link.');
});

it('a caixa já aberta recebe o texto; depois de fechada, só o rascunho fica', () => {
  const received = jest.fn();
  const stop = watchDraft('d3', received);
  fillDraft('d3', 'Lembrete');
  expect(received).toHaveBeenCalledWith('Lembrete');
  stop();
  fillDraft('d3', 'Outro texto');
  expect(received).toHaveBeenCalledTimes(1);
  expect(getDraft('d3')).toBe('Lembrete\n\nOutro texto');
});

it('sair de uma caixa não desliga a que foi aberta depois', () => {
  const [first, second] = [jest.fn(), jest.fn()];
  const stopFirst = watchDraft('d4', first);
  watchDraft('d4', second);
  stopFirst();
  fillDraft('d4', 'Texto');
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledWith('Texto');
});

it('a mesma conversa aberta em duas telas: o que muda numa caixa muda na outra, uma vez só', () => {
  const boxes = [jest.fn(), jest.fn()];
  boxes.forEach((box) => watchDraft('d6', box));
  setDraft('d6', 'Bom dia');
  setDraft('d6', 'Bom dia');
  setDraft('d6', '');
  for (const box of boxes) expect(box.mock.calls).toEqual([['Bom dia'], ['']]);
});

it('a resposta rápida com anexo fica com o texto até sair, e o texto que chega de fora não a tira', () => {
  const reply = { id: 'r1' } as QuickReply;
  setDraft('d7', 'Segue a procuração.', reply);
  fillDraft('d7', 'Segue o link.');
  expect(getDraftReply('d7')).toBe(reply);
  setDraft('d7', '', null);
  expect(getDraftReply('d7')).toBeNull();
});

it('a lista só mostra rascunho com algum texto', async () => {
  setDraft('d5', '  \n');
  const { result } = await renderHook(() => useDraft('d5'));
  expect(result.current).toBe('');
  await act(async () => setDraft('d5', 'Bom dia '));
  expect(result.current).toBe('Bom dia');
});
