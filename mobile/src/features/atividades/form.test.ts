import { setTimeZone } from '@/lib/format';
import { activity, detail, event, MATTER, NOW } from '../../../test/dados/atividades';
import {
  blankValues,
  changedFields,
  fieldOf,
  nextHalfHour,
  payloadOf,
  problemsOf,
  storedValues,
  withHearing,
  type ActivityValues,
} from './form';
import type { FormDraft } from './openActivityForm';

const DRAFT: FormDraft = {
  type: 'TASK',
  titleItemId: null,
  title: null,
  date: null,
  time: null,
  description: '',
  responsible: null,
  movementId: null,
  stageId: null,
  suggestion: null,
  modality: null,
  location: null,
  meetingUrl: null,
  saved: () => undefined,
};
const ME = { id: 'u-carla', name: 'Carla Mendes' };
const blank = (
  type: Parameters<typeof blankValues>[0]['type'],
  draft: Partial<FormDraft> = {},
  changes: Partial<ActivityValues> = {},
) => ({ ...blankValues({ type, draft: { ...DRAFT, ...draft }, context: {}, me: ME, now: NOW }), ...changes });

afterEach(() => setTimeZone());

describe('abertura', () => {
  it('começa o evento na próxima meia hora e o prazo sem data', () => {
    expect(nextHalfHour(new Date('2026-12-22T15:00:00Z'))).toEqual({ date: '2026-12-22', time: '12:30' });
    expect(nextHalfHour(new Date('2026-12-23T02:40:00Z'))).toEqual({ date: '2026-12-23', time: '00:00' });
    expect(blank('EVENT')).toMatchObject({ startDate: '2026-12-22', startTime: '12:30', dueDate: null });
    expect(blank('DEADLINE')).toMatchObject({ dueDate: null, startDate: null, alertUnit: 'DAYS' });
  });

  it('segue o que a origem informou', () => {
    const values = blankValues({
      type: 'EVENT',
      draft: { ...DRAFT, date: '2026-12-30', description: 'Da publicação.' },
      context: { matter: { id: 'm1', label: MATTER.title } },
      me: ME,
      now: NOW,
    });
    expect(values).toMatchObject({
      startDate: '2026-12-30',
      startTime: '12:30',
      record: { id: 'm1', label: MATTER.title, kind: 'MATTER' },
      responsible: { id: 'u-carla', kind: 'USER' },
      description: 'Da publicação.',
    });
  });

  it('não inventa a data nem o horário que o tribunal não informou', () => {
    const draft = { ...DRAFT, suggestion: 'Audiência', location: 'Sala 2' };
    const values = withHearing(blank('HEARING'), draft);
    expect(values).toMatchObject({ startDate: null, startTime: null, location: 'Sala 2' });
    expect(problemsOf('HEARING', values, null)).toMatchObject({
      startDate: 'Obrigatório',
      record: 'Obrigatório',
      titleItemId: 'Selecione um título cadastrado.',
    });
  });
});

