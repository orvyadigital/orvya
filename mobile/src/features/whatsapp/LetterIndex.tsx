import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { Text } from '@/components/Text';
import { haptics } from '@/lib/haptics';
import { colors, space } from '@/theme';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];
const LETTER = 14;

/** As letras na margem direita da lista, como na agenda do iPhone: tocar ou correr o dedo por elas leva à letra. */
export function LetterIndex({ onLetter }: { onLetter: (letter: string) => void }) {
  const { height } = useReanimatedKeyboardAnimation();
  // Com o teclado aberto, as letras ficam no meio do que sobra da tela.
  const above = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -height.get()) }));
  const at = useRef(-1);
  const [spoken, setSpoken] = useState(0);
  const go = (index: number) => {
    const next = Math.min(LETTERS.length - 1, Math.max(0, index));
    if (next === at.current) return;
    at.current = next;
    setSpoken(next);
    haptics.selection();
    onLetter(LETTERS[next]);
  };
  const touch = ({ nativeEvent }: { nativeEvent: { locationY: number } }) =>
    go(Math.floor(nativeEvent.locationY / LETTER));
  return (
    <Animated.View pointerEvents="box-none" style={[styles.side, above]}>
      <View
        testID="letras"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Índice dos contatos"
        accessibilityValue={{ text: LETTERS[spoken] }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          go(spoken + (nativeEvent.actionName === 'increment' ? 1 : -1))
        }
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => {
          at.current = -1;
          touch(event);
        }}
        onResponderMove={touch}
        style={styles.letters}
      >
        {LETTERS.map((letter) => (
          <View key={letter} pointerEvents="none" style={styles.letter}>
            <Text variant="tiny" maxFontSizeMultiplier={1} style={styles.text}>
              {letter}
            </Text>
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  side: { position: 'absolute', top: 0, right: 0, bottom: 0, justifyContent: 'center' },
  // A margem inteira responde ao dedo, e não só a letra.
  letters: { width: space.lg },
  letter: { height: LETTER, alignItems: 'center', justifyContent: 'center' },
  text: { color: colors.action },
});
