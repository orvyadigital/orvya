import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import DocxTemplateEditor from './DocxTemplateEditor';
import type { DocumentTemplate } from './types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const refused = () =>
  new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
    fieldErrors: [{ path: 'file', message: 'Não foi possível ler este arquivo .docx.' }],
  });

function mount(template: DocumentTemplate | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <DocxTemplateEditor template={template} onClose={vi.fn()} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return client;
}

async function pick(name: string) {
  const input = (await screen.findByRole('dialog')).querySelector<HTMLInputElement>(
    'input[data-slot="file-drop-input"]',
  )!;
  fireEvent.change(input, {
    target: {
      files: [
        new File(['PK'], name, {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      ],
    },
  });
}

it('mostra o motivo do servidor quando o arquivo Word é recusado, e não só "Revise os campos indicados"', async () => {
  const upload = vi.spyOn(api, 'upload').mockRejectedValue(refused());
  const client = mount(null);
  await pick('procuracao.docx');
  await waitFor(() =>
    expect(upload).toHaveBeenCalledWith('/document-templates/validate', expect.any(FormData)),
  );
  // No campo do arquivo e no aviso.
  await waitFor(() =>
    expect(screen.getAllByText('Não foi possível ler este arquivo .docx.').length).toBeGreaterThanOrEqual(2),
  );
  expect(screen.queryByText('Revise os campos indicados')).toBeNull();
  // Sem arquivo guardado, não há o que salvar.
  expect(screen.getByRole('button', { name: 'Salvar' })).toHaveProperty('disabled', true);
  client.clear();
});

it('retirado ou recusado o arquivo novo, o modelo volta ao arquivo guardado e pode ser salvo', async () => {
  const upload = vi.spyOn(api, 'upload').mockResolvedValueOnce({ custom: ['Multa'] });
  const client = mount({
    id: 't1',
    title: 'Acordo',
    contentHtml: '',
    fileName: 'Acordo',
    storageKey: 'modelos/t1.docx',
    sourceName: 'acordo.docx',
    customVariables: [{ name: 'Valor_acordado', label: 'Valor do acordo' }],
    position: 0,
    authorId: null,
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
  });
  await pick('novo.docx');
  await screen.findByLabelText(/Multa/);
  expect(screen.queryByLabelText(/Valor_acordado/)).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Remover novo.docx' }));
  expect(screen.getByLabelText(/Valor_acordado/)).toHaveProperty('value', 'Valor do acordo');
  expect(screen.queryByLabelText(/Multa/)).toBeNull();

  upload.mockRejectedValueOnce(refused());
  await pick('ruim.docx');
  await screen.findByText(
    'Não foi possível ler este arquivo .docx. O modelo continua com o arquivo atual.',
  );
  fireEvent.change(screen.getByLabelText(/Título do modelo/), { target: { value: 'Acordo trabalhista' } });
  upload.mockResolvedValueOnce({});
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(upload).toHaveBeenLastCalledWith('/document-templates/t1/docx', expect.any(FormData)),
  );
  const body = upload.mock.lastCall![1];
  expect(body.get('title')).toBe('Acordo trabalhista');
  expect(body.get('file')).toBeNull();
  expect(JSON.parse(String(body.get('customVariables')))).toEqual([
    { name: 'Valor_acordado', label: 'Valor do acordo' },
  ]);
  client.clear();
});

it('o título digitado durante a conferência não é trocado pelo nome do arquivo', async () => {
  let finish: (value: any) => void = () => {};
  vi.spyOn(api, 'upload').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const client = mount(null);
  await pick('procuracao.docx');
  await screen.findByText('Conferindo o arquivo…');
  fireEvent.change(screen.getByLabelText(/Título do modelo/), { target: { value: 'Procuração ad judicia' } });
  finish({ custom: [] });
  await screen.findByRole('button', { name: 'Remover procuracao.docx' });
  expect(screen.getByLabelText(/Título do modelo/)).toHaveProperty('value', 'Procuração ad judicia');
  expect(screen.getByLabelText(/Nome do arquivo gerado/)).toHaveProperty('value', 'procuracao');
  client.clear();
});
