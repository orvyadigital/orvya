import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import type { WaMarketingData } from './types';
import { WaMarketing } from './WaMarketing';

vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => ({ canWrite: false }),
}));
afterEach(cleanup);

const meta = { current_page: 1, last_page: 3, total: 60, per_page: 25 };
const DATA: WaMarketingData = {
  enabled: true,
  obstacle: null,
  invites: false,
  daily_limit: 100,
  min_days: 7,
  sent_today: 0,
  hours: [8, 20],
  kpis: { accepted: 0, signers: 0, waiting: 0, people: 0, left: 0, sent: 0, delivered: 0, read: 0 },
  segments: [],
  triggers: [],
  plans: [],
  templates: [],
  campaigns: { data: [], meta },
  people: { data: [], meta: { ...meta, last_page: 1, total: 0 } },
};

it('escolher o tipo pede a lista filtrada ao ODSign, e não só filtra a página aberta', () => {
  const onKind = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules: ['integrations'],
              message: null,
            }}
          >
            <WaMarketing
              marketing={DATA}
              kind="all"
              onKind={onKind}
              onPage={vi.fn()}
              onTemplate={vi.fn()}
              onRecreate={vi.fn()}
            />
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText('Automações'));
  expect(onKind).toHaveBeenCalledWith('automation');
});
