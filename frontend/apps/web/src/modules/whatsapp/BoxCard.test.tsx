import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { BoxCard, ExpandButton } from './BoxCard';

afterEach(cleanup);

function Box() {
  const [expanded, onExpand] = useState(false);
  return (
    <main>
      <p>Mensagens</p>
      <BoxCard mode="reply" expanded={expanded} onExpand={onExpand}>
        <div className="wa-write">
          <input aria-label="Mensagem" />
          <ExpandButton expanded={expanded} onExpand={onExpand} />
        </div>
      </BoxCard>
    </main>
  );
}

it('ampliada, a caixa vira uma janela sem perder o que estava escrito, e o Escape a devolve', () => {
  const { container } = render(<Box />);
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Mensagem' });
  expect(container.contains(field)).toBe(true);
  fireEvent.change(field, { target: { value: 'Bom dia' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar a caixa' }));
  const dialog = screen.getByRole('dialog', { name: 'Escrever uma resposta' });
  // O mesmo campo, fora da página, que fica parada.
  expect(dialog.contains(field)).toBe(true);
  expect(container.contains(field)).toBe(false);
  expect(container.hasAttribute('inert')).toBe(true);
  expect(field.value).toBe('Bom dia');
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(container.contains(field)).toBe(true);
  expect(container.hasAttribute('inert')).toBe(false);
  expect(field.value).toBe('Bom dia');
});

it('desmontar a conversa com a janela aberta libera a página', () => {
  const { container, unmount } = render(<Box />);
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar a caixa' }));
  unmount();
  expect(container.hasAttribute('inert')).toBe(false);
  expect(document.querySelector('.wa-box-host')).toBeNull();
});
