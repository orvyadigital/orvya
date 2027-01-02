import { Stack } from 'expo-router';
import type { ComponentType } from 'react';
import { ANA, CONTEXT, listItem, PADARIA } from '../dados/contatos';
import { answerAlert } from '../dados/processos';
import {
  ATTENDANT,
  connection,
  group,
  groupRow,
  list,
  opened,
  openedGroup,
  summary,
} from '../dados/whatsapp';
import { chooseFromMenus } from '../menu';
import { fireEvent, openScreen, person, screen, server, waitFor } from '../telas';
import { ContactScreen } from '@/features/whatsapp/ContactScreen';
import { getDraft, setDraft } from '@/features/whatsapp/drafts';
import type { ConversationDetail } from '@/features/whatsapp/types';
import { api } from '@/lib/api';
import { confirm } from '@/lib/dialogs';
import { pending } from '@/lib/pending';
import { session } from '@/lib/session';

jest.mock('@/lib/dialogs', () => ({
  ...jest.requireActual('@/lib/dialogs'),
  confirm: jest.fn(async () => true),
}));

let mockKeys = 0;
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: () => `chave-${++mockKeys}`,
}));

/** A conexão cai antes da resposta: o servidor pode ter feito o que foi pedido. */
const lose = () => {
  throw new TypeError('Network request failed');
};
const keysOf = (route: string) => server.sent(route).map(({ headers }) => headers['Idempotency-Key']);

