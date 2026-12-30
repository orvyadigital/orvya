import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CircleIconButton, FeedbackProvider, Icon, RowActionButton, RowMenu } from '@orvya/ui';
import { SectionAction } from './SectionAction';

// O botão de ação só com ícone é um só no app: o desenho vem do `CircleIconButton`, e não de cada tela.

afterEach(cleanup);

const LOOK = [
  'rounded-full!',
  'border-[color:var(--circle-border,var(--border))]!',
  'bg-background!',
  'hover:bg-secondary!',
];

describe('CircleIconButton', () => {
  it('dá o mesmo desenho às linhas das listas, aos blocos e ao "Mais ações"', () => {
    render(
      <FeedbackProvider>
        <CircleIconButton label="Adicionar">
          <Icon name="plus" />
        </CircleIconButton>
        <RowActionButton label="Reagendar">
          <Icon name="calendar-alt" />
        </RowActionButton>
        <SectionAction label="Editar partes" />
        <RowMenu label="Mais ações" items={[{ label: 'Abrir' }]} />
      </FeedbackProvider>,
    );
    for (const name of ['Adicionar', 'Reagendar', 'Editar partes', 'Mais ações'])
      expect([...screen.getByRole('button', { name }).classList]).toEqual(expect.arrayContaining(LOOK));
  });

  it('a marca de estado (`plain`) fica sem fundo', () => {
    render(
      <FeedbackProvider>
        <CircleIconButton plain label="Marcar como lida">
          <span />
        </CircleIconButton>
      </FeedbackProvider>,
    );
    const { classList } = screen.getByRole('button', { name: 'Marcar como lida' });
    expect(classList.contains('no-fill')).toBe(true);
    expect(classList.contains('bg-background!')).toBe(false);
  });
});
