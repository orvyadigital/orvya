import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocxEditor } from './DocxEditor';

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: { post: () => Promise.resolve({ key: 'a'.repeat(32), config: {} }) },
}));

type EditorEvents = { onAppReady: () => void; onError: () => void };

afterEach(() => {
  cleanup();
  delete window.DocsAPI;
});

it('devolve o cabeçalho, com o Fechar, quando o editor carrega mas não abre o arquivo', async () => {
  let events: EditorEvents | undefined;
  window.DocsAPI = {
    DocEditor: class {
      constructor(_id: string, config: Record<string, unknown>) {
        events = config.events as EditorEvents;
      }
      destroyEditor() {}
      downloadAs() {}
    },
  };
  const onReady = vi.fn();
  render(
    <DocxEditor
      target={{ type: 'document', id: 'd1' }}
      onSession={vi.fn()}
      onReady={onReady}
      finishing={false}
      onFinish={vi.fn()}
      onClose={vi.fn()}
      title="Contrato.docx"
    />,
  );
  await waitFor(() => expect(events).toBeDefined());
  act(() => events!.onAppReady());
  expect(onReady).toHaveBeenLastCalledWith(true);
  act(() => events!.onError());
  expect(screen.getByText('Não foi possível abrir o editor.')).toBeTruthy();
  expect(onReady).toHaveBeenLastCalledWith(false);
});
