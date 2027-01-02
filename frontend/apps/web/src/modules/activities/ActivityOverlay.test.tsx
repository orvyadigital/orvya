import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { clickOffset, FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { combineDateTime } from '@/lib/format';
import { rescheduleActivity } from './api';
import ActivityOverlayHost, { ScheduleButton } from './ActivityOverlay';

// O SSE real não roda no jsdom: o teste guarda o callback do host e entrega os eventos por ele.
const live = vi.hoisted(() => ({ emit: undefined as ((type: string, data: unknown) => void) | undefined }));
vi.mock('@/modules/alerts/live', () => ({
  useLiveEvents: (onEvent: (type: string, data: unknown) => void) => {
    live.emit = onEvent;
  },
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1', name: 'Usuária' } }),
  usePerms: () => ({ readOnly: false, can: () => true, canCreateActivity: () => true, feature: () => true }),
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  live.emit = undefined;
  vi.restoreAllMocks();
});

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

function renderHost(path = '/app/workspace') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[path]}>
          <ActivityOverlayHost />
          <Where />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

const hearing = {
  id: 'h1',
  type: 'HEARING',
  version: 3,
  title: 'Audiência de instrução',
  description: '',
  status: 'OPEN',
  priority: 0,
  dueDate: '2026-12-22',
  startAt: '2026-12-22T17:00:00.000Z',
  endAt: '2026-12-22T18:00:00.000Z',
  allDay: false,
  overdue: false,
  modality: 'PRESENCIAL',
  location: 'Fórum Central, sala 4' as string | null,
  meetingUrl: null as string | null,
  alertAmount: null,
  alertUnit: null,
  createdById: 'u1',
  responsibleId: 'u1',
  responsibleTeamId: null,
  participantIds: [],
  matter: null,
  consultation: null,
  recurrenceRule: null,
  recurrenceParentId: null,
  attachments: [],
  permissions: { canEdit: true, canDelete: true, canComplete: true },
};
/** A janela da atividade aberta pelo endereço da página. */
async function openWindow(activity: typeof hearing) {
  vi.spyOn(api, 'get').mockImplementation((async (url: string) => {
    if (url === '/activities/h1') return structuredClone(activity);
    if (url.startsWith('/lookups/') || url.includes('/notes')) return [];
    return { items: [], total: 0, nextCursor: null };
  }) as typeof api.get);
  renderHost('/app/workspace?activity=h1');
  await screen.findByText(activity.title, { selector: '.activity-title' });
}

const created = (data: Record<string, unknown>) => act(() => live.emit?.('alert.created', data));
const toastOf = async (title: string) =>
  (await screen.findByText(title)).closest<HTMLElement>('[data-sonner-toast]')!;

it('reagenda a audiência no horário local e só grava ao aplicar', async () => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({});
  const activity = {
    type: 'HEARING',
    allDay: false,
    dueDate: '2026-12-02',
    startAt: combineDateTime('2026-12-01', '23:30'),
  } as const;
  render(
    <ScheduleButton
      activity={activity}
      compact
      onPick={(day, hour) => void rescheduleActivity('audiencia', day, hour)}
    />,
  );
  const trigger = screen.getByRole('button', { name: 'Reagendar' });
  fireEvent.click(trigger);
  const hour = await screen.findByLabelText<HTMLInputElement>('Hora de início');
  expect(hour.value).toBe('23:30');
  expect(screen.getByLabelText<HTMLInputElement>('Data').value).toBe('01/12/2026');
  expect(screen.getByRole('button', { name: '1 de dezembro de 2026' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
  fireEvent.change(hour, { target: { value: '1015' } });
  fireEvent.keyDown(hour, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Reagendar' })).toBeNull());
  expect(patch).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  const reopened = await screen.findByLabelText<HTMLInputElement>('Hora de início');
  expect(reopened.value).toBe('23:30');
  fireEvent.click(screen.getByRole('button', { name: '3 de dezembro de 2026' }));
  expect(screen.getByLabelText<HTMLInputElement>('Data').value).toBe('03/12/2026');
  fireEvent.change(reopened, { target: { value: '2245' } });
  expect(patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
  expect(patch).toHaveBeenCalledExactlyOnceWith('/activities/audiencia/quick', {
    startAt: combineDateTime('2026-12-03', '22:45'),
  });
});

const chooseModality = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: /^Local:/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
it('trocar a modalidade que apaga o endereço pede confirmação, e cancelar não grava nada', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  await openWindow(hearing);
  await chooseModality('Virtual');
  const dialog = within(await screen.findByRole('dialog', { name: 'Mudar para Virtual?' }));
  dialog.getByText('O endereço informado será apagado.');
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mudar para Virtual?' })).toBeNull());
  expect(put).not.toHaveBeenCalled();
  await chooseModality('Virtual');
  fireEvent.click(await screen.findByRole('button', { name: 'Mudar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledExactlyOnceWith(
      '/activities/h1?scope=this',
      { modality: 'VIRTUAL' },
      { 'If-Match': '3' },
    ),
  );
});

it('trocar a modalidade que apaga o link da sala também pede; sem nada a apagar, grava direto', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  const online = {
    ...hearing,
    modality: 'VIRTUAL',
    location: null,
    meetingUrl: 'https://reuniao.exemplo.com/sala',
  };
  await openWindow(online);
  await chooseModality('Presencial');
  const dialog = within(await screen.findByRole('dialog', { name: 'Mudar para Presencial?' }));
  dialog.getByText('O link da sala virtual será apagado.');
  fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mudar para Presencial?' })).toBeNull());
  // De Virtual para Semipresencial, o link continua valendo.
  await chooseModality('Semipresencial');
  await waitFor(() =>
    expect(put).toHaveBeenCalledExactlyOnceWith(
      '/activities/h1?scope=this',
      { modality: 'HIBRIDO' },
      { 'If-Match': '3' },
    ),
  );
  expect(screen.queryByRole('dialog', { name: /^Mudar para/ })).toBeNull();
});

it('excluir pela janela oferece "Desfazer" no aviso, que vale com a janela já fechada', async () => {
  const del = vi.spyOn(api, 'del').mockResolvedValue({ deleted: 1 } as never);
  const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
  await openWindow(hearing);
  fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Excluir mesmo assim' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/activities/h1'));
  const removed = within(await toastOf('A atividade foi excluída.'));
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/app/workspace'));
  fireEvent.click(removed.getByRole('button', { name: 'Desfazer' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/h1/restore'));
  await toastOf('A atividade foi restaurada.');
});

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
async function openEvent(put: ReturnType<typeof vi.fn>, allDay = false) {
  vi.spyOn(api, 'put').mockImplementation(put as never);
  render(
    <ScheduleButton
      compact
      activity={{
        type: 'EVENT',
        allDay,
        dueDate: '2026-12-01',
        startAt: allDay ? '2026-12-01T03:00:00.000Z' : combineDateTime('2026-12-01', '09:00'),
        endAt: allDay ? '2026-12-01T03:00:00.000Z' : combineDateTime('2026-12-01', '10:30'),
      }}
      onPick={(...pick) => void rescheduleActivity('evento', ...pick)}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reagendar' }));
  await screen.findByRole('dialog', { name: 'Reagendar' });
}

it('no evento, mudar o início leva o término junto e "Vários dias" escolhe a data final no mês', async () => {
  const put = vi.fn().mockResolvedValue({});
  await openEvent(put);
  fireEvent.change(field('Hora de início'), { target: { value: '1400' } });
  // A hora do término não aparece: ela acompanha a do início.
  expect(screen.queryByLabelText('Hora de término')).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Vários dias' }));
  expect(field('Data de término').value).toBe('02/12/2026');
  fireEvent.click(screen.getByRole('button', { name: '4 de dezembro de 2026' }));
  expect(field('Data de início').value).toBe('01/12/2026');
  expect(field('Data de término').value).toBe('04/12/2026');
  expect(put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
  expect(put).toHaveBeenCalledExactlyOnceWith('/activities/evento?scope=this', {
    allDay: false,
    startAt: combineDateTime('2026-12-01', '14:00'),
    endAt: combineDateTime('2026-12-04', '15:30'),
  });
});

it('no evento, sem "Incluir hora" grava o dia inteiro, e o término antes do início não é aplicado', async () => {
  const put = vi.fn().mockResolvedValue({});
  await openEvent(put);
  fireEvent.click(screen.getByRole('switch', { name: 'Vários dias' }));
  fireEvent.change(field('Data de término'), { target: { value: '30112026' } });
  expect(screen.getByRole('alert').textContent).toBe('O término deve ser depois do início.');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Aplicar' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('switch', { name: 'Vários dias' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Incluir hora' }));
  expect(screen.queryByLabelText('Hora de início')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
  expect(put).toHaveBeenCalledExactlyOnceWith('/activities/evento?scope=this', {
    allDay: true,
    startAt: '2026-12-01T03:00:00.000Z',
    endAt: '2026-12-01T03:00:00.000Z',
  });
});

it('a tarefa aceita a data digitada e pode ficar sem data; o prazo, não', async () => {
  const onPick = vi.fn();
  const task = { type: 'TASK', allDay: false, dueDate: '2026-12-01', startAt: null } as const;
  const { rerender } = render(<ScheduleButton compact activity={task} onPick={onPick} />);
  const trigger = screen.getByRole('button', { name: 'Reagendar' });
  fireEvent.click(trigger);
  fireEvent.change(await screen.findByLabelText('Data'), { target: { value: '05122026' } });
  expect(onPick).not.toHaveBeenCalled();
  fireEvent.keyDown(field('Data'), { key: 'Enter' });
  expect(onPick).toHaveBeenLastCalledWith('2026-12-05', undefined, undefined);
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar data' }));
  expect(onPick).toHaveBeenLastCalledWith(null, undefined, undefined);
  rerender(<ScheduleButton compact activity={{ ...task, type: 'DEADLINE' }} onPick={onPick} />);
  fireEvent.click(trigger);
  await screen.findByLabelText('Data');
  expect(screen.queryByRole('button', { name: 'Apagar data' })).toBeNull();
});

it('não mostra aviso na tela para andamentos recebidos, que ficam só nas notificações', async () => {
  renderHost();
  created({
    id: 'a1',
    category: 'MOVEMENT',
    title: '3 novos andamentos recebidos',
    link: '/app/alerts',
    matterId: 'm1',
  });
  created({
    id: 'a2',
    category: 'MOVEMENT',
    title: 'Novo andamento recebido',
    link: '/app/alerts',
    matterId: 'm2',
  });
  // Um aviso que aparece depois prova que os anteriores já teriam sido desenhados.
  created({
    id: 'a3',
    category: 'PUBLICATION',
    title: '1 nova publicação recebida',
    link: '/app/publications',
  });
  expect(await toastOf('1 nova publicação recebida')).toBeTruthy();
  expect(screen.queryByText('3 novos andamentos recebidos')).toBeNull();
  expect(screen.queryByText('Novo andamento recebido')).toBeNull();
});

it('mantém o aviso na tela, com o botão Ver, para as demais notificações', async () => {
  renderHost();
  created({
    id: 'a1',
    category: 'PUBLICATION',
    title: '1 nova publicação recebida',
    link: '/app/publications',
  });
  // Os processos encontrados pela OAB usam a categoria de andamentos, mas não trazem andamento.
  const oab = '/app/lawsuit-search/results?tab=oab&search=s1';
  created({
    id: 'a2',
    category: 'MOVEMENT',
    title: '2 novos processos encontrados pela OAB',
    link: oab,
  });
  fireEvent.click(
    within(await toastOf('2 novos processos encontrados pela OAB')).getByRole('button', {
      name: 'Ver',
    }),
  );
  expect(screen.getByTestId('where').textContent).toBe(oab);
  fireEvent.click(within(await toastOf('1 nova publicação recebida')).getByRole('button', { name: 'Ver' }));
  expect(screen.getByTestId('where').textContent).toBe('/app/publications');
});

it('a conversa do WhatsApp não aparece em aviso na tela', async () => {
  renderHost();
  created({ title: 'Nova mensagem de Ana no WhatsApp', link: '/app/crm/conversas/c1' });
  created({ title: 'Tarefa delegada', link: '/app/activities' });
  await toastOf('Tarefa delegada');
  expect(screen.queryByText('Nova mensagem de Ana no WhatsApp')).toBeNull();
});

it('mede o clique fora da caixa do botão, para o painel abrir junto dele', () => {
  const button = document.createElement('button');
  button.getBoundingClientRect = () => ({ left: 500, right: 600 }) as DOMRect;
  const at = (clientX: number, detail = 1) => clickOffset({ clientX, detail } as never, button);
  expect(at(120)).toBe(-380);
  expect(at(640)).toBe(140);
  expect(at(550)).toBeUndefined();
  // Pelo teclado, o clique não tem posição.
  expect(at(0, 0)).toBeUndefined();
});

it('o dado da atividade fica numa linha só, com o texto inteiro na dica', () => {
  const label = '09/12/2026 14:00 – 15:30';
  render(
    <ScheduleButton
      label={label}
      activity={{ type: 'TASK', allDay: true, dueDate: '2026-12-09', startAt: null }}
      onPick={vi.fn()}
    />,
  );
  const text = screen.getByTitle(label);
  expect(text.textContent).toBe(label);
  expect(text.className).toContain('truncate');
});
