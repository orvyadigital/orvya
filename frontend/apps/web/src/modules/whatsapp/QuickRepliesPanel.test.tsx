import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { QuickRepliesPanel, type ReplyDraft } from './QuickRepliesPanel';

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
});

function open(initial: ReplyDraft) {
  const onClose = vi.fn();
  const client = new QueryClient();
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <QuickRepliesPanel initial={initial} onClose={onClose} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return onClose;
}

it('com anexo, o texto que não cabe na legenda não é salvo', () => {
  const upload = vi.spyOn(api, 'upload');
  const attachment = { name: 'tabela.pdf', mime: 'application/pdf', type: 'document', size: 1000 };
  const reply = { id: 'r1', shortcut: 'tabela', name: 'tabela', canEdit: true, updatedAt: '', attachment };
  open({ reply: { ...reply, body: 'a'.repeat(1025) } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  expect(screen.getByText('O texto pode ter até 1.024 caracteres com o anexo.')).toBeTruthy();
  expect(upload).not.toHaveBeenCalled();
});

it('o texto que veio da conversa fecha direto; o que a pessoa mudou pergunta antes', async () => {
  const untouched = open({ body: 'Recebemos o documento.' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(untouched).toHaveBeenCalledOnce());
  cleanup();

  const changed = open({ body: 'Recebemos o documento.' });
  fireEvent.change(screen.getByRole('textbox', { name: /^Mensagem/ }), {
    target: { value: 'Recebemos o documento. Obrigado!' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  const confirm = await screen.findByRole('dialog', { name: 'Descartar alterações?' });
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole('button', { name: 'Descartar alterações' }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
});
