import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import KnowledgeHub from './KnowledgeHub';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1', name: 'Ana' }, tenant: { id: 't1' }, features: {} }),
  usePerms: () => ({ can: () => true, readOnly: false }),
}));

const ASSISTANT = {
  id: 'a1',
  name: 'Atendimento',
  description: null,
  instructions: null,
  responseGuidelines: [],
  guardrails: [],
  enabled: true,
  isDefault: true,
  createdAt: null,
  documents: 1,
  approvedResponses: 1,
  pendingResponses: 0,
};

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function setup(enabled = true) {
  vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
    if (path.endsWith('/assistants')) return { items: [ASSISTANT], limit: 3 } as never;
    if (path.endsWith('/documents')) return { items: [{ id: 'd1', kind: 'UPLOAD' }], limit: 10 } as never;
    return { items: [] } as never;
  });
  const onPlace = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <KnowledgeHub enabled={enabled} place={null} onPlace={onPlace} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onPlace;
}

const openPreview = async () => {
  const button = await screen.findByRole('button', { name: 'Novo conteúdo' });
  expect(button).toBeTruthy();
  const preview = screen.queryByRole('button', { name: 'Prévia' });
  if (preview) fireEvent.click(preview);
  return screen.getByLabelText('Pergunta de teste');
};

it('mostra o que já há em cada fonte e leva a gerenciar ou a adicionar', async () => {
  const onPlace = setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Gerenciar: Arquivos' }));
  expect(onPlace).toHaveBeenLastCalledWith({ section: 'documents' });
  expect(screen.getByText('1 arquivo')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar: Páginas da internet' }));
  expect(onPlace).toHaveBeenLastCalledWith({ section: 'documents', create: 'URL' });
  fireEvent.click(screen.getByRole('button', { name: 'Gerenciar: No ar' }));
  expect(onPlace).toHaveBeenLastCalledWith({ section: 'responses', filter: 'APPROVED' });
  // Sem nada a revisar, a linha não leva a lugar nenhum.
  expect(screen.queryByRole('button', { name: /A revisar/ })).toBeNull();
});

it('a prévia pergunta com a base de agora e manda o histórico na pergunta seguinte', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ runId: 'r1', status: 'DONE', text: 'Das 9h às 18h.', pending: [] } as never);
  setup();
  const box = await openPreview();
  fireEvent.change(box, { target: { value: 'Qual o horário?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText('Das 9h às 18h.')).toBeTruthy();
  expect(post).toHaveBeenCalledWith('/captain/playground', { message: 'Qual o horário?', history: [] });
  fireEvent.change(box, { target: { value: 'E no sábado?' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() =>
    expect(post).toHaveBeenLastCalledWith('/captain/playground', {
      message: 'E no sábado?',
      history: [
        { role: 'user', content: 'Qual o horário?' },
        { role: 'assistant', content: 'Das 9h às 18h.' },
      ],
    }),
  );
});

it('a pergunta de teste que passa do limite fica inteira na caixa, com o aviso', async () => {
  const post = vi.spyOn(api, 'post');
  setup();
  const box = (await openPreview()) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: 'a'.repeat(8_001) } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText('O texto tem 8.001 caracteres; o limite é 8.000.')).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  expect(box.getAttribute('maxlength')).toBeNull();
  expect(box.value).toHaveLength(8_001);
});

it('a ferramenta de fora espera a confirmação, e recusar segue a resposta sem ela', async () => {
  const post = vi.spyOn(api, 'post').mockImplementation(async (path: string) =>
    path.endsWith('/resume')
      ? ({ runId: 'r1', status: 'DONE', text: 'Não consultei.', pending: [] } as never)
      : ({
          runId: 'r1',
          status: 'AWAITING_APPROVAL',
          text: null,
          pending: [{ callId: 'c1', title: 'Consultar o sistema', summary: '' }],
        } as never),
  );
  setup();
  const box = await openPreview();
  fireEvent.change(box, { target: { value: 'Consulte' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(await screen.findByText('Consultar o sistema')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Não fazer' }));
  expect(await screen.findByText('Não consultei.')).toBeTruthy();
  expect(post).toHaveBeenLastCalledWith('/captain/runs/r1/resume', {
    decisions: [{ callId: 'c1', approved: false }],
  });
});

it('com a base desligada, explica onde ligar', () => {
  setup(false);
  expect(screen.getByRole('link', { name: 'Funcionalidades' }).getAttribute('href')).toBe(
    '/app/config/captain/features',
  );
});
