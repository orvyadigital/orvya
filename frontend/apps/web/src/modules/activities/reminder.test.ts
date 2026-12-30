import { afterEach, expect, it } from 'vitest';
import { setTimeZone } from '@/lib/format';
import { activityReminderMessage, activityReminderUrl } from './reminder';

const hearing = {
  type: 'HEARING' as const,
  title: 'Conciliação',
  dueDate: '2026-11-20',
  startAt: '2026-11-20T17:30:00Z',
  endAt: '2026-11-20T18:30:00Z',
  allDay: false,
  matter: {
    id: 'matter',
    title: 'Ana e Outro x Banco',
    type: 'LAWSUIT' as const,
    cnjNumber: '123',
    parties: [
      { contactName: 'Banco', roleName: 'Réu' },
      { contactName: 'Ana', roleName: 'Autora' },
      { contactName: 'Bruna', roleName: 'Autor' },
      { contactName: 'Carla', roleName: 'Juiz' },
    ],
  },
  consultation: null,
  location: null,
  modality: 'VIRTUAL',
  meetingUrl: 'https://audiencia.test/sala?a=1&b=2',
  description: 'Trazer RG.\nChegar com antecedência.',
};
const event = { ...hearing, type: 'EVENT' as const };
afterEach(() => setTimeZone('America/Sao_Paulo'));

it('audiência: título, data, horário de início, processo e link, sem observações', () => {
  expect(activityReminderMessage(hearing)).toBe(
    [
      '*Lembrete*: Conciliação',
      '*Data:* 20/11/2026',
      '*Horário:* 14:30',
      '*Processo:* 123 - Ana e Outro x Banco',
      '*Link:* https://audiencia.test/sala?a=1&b=2',
    ].join('\n'),
  );
  // O número que já é o título não aparece duas vezes, e o que falta não deixa linha vazia.
  expect(
    activityReminderMessage({
      ...hearing,
      startAt: null,
      dueDate: null,
      meetingUrl: ' ',
      matter: { ...hearing.matter, title: 'Processo 123' },
    }),
  ).toBe('*Lembrete*: Conciliação\n*Processo:* Processo 123');
});

it('monta o evento com todas as partes por polo e campos opcionais preenchidos', () => {
  expect(activityReminderMessage(event)).toBe(
    [
      '*Lembrete*',
      '',
      'Evento: Conciliação',
      'Data: 20/11/2026',
      'Horário: 14:30 às 15:30',
      'Processo: 123',
      '',
      'Partes:',
      'Polo ativo: Ana, Bruna',
      'X',
      'Polo passivo: Banco',
      'Outros envolvidos: Carla',
      'Modalidade: Virtual',
      '',
      'Link da reunião: https://audiencia.test/sala?a=1&b=2',
      '',
      'Observações:\nTrazer RG.\nChegar com antecedência.',
    ].join('\n'),
  );
});

it('gera um link do wa.me sem destinatário, preservando acentos, quebras e parâmetros', () => {
  const url = new URL(activityReminderUrl(hearing));
  expect(url.origin).toBe('https://wa.me');
  expect(url.pathname).toBe('/');
  expect(url.searchParams.get('text')).toBe(activityReminderMessage(hearing));
  expect(url.searchParams.has('phone')).toBe(false);
});

it.each(['TASK', 'DEADLINE', 'EVENT'] as const)('omite campos vazios em %s sem data', (type) => {
  expect(
    activityReminderMessage({
      ...hearing,
      type,
      startAt: null,
      endAt: null,
      dueDate: null,
      matter: null,
      modality: null,
      meetingUrl: ' ',
      description: '\n ',
    }),
  ).toMatch(/^\*Lembrete\*\n\n[^\n]+: Conciliação$/);
});

it('preserva a data civil de prazo e indica evento de dia inteiro', () => {
  const activity = {
    ...hearing,
    type: 'DEADLINE' as const,
    startAt: null,
    endAt: null,
    dueDate: '2026-12-01',
  };
  expect(activityReminderMessage(activity)).toContain('Data: 01/12/2026');
  expect(activityReminderMessage(activity)).not.toContain('Horário:');
  expect(activityReminderMessage({ ...activity, type: 'EVENT', allDay: true })).toContain(
    'Horário: Dia inteiro',
  );
});

it('respeita o fuso configurado e identifica término em outro dia', () => {
  setTimeZone('America/Manaus');
  const message = activityReminderMessage({
    ...event,
    startAt: '2026-11-21T03:30:00Z',
    endAt: '2026-11-21T05:00:00Z',
  });
  expect(message).toContain('Data: 20/11/2026');
  expect(message).toContain('Horário: 23:30 às 21/11/2026 01:00');
});

it('omite polo ausente e não cria o separador X sem os dois polos', () => {
  const message = activityReminderMessage({
    ...event,
    matter: { ...hearing.matter, parties: [{ contactName: 'Ana', roleName: 'Autor' }] },
  });
  expect(message).toContain('Polo ativo: Ana');
  expect(message).not.toContain('Polo passivo:');
  expect(message).not.toContain('\nX\n');
});
