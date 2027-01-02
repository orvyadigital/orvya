import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import type { QuickAddKind } from '@/app/quickAdd';
import DocumentFormModal from './DocumentFormModal';

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<object>()),
  useMe: () => ({ user: { id: 'u1', name: 'Ana Souza' } }),
}));
vi.mock('@orvya/ui', async (original) => ({
  ...(await original<object>()),
  RichTextEditor: (props: { value: string; onChange: (html: string) => void; ariaLabel: string }) => (
    <textarea
      aria-label={props.ariaLabel}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const link = {
  id: 'd1',
  kind: 'LINK',
  description: 'Contrato',
  url: 'https://exemplo.test/a',
  matterId: null,
  matter: null,
  consultationId: 'at1',
  consultation: { id: 'at1', subject: 'Consulta' },
  contactId: 'c1',
  contact: { id: 'c1', name: 'Cliente Um' },
  responsibleId: 'u1',
};

function mount(kind: QuickAddKind = 'DOCUMENT_LINK', document: object = link, onClose = vi.fn()) {
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      (path === '/documents/d1'
        ? document
        : path === '/lookups/members'
          ? [{ userId: 'u1', name: 'Ana Souza' }]
          : []) as never,
  );
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <FeedbackProvider>
          <DocumentFormModal kind={kind} context={{ editId: 'd1' }} onClose={onClose} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return put;
}

it('a edição manda só o que mudou, sem desfazer o vínculo que outra pessoa trocou', async () => {
  const put = mount();
  fireEvent.change(await screen.findByDisplayValue('Contrato'), { target: { value: 'Contrato assinado' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(put).toHaveBeenCalledOnce());
  expect(put.mock.calls[0]).toEqual(['/documents/d1', { description: 'Contrato assinado' }]);
});

it('tirar o vínculo manda processo e atendimento juntos', async () => {
  const put = mount();
  fireEvent.click(await screen.findByDisplayValue('Consulta'));
  fireEvent.click(await screen.findByText('Limpar seleção'));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(put).toHaveBeenCalledOnce());
  expect(put.mock.calls[0]).toEqual(['/documents/d1', { matterId: null, consultationId: null }]);
});

it('salvar de novo depois de baixar não devolve o vínculo que outra pessoa trocou', async () => {
  const text = { ...link, kind: 'STANDARD', url: null, fileName: null, contentHtml: '<p>Texto</p>' };
  const put = mount('DOCUMENT_STANDARD', text);
  put.mockImplementation(
    async (_path, body) =>
      ({
        ...text,
        ...(body as object),
        matterId: 'm2',
        matter: { id: 'm2', title: 'Outro processo' },
        consultationId: null,
        consultation: null,
      }) as never,
  );
  const download = vi.spyOn(api, 'download').mockResolvedValue(undefined as never);
  const field = await screen.findByDisplayValue('Contrato');
  fireEvent.change(field, { target: { value: 'Contrato assinado' } });
  fireEvent.click(screen.getByRole('button', { name: 'Baixar PDF' }));
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  fireEvent.change(field, { target: { value: 'Contrato' } });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Salvar' }).hasAttribute('disabled')).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect(put.mock.calls.map((call) => call[1])).toEqual([
    { description: 'Contrato assinado' },
    { description: 'Contrato' },
  ]);
});

it('fechar depois de baixar só pergunta pelo que mudou depois do download', async () => {
  const onClose = vi.fn();
  const text = { ...link, kind: 'STANDARD', url: null, fileName: null, contentHtml: '<p>Texto</p>' };
  mount('DOCUMENT_STANDARD', text, onClose);
  vi.spyOn(api, 'download').mockResolvedValue(undefined as never);
  const field = await screen.findByDisplayValue('Contrato');
  fireEvent.change(field, { target: { value: 'Contrato assinado' } });
  fireEvent.click(screen.getByRole('button', { name: 'Baixar PDF' }));
  await screen.findByText('Documento salvo e download iniciado.');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Salvar' }).hasAttribute('disabled')).toBe(false),
  );

  fireEvent.change(field, { target: { value: 'Contrato revisto' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Descartar alterações?' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Continuar editando' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Descartar alterações?' })).toBeNull());
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.change(field, { target: { value: 'Contrato assinado' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it('o texto não entra por cima do que outra pessoa salvou, e dá para carregar a versão atual', async () => {
  const text = {
    ...link,
    kind: 'STANDARD',
    url: null,
    fileName: null,
    contentHtml: '<p>Texto</p>',
    version: 'v1',
  };
  const put = mount('DOCUMENT_STANDARD', text);
  put.mockRejectedValueOnce(
    new ApiError(409, 'VERSION_CONFLICT', 'Este documento foi alterado por outra pessoa.'),
  );
  const content = await screen.findByLabelText<HTMLTextAreaElement>('Conteúdo do documento');
  fireEvent.change(content, { target: { value: '<p>Meu texto</p>' } });
  const current = { ...text, contentHtml: '<p>Texto da colega</p>', version: 'v2' };
  vi.mocked(api.get).mockImplementation(async (path) => (path === '/documents/d1' ? current : []) as never);
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

  const dialog = within(await screen.findByRole('dialog', { name: 'Documento alterado por outra pessoa' }));
  expect(put).toHaveBeenLastCalledWith(
    '/documents/d1',
    { contentHtml: '<p>Meu texto</p>' },
    { 'If-Match': 'v1' },
  );
  fireEvent.click(dialog.getByRole('button', { name: 'Carregar a versão atual' }));
  await waitFor(() => expect(content.value).toBe('<p>Texto da colega</p>'));

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Salvar' }).hasAttribute('disabled')).toBe(false),
  );
  fireEvent.change(content, { target: { value: '<p>Texto da colega, revisto</p>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenLastCalledWith(
      '/documents/d1',
      { contentHtml: '<p>Texto da colega, revisto</p>' },
      { 'If-Match': 'v2' },
    ),
  );
});
