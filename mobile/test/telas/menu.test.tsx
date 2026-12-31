import { fireEvent, ME, openScreen, person, screen, server, waitFor } from '../telas';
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
        'perfil',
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

test('a foto vem no alto, e os itens, na ordem do menu do web, sem o que mora na barra de baixo', async () => {
  await open();
  const names = (await screen.findAllByRole('button')).map(({ props }) => props.accessibilityLabel);
  expect(names).toEqual([
    'Meu perfil',
    'Assinatura digital',
    'Agenda',
    'Kanban',
    'Contatos',
    'Processos',
    'Atendimentos',
    'Financeiro',
    'Cobranças',
    'Documentos',
    'Publicações',
    'Configurações',
    'Notificações',
  ]);
});

test('a foto no alto abre Meu perfil', async () => {
  await open();
  await fireEvent.press(await screen.findByLabelText('Meu perfil'));
  expect(screen).toHavePathname('/perfil');
});

test('as conversas do WhatsApp ficam só na barra de baixo', async () => {
  await open(person({ features: { ...ME.features, whatsapp: true } }), {
    'GET /whatsapp/summary': { connections: [{ id: 'n1' }], unread: 3, mine: 0, unassigned: 0, lists: [] },
  });
  await waitFor(() => expect(server.sent('GET /whatsapp/summary')).toHaveLength(1));
  expect(await screen.findByText('Kanban')).toBeTruthy();
  for (const name of [/WhatsApp/, /Conversas/]) expect(screen.queryByLabelText(name)).toBeNull();
});

test('o rodapé leva aos ajustes, à pesquisa e às notificações, com o que falta ler', async () => {
  await open(ME, { 'GET /alerts/counts': { unread: 120 } });
  expect(await screen.findByLabelText('Notificações, 120 não lidas')).toBeTruthy();
  expect(screen.getByText('99+', { includeHiddenElements: true })).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Pesquisar no escritório'));
  expect(screen).toHavePathname('/busca');
});
