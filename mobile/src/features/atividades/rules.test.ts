import { setTimeZone } from '@/lib/format';
import type { Perms } from '@/lib/auth';
import { activity, detail, event, MATTER, record } from '../../../test/dados/atividades';
import { reminderText } from './reminder';
import {
  activityPermissions,
  alertLabel,
  completionLabel,
  dayLabel,
  keptLabel,
  matterLine,
  placeLabel,
  resultOf,
  scheduleOf,
  signature,
  timeLabel,
  toBrasilia,
  whenLabel,
} from './rules';

const nameOf = (id?: string | null) =>
  ({ 'u-carla': 'Carla Mendes', 'u-rafael': 'Rafael Costa' })[id ?? ''] ?? '—';
const perms = (changes: Record<string, unknown> = {}, readOnly = false) =>
  ({
    readOnly,
    member: {
      userId: 'u-carla',
      profile: 'AUTONOMOUS_LAWYER',
      isAdmin: false,
      canAccessFinancial: false,
      canAccessHonoraries: false,
      teamIds: [],
      ...changes,
    },
  }) as Pick<Perms, 'member' | 'readOnly'>;

afterEach(() => setTimeZone());

describe('quando', () => {
  it('mostra a data pura dos prazos e o horário dos eventos no fuso do escritório', () => {
    expect(whenLabel(activity())).toBe('22/12/2026');
    expect(whenLabel(event())).toBe('22/12/2026 14:30 – 15:30');
    expect(whenLabel(event({ endAt: null }))).toBe('22/12/2026 14:30');
    expect(whenLabel(activity({ type: 'TASK', dueDate: null }))).toBe('');
  });

  it('não desloca o dia inteiro nem a data pura em outro fuso', () => {
    setTimeZone('America/Manaus');
    const allDay = event({ allDay: true, startAt: '2026-12-22T03:00:00.000Z', dueDate: '2026-12-22' });
    expect(whenLabel(allDay)).toBe('22/12/2026');
    expect(whenLabel(activity())).toBe('22/12/2026');
  });

  it('põe o evento no dia da pessoa, e não no de Brasília', () => {
    setTimeZone('America/Noronha');
    // 23h30 em Brasília já é 0h30 do dia seguinte em Noronha.
    const late = event({ startAt: '2026-12-23T02:30:00.000Z', endAt: null, dueDate: '2026-12-22' });
    expect(scheduleOf(late)).toEqual({ day: '2026-12-23', start: '00:30', end: '' });
  });

  it('mostra as duas datas do que termina em outro dia', () => {
    const congress = event({ startAt: '2026-12-22T17:00:00.000Z', endAt: '2026-12-24T21:00:00.000Z' });
    expect(whenLabel(congress)).toBe('22/12/2026 14:00 – 24/12/2026 18:00');
    expect(timeLabel(congress)).toBe('22/12/2026 14:00 – 24/12/2026 18:00');
    expect(timeLabel(event())).toBe('14:30 – 15:30');
    // 0h30 do dia 23 em Brasília ainda é dia 22 em Manaus.
    const late = event({ endAt: '2026-12-23T03:30:00.000Z' });
    expect(whenLabel(late)).toBe('22/12/2026 14:30 – 23/12/2026 00:30');
    setTimeZone('America/Manaus');
    expect(whenLabel(late)).toBe('22/12/2026 13:30 – 23:30');
  });

  it('no dia inteiro, o último dia é o mesmo em qualquer fuso', () => {
    const trip = event({
      allDay: true,
      startAt: '2026-12-22T03:00:00.000Z',
      endAt: '2026-12-24T03:00:00.000Z',
    });
    for (const zone of ['America/Sao_Paulo', 'America/Manaus', 'America/Noronha']) {
      setTimeZone(zone);
      expect(whenLabel(trip)).toBe('22/12/2026 – 24/12/2026');
    }
    expect(whenLabel({ ...trip, endAt: trip.startAt })).toBe('22/12/2026');
  });

  it('mostra a hora do registro no fuso da pessoa; só com a data, o dia é o mesmo em qualquer fuso', () => {
    setTimeZone('America/Rio_Branco');
    expect(whenLabel(record())).toBe('21/12/2026 13:20');
    expect(whenLabel(record({ allDay: true, startAt: '2026-12-21T03:00:00.000Z' }))).toBe('21/12/2026');
  });

  it('leva a hora escolhida no registro para Brasília, e o dia quando ela passa da meia-noite', () => {
    setTimeZone('America/Rio_Branco');
    expect(toBrasilia('2026-12-21', '13:20')).toEqual({ date: '2026-12-21', time: '15:20' });
    expect(toBrasilia('2026-12-21', '22:00')).toEqual({ date: '2026-12-22', time: '00:00' });
    expect(toBrasilia('2026-12-21', null)).toEqual({ date: '2026-12-21', time: null });
  });

  it('chama hoje e amanhã pelo nome', () => {
    expect(dayLabel('2026-12-22', '2026-12-22')).toBe('Hoje, 22 Dez 2026');
    expect(dayLabel('2027-01-01', '2026-12-31')).toBe('Amanhã, 1 Jan 2027');
    expect(dayLabel('2026-12-24', '2026-12-22')).toBe('24/12/2026');
    expect(dayLabel(null, '2026-12-22')).toBe('Sem data');
  });
});

