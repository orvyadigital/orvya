import { ACTIVITY_TYPE_LABEL, MODALITY_LABEL, formatCnj, matterPartyPole } from '@orvya/shared';
import { date, splitDateTime } from '@/lib/format';
import type { MetaTemplate } from '@/modules/whatsapp/api';
import { activitySchedule, type ActivityDetail } from './api';

type ReminderActivity = Pick<
  ActivityDetail,
  | 'type'
  | 'title'
  | 'dueDate'
  | 'startAt'
  | 'endAt'
  | 'allDay'
  | 'matter'
  | 'consultation'
  | 'location'
  | 'modality'
  | 'meetingUrl'
  | 'description'
>;

/** Número e título do processo, em uma linha. Processo sem partes tem o próprio número como título. */
function matterLine({ title, cnjNumber }: NonNullable<ReminderActivity['matter']>): string {
  const number = cnjNumber ? formatCnj(cnjNumber) : '';
  return number && !title.includes(number) ? `${number} - ${title}` : title;
}

/** Horário do lembrete; na audiência, só o do início. */
function timeLine(activity: ReminderActivity): string {
  if (activity.allDay) return 'Dia inteiro';
  if (activity.type === 'HEARING') return activitySchedule(activity).startTime ?? '';
  const start = splitDateTime(activity.startAt);
  const end = splitDateTime(activity.endAt);
  if (!start.time) return '';
  const until = end.time ? ` às ${end.date !== start.date ? `${date(end.date)} ` : ''}${end.time}` : '';
  return `${start.time}${until}`;
}

/** Nomes das partes por polo; o polo gravado na parte vale antes do que a qualificação indica, como no título do processo. */
function partyNames(matter: NonNullable<ReminderActivity['matter']>) {
  const names = (wanted: (pole: string) => boolean) =>
    (matter.parties ?? [])
      .filter((party) => wanted(party.pole ?? matterPartyPole(party.roleName) ?? ''))
      .map((party) => party.contactName.trim())
      .filter(Boolean)
      .join(', ');
  return {
    active: names((pole) => pole === 'ACTIVE'),
    passive: names((pole) => pole === 'PASSIVE'),
    others: names((pole) => !['ACTIVE', 'PASSIVE'].includes(pole)),
  };
}

/** Audiência, no formato que o dono definiu (29/12/2026): só o que o cliente precisa saber, sem as observações internas. */
function hearingReminder(activity: ReminderActivity): string {
  const { day } = activitySchedule(activity);
  const time = timeLine(activity);
  const lines = [`*Lembrete*: ${activity.title}`];
  if (day) lines.push(`*Data:* ${date(day)}`);
  if (time) lines.push(`*Horário:* ${time}`);
  if (activity.matter) lines.push(`*Processo:* ${matterLine(activity.matter)}`);
  if (activity.meetingUrl?.trim()) lines.push(`*Link:* ${activity.meetingUrl.trim()}`);
  return lines.join('\n');
}

export function activityReminderMessage(activity: ReminderActivity): string {
  if (activity.type === 'HEARING') return hearingReminder(activity);
  const scheduledDate = activitySchedule(activity).day;
  const time = timeLine(activity);
  const lines = ['*Lembrete*', '', `${ACTIVITY_TYPE_LABEL[activity.type]}: ${activity.title}`];
  if (scheduledDate) lines.push(`Data: ${date(scheduledDate)}`);
  if (time) lines.push(`Horário: ${time}`);
  if (activity.matter) {
    if (activity.matter.cnjNumber) lines.push(`Processo: ${formatCnj(activity.matter.cnjNumber)}`);
    const { active, passive, others } = partyNames(activity.matter);
    if (active || passive)
      lines.push(
        '',
        'Partes:',
        ...[
          active && `Polo ativo: ${active}`,
          active && passive && 'X',
          passive && `Polo passivo: ${passive}`,
        ].filter((line): line is string => !!line),
      );
    else lines.push(`Processo/caso: ${activity.matter.title}`);
    if (others) lines.push(`Outros envolvidos: ${others}`);
  }
  if (activity.consultation) lines.push(`Atendimento: ${activity.consultation.subject}`);
  if (activity.modality)
    lines.push(
      `Modalidade: ${MODALITY_LABEL[activity.modality as keyof typeof MODALITY_LABEL] ?? activity.modality}`,
    );
  if (activity.location?.trim()) lines.push(`Local: ${activity.location.trim()}`);
  if (activity.meetingUrl?.trim()) lines.push('', `Link da reunião: ${activity.meetingUrl.trim()}`);
  if (activity.description?.trim()) lines.push('', `Observações:\n${activity.description.trim()}`);
  return lines.join('\n');
}

/** O que cada campo pesa na escolha do modelo: na falta do completo, fica o que o cliente mais precisa. */
const WEIGHT: Record<string, number> = { horario: 32, link: 16, local: 8, processo: 4 };
/** O texto inteiro do modelo, já preenchido, tem o limite de 1.024 caracteres da Meta. */
const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/**
 * Modelo aprovado que mais combina com a atividade, já preenchido (números da API oficial). Os modelos são criados pelo
 * servidor (`ReminderTemplates.php`), um para cada combinação de linhas, porque a Meta não aceita campo vazio. `null`:
 * nenhum aprovado serve.
 */
export function activityReminderTemplate(
  activity: ReminderActivity,
  templates: MetaTemplate[],
): { template: MetaTemplate; values: Record<string, string> } | null {
  const hearing = activity.type === 'HEARING';
  const { day } = activitySchedule(activity);
  const { matter } = activity;
  const title = clip(activity.title.trim(), 200);
  const parties = !hearing && matter ? partyNames(matter) : null;
  // Com as duas partes abaixo dele, o processo leva só o número, como no lembrete do QR Code; sem número, o título já as traz.
  const number = matter?.cnjNumber ? formatCnj(matter.cnjNumber) : '';
  const both = number && parties?.active && parties.passive;
  const known: Record<string, string> = {
    titulo: hearing ? title : '',
    atividade: `${ACTIVITY_TYPE_LABEL[activity.type]}: ${title}`,
    data: day ? date(day) : '',
    horario: timeLine(activity),
    processo: matter ? clip(matterLine(matter), 250) : '',
    polo_ativo: both ? clip(parties.active, 120) : '',
    polo_passivo: both ? clip(parties.passive, 120) : '',
    local: hearing ? '' : clip(activity.location?.trim() ?? '', 150),
    link: activity.meetingUrl?.trim() ?? '',
  };
  const score = ({ variables }: MetaTemplate) =>
    variables.reduce((sum, name) => sum + (WEIGHT[name] ?? 1), 0) + (variables.includes('titulo') ? 1 : 0);
  const [template] = templates
    .filter((t) => t.reminder && t.sendable && t.variables.every((name) => known[name]))
    .sort((a, b) => score(b) - score(a));
  if (!template) return null;
  const values = Object.fromEntries(template.variables.map((name) => [name, known[name]!]));
  if (values.polo_ativo) values.processo = number;
  return { template, values };
}

/**
 * Sem número do WhatsApp conectado ao Orvya: link com o lembrete e sem destinatário (`wa.me/?text=`). A página do próprio
 * WhatsApp oferece abrir o app instalado ou o WhatsApp Web, e lá a pessoa escolhe a conversa.
 */
export function activityReminderUrl(activity: ReminderActivity): string {
  return `https://wa.me/?text=${encodeURIComponent(activityReminderMessage(activity))}`;
}
