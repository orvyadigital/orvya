import { Stack } from 'expo-router';
import type { ComponentType } from 'react';
import { ATTENDANT, conversation, groupRow, list, summary } from '../dados/whatsapp';
import { fireEvent, openScreen, screen, server, waitFor, within } from '../telas';
import { ConversationsScreen } from '@/features/whatsapp/ConversationsScreen';
import type { Conversation } from '@/features/whatsapp/types';

const open = (items: Conversation[], answers: Record<string, unknown> = {}) =>
  openScreen(
    '/conversas',
    { _layout: Stack as ComponentType, 'conversas/index': ConversationsScreen },
    { 'GET /whatsapp/summary': summary(), 'GET /whatsapp/conversations': list(items), ...answers },
    { me: ATTENDANT, others: ['conversas/[id]/index', 'conversas/arquivadas'] },
  );
const last = { id: 'm1', preview: 'Bom dia', type: 'text', text: 'Bom dia' };

test('a situação da última mensagem fica dentro do texto da prévia', async () => {
  await open([
    conversation({
      lastDirection: 'OUT',
      lastMessage: { ...last, direction: 'OUT', status: 'READ', text: 'Segue o contrato' },
    }),
  ]);
  const row = await screen.findByRole('button', { name: /^Marina Prates, Segue o contrato, lida/ });
  // Os vistos fazem parte do parágrafo: a segunda linha começa embaixo deles.
  const preview = within(row).getByText(/Segue o contrato/);
  expect(within(preview).getByTestId('situacao-READ', { includeHiddenElements: true })).toBeTruthy();
});

test('no grupo, a prévia diz quem escreveu', async () => {
  await open([
    groupRow({
      lastMessage: { ...last, direction: 'IN', status: 'RECEIVED', author: 'Ana', authorId: 'p1' },
    }),
  ]);
  expect(await screen.findByRole('button', { name: /^Obra da Rua Um, Ana: Bom dia/ })).toBeTruthy();
});

test('o filtro de grupos busca só os grupos', async () => {
  await open([conversation()]);
  await fireEvent.press(await screen.findByRole('tab', { name: 'Grupos' }));
  await waitFor(() =>
    expect(server.sent('GET /whatsapp/conversations').at(-1)!.query.get('box')).toBe('GROUPS'),
  );
});

test('com uma API anterior, sem grupos nem o tipo da última mensagem, a lista continua a mesma', async () => {
  const old = summary();
  delete old.groups;
  await open([conversation({ lastDirection: 'OUT', lastPreview: 'Até amanhã' })], {
    'GET /whatsapp/summary': old,
  });
  expect(await screen.findByRole('button', { name: /^Marina Prates, Escritório: Até amanhã/ })).toBeTruthy();
  expect(screen.queryByRole('tab', { name: 'Grupos' })).toBeNull();
});