describe('permissões nas listas', () => {
  it('segue o perfil e o vínculo da pessoa', () => {
    const mine = activity({ responsibleId: 'u-carla' });
    expect(activityPermissions(mine, perms())).toEqual({
      canEdit: true,
      canDelete: false,
      canComplete: true,
    });
    expect(activityPermissions(activity(), perms())).toEqual({
      canEdit: false,
      canDelete: false,
      canComplete: false,
    });
    expect(activityPermissions(activity(), perms({ profile: 'COORDINATOR' }))).toEqual({
      canEdit: true,
      canDelete: true,
      canComplete: true,
    });
  });

  it('conta a equipe responsável e nunca conclui um registro', () => {
    const team = activity({ type: 'TASK', responsibleId: null, responsibleTeamId: 'eq-trab' });
    expect(activityPermissions(team, perms({ teamIds: ['eq-trab'] })).canComplete).toBe(true);
    expect(activityPermissions(record(), perms({ profile: 'COORDINATOR' })).canComplete).toBe(false);
  });

  it('não libera nada em escritório só para consulta, nem com a resposta do servidor', () => {
    const none = { canEdit: false, canDelete: false, canComplete: false };
    expect(activityPermissions(activity(), perms({ profile: 'COORDINATOR' }, true))).toEqual(none);
    expect(activityPermissions(detail(), perms({ profile: 'COORDINATOR' }, true))).toEqual(none);
  });
});

describe('textos', () => {
  it('nomeia a ação do círculo conforme o tipo e a situação', () => {
    expect(completionLabel(activity())).toBe('Concluir prazo');
    expect(completionLabel(activity({ status: 'DONE' }))).toBe('Reabrir prazo');
    expect(completionLabel(activity({ type: 'TASK', status: 'DONE' }))).toBe('Marcar como não concluída');
    expect(completionLabel(activity({ type: 'TASK', status: 'CANCELED' }))).toBe('Reabrir tarefa');
  });

  it('mostra o resultado, o motivo ou só quem encerrou', () => {
    const closing = { completedById: 'u-rafael', completedAt: '2026-12-22T14:05:00.000Z' };
    const by = '(Rafael Costa às 22/12/2026 11:05)';
    expect(resultOf(activity(), nameOf)).toBeNull();
    expect(
      resultOf(activity({ status: 'DONE', completionResult: ' Protocolado. ', ...closing }), nameOf),
    ).toEqual({ label: 'Resultado', text: 'Protocolado.', by });
    expect(
      resultOf(activity({ status: 'CANCELED', completionResult: 'Acordo.', ...closing }), nameOf),
    ).toEqual({ label: 'Motivo do cancelamento', text: 'Acordo.', by });
    expect(resultOf(activity({ status: 'CANCELED', ...closing }), nameOf)).toEqual({
      label: 'Cancelada',
      text: '',
      by,
    });
    expect(resultOf(activity({ status: 'DONE' }), nameOf)).toBeNull();
    expect(signature(null, null, nameOf)).toBe('');
  });

  it('concorda o aviso com a quantidade', () => {
    expect(alertLabel(1, 'HOURS')).toBe('1 hora antes');
    expect(alertLabel(2, 'HOURS')).toBe('2 horas antes');
    expect(alertLabel(1, 'DAYS')).toBe('1 dia antes');
    expect(alertLabel(null, null)).toBe('Sem aviso');
  });

  it('conta as ocorrências que ficaram como estavam', () => {
    expect(keptLabel(1)).toBe(
      'Uma das próximas ocorrências ficou como estava, por ser de outra pessoa ou de outro processo.',
    );
    expect(keptLabel(2)).toBe(
      '2 das próximas ocorrências ficaram como estavam, por serem de outra pessoa ou de outro processo.',
    );
  });

  it('junta local e modalidade, número e juízo', () => {
    expect(placeLabel({ location: 'Sala 512', modality: 'HIBRIDO' })).toBe('Sala 512 · Semipresencial');
    expect(placeLabel({ location: null, modality: null })).toBe('Não informado');
    expect(matterLine(MATTER)).toBe('1000001-47.2026.8.26.0100 - 2ª Vara Cível de Vila Nova');
    expect(matterLine({ ...MATTER, cnjNumber: null, courtDivision: null })).toBe('');
  });
});

