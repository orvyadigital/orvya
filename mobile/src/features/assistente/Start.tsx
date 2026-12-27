import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { KeyboardChatScrollView } from 'react-native-keyboard-controller';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { useMe } from '@/lib/auth';
import { column, space } from '@/theme';
import { Caution } from './Caution';
import { SuggestionList } from './SuggestionList';
import { SHOWN, type Suggestion } from './suggestions';
import { useKeyboardGap } from './useKeyboardGap';

/** Conversa nova: a saudação e o que dá para pedir, logo acima da caixa. */
export function Start({
  suggestions,
  note,
  onChoose,
  bottom,
}: {
  suggestions: Suggestion[];
  /** Saldo de créditos. */
  note: string | null;
  onChoose: (suggestion: Suggestion) => void;
  /** Altura da caixa de mensagem, que flutua sobre o fim da tela. */
  bottom: number;
}) {
  const keyboardGap = useKeyboardGap();
  const me = useMe();
  const [all, setAll] = useState(false);
  const [first] = me.user.name.trim().split(/\s+/);
  const visible = all ? suggestions : suggestions.slice(0, SHOWN);
  return (
    <KeyboardChatScrollView
      style={styles.fill}
      offset={keyboardGap}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentContainerStyle={[styles.content, { paddingBottom: bottom + space.md }]}
    >
      <View style={styles.hello}>
        <Text variant="greeting" accessibilityRole="header">
          {`Por onde começamos${first ? `, ${first}` : ''}?`}
        </Text>
        {!!note && (
          <Text variant="small" tone="muted">
            {note}
          </Text>
        )}
      </View>
      {visible.length > 0 && (
        <SuggestionList
          labels={visible.map(({ label }) => label)}
          onChoose={(index) => onChoose(visible[index])}
        />
      )}
      {suggestions.length > SHOWN && (
        <Button
          title={all ? 'Mostrar menos' : 'Mostrar mais sugestões'}
          variant="neutral"
          size="sm"
          hug
          onPress={() => setAll(!all)}
        />
      )}
      <Caution align="center" />
    </KeyboardChatScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flexGrow: 1,
    gap: space.md,
    ...column,
    paddingHorizontal: space.lg,
  },
  hello: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    gap: space.sm,
    paddingTop: space.xxl,
    paddingBottom: space.sm,
  },
});
