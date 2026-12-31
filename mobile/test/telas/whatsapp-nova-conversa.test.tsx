import { Stack } from 'expo-router';
import type { ComponentType } from 'react';
import { Platform } from 'react-native';
import { ANA, listItem, PADARIA } from '../dados/contatos';
import { ATTENDANT, connection, conversation, groupRow, list, opened, summary } from '../dados/whatsapp';
import { act, fireEvent, openScreen, Refusal, screen, server, waitFor } from '../telas';
import { NewConversationScreen } from '@/features/whatsapp/NewConversationScreen';

const ANDROID = Platform.OS === 'android';
const page = (items: unknown[]) => ({ items, nextCursor: null, total: items.length, totalAll: items.length });
const contacts = [listItem(ANA), listItem(PADARIA)];

const open = (answers: Record<string, unknown> = {}) =>
  openScreen(
    '/conversas/nova',
    { _layout: Stack as ComponentType, 'conversas/nova': NewConversationScreen },
    {
      'GET /whatsapp/summary': summary(),
      'GET /whatsapp/conversations': list([]),
      'GET /contacts': ({ query }: { query: URLSearchParams }) => page(query.get('q') ? [] : contacts),
      'GET /contacts/duplicates': [],
      'POST /whatsapp/conversations': opened({ id: 'w9' }),
      ...answers,
    },
    { me: ATTENDANT, others: ['conversas/[id]/index', 'contatos/novo'] },
  );

/** No Android, a pesquisa só aparece depois da lupa. */
const search = async (text: string) => {
  if (ANDROID) await fireEvent.press(await screen.findByRole('button', { name: 'Pesquisar contatos' }));
  const field = await screen.findByTestId('pesquisa');
  await fireEvent.changeText(field, text);
  await fireEvent(field, 'submitEditing');
};

test('o toque num contato já abre a conversa, com o teclado', async () => {
  await open();
  await fireEvent.press(await screen.findByRole('button', { name: /^Ana Souza Lima, \(11\) 98765-4321/ }));
  await waitFor(() => expect(screen).toHavePathname('/conversas/w9'));
  expect(screen).toHaveSearchParams({ id: 'w9', escrever: '1' });
  expect(server.sent('POST /whatsapp/conversations')[0].body).toEqual({
    connectionId: 'n1',
    phone: '(11) 98765-4321',
    contactId: 'c-ana',
  });
});

test('os contatos frequentes são as conversas recentes, sem os grupos nem os bloqueados', async () => {
  await open({
    'GET /whatsapp/conversations': list([
      conversation(),
      groupRow(),
      conversation({ id: 'w3', name: 'Contato bloqueado', blocked: true }),
    ]),
  });
  expect(await screen.findByText('Contatos frequentes')).toBeTruthy();
  expect(screen.queryByText('Obra da Rua Um')).toBeNull();
  expect(screen.queryByText('Contato bloqueado')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Marina Prates' }));
  await waitFor(() => expect(screen).toHavePathname('/conversas/w1'));
  expect(server.sent('POST /whatsapp/conversations')).toHaveLength(0);
});

test('um número que não é de ninguém começa a conversa', async () => {
  await open();
  await search('45 99999-0000');
  expect(await screen.findByText('Não estão na sua lista de contatos')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Conversar com +55 45 99999-0000' }));
  await waitFor(() => expect(screen).toHavePathname('/conversas/w9'));
  expect(server.sent('POST /whatsapp/conversations')[0].body).toEqual({
    connectionId: 'n1',
    phone: '5545999990000',
  });
});

test('o número recusado mostra o motivo na linha', async () => {
  await open({
    'POST /whatsapp/conversations': new Refusal(422, 'VALIDATION_ERROR', 'Revise os campos.', {
      fieldErrors: [{ path: 'phone', message: 'Este telefone não tem WhatsApp.' }],
    }),
  });
  await search('45999990000');
  await fireEvent.press(await screen.findByRole('button', { name: /^Conversar com/ }));
  expect(await screen.findByText('Este telefone não tem WhatsApp.')).toBeTruthy();
  expect(screen).toHavePathname('/conversas/nova');
});

test('"Novo contato" leva o número digitado', async () => {
  await open();
  await search('45999990000');
  await screen.findByText('Não estão na sua lista de contatos');
  await fireEvent.press(screen.getByRole('button', { name: 'Novo contato' }));
  await waitFor(() => expect(screen).toHavePathname('/contatos/novo'));
  expect(screen).toHaveSearchParams({ de: 'conversa', telefone: '(45) 99999-0000' });
});

test('com mais de um número, a conversa sai pelo escolhido, que começa no primeiro', async () => {
  await open({
    'GET /whatsapp/summary': summary({
      connections: [connection(), connection({ id: 'n2', name: 'Financeiro' })],
    }),
  });
  expect(await screen.findByLabelText('Pelo número, Recepção')).toBeTruthy();
});

test('sem número pronto para enviar, a tela diz por quê', async () => {
  await open({
    'GET /whatsapp/summary': summary({ connections: [connection({ status: 'DISCONNECTED' as never })] }),
  });
  expect(
    await screen.findByText('Nenhum número do escritório está pronto para enviar mensagens.'),
  ).toBeTruthy();
});

test('no iPhone, as letras ficam na margem; no Android, o total de contatos embaixo do título', async () => {
  await open();
  await screen.findByRole('button', { name: /^Ana Souza Lima, \(11\) 98765-4321/ });
  if (ANDROID) {
    expect(screen.getByText('2 contatos')).toBeTruthy();
    expect(screen.queryByTestId('letras')).toBeNull();
    return;
  }
  const letters = screen.getByTestId('letras');
  await act(async () => {
    letters.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  });
  expect(screen.getByTestId('letras').props.accessibilityValue).toEqual({ text: 'B' });
});