describe('envio', () => {
  const chosen = { titleItemId: 't1', title: 'Reunião' };

  it('dá 30 minutos ao evento novo e deixa a audiência nova sem término', () => {
    expect(payloadOf('EVENT', blank('EVENT', {}, chosen), null)).toMatchObject({
      startAt: '2026-12-22T15:30:00.000Z',
      endAt: '2026-12-22T16:00:00.000Z',
      allDay: false,
      dueDate: null,
      responsibleId: 'u-carla',
      responsibleTeamId: null,
    });
    expect(payloadOf('HEARING', blank('HEARING', {}, chosen), null).endAt).toBeNull();
  });

  it('mantém a duração que o evento já tinha ao mudar o início', () => {
    const existing = detail(event());
    const values = { ...storedValues('EVENT', existing), startTime: '09:00' };
    expect(payloadOf('EVENT', values, existing)).toMatchObject({
      startAt: '2026-12-22T12:00:00.000Z',
      endAt: '2026-12-22T13:00:00.000Z',
    });
  });

  it('grava o dia inteiro na meia-noite de Brasília em qualquer fuso, sem andar a cada gravação', () => {
    for (const zone of ['America/Sao_Paulo', 'America/Noronha', 'America/Rio_Branco']) {
      setTimeZone(zone);
      const values = blank('EVENT', {}, { ...chosen, startDate: '2026-12-24', allDay: true });
      const payload = payloadOf('EVENT', values, null);
      expect(payload.startAt).toBe('2026-12-24T03:00:00.000Z');
      expect(payload.endAt).toBe('2026-12-24T03:00:00.000Z');
      const { startAt, endAt } = payload;
      const saved = detail(event({ allDay: true, dueDate: '2026-12-24', startAt, endAt }));
      expect(storedValues('EVENT', saved)).toMatchObject({ startDate: '2026-12-24', startTime: null });
    }
  });

  it('usa o link na sala virtual e o endereço no presencial, nunca os dois', () => {
    const place = { ...chosen, location: 'Fórum', meetingUrl: 'https://sala.exemplo.com.br' };
    expect(payloadOf('EVENT', blank('EVENT', {}, { ...place, modality: 'VIRTUAL' }), null)).toMatchObject({
      location: null,
      meetingUrl: 'https://sala.exemplo.com.br',
    });
    expect(payloadOf('EVENT', blank('EVENT', {}, { ...place, modality: 'PRESENCIAL' }), null)).toMatchObject({
      location: 'Fórum',
      meetingUrl: null,
    });
  });

  it('separa pessoa de equipe e processo de atendimento', () => {
    const values = blank(
      'TASK',
      {},
      {
        ...chosen,
        responsible: { id: 'eq-trab', name: 'Equipe Trabalhista', kind: 'TEAM' },
        record: { id: 'c1', label: 'Plano de saúde', kind: 'CONSULTATION' },
        alertAmount: '2',
      },
    );
    expect(payloadOf('TASK', values, null)).toMatchObject({
      responsibleId: null,
      responsibleTeamId: 'eq-trab',
      matterId: null,
      consultationId: 'c1',
      alertAmount: null,
      alertUnit: null,
    });
  });
});

describe('contato', () => {
  const contact = { id: 'p1', label: 'Marina Prates' };

  it('tarefa e evento nascem com o contato de onde a pessoa veio; prazo e audiência, não', () => {
    const open = (type: 'TASK' | 'EVENT' | 'DEADLINE' | 'HEARING') =>
      blankValues({ type, draft: { ...DRAFT, type }, context: { contact }, me: ME, now: NOW }).contact;
    expect(open('TASK')).toEqual(contact);
    expect(open('EVENT')).toEqual(contact);
    expect(open('DEADLINE')).toBeNull();
    expect(open('HEARING')).toBeNull();
  });

  it('vai no envio, e o que está na lixeira continua vinculado', () => {
    const chosen = blank('TASK', {}, { contact });
    expect(payloadOf('TASK', chosen, null).contactId).toBe('p1');
    const saved = detail(
      activity({ type: 'TASK', contactId: 'p1', contact: { id: 'p1', name: 'Marina Prates' } }),
    );
    const values = storedValues('TASK', saved);
    expect(values.contact).toEqual(contact);
    expect(payloadOf('TASK', { ...values, contact: null }, saved).contactId).toBeNull();
    const inTrash = detail(activity({ type: 'TASK', contactId: 'p1', contact: null }));
    expect(payloadOf('TASK', storedValues('TASK', inTrash), inTrash).contactId).toBe('p1');
  });
});

