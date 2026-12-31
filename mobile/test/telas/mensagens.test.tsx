import { MESSAGES } from '../dados/contatos';
import { conversation, list } from '../dados/whatsapp';
import { fireEvent, openScreen, person, screen, server } from '../telas';
import { MessagesPanel } from '@/features/mensagens/MessagesPanel';

const ANA = { id: 'c-ana', label: 'Ana Souza Lima' };

const ContactPanel = () => <MessagesPanel contact={ANA} />;
const MatterPanel = () => <MessagesPanel matter={{ id: 'm-1', label: 'Ana x Banco' }} />;

describe('mensagens do contato', () => {
  test('mostra o histórico, com a situação de cada mensagem, e abre a mensagem inteira', async () => {
    await openScreen(
      '/painel',
      { painel: ContactPanel },
      { 'GET /messages': MESSAGES },
      { others: ['processos/[id]'] },
    );
    expect(await screen.findByText('Audiência confirmada')).toBeTruthy();
    expect(server.sent('GET /messages')[0].query.get('contactId')).toBe('c-ana');
    expect(screen.getByText('Enviado')).toBeTruthy();
    expect(screen.getByText('Conversa aberta')).toBeTruthy();
    // Uma situação que o app não conhece aparece neutra, sem o código do servidor.
    expect(screen.getByText('Sem situação')).toBeTruthy();
    expect(screen.getByText('20/12/2026, 10:30 · Carla Mendes')).toBeTruthy();

    await fireEvent.press(screen.getByText('Audiência confirmada'));
    expect(
      await screen.findByText(
        'E-mail para Ana Souza Lima, ana.lima@exemplo.com.br, em 20/12/2026, 10:30, por Carla Mendes.',
      ),
    ).toBeTruthy();
    // Uma vez na linha, resumida, e outra na folha, inteira.
    expect(screen.getAllByText(/A audiência foi confirmada para o dia 20/)).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Ana Souza Lima x Banco Exemplo' }));
    expect(screen).toHavePathname('/processos/m-1');
    expect(server.missing).toEqual([]);
  });

  test('vazio, diz que não há mensagem, sem oferecer o envio', async () => {
    await openScreen('/painel', { painel: ContactPanel }, { 'GET /messages': [] });
    expect(await screen.findByText('Nenhuma mensagem com o cliente')).toBeTruthy();
    expect(screen.queryByText('Enviar mensagem')).toBeNull();
  });

  test('sem conexão, oferece tentar de novo', async () => {
    await openScreen(
      '/painel',
      { painel: ContactPanel },
      {
        'GET /messages': () => {
          throw new TypeError('Network request failed');
        },
      },
    );
    expect(await screen.findByText('Você está sem conexão', {}, { timeout: 8000 })).toBeTruthy();
    server.on({ 'GET /messages': MESSAGES });
    await fireEvent.press(screen.getByText('Tentar novamente'));
    expect(await screen.findByText('Audiência confirmada')).toBeTruthy();
  }, 15_000);
});

describe('conversas do WhatsApp', () => {
  const ATTENDANT = person({ features: { whatsapp: true } });
  const chat = conversation({ unread: 2, lastPreview: 'Bom dia' });

  test('no contato, aparecem com o que há de novo e abrem a conversa', async () => {
    await openScreen(
      '/painel',
      { painel: ContactPanel },
      { 'GET /messages': [], 'GET /whatsapp/conversations': list([chat]) },
      { me: ATTENDANT, others: ['conversas/[id]'] },
    );
    expect(await screen.findByText('Marina Prates')).toBeTruthy();
    expect(screen.queryByText('Nenhuma mensagem com o cliente')).toBeNull();
    await fireEvent.press(screen.getByText('Marina Prates'));
    expect(screen).toHavePathname('/conversas/w1');
    expect(server.sent('GET /whatsapp/conversations')[0].query.get('contactId')).toBe('c-ana');
  });

  test('no processo, só com a API que conhece o filtro', async () => {
    await openScreen(
      '/painel',
      { painel: MatterPanel },
      { 'GET /messages': MESSAGES, 'GET /whatsapp/conversations': list([chat]) },
      { me: ATTENDANT },
    );
    expect(await screen.findByText('Audiência confirmada')).toBeTruthy();
    expect(server.sent('GET /whatsapp/conversations')).toHaveLength(0);
  });
});
