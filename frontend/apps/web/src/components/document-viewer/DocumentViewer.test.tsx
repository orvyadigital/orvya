import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DocumentViewerHost } from './DocumentViewer';
import { sessionContext } from '@/lib/sessionContext';
import { closeDocumentViewer, openDocumentViewer } from './viewerStore';

const editor = vi.hoisted(() => ({ finish: vi.fn() }));
// O Blob do jsdom não lê o conteúdo: aqui o arquivo é sempre um Word.
vi.mock('./viewerStore', async (original) => ({
  ...(await original<typeof import('./viewerStore')>()),
  kindOf: async () => 'docx',
}));
vi.mock('./DocxDocument', () => ({ DocxDocument: () => <p>Prévia do Word</p> }));
vi.mock('./PdfDocument', () => ({ PdfDocument: () => null }));
vi.mock('./DocxEditor', () => ({
  docEditorEnabled: () => Promise.resolve(true),
  finishDocEditing: editor.finish,
  DocxEditor: ({ onSession }: { onSession: (key: string) => void }) => (
    <button type="button" onClick={() => onSession('a'.repeat(32))}>
      Sessão aberta
    </button>
  ),
}));

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const office = (id: string) => ({
  user: { id: 'u1' },
  tenant: { id },
  sessionKind: 'APP',
  impersonation: null,
});

beforeEach(() => {
  editor.finish.mockReset();
  render(
    <MemoryRouter>
      <FeedbackProvider>
        <DocumentViewerHost />
      </FeedbackProvider>
    </MemoryRouter>,
  );
});
afterEach(() => {
  closeDocumentViewer();
  cleanup();
  sessionContext.accept(null);
});

async function edit() {
  openDocumentViewer({
    name: 'Contrato.docx',
    load: async () => ({ blob: new Blob([new Uint8Array([0x50, 0x4b, 3, 4])], { type: DOCX }), type: DOCX }),
    edit: { type: 'document', id: 'd1' },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Sessão aberta' }));
}

it('não fecha o editor quando a edição não foi gravada, e diz o motivo', async () => {
  editor.finish.mockResolvedValue({
    saved: false,
    failed: true,
    message: 'Não foi possível gravar o arquivo agora.',
  });
  await edit();
  fireEvent.click(screen.getByRole('button', { name: 'Concluir edição' }));
  expect(await screen.findByText('A edição não foi gravada.')).toBeTruthy();
  expect(screen.getByText(/Não foi possível gravar o arquivo agora\. O texto continua aberto/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sessão aberta' })).toBeTruthy();
});

it('avisa quando fecha no meio e a gravação falha', async () => {
  editor.finish.mockResolvedValue({
    saved: false,
    failed: true,
    message: 'O editor não respondeu ao pedido de salvar.',
  });
  await edit();
  fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
  expect(await screen.findByText('A edição não foi gravada.')).toBeTruthy();
});

it('diz quando a edição ficou em outro documento', async () => {
  editor.finish.mockResolvedValue({ saved: true, documentId: 'd2' });
  await edit();
  fireEvent.click(screen.getByRole('button', { name: 'Concluir edição' }));
  expect(await screen.findByText('Sua edição ficou em outro documento.')).toBeTruthy();
  await waitFor(() => expect(screen.getByText('Prévia do Word')).toBeTruthy());
});

it.each([
  ['sai', () => sessionContext.accept(null)],
  ['troca de escritório', () => sessionContext.accept(office('b'))],
  ['muda de sessão em outra aba', () => sessionContext.block('changed')],
])('o documento sai da tela quando a pessoa %s', async (_case, leave) => {
  act(() => sessionContext.accept(office('a')));
  act(() =>
    openDocumentViewer({ name: 'Contrato.docx', load: async () => ({ blob: new Blob(['x']), type: DOCX }) }),
  );
  expect(await screen.findByText('Prévia do Word')).toBeTruthy();
  // A conferência periódica da mesma sessão não fecha o documento.
  act(() => sessionContext.accept(office('a')));
  expect(screen.getByText('Prévia do Word')).toBeTruthy();
  act(leave);
  await waitFor(() => expect(screen.queryByText('Prévia do Word')).toBeNull());
});
