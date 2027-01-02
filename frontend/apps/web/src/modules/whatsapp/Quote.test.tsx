import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { Replying } from './Quote';

afterEach(cleanup);

it('a mensagem respondida fica num cartão como o dos anexos, com quem escreveu, o texto e o cancelar', () => {
  const onCancel = vi.fn();
  render(
    <FeedbackProvider>
      <Replying
        quoted={{
          id: 'm1',
          direction: 'OUT',
          author: null,
          authorId: null,
          preview: 'Teste',
          type: 'text',
          text: 'Teste',
          mediaName: null,
          mediaReady: false,
        }}
        contactName="Ana"
        onCancel={onCancel}
      />
    </FeedbackProvider>,
  );
  const card = screen.getByRole('group', { name: 'Respondendo' });
  expect(card.className).toContain('wa-files');
  expect(screen.getByText('Escritório')).toBeTruthy();
  expect(screen.getByText('Teste')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar resposta' }));
  expect(onCancel).toHaveBeenCalledOnce();
});