describe('edição', () => {
  const changesOf = (existing: ReturnType<typeof detail>, patch: Partial<ActivityValues>) => {
    const type = existing.type as 'DEADLINE' | 'EVENT';
    const values = storedValues(type, existing);
    return changedFields(
      payloadOf(type, values, existing),
      payloadOf(type, { ...values, ...patch }, existing),
    );
  };

  it('envia só o que mudou', () => {
    expect(changesOf(detail(), {})).toEqual({});
    expect(changesOf(detail(), { description: 'Rever a tese.' })).toEqual({ description: 'Rever a tese.' });
    expect(changesOf(detail(), { priority: 3, participantIds: ['u-juliana'] })).toEqual({
      priority: 3,
      participantIds: ['u-juliana'],
    });
  });

  it('envia em conjunto os campos que o servidor lê juntos', () => {
    expect(changesOf(detail(event()), { startTime: '10:00' })).toEqual({
      startAt: '2026-12-22T13:00:00.000Z',
      endAt: '2026-12-22T14:00:00.000Z',
      allDay: false,
    });
    expect(changesOf(detail(), { responsible: { id: 'eq-trab', name: 'Equipe', kind: 'TEAM' } })).toEqual({
      responsibleId: null,
      responsibleTeamId: 'eq-trab',
    });
    expect(changesOf(detail(), { alertAmount: '' })).toEqual({ alertAmount: null, alertUnit: null });
  });
});

describe('conferência', () => {
  it('usa as mensagens do servidor e as do formulário, no campo da tela', () => {
    expect(problemsOf('DEADLINE', blank('DEADLINE', {}, { responsible: null }), null)).toEqual({
      titleItemId: 'Selecione um título cadastrado.',
      dueDate: 'Obrigatório',
      responsible: 'Obrigatório',
    });
    expect(
      problemsOf(
        'EVENT',
        blank(
          'EVENT',
          {},
          {
            titleItemId: 't1',
            title: 'Reunião',
            alertAmount: '400',
            modality: 'VIRTUAL',
            meetingUrl: 'sala',
          },
        ),
        null,
      ),
    ).toEqual({
      alertAmount: 'Máximo 365',
      meetingUrl: 'Informe um link válido, começando com http:// ou https://',
    });
    expect(
      problemsOf('HEARING', blank('HEARING', {}, { titleItemId: 't1', title: 'Una', startTime: null }), null),
    ).toMatchObject({ startTime: 'Informe o horário da audiência.', record: 'Obrigatório' });
  });

  it('deixa a atividade antiga com o título que tem', () => {
    const old = detail(activity({ titleItemId: null, title: 'Título antigo' }));
    expect(problemsOf('DEADLINE', storedValues('DEADLINE', old), old)).toEqual({});
  });

  it('a ocorrência pode passar do fim da série, e quem mexe na repetição responde por ele', () => {
    const last = detail(
      event({
        startAt: '2026-12-18T17:30:00.000Z',
        endAt: '2026-12-18T18:30:00.000Z',
        dueDate: '2026-12-18',
        recurrenceRule: 'WEEKLY',
        recurrenceUntil: '2026-12-20',
        recurrenceParentId: 'e0',
      }),
    );
    const late = { ...storedValues('EVENT', last), startDate: '2026-12-22', location: 'Sala 2' };
    expect(problemsOf('EVENT', late, last)).toEqual({});
    const tooEarly = { recurrenceRule: 'A repetição não pode terminar antes da data da atividade.' };
    expect(problemsOf('EVENT', { ...late, recurrenceUntil: '2026-12-21' }, last)).toEqual(tooEarly);
    expect(problemsOf('EVENT', { ...late, recurrenceRule: 'MONTHLY' }, last)).toEqual(tooEarly);
    expect(problemsOf('EVENT', late, null)).toEqual(tooEarly);
  });

  it('leva o erro da API ao campo da tela', () => {
    expect(fieldOf('endAt')).toBe('startDate');
    expect(fieldOf('consultationId')).toBe('record');
    expect(fieldOf('participantIds.0')).toBe('participantIds');
  });
});
