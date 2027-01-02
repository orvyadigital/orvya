import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { Block } from '@/components/Surface';
import { Text } from '@/components/Text';
import { openActivityForm } from '@/features/atividades/openActivityForm';
import { usePerms } from '@/lib/auth';
import { date } from '@/lib/format';
import { storage } from '@/lib/storage';
import { colors, radius, size, space } from '@/theme';
import { markProposal } from './api';
import type { ActivityKind, ActivityProposal } from './types';

const KINDS: Record<ActivityKind, { proposed: string; plural: string; icon: IconName }> = {
  DEADLINE: { proposed: 'Prazo proposto pelo Orvya IA', plural: 'prazos', icon: 'calendar-check' },
  TASK: { proposed: 'Tarefa proposta pelo Orvya IA', plural: 'tarefas', icon: 'check-square' },
  HEARING: { proposed: 'Audiência proposta pelo Orvya IA', plural: 'audiências', icon: 'gavel' },
  EVENT: { proposed: 'Evento proposto pelo Orvya IA', plural: 'eventos', icon: 'calendar-alt' },
};

/**
 * A proposta que virou atividade traz qual foi (`activityId`), do servidor. O aparelho também guarda, para o botão não
 * voltar se o aviso ao servidor se perder e a pessoa não criar a mesma atividade duas vezes. Só identificadores, das
 * propostas mais recentes.
 */
const STORAGE_KEY = 'assistente:propostas-criadas';
const REMEMBERED = 200;
type Created = Record<string, string>;

const createdFrom = (key: string) => storage.get<Created>(STORAGE_KEY)?.[key] ?? null;
function rememberCreated(key: string, activityId: string) {
  const entries = Object.entries(storage.get<Created>(STORAGE_KEY) ?? {}).slice(1 - REMEMBERED);
  storage.set(STORAGE_KEY, Object.fromEntries([...entries, [key, activityId]]));
}

/** Prazo, tarefa, audiência ou evento proposto: abre o formulário de sempre, preenchido, para conferir e salvar. */
export function ActivityCard({
  proposal,
  messageId,
  position,
  live,
}: {
  proposal: ActivityProposal;
  messageId: string;
  /** Lugar da proposta na mensagem, que não muda depois de a resposta terminar. */
  position: number;
  /** A mensagem ainda não tem o endereço definitivo: a resposta chega ou acabou de ser interrompida. */
  live: boolean;
}) {
  const perms = usePerms();
  const { type, title, titleItemId, matterId, matterTitle, responsible } = proposal;
  const kind = KINDS[type];
  const key = `${messageId}:${position}`;
  const [justCreated, setJustCreated] = useState<string | null>(null);
  const created = proposal.activityId ?? justCreated ?? createdFrom(key);
  const allowed = !perms.readOnly && perms.canCreateActivity(type);
  const details = [
    `${date(proposal.date)}${proposal.time ? ` às ${proposal.time}` : ''}`,
    matterTitle,
    responsible?.label,
  ]
    .filter(Boolean)
    .join(' · ');

  const review = () =>
    openActivityForm(
      {
        type,
        title,
        titleItemId,
        date: proposal.date,
        time: proposal.time,
        description: proposal.description,
        responsible: responsible && {
          id: responsible.id,
          name: responsible.name ?? responsible.label,
          kind: responsible.kind,
        },
        onSaved: (activity) => {
          rememberCreated(key, activity.id);
          setJustCreated(activity.id);
          void markProposal(messageId, position, activity.id).catch(() => undefined);
        },
      },
      { matter: matterId ? { id: matterId, label: matterTitle ?? 'Processo' } : null },
    );

  return (
    <Block padded style={styles.card}>
      <View style={styles.head}>
        <Block style={styles.icon}>
          <Icon name={kind.icon} color={colors.muted} />
        </Block>
        <View style={styles.texts}>
          <Text variant="small" tone="muted">
            {kind.proposed}
          </Text>
          <Text variant="medium">{title}</Text>
          <Text variant="small" tone="muted">
            {details}
          </Text>
        </View>
      </View>
      {created ? (
        <View style={styles.created}>
          <Icon name="check-circle" size="small" color={colors.done} />
          <Text variant="medium" tone="success">
            Criado
          </Text>
          <Button
            title="Abrir"
            variant="neutral"
            size="sm"
            accessibilityLabel={`Abrir ${title}`}
            onPress={() => router.push(`/atividades/${created}` as Href)}
          />
        </View>
      ) : allowed ? (
        <Button
          title="Revisar e criar"
          variant="brand"
          size="sm"
          disabled={live}
          accessibilityLabel={`Revisar e criar: ${title}`}
          onPress={review}
          style={styles.button}
        />
      ) : (
        <Text variant="small" tone="muted">
          {perms.readOnly
            ? 'Escritório em modo somente leitura'
            : `Seu perfil não permite criar ${kind.plural}`}
        </Text>
      )}
    </Block>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  head: { flexDirection: 'row', gap: space.md },
  icon: {
    width: size.control,
    height: size.control,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control,
  },
  texts: { flex: 1, gap: 2 },
  button: { alignSelf: 'flex-start' },
  created: { flexDirection: 'row', alignItems: 'center', gap: space.sm - 2 },
});
