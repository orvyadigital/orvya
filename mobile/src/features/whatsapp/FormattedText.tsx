import { formatBlocks, type TextStyle as Mark } from '@orvya/shared/whatsapp';
import { useMemo, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type TextStyle } from 'react-native';
import { Text } from '@/components/Text';
import { openExternalLink } from '@/lib/links';
import { colors, fonts, space } from '@/theme';
import { splitMentions } from './mentions';

const MARKS: Record<Mark, TextStyle> = {
  bold: fonts.semibold,
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through' },
  code: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
};

/** O texto de uma mensagem com a formatação do WhatsApp: *negrito*, _itálico_, listas, citações e endereços. */
export function FormattedText({
  text,
  end,
  muted,
  mentions = [],
  line,
}: {
  text: string;
  /** Depois da última palavra: guarda o lugar da hora na última linha. */
  end?: ReactNode;
  muted?: boolean;
  /** Os trechos que marcam alguém do grupo ("@Ana"), em destaque. */
  mentions?: string[];
  /** Só o começo, numa linha: dentro de um botão, um endereço não abre. */
  line?: boolean;
}) {
  const all = useMemo(() => formatBlocks(text), [text]);
  const blocks = line ? all.slice(0, 1) : all;
  return blocks.map(({ quote, parts }, index) => {
    const content = (
      <Text variant="input" tone={quote || muted ? 'muted' : 'default'} numberOfLines={line ? 1 : undefined}>
        {parts.map((part, n) => (
          <Text
            key={n}
            variant="input"
            tone={part.href ? 'primary' : quote || muted ? 'muted' : 'default'}
            style={[part.styles?.map((mark) => MARKS[mark]), !!part.href && styles.link]}
            onPress={part.href && !line ? () => void openExternalLink(part.href!) : undefined}
            suppressHighlighting={!part.href}
          >
            {splitMentions(part.text, mentions).map((piece, at) =>
              piece.mention ? (
                <Text key={at} variant="input" tone="primary" style={fonts.medium}>
                  {piece.text}
                </Text>
              ) : (
                piece.text
              ),
            )}
          </Text>
        ))}
        {index === blocks.length - 1 && end}
      </Text>
    );
    return quote ? (
      <View key={index} style={styles.quote}>
        {content}
      </View>
    ) : (
      <View key={index}>{content}</View>
    );
  });
}

const styles = StyleSheet.create({
  link: { textDecorationLine: 'underline' },
  quote: { paddingLeft: space.sm, borderLeftWidth: 3, borderLeftColor: colors.inactive },
});
