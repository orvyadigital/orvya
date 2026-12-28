import { fireEvent, ME, openScreen, person, screen, server } from '../telas';
import { SideMenu } from '@/features/menu/SideMenu';

const open = (me = ME, answers: Record<string, unknown> = {}) =>
  openScreen(
    '/menu',
    { menu: SideMenu },
    { 'GET /publications/counts': { RECEIVED: 0 }, 'GET /alerts/counts': { unread: 0 }, ...answers },
    {
      me,
      others: [
        'quadro',
        'conversas',
        'agenda',
        'processos',
        'publicacoes',
        'contatos',
        'busca',
        'notificacoes',
        'configuracoes',
      ],
    },
  );

test('mostra só as áreas liberadas para a pessoa', async () => {
  await open(
    person({
      membership: {
        profile: 'SUPERVISED_LAWYER',
        isAdmin: false,
        canAccessFinancial: false,
        canAccessHonoraries: false,
      } as never,
    }),
  );
  expect(await screen.findByText('Contatos')).toBeTruthy();
  for (const name of ['Financeiro', 'Cobranças']) expect(screen.queryByText(name)).toBeNull();
  expect(screen.queryByLabelText('Configurações')).toBeNull();
  await fireEvent.press(screen.getByText('Contatos'));
  expect(screen).toHavePathname('/contatos');
  expect(server.missing).toEqual([]);
});

test('os itens vêm em sequência, sem o que mora na barra de baixo e no rodapé', async () => {
  await open();
  const names = (await screen.findAllByRole('button')).map(({ props }) => props.accessibilityLabel);
  expect(names).toEqual([
    'Agenda',
    'Processos',
    'Publicações',
    'Quadro de atividades',
    'Contatos',
    'Atendimentos',
    'Documentos',
    'Assinatura digital',
    'Financeiro',
    'Cobranças',
    'Configurações',
    'Notificações',
  ]);
});

test('o WhatsApp mostra as não lidas, e sem número conectado só aparece para quem administra', async () => {
  const features = { ...ME.features, whatsapp: true };
  const summary = { connections: [{ id: 'n1' }], unread: 3, mine: 0, unassigned: 0, lists: [] };
  const lawyer = { features, membership: { profile: 'SUPERVISED_LAWYER', isAdmin: false } as never };
  const first = await open(person(lawyer), { 'GET /whatsapp/summary': summary });
  await fireEvent.press(await screen.findByLabelText('WhatsApp, 3 conversas não lidas'));
  expect(screen).toHavePathname('/conversas');
  await first.unmount();
  await open(person(lawyer), { 'GET /whatsapp/summary': { ...summary, connections: [], unread: 0 } });
  expect(await screen.findByText('Contatos')).toBeTruthy();
  expect(screen.queryByText('WhatsApp')).toBeNull();
});

test('o rodapé leva aos ajustes, à pesquisa e às notificações, com o que falta ler', async () => {
  await open(ME, { 'GET /alerts/counts': { unread: 120 } });
  expect(await screen.findByLabelText('Notificações, 120 não lidas')).toBeTruthy();
  expect(screen.getByText('99+', { includeHiddenElements: true })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Pesquisar no escritório'));
  expect(screen).toHavePathname('/busca');
});