describe('lembrete para compartilhar', () => {
  const SESSION = {
    matter: MATTER,
    matterId: MATTER.id,
    modality: 'VIRTUAL' as const,
    meetingUrl: 'https://meet.exemplo.com.br/sala',
    description: 'Levar a proposta.',
  };

  it('a audiência traz só o que o cliente precisa saber', () => {
    const hearing = detail(event({ ...SESSION, type: 'HEARING', title: 'Audiência de Conciliação' }));
    expect(reminderText(hearing)).toBe(
      [
        'Lembrete: Audiência de Conciliação',
        'Data: 22/12/2026',
        'Horário: 14:30',
        'Processo: 1000001-47.2026.8.26.0100 - Marina Prates x Banco Lagoa Clara',
        'Link: https://meet.exemplo.com.br/sala',
      ].join('\n'),
    );
    expect(reminderText(hearing, { bold: true }).split('\n').slice(0, 2)).toEqual([
      '*Lembrete*: Audiência de Conciliação',
      '*Data:* 22/12/2026',
    ]);
  });

  it('o processo sem partes não repete o número', () => {
    const matter = { ...MATTER, title: '1000001-47.2026.8.26.0100', parties: [] };
    expect(reminderText(detail(event({ type: 'HEARING' }), { matter }))).toContain(
      '\nProcesso: 1000001-47.2026.8.26.0100',
    );
    expect(reminderText(detail(event({ type: 'HEARING' }), { matter }))).not.toContain(' - ');
  });

  it('o evento traz data, horário, partes, local e observações', () => {
    const text = reminderText(detail(event(SESSION)));
    expect(text).toBe(
      [
        'Lembrete',
        '',
        'Evento: Reunião com cliente',
        'Data: 22/12/2026',
        'Horário: 14:30 às 15:30',
        'Processo: 1000001-47.2026.8.26.0100',
        '',
        'Partes:',
        'Polo ativo: Marina Prates',
        'X',
        'Polo passivo: Banco Lagoa Clara',
        'Modalidade: Virtual',
        '',
        'Link da reunião: https://meet.exemplo.com.br/sala',
        '',
        'Observações:',
        'Levar a proposta.',
      ].join('\n'),
    );
    expect(reminderText(detail(event(SESSION)), { bold: true })).toMatch(/^\*Lembrete\*\n/);
  });

  it('o polo gravado na parte vale antes do que a qualificação indica', () => {
    const matter = {
      ...MATTER,
      parties: [
        { contactName: 'Marina Prates', roleName: 'Interessada', pole: 'ACTIVE' as const },
        { contactName: 'Banco Lagoa Clara', roleName: 'Autor', pole: 'PASSIVE' as const },
      ],
    };
    expect(reminderText(detail(event(), { matter }))).toContain(
      'Polo ativo: Marina Prates\nX\nPolo passivo: Banco Lagoa Clara',
    );
  });

  it('usa a data pura no dia inteiro e o título do caso sem partes conhecidas', () => {
    setTimeZone('America/Manaus');
    const text = reminderText(
      detail(
        event({
          allDay: true,
          startAt: '2026-12-22T03:00:00.000Z',
          endAt: '2026-12-22T03:00:00.000Z',
        }),
        {
          matter: {
            ...MATTER,
            cnjNumber: null,
            parties: [{ contactName: 'Perita Lúcia', roleName: 'Perito' }],
          },
          consultation: { id: 'c1', subject: 'Plano de saúde' },
        },
      ),
    );
    expect(text).toContain('Data: 22/12/2026\nHorário: Dia inteiro\n');
    expect(text).toContain(`Processo/caso: ${MATTER.title}\nOutros envolvidos: Perita Lúcia\n`);
    expect(text).toContain('Atendimento: Plano de saúde');
  });
});
