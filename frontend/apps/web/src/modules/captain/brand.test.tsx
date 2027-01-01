import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { STATUS_KEY, type CaptainStatus } from './api';
import { AssistantLogo, engineOf, useAssistantBrand, type AssistantEngine } from './brand';

afterEach(cleanup);

function Sample({ engine }: { engine?: AssistantEngine }) {
  return (
    <>
      <span>{useAssistantBrand().name}</span>
      <AssistantLogo engine={engine} tamanho={24} rotulo="" />
    </>
  );
}
const show = (status?: CaptainStatus, engine?: AssistantEngine) => {
  const client = new QueryClient();
  if (status) client.setQueryData(STATUS_KEY, status);
  return render(
    <QueryClientProvider client={client}>
      <Sample engine={engine} />
    </QueryClientProvider>,
  ).container;
};

it('mostra o Orvya IA até a pessoa conectar o ChatGPT', () => {
  const container = show();
  expect(screen.getByText('Orvya IA')).toBeTruthy();
  expect(container.querySelector('.oia')).toBeTruthy();
});

it('com o ChatGPT conectado, troca o nome e a marca', () => {
  const container = show({ available: true, engine: 'chatgpt' });
  expect(screen.getByText('ChatGPT')).toBeTruthy();
  expect(container.querySelector('.oia')).toBeNull();
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/brand/integrations/chatgpt.svg');
});

it('a resposta guardada fica com a marca de quem a escreveu', () => {
  expect([engineOf('claude-opus-5-6'), engineOf('gpt-x'), engineOf(null)]).toEqual([
    'orvya',
    'chatgpt',
    'orvya',
  ]);
  expect(show({ available: true, engine: 'chatgpt' }, 'orvya').querySelector('.oia')).toBeTruthy();
});

it('com o Claude do escritório conectado, troca o nome e a marca', () => {
  const container = show({ available: true, engine: 'orvya', claude: true });
  expect(screen.getByText('Claude')).toBeTruthy();
  expect(container.querySelector('img')?.getAttribute('src')).toBe('/brand/integrations/claude.svg');
  expect(container.querySelector('img')?.className).toContain('brightness-0 dark:invert');
});
