import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { addDaysIso, setTimeZone, todayIso } from '@/lib/format';
import CalendarPage from './CalendarPage';

const quickAdd = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'owner' }, preferences: null }),
  usePerms: () => ({
    can: () => true,
    canCreateActivity: () => true,
    readOnly: false,
    member: { userId: 'owner', profile: 'COORDINATOR', teamIds: [] },
  }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => quickAdd }));
vi.mock('@/modules/activities/ActivityList', () => ({ ActivityList: () => <p>Lista de compromissos</p> }));

const clients: QueryClient[] = [];
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  quickAdd.mockReset();
  vi.restoreAllMocks();
  setTimeZone();
});

const activity = {
  id: 'evento',
  title: 'Reunião',
  type: 'EVENT',
  status: 'OPEN',
  dueDate: '2026-11-03',
  startAt: '2026-11-03T17:00:00.000Z',
  endAt: '2026-11-03T18:00:00.000Z',
  allDay: false,
  participantIds: [],
  responsibleId: 'owner',
  createdById: 'owner',
  version: 4,
};

function open(query: string, items: Record<string, unknown>[] = [activity], total = items.length) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  vi.spyOn(api, 'get').mockImplementation((async (path: string) => {
    if (path === '/activities') return { items, total };
    if (path === '/holidays') return [{ id: 'f', date: '2026-11-02', name: 'Finados' }];
    return [];
  }) as typeof api.get);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/calendar?${query}`]}>
        <FeedbackProvider>
          <CalendarPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const event = () => screen.findByRole('button', { name: '14:00 Reunião' });

it('troca a visualização pelo teclado, menos ao digitar num campo', async () => {
  open('view=week&date=2026-11-03');
  await event();
  fireEvent.keyDown(document.body, { key: 'd' });
  expect(screen.getByRole('button', { name: 'Dia', pressed: true })).toBeTruthy();
  fireEvent.keyDown(document.body, { key: '3' });
  expect(await screen.findByRole('button', { name: '3 dias' })).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith(
    '/activities',
    expect.objectContaining({ from: '2026-11-03', to: '2026-11-05' }),
    { signal: expect.any(AbortSignal) },
  );
  const field = document.body.appendChild(document.createElement('input'));
  fireEvent.keyDown(field, { key: 'm' });
  field.remove();
  expect(screen.queryByRole('button', { name: 'Mês', pressed: true })).toBeNull();
});

it('mostra os feriados e os esconde pelo painel', async () => {
  open('view=month&date=2026-11-03');
  expect(await screen.findByText('Finados')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Feriados' }));
  expect(screen.queryByText('Finados')).toBeNull();
});

it('avisa das atividades do fim de semana oculto e volta a mostrá-las', async () => {
  localStorage.setItem('orvya:calendar-weekends', '0');
  open('view=week&date=2026-11-03', [
    {
      ...activity,
      id: 'prazo',
      type: 'DEADLINE',
      title: 'Contestação',
      startAt: null,
      endAt: null,
      dueDate: '2026-11-07',
    },
  ]);
  const notice = await screen.findByRole('button', { name: '1 atividade no fim de semana' });
  expect(screen.queryByRole('button', { name: 'Contestação' })).toBeNull();
  fireEvent.click(notice);
  expect(screen.getByRole('button', { name: 'Contestação' })).toBeTruthy();
});

it('cria o evento com o horário marcado ao arrastar num espaço vazio', async () => {
  const { container } = open('view=week&date=2026-11-03');
  await event();
  // O calendário do painel lateral também marca os dias, em células de tabela.
  const column = container.querySelector('div[data-day="2026-11-04"]')!;
  // O jsdom não tem PointerEvent com coordenadas: o evento de mouse com o mesmo nome leva os dados.
  const pointer = (type: string, clientY: number) => {
    const e = new MouseEvent(type, { bubbles: true, button: 0, clientY });
    Object.defineProperty(e, 'pointerType', { value: 'mouse' });
    fireEvent(column, e);
  };
  pointer('pointerdown', 9 * 60);
  pointer('pointermove', 10 * 60 + 30);
  expect(container.querySelector('[data-preview]')?.textContent).toBe('09:00 – 10:30');
  pointer('pointerup', 10 * 60 + 30);
  expect(quickAdd).toHaveBeenCalledWith('EVENT', { date: '2026-11-04', time: '09:00', durationMinutes: 90 });
});

it.each([
  ['desfaz', null, 'Mudança desfeita.'],
  [
    'não desfaz por cima do que mudou depois',
    new ApiError(409, 'VERSION_CONFLICT', 'Recarregue.'),
    'Não foi possível desfazer: a atividade foi alterada depois.',
  ],
])('reagenda pelo menu do botão direito e %s', async (_case, refusal, notice) => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ version: 5 });
  const put = vi.spyOn(api, 'put').mockImplementation(async () => {
    if (refusal) throw refusal;
    return {} as never;
  });
  open('view=week&date=2026-11-03');
  fireEvent.contextMenu(await event());
  expect(screen.getByRole('menuitem', { name: 'Duplicar' })).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reagendar' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Amanhã' }));
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }));
  expect(await screen.findByText(notice)).toBeTruthy();
  // A versão é a que a mudança gravou.
  expect(put).toHaveBeenCalledExactlyOnceWith(
    '/activities/evento?scope=this',
    { startAt: activity.startAt, endAt: activity.endAt },
    { 'If-Match': '5' },
  );
});

it('reagendar a ocorrência de uma série abre o formulário com a data nova', async () => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({});
  open('view=week&date=2026-11-03', [{ ...activity, recurrenceParentId: 'serie' }]);
  fireEvent.contextMenu(await event());
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reagendar' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Amanhã' }));
  await waitFor(() =>
    expect(quickAdd).toHaveBeenCalledWith('EVENT', {
      editId: 'evento',
      date: addDaysIso(todayIso(), 1),
      time: '14:00',
    }),
  );
  expect(patch).not.toHaveBeenCalled();
});

it('duplicar leva a atividade inteira e, no dia inteiro, também os dias', async () => {
  const trip = {
    ...activity,
    title: 'Viagem',
    allDay: true,
    startAt: '2026-11-03T03:00:00.000Z',
    endAt: '2026-11-05T03:00:00.000Z',
  };
  open('view=week&date=2026-11-03', [trip]);
  fireEvent.contextMenu(await screen.findByRole('button', { name: 'Viagem' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicar' }));
  await waitFor(() =>
    expect(quickAdd).toHaveBeenCalledWith(
      'EVENT',
      expect.objectContaining({ copyOf: trip, date: '2026-11-03', durationMinutes: 2 * 24 * 60 }),
    ),
  );
});

it('fora do fuso de Brasília, o horário perto da meia-noite fica no dia da pessoa', async () => {
  setTimeZone('America/Rio_Branco');
  // 00h30 do dia 4 em Brasília; em Rio Branco, 22h30 do dia 3.
  open('view=week&date=2026-11-03', [
    {
      ...activity,
      dueDate: '2026-11-04',
      startAt: '2026-11-04T03:30:00.000Z',
      endAt: '2026-11-04T04:30:00.000Z',
    },
  ]);
  const block = await screen.findByRole('button', { name: '22:30 Reunião' });
  expect(block.closest('[data-day]')?.getAttribute('data-day')).toBe('2026-11-03');
  expect(api.get).toHaveBeenCalledWith(
    '/activities',
    expect.objectContaining({ from: '2026-10-31', to: '2026-11-08' }),
    { signal: expect.any(AbortSignal) },
  );
});

it('avisa quando o período tem mais atividades do que as mostradas', async () => {
  open('view=week&date=2026-11-03', [activity], 3400);
  expect(await screen.findByText(/Exibindo 1 de 3\.400\s+atividades/)).toBeTruthy();
});

it.each([
  ['22h à 1h', '2026-11-04T01:00:00.000Z', '2026-11-04T04:00:00.000Z', '22:00', 2],
  [
    '20h às 22h, que só em UTC vira o dia',
    '2026-11-03T23:00:00.000Z',
    '2026-11-04T01:00:00.000Z',
    '20:00',
    2,
  ],
  ['14h às 15h do dia seguinte', '2026-11-03T17:00:00.000Z', '2026-11-04T18:00:00.000Z', '14:00', 10],
])('desenha a duração certa do evento: %s', async (_case, startAt, endAt, start, hours) => {
  open('view=week&date=2026-11-03', [{ ...activity, startAt, endAt }]);
  const block = await screen.findByRole('button', { name: `${start} Reunião` });
  const box = block.closest<HTMLElement>('[style*="height"]')!;
  expect(Number.parseFloat(box.style.height)).toBe(hours * 60 - 2);
});
