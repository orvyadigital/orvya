import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ACTIVITY_TYPE_LABEL, formatCnj, PRIORITY_LABEL } from '@orvya/shared';
import { Avatar } from '@/components/Avatar';
import { useToday } from '@/components/Calendar';
import type { MenuContent } from '@/components/Menu';
import { Row, RowMeta, RowText } from '@/components/Row';
import { Text } from '@/components/Text';
import { dayLabel, responsibleName, scheduleOf, timeLabel, TYPE_ICON } from '@/features/atividades/rules';
import type { Activity } from '@/features/atividades/types';
import { useMembers } from '@/features/comum/lookups';
import { useMe } from '@/lib/auth';
import { space } from '@/theme';

/** Cartão do quadro: abre ao tocar e, ao segurar, mostra para onde levar a atividade e o que fazer com ela. */
export function BoardCard({ activity, menu }: { activity: Activity; menu?: MenuContent }) {
  const me = useMe();
  const { nameOf } = useMembers();
  const today = useToday();
  const { type, title, matter, consultation, contact, priority, overdue, status } = activity;
  const { day, endDay } = scheduleOf(activity);
  // O horário do que termina em outro dia já começa pela data.
  const when = [!endDay && dayLabel(day, today), timeLabel(activity)].filter(Boolean).join(' · ');
  const about = matter
    ? matter.title || (matter.cnjNumber ? formatCnj(matter.cnjNumber) : '')
    : (consultation?.subject ?? contact?.name);
  const responsible = responsibleName(activity, nameOf);
  return (
    <Row
      last
      menu={menu}
      onPress={() => router.push(`/atividades/${activity.id}` as Href)}
      accessibilityLabel={[
        `${ACTIVITY_TYPE_LABEL[type]}: ${title}`,
        overdue && 'atrasada',
        when,
        about,
        priority > 0 && `prioridade ${PRIORITY_LABEL[priority]?.toLowerCase()}`,
        responsible !== '—' && `responsável: ${responsible}`,
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <Text
        variant="strong"
        tone={status === 'OPEN' ? 'primary' : 'muted'}
        numberOfLines={3}
        style={status !== 'OPEN' && styles.struck}
      >
        {title}
      </Text>
      {!!about && <RowText>{about}</RowText>}
      <RowMeta icon={TYPE_ICON[type]}>{ACTIVITY_TYPE_LABEL[type]}</RowMeta>
      <RowMeta icon="calendar-alt" tone={overdue ? 'danger' : 'muted'} lines={3}>
        {when}
      </RowMeta>
      {priority > 0 && (
        <RowMeta icon="exclamation">{`Prioridade ${PRIORITY_LABEL[priority]?.toLowerCase()}`}</RowMeta>
      )}
      {responsible !== '—' && (
        <View style={styles.person}>
          <Avatar
            size={20}
            name={responsible}
            me={activity.responsibleId === me.user.id}
            icon={activity.responsibleTeam ? 'users' : undefined}
          />
          <Text variant="small" tone="muted" numberOfLines={1} style={styles.name}>
            {responsible}
          </Text>
        </View>
      )}
    </Row>
  );
}

const styles = StyleSheet.create({
  struck: { textDecorationLine: 'line-through' },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.sm - 2 },
  name: { flex: 1 },
});
