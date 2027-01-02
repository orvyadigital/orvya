import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { ApiError, api } from '@/lib/api';
import type { KnowledgeDocument } from './api';
import DocumentsPanel from './DocumentsPanel';

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function show(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>{ui}</FeedbackProvider>
    </QueryClientProvider>,
  );
}

/** Abre o menu ⋮ do item e escolhe a ação. */
async function choose(item: string, action: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Ações de ${item}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}

const DOC: KnowledgeDocument = {
  id: 'd1',
  assistantId: 'a1',
  title: 'Perguntas do site',
  kind: 'URL',
  sourceUrl: 'https://exemplo.adv.br/faq',
  mimeType: null,
  sizeBytes: null,
  status: 'READY',
  error: null,
  responseCount: 4,
  syncEnabled: true,
  lastSyncedAt: null,
  createdAt: null,
};

function open(items: KnowledgeDocument[], limit = 50) {
  vi.spyOn(api, 'get').mockResolvedValue({ items, limit } as never);
  show(<DocumentsPanel assistantId="a1" />);
}

it('uma atualização que falha deixa os documentos e a janela aberta na tela', async () => {
  open([DOC]);
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar documento' }));
  await screen.findByRole('dialog');
  vi.mocked(api.get).mockRejectedValue(new TypeError('Failed to fetch'));
  await act(() => clients[0]!.refetchQueries());
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText('Perguntas do site')).toBeTruthy();
});

it('"Ler de novo" avisa que apaga as perguntas não editadas, inclusive as no ar, antes de fazer', async () => {
  open([DOC]);
  const post = vi.spyOn(api, 'post').mockResolvedValue(DOC as never);
  await choose('Perguntas do site', 'Ler de novo');
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toMatch(/que ninguém editou saem da base, inclusive as que estão no ar/);
  expect(dialog.textContent).toMatch(/gasta créditos/);
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ler de novo' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/captain/knowledge/documents/d1/reindex', {}));
});

it('sem pergunta a perder, "Ler de novo" roda direto', async () => {
  // Nada na base, ou a parte já lida: a leitura só acrescenta o que falta.
  for (const doc of [
    { ...DOC, status: 'FAILED' as const, responseCount: 0 },
    { ...DOC, resumes: true, error: 'A leitura parou antes do fim.' },
  ]) {
    open([doc]);
    const post = vi.spyOn(api, 'post').mockResolvedValue(DOC as never);
    await choose('Perguntas do site', 'Ler de novo');
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    vi.restoreAllMocks();
  }
});

it('o arquivo segue inteiro, ao lado dos campos, com o tipo da extensão quando o sistema não diz', async () => {
  open([DOC]);
  const upload = vi.spyOn(api, 'upload').mockResolvedValue(DOC as never);
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar documento' }));
  const dialog = await screen.findByRole('dialog');
  const notes = new File(['# Manual'], 'manual.md');
  fireEvent.change(dialog.querySelector('#document-file')!, { target: { files: [notes] } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  const [path, form] = upload.mock.calls[0];
  expect(path).toBe('/captain/knowledge/assistants/a1/documents');
  expect(JSON.parse(String(form.get('payload')))).toEqual({ kind: 'UPLOAD' });
  const file = form.get('file') as File;
  expect([file.name, file.type, file.size]).toEqual(['manual.md', 'text/markdown', 8]);
});

it('o endereço recusado diz o motivo no aviso e marca o campo', async () => {
  open([DOC]);
  const reason = 'Esse endereço já está na base de conhecimento deste assistente.';
  vi.spyOn(api, 'post').mockRejectedValue(
    new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
      fieldErrors: [{ path: 'sourceUrl', message: reason }],
    }),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar documento' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Endereço na web' }));
  const address = await within(dialog).findByLabelText('Endereço da página');
  fireEvent.change(address, { target: { value: DOC.sourceUrl } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
  expect(await within(dialog).findByText(reason)).toBeTruthy();
  expect(address.getAttribute('aria-invalid')).toBe('true');
  await waitFor(() => expect(screen.getAllByText(reason)).toHaveLength(2));
  expect(screen.queryByText('Revise os campos indicados')).toBeNull();
});

it('a releitura diária diz o que troca quando a página muda', async () => {
  open([DOC]);
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar documento' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Endereço na web' }));
  expect(await screen.findByText(/Quando a página muda, as perguntas dela que ninguém editou são trocadas/)).toBeTruthy();
});

it('exclui dizendo quantas perguntas saem, no singular e no plural', async () => {
  for (const [responseCount, text] of [
    [0, '«Perguntas do site» sai da base. Não tem como desfazer.'],
    [1, '«Perguntas do site» sai da base com a pergunta que veio dele. Não tem como desfazer.'],
    [4, '«Perguntas do site» sai da base com as 4 perguntas que vieram dele. Não tem como desfazer.'],
  ] as const) {
    open([{ ...DOC, responseCount }]);
    await choose('Perguntas do site', 'Excluir');
    expect(await screen.findByText(text)).toBeTruthy();
    cleanup();
  }
});

it('no limite do plano, diz por que não dá para adicionar', async () => {
  open([DOC], 1);
  expect(await screen.findByText(/O plano permite 1 documento\. Para adicionar outro, exclua este\./)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Adicionar documento' }) as HTMLButtonElement).disabled).toBe(true);
});
