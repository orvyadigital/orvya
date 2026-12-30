import { Pressable, Text, View } from 'react-native';
import { ATTENDANT, connection, conversation, list, opened, summary } from '../dados/whatsapp';
import { fireEvent, openScreen, person, screen, server, waitFor } from '../telas';
import { getDraft, setDraft } from '@/features/whatsapp/drafts';
import type { Conversation } from '@/features/whatsapp/types';
import { useWhatsAppSend, type WhatsAppTarget } from '@/features/whatsapp/useWhatsAppSend';

/** Uma tela qualquer que leva um texto à conversa. */
const screenFor = (target: WhatsAppTarget) =>
  function Probe() {
    const { available, send, sheet } = useWhatsAppSend();
    return (
      <View>
        {available && (
          <Pressable accessibilityRole="button" onPress={() => send(target)}>
            <Text>Enviar</Text>
          </Pressable>
        )}
        <Text>Pronta</Text>
        {sheet}
      </View>
    );
  };
const TARGET: WhatsAppTarget = {
  title: 'Enviar lembrete',
  subject: 'O lembrete',
  text: 'Audiência amanhã.',
  contactId: 'c1',
  contactName: 'Marina Prates',
};
const open = (target: WhatsAppTarget, items: Conversation[], answers = {}, me = ATTENDANT) =>
  openScreen(
    '/tela',
    { tela: screenFor(target) },
    {
      'GET /whatsapp/summary': summary(),
      'GET /whatsapp/conversations': list(items),
      'GET /messages/context': { phones: [{ type: 'WHATSAPP', number: '(11) 90000-0001' }] },
      ...answers,
    },
    { me, others: ['conversas/[id]'] },
  );
const press = async () => fireEvent.press(await screen.findByText('Enviar'));

beforeEach(() => setDraft('w1', ''));

test('acha a conversa da pessoa, e não o grupo nem a bloqueada, e deixa o texto na caixa sem enviar', async () => {
  await open(TARGET, [
    conversation({ id: 'g1', isGroup: true }),
    conversation({ id: 'w0', blocked: true }),
    conversation(),
  ]);
  await press();
  await waitFor(() => expect(screen).toHavePathname('/conversas/w1'));
  expect(getDraft('w1')).toBe('Audiência amanhã.');
  expect(server.requests.filter(({ method }) => method !== 'GET')).toEqual([]);
});

test('sem conversa, começa uma pelo celular do cadastro', async () => {
  await open(TARGET, [], { 'POST /whatsapp/conversations': opened() });
  await press();
  await waitFor(() => expect(screen).toHavePathname('/conversas/w1'));
  expect(server.sent('POST /whatsapp/conversations')[0].body).toEqual({
    connectionId: 'n1',
    phone: '(11) 90000-0001',
    contactId: 'c1',
  });
});

test('sem contato, vale o cliente principal do processo', async () => {
  const party = (contactId: string, isMainClient: boolean) => ({
    contactId,
    contactName: contactId,
    isClient: true,
    isMainClient,
  });
  await open({ ...TARGET, contactId: null, matterId: 'm1' }, [conversation()], {
    'GET /matters/m1': { parties: [party('c9', false), party('c1', true)] },
  });
  await press();
  await waitFor(() => expect(screen).toHavePathname('/conversas/w1'));
  expect(server.sent('GET /whatsapp/conversations')[0].query.get('contactId')).toBe('c1');
});

test('sem celular, a pessoa escolhe a conversa', async () => {
  await open(TARGET, [], { 'GET /messages/context': { phones: [] }, 'GET /contacts': list([]) });
  await press();
  expect(
    await screen.findByText('Marina Prates não tem celular com DDD no cadastro. Escolha a conversa.'),
  ).toBeTruthy();
});

test.each([
  ['o número está desconectado', { connections: [connection({ status: 'DISCONNECTED' })] }, ATTENDANT],
  [
    'o escritório é só para consulta',
    {},
    person({ features: { whatsapp: true }, tenant: { readOnly: true } }),
  ],
])('não se oferece quando %s', async (_reason, changes, me) => {
  await open(TARGET, [], { 'GET /whatsapp/summary': summary(changes) }, me);
  await screen.findByText('Pronta');
  await waitFor(() => expect(server.sent('GET /whatsapp/summary')).toHaveLength(1));
  expect(screen.queryByText('Enviar')).toBeNull();
});
