import { ACTIVITY_TYPE_LABEL, formatCnj, matterPartyPole, MODALITY_LABEL } from '@orvya/shared';
import { date, splitDateTime } from '@/lib/format';
import type { ActivityDetail } from './types';

type Mark = (text: string) => string;

/** Audiência: só o que o cliente precisa saber, sem as observações internas. */
function hearingText({ title, matter, meetingUrl, allDay, startAt, dueDate }: ActivityDetail, mark: Mark) {
  const start = splitDateTime(startAt);
  const day = allDay ? dueDate : start.date || dueDate;
  const lines = [`${mark('Lembrete')}: ${title}`];
  if (day) lines.push(`${mark('Data:')} ${date(day)}`);
  if (allDay) lines.push(`${mark('Horário:')} Dia inteiro`);
  else if (start.time) lines.push(`${mark('Horário:')} ${start.time}`);
  if (matter) {
    const number = matter.cnjNumber ? formatCnj(matter.cnjNumber) : '';
    // Processo sem partes tem o próprio número como título.
    const name = number && !matter.title.includes(number) ? `${number} - ${matter.title}` : matter.title;
    lines.push(`${mark('Processo:')} ${name}`);
  }
  if (meetingUrl?.trim()) lines.push(`${mark('Link:')} ${meetingUrl.trim()}`);
  return lines.join('\n');
}

/**
 * Texto do lembrete, o mesmo do web. `bold` põe a marcação de negrito do WhatsApp, que em outro aplicativo apareceria como
 * asterisco.
 */
export function reminderText(activity: ActivityDetail, { bold = false } = {}): string {
  const mark: Mark = (text) => (bold ? `*${text}*` : text);
  if (activity.type === 'HEARING') return hearingText(activity, mark);
  const { matter, consultation, modality } = activity;
  const start = splitDateTime(activity.startAt);
  const end = splitDateTime(activity.endAt);
  // No dia inteiro o instante é a meia-noite de Brasília: a data pura não depende do fuso da pessoa.
  const day = activity.allDay ? activity.dueDate : start.date || activity.dueDate;
  const lines = [mark('Lembrete'), '', `${ACTIVITY_TYPE_LABEL[activity.type]}: ${activity.title}`];
  if (day) lines.push(`Data: ${date(day)}`);
  if (activity.allDay) lines.push('Horário: Dia inteiro');
  else if (start.time) {
    const otherDay = end.date !== start.date ? `${date(end.date)} ` : '';
    lines.push(`Horário: ${start.time}${end.time ? ` às ${otherDay}${end.time}` : ''}`);
  }
  if (matter) {
    if (matter.cnjNumber) lines.push(`Processo: ${formatCnj(matter.cnjNumber)}`);
    // O polo gravado na parte vale antes do que a qualificação indica, como no título do processo.
    const names = (pole: ReturnType<typeof matterPartyPole>) =>
      matter.parties
        .filter((party) => (party.pole ?? matterPartyPole(party.roleName)) === pole)
        .map((party) => party.contactName.trim())
        .filter(Boolean)
        .join(', ');
    const active = names('ACTIVE');
    const passive = names('PASSIVE');
    if (active || passive) {
      lines.push('', 'Partes:');
      if (active) lines.push(`Polo ativo: ${active}`);
      if (active && passive) lines.push('X');
      if (passive) lines.push(`Polo passivo: ${passive}`);
    } else lines.push(`Processo/caso: ${matter.title}`);
    const others = names(null);
    if (others) lines.push(`Outros envolvidos: ${others}`);
  }
  if (consultation) lines.push(`Atendimento: ${consultation.subject}`);
  if (modality) lines.push(`Modalidade: ${MODALITY_LABEL[modality]}`);
  if (activity.location?.trim()) lines.push(`Local: ${activity.location.trim()}`);
  if (activity.meetingUrl?.trim()) lines.push('', `Link da reunião: ${activity.meetingUrl.trim()}`);
  if (activity.description?.trim()) lines.push('', `Observações:\n${activity.description.trim()}`);
  return lines.join('\n');
}
