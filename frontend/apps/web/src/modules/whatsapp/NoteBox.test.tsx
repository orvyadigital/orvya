import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { keys, type ConversationEvent } from './api';
import { getDraft, setDraft } from './drafts';
import { EventItem } from './EventItem';
import { NoteBox } from './NoteBox';

const note: ConversationEvent = {
  id: 'n1',
  type: 'NOTE',
  by: { id: 'u1', name: 'Paula Lima' },
  at: '2026-12-28T12:00:00Z',
  body: 'Veja isto @Rui Costa',
  mentions: [{ id: 'u2', name: 'Rui Costa' }],
  to: null,
  until: null,
  reason: null,
  canDelete: true,
};
const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  setDraft('c1:nota', '');
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

async function show(node: ReactNode, people = [{ id: 'u2', name: 'Rui Costa' }]) {
  vi.spyOn(api, 'get').mockResolvedValue(people as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>{node}</FeedbackProvider>
    </QueryClientProvider>,
  );
  await act(async () => {});
  return client;
}

it('a nota do rascunho é salva com quem ela menciona e entra na conversa', async () => {
  setDraft('c1:nota', 'Veja isto @Rui Costa');
  const post = vi.spyOn(api, 'post').mockResolvedValue(note);
  const client = await show(<NoteBox conversationId="c1" active />);
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar nota' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/whatsapp/conversations/c1/notes', {
      body: 'Veja isto @Rui Costa',
      mentionIds: ['u2'],
    }),
  );
  await waitFor(() => expect(getDraft('c1:nota')).toBe(''));
  expect(client.getQueryData(keys.events('c1'))).toEqual([note]);
});

const TEAM = [
  { id: 'u3', name: 'Ana' },
  { id: 'u4', name: 'Ana Maria' },
  { id: 'u5', name: 'Bruno' },
];

it('a nota que volta do rascunho avisa só quem ela cita pelo nome inteiro', async () => {
  setDraft('c1:nota', '@Ana Maria, confira');
  const post = vi.spyOn(api, 'post').mockResolvedValue(note);
  await show(<NoteBox conversationId="c1" active />, TEAM);
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar nota' }));
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(post.mock.calls[0]![1]).toMatchObject({ mentionIds: ['u4'] });
});

it('marcar mais alguém não esquece quem já estava no rascunho', async () => {
  setDraft('c1:nota', '@Bruno');
  const post = vi.spyOn(api, 'post').mockResolvedValue(note);
  await show(<NoteBox conversationId="c1" active />, TEAM);
  const box = screen.getByRole('textbox', { name: 'Nota interna' });
  act(() => box.focus());
  if (document.activeElement !== box) fireEvent.focus(box);
  // O jsdom não digita em contenteditable: o texto entra pelo colar.
  fireEvent.paste(box, {
    clipboardData: { getData: (kind: string) => (kind === 'text/plain' ? ' @ana m' : '') },
  });
  await screen.findByRole('listbox', { name: 'Pessoas para mencionar' });
  fireEvent.keyDown(box, { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar nota' }));
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  expect(post.mock.calls[0]![1]).toMatchObject({ mentionIds: ['u4', 'u5'] });
});

it.each([
  [true, ''],
  [false, 'Ligar amanhã'],
])('com a pessoa já em outra conversa, a nota só volta ao rascunho se falhar (salva: %s)', async (saved, left) => {
  setDraft('c1:nota', 'Ligar amanhã');
  let answer = () => {};
  const post = vi.spyOn(api, 'post').mockImplementation(
    () =>
      new Promise<never>((resolve, reject) => {
        answer = () => (saved ? resolve(note as never) : reject(new TypeError('Failed to fetch')));
      }),
  );
  await show(<NoteBox conversationId="c1" active />);
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar nota' }));
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  cleanup();
  expect(getDraft('c1:nota')).toBe('');
  await act(async () => answer());
  await waitFor(() => expect(getDraft('c1:nota')).toBe(left));
});

it('apagar a nota pede confirmação', async () => {
  const del = vi.spyOn(api, 'del').mockResolvedValue(undefined);
  await show(<EventItem event={note} conversationId="c1" />);
  expect(screen.getByRole('note', { name: 'Nota interna de Paula Lima' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Apagar nota' }));
  const buttons = await screen.findAllByRole('button', { name: 'Apagar nota' });
  expect(del).not.toHaveBeenCalled();
  fireEvent.click(buttons.at(-1)!);
  await waitFor(() => expect(del).toHaveBeenCalledWith('/whatsapp/notes/n1'));
});