const open = (
  conversation: ConversationDetail,
  answers: Record<string, unknown> = {},
  me: ReturnType<typeof person> = ATTENDANT,
) =>
  openScreen(
    `/conversas/${conversation.id}/contato`,
    { _layout: Stack as ComponentType, 'conversas/[id]/contato': ContactScreen },
    {
      'GET /whatsapp/summary': summary(),
      'GET /whatsapp/conversations': list([]),
      'GET /whatsapp/conversations/:id': conversation,
      'GET /whatsapp/conversations/:id/people': [],
      'GET /whatsapp/conversations/:id/group': group(),
      'GET /whatsapp/conversations/:id/group/requests': { items: [] },
      'GET /messages/context': CONTEXT,
      'GET /consultations': { items: [] },
      'GET /contacts': list([]),
      'GET /contacts/:id': { ...ANA, id: 'c1' },
      ...answers,
    },
    {
      me,
      others: ['conversas/index', 'conversas/[id]/index', 'contatos/[id]/index', 'contatos/[id]/editar'],
    },
  );
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('dados do contato', () => {
  test('traz o contato, o atendimento e o que se faz com a conversa, e leva à edição', async () => {
    await open(opened());
    expect(await screen.findByText('(11) 90000-0001 · Cliente')).toBeTruthy();
    for (const name of ['Ligar', 'Criar atividade', 'Criar atendimento', 'Criar grupo com Marina'])
      expect(await button(name)).toBeTruthy();
    for (const name of [
      'Adicionar aos favoritos',
      'Limpar conversa',
      'Bloquear Marina Prates',
      'Apagar conversa',
    ])
      expect(await button(name)).toBeTruthy();
    await press('Editar contato');
    expect(screen).toHavePathname('/contatos/c1/editar');
    expect(server.missing).toEqual([]);
  });

  test('quem não pode mudar o cadastro não vê "Editar"', async () => {
    await open(opened(), { 'GET /contacts/:id': { ...ANA, id: 'c1', canEdit: false } });
    await button('Ligar');
    await waitFor(() => expect(server.sent('GET /contacts/c1')).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Editar contato' })).toBeNull();
  });

  test('sem contato, não busca nada dele e oferece criar ou vincular', async () => {
    await open(opened({ contact: null, name: 'Marina' }));
    expect(await button('Criar contato')).toBeTruthy();
    expect(await button('Já é contato')).toBeTruthy();
    expect(server.sent('GET /messages/context')).toHaveLength(0);
    expect(server.sent('GET /consultations')).toHaveLength(0);
    expect(server.missing).toEqual([]);
  });

  test('criar o contato de novo, depois de uma resposta perdida, repete o mesmo pedido', async () => {
    await open(opened({ contact: null, name: 'Marina' }), {
      'POST /contacts': lose,
      'PATCH /whatsapp/conversations/:id': opened(),
    });
    await press('Criar contato');
    await press('Criar');
    expect(await screen.findByText(/Sem conexão com o servidor/)).toBeTruthy();
    server.on({ 'POST /contacts': { id: 'c1' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Criar' })).toBeEnabled());
    await press('Criar');
    await waitFor(() =>
      expect(server.sent('PATCH /whatsapp/conversations/w1')[0]?.body).toEqual({ contactId: 'c1' }),
    );
    const [first, second] = keysOf('POST /contacts');
    expect(first).toMatch(/^chave-/);
    expect(second).toBe(first);
  });

  test('apagar a conversa leva também o rascunho e o que não saiu do aparelho', async () => {
    await open(opened(), { 'DELETE /whatsapp/conversations/:id': undefined });
    await button('Apagar conversa');
    const queue = `${session.context()}:w1`;
    pending.set(queue, [{ clientId: 'a1' }]);
    setDraft('w1', 'Amanhã eu');
    await press('Apagar conversa');
    await waitFor(() => expect(screen).toHavePathname('/conversas'));
    expect(server.sent('DELETE /whatsapp/conversations/w1')).toHaveLength(1);
    expect(pending.get(queue)).toBeUndefined();
    expect(getDraft('w1')).toBe('');
  });

  test('sem número que atende grupos, não oferece criar um', async () => {
    await open(opened(), {
      'GET /whatsapp/summary': summary({ groups: false, connections: [connection({ groups: false })] }),
    });
    await button('Ligar');
    expect(screen.queryByRole('button', { name: /^Criar grupo com/ })).toBeNull();
  });

  test('"Criar grupo com…" já começa com a pessoa escolhida', async () => {
    await open(opened(), { 'POST /whatsapp/groups': openedGroup() });
    await press('Criar grupo com Marina');
    await press('Avançar (1)');
    await fireEvent.changeText(await screen.findByLabelText('Nome do grupo'), 'Obra da Rua Um');
    await press('Criar grupo');
    await waitFor(() => expect(screen).toHavePathname('/conversas/g1'));
    expect(server.sent('POST /whatsapp/groups')[0].body).toEqual({
      connectionId: 'n1',
      subject: 'Obra da Rua Um',
      phones: ['(11) 90000-0001'],
    });
  });

  test('fechar o grupo começado pergunta antes; só com quem a tela trouxe, fecha direto', async () => {
    const alert = answerAlert('Continuar editando');
    await open(opened());
    await press('Criar grupo com Marina');
    await button('Avançar (1)');
    await fireEvent.press(screen.getAllByLabelText('Fechar')[0]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Avançar (1)' })).toBeNull());
    expect(alert).not.toHaveBeenCalled();

    await press('Criar grupo com Marina');
    await press('Avançar (1)');
    await fireEvent.changeText(await screen.findByLabelText('Nome do grupo'), 'Obra da Rua Um');
    await fireEvent.press(screen.getAllByLabelText('Fechar')[0]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Nome do grupo').props.value).toBe('Obra da Rua Um');
  });

  test('"Adicionar ao grupo" acha o grupo que só aparece na segunda página', async () => {
    const left = groupRow({ group: { size: 3, left: true, admin: false, canSend: false } });
    await open(opened(), {
      'GET /whatsapp/conversations': ({ query }: { query: URLSearchParams }) =>
        query.get('cursor')
          ? list([groupRow({ id: 'g2', name: 'Inventário' })])
          : { ...list([left]), nextCursor: '1' },
    });
    await press('Adicionar ao grupo');
    expect(await button(/^Inventário/)).toBeTruthy();
    expect(screen.queryByText('O escritório ainda não está em nenhum grupo.')).toBeNull();
  });

  test('sem resposta, o grupo pede para conferir antes, e criar de novo repete o mesmo pedido', async () => {
    const post = jest.spyOn(api, 'post');
    await open(opened(), { 'POST /whatsapp/groups': lose });
    await press('Criar grupo com Marina');
    await press('Avançar (1)');
    await fireEvent.changeText(await screen.findByLabelText('Nome do grupo'), 'Obra da Rua Um');
    await press('Criar grupo');
    expect(await screen.findByText(/Confira a lista antes de tentar de novo/)).toBeTruthy();
    // Com muita gente, a criação passa do prazo comum.
    expect(post).toHaveBeenCalledWith(
      '/whatsapp/groups',
      expect.anything(),
      expect.objectContaining({ timeout: 180_000 }),
    );
    server.on({ 'POST /whatsapp/groups': openedGroup() });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Criar grupo' })).toBeEnabled());
    await press('Criar grupo');
    await waitFor(() => expect(screen).toHavePathname('/conversas/g1'));
    const [first, second] = keysOf('POST /whatsapp/groups');
    expect(first).toMatch(/^chave-/);
    expect(second).toBe(first);
  });
});

describe('dados do grupo', () => {
  const contact = {
    ...listItem(ANA),
    phones: [{ type: 'WHATSAPP', number: '(11) 91234-5678', operator: null }],
  };
  const addAna = async () => {
    // O botão do alto e a linha antes dos membros fazem o mesmo.
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Adicionar membros' }))[0]);
    await press(/^Ana Souza Lima, /);
    await press('Adicionar (1)');
  };

  test('mostra a descrição, as permissões e os membros', async () => {
    await open(openedGroup());
    expect(await screen.findByText('Avisos da obra.')).toBeTruthy();
    expect(screen.getByText('Grupo · 3 membros')).toBeTruthy();
    expect(screen.getByText('Grupo criado por Ana em 01/12/2026.')).toBeTruthy();
    expect(screen.getByLabelText('Enviar mensagens')).toBeTruthy();
    expect(screen.getByRole('header', { name: '3 membros' })).toBeTruthy();
    expect(screen.getByText('(11) 90000-0003')).toBeTruthy();
    // Um grupo não se bloqueia nem vira contato.
    expect(screen.queryByRole('button', { name: /^Bloquear/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Criar contato' })).toBeNull();
    expect(server.missing).toEqual([]);
  });

  test('a descrição mudada pergunta antes de fechar a folha', async () => {
    await open(openedGroup());
    await press(/^Descrição do grupo: /);
    const text = 'Avisos e fotos da obra.';
    await fireEvent.changeText(await screen.findByLabelText('Descrição do grupo'), text);
    answerAlert('Continuar editando');
    await fireEvent.press(screen.getAllByLabelText('Fechar')[0]);
    expect(screen.getByLabelText('Descrição do grupo').props.value).toBe(text);
    answerAlert('Descartar alterações');
    await fireEvent.press(screen.getAllByLabelText('Fechar')[0]);
    await waitFor(() => expect(screen.queryByLabelText('Descrição do grupo')).toBeNull());
  });

  test('o administrador remove uma pessoa, depois de confirmar', async () => {
    await open(openedGroup(), { 'POST /whatsapp/conversations/:id/group/person': group({ size: 2 }) });
    await screen.findByText('~Bruno');
    chooseFromMenus('Remover do grupo');
    await fireEvent.press(screen.getByLabelText('~Bruno, (11) 90000-0003'));
    await waitFor(() =>
      expect(server.sent('POST /whatsapp/conversations/g1/group/person')[0]?.body).toEqual({
        id: 'p2',
        action: 'remove',
      }),
    );
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Remover ~Bruno?' }));
  });

  test('a escolha de membros acha quem só aparece depois de uma página sem celular', async () => {
    const mute = { ...list([listItem(PADARIA) as never]), nextCursor: '1' };
    await open(openedGroup(), {
      'GET /contacts': ({ query }: { query: URLSearchParams }) =>
        query.get('cursor') ? list([contact as never]) : mute,
    });
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Adicionar membros' }))[0]);
    expect(await button(/^Ana Souza Lima, /)).toBeTruthy();
    expect(screen.queryByText(/^Nenhum contato com celular/)).toBeNull();
  });

  test('avisa quem não entrou, e por quê', async () => {
    await open(openedGroup(), {
      'GET /contacts': list([contact as never]),
      'POST /whatsapp/conversations/:id/group/people': {
        group: group(),
        failed: [{ phone: '(11) 91234-5678', reason: 'só entra pelo link de convite.' }],
      },
    });
    await addAna();
    expect(
      await screen.findByText('Ninguém entrou. (11) 91234-5678: só entra pelo link de convite.'),
    ).toBeTruthy();
    expect(server.sent('POST /whatsapp/conversations/g1/group/people')[0].body).toEqual({
      phones: ['(11) 91234-5678'],
    });
  });

  test('sem resposta ao adicionar, pede para conferir em vez de falar em falta de internet', async () => {
    await open(openedGroup(), {
      'GET /contacts': list([contact as never]),
      'POST /whatsapp/conversations/:id/group/people': lose,
    });
    await addAna();
    expect(await screen.findByText(/Confira a lista antes de tentar de novo/)).toBeTruthy();
    expect(screen.queryByText(/Verifique sua internet/)).toBeNull();
  });

  test('sair do grupo pergunta antes', async () => {
    const left = group({ left: true, can: { edit: false, send: false, add: false, manage: false } });
    await open(openedGroup(), { 'POST /whatsapp/conversations/:id/group/leave': left });
    await press('Sair do grupo');
    expect(await screen.findByText('O número do escritório não faz mais parte deste grupo.')).toBeTruthy();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sair de “Obra da Rua Um”?' }));
    expect(screen.queryByRole('button', { name: 'Sair do grupo' })).toBeNull();
  });

  test('quem não administra o grupo não vê as permissões nem o convite', async () => {
    await open(openedGroup(), {
      'GET /whatsapp/conversations/:id/group': group({
        admin: false,
        can: { edit: false, send: true, add: false, manage: false },
      }),
    });
    await screen.findByText('~Bruno');
    expect(screen.queryByLabelText('Enviar mensagens')).toBeNull();
    expect(screen.queryByText('Copiar o link')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adicionar membros' })).toBeNull();
    expect(server.sent('GET /whatsapp/conversations/g1/group/requests')).toHaveLength(0);
  });
});
