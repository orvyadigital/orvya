import { ScrollView, StyleSheet } from 'react-native';
import { Icon } from '@/components/Icon';
import { Block } from '@/components/Surface';
import { colors, floatingShadow, radius, size, space } from '@/theme';
import { PersonAvatar } from './ContactAvatar';
import { PersonRow } from './InfoParts';
import { EVERYONE, type Mention } from './mentions';

/** Quem se pode marcar, ao digitar "@" num grupo: todos ou uma pessoa. */
export function MentionList({
  people,
  maxHeight,
  onChoose,
}: {
  people: Mention[];
  maxHeight: number;
  onChoose: (person: Mention) => void;
}) {
  return (
    <Block style={styles.list}>
      <ScrollView style={{ maxHeight }} keyboardShouldPersistTaps="always">
        {people.map((person, index) => {
          const everyone = person.id === EVERYONE.id;
          return (
            <PersonRow
              key={person.id}
              leading={
                everyone ? undefined : (
                  <PersonAvatar id={person.id} name={person.name.replace(/^~/, '')} size={size.control} />
                )
              }
              icon="users"
              label={everyone ? 'Todos do grupo' : person.name}
              detail={everyone ? 'Avisa todas as pessoas' : null}
              trailing={everyone ? <Icon name="bell" size="small" color={colors.muted} /> : undefined}
              spoken={everyone ? 'Marcar todos do grupo' : `Marcar ${person.name}`}
              last={index === people.length - 1}
              onPress={() => onChoose(person)}
            />
          );
        })}
      </ScrollView>
    </Block>
  );
}

const styles = StyleSheet.create({
  list: {
    ...floatingShadow,
    marginHorizontal: space.md,
    marginBottom: space.sm,
    overflow: 'hidden',
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
});
