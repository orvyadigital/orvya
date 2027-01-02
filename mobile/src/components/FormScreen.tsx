import { Stack, useFocusEffect, usePreventRemove } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '@/lib/navigation';
import { confirmDiscard } from '@/lib/dialogs';
import { ApiError } from '@/lib/errors';
import { haptics } from '@/lib/haptics';
import { colors, column, size, space } from '@/theme';
import { Button } from './Button';
import { CardAction } from './FieldCard';
import { headerIcons } from './Header';
import { Glyph } from './Icon';
import { PressScale } from './PressScale';
import { Footer, FOOTER_HEIGHT } from './Screen';
import { hasUnsavedSheet } from './Sheet';
import { Banner } from './States';
import { Page, useGrouped } from './Surface';
import { Text } from './Text';
import { useToast } from './Toast';

/**
 * Resultado de um envio: `true` salvou e a tela fecha; uma função salvou e leva a outro lugar no lugar de fechar;
 * `false` (ou nada) mantém a tela aberta.
 */
export type Submitted = boolean | (() => void);

/** Área que rola do formulário, para a tela levar a pessoa a um trecho dele. */
export type FormScrollRef = RefObject<ComponentRef<typeof KeyboardAwareScrollView> | null>;

/**
 * Formulário em folha: fecha arrastando para baixo, sem botão na barra, e a ação principal fica fixa no fim, acima do
 * teclado. Sair com alterações pergunta antes; enquanto salva, a tela não fecha; depois de salvar, fecha sem perguntar.
 *
 * Com `cards`, é a folha de edição do WhatsApp: o X e o botão redondo de confirmar no alto e os campos em cartões (`FieldCard`).
 */
export function FormScreen({
  title,
  submitLabel = 'Salvar',
  onSubmit,
  submitting,
  dirty,
  disabled,
  invalid,
  secondary,
  alternative,
  danger,
  cards,
  scrollRef,
  children,
}: {
  title: string;
  submitLabel?: string;
  onSubmit: () => Promise<Submitted | void> | void;
  submitting?: boolean;
  /** Há alterações ainda não salvas. */
  dirty?: boolean;
  disabled?: boolean;
  /** Rótulos dos campos com erro, para o aviso no topo. */
  invalid?: string[];
  /** Ação ao lado da principal. */
  secondary?: ReactNode;
  /** Outra forma de salvar, depois dos campos (ex.: "Salvar e emitir cobrança"): fecha a tela como a principal. */
  alternative?: { title: string; onSubmit: () => Promise<Submitted | void> | void };
  /** Apagar o registro, num cartão próprio no fim (só com `cards`): devolve o mesmo que o envio. */
  danger?: { title: string; onPress: () => Promise<Submitted | void> };
  cards?: boolean;
  scrollRef?: FormScrollRef;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const release = useUnsavedGuard(!!dirty, !!submitting);
  const ownScroll = useRef<ComponentRef<typeof KeyboardAwareScrollView>>(null);
  const scroll = scrollRef ?? ownScroll;
  const problems = invalid?.length ?? 0;
  const [refusals, setRefusals] = useState(0);
  const seen = useRef(0);
  // O aviso dos campos com erro fica no topo: a tela sobe até ele a cada envio recusado, e só então. Corrigir um dos
  // campos também muda a quantidade de erros, e não pode tirar a pessoa do lugar.
  useEffect(() => {
    if (refusals !== seen.current && problems) scroll.current?.scrollTo({ y: 0, animated: true });
    seen.current = refusals;
  }, [refusals, problems, scroll]);
  const leave = (done: Submitted) => {
    release();
    if (typeof done === 'function') done();
    else goBack();
  };
  const submit = async (send = onSubmit) => {
    const done = await send();
    if (!done) {
      setRefusals((count) => count + 1);
      return;
    }
    leave(done);
  };
  return (
    <Page grouped={cards}>
      <Stack.Screen
        options={{
          title,
          gestureEnabled: !submitting,
          ...(cards && {
            headerTitleAlign: 'center',
            headerLeft: () =>
              headerIcons([{ icon: 'times', label: 'Cancelar', disabled: submitting, onPress: goBack }]),
            headerRight: () => (
              <Confirm
                label={submitLabel}
                loading={submitting}
                disabled={disabled}
                onPress={() => void submit()}
              />
            ),
          }),
        }}
      />
      <KeyboardAwareScrollView
        ref={scroll}
        style={styles.fill}
        bottomOffset={cards ? space.xxl * 2 : FOOTER_HEIGHT + space.xxl}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[
          styles.content,
          cards && [styles.cards, { paddingBottom: insets.bottom + space.xxl }],
        ]}
      >
        {problems > 0 && (
          <Banner tone="danger" title="Revise os campos indicados">
            {invalid?.join(', ')}
          </Banner>
        )}
        {children}
        {alternative && (
          <Button
            title={alternative.title}
            variant="neutral"
            size="lg"
            disabled={submitting || disabled}
            onPress={() => void submit(alternative.onSubmit)}
          />
        )}
        {danger && (
          <CardAction
            danger
            label={danger.title}
            disabled={submitting}
            onPress={() => void danger.onPress().then((done) => done && leave(done))}
          />
        )}
      </KeyboardAwareScrollView>
      {!cards && (
        <Footer>
          {secondary}
          <Button
            title={submitLabel}
            size="lg"
            style={styles.fill}
            loading={submitting}
            disabled={disabled}
            haptic
            onPress={() => void submit()}
          />
        </Footer>
      )}
    </Page>
  );
}

/** O círculo cheio que confirma, no canto do alto. */
export function Confirm({
  label,
  loading,
  disabled,
  onPress,
}: {
  label: string;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const off = !!(disabled || loading);
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!loading }}
      disabled={off}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={[styles.confirm, disabled && styles.off]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.inverse} />
      ) : (
        <Glyph name="check" size={24} color={colors.inverse} />
      )}
    </PressScale>
  );
}

/** Como liberar cada formulário aberto com alterações não salvas. */
const unsaved = new Set<() => void>();

/**
 * A pergunta de sempre, sem liberar os formulários: para o que pode falhar e deixar a pessoa onde estava (a troca de
 * escritório, que recomeça a pilha sozinha). `false` quando a pessoa prefere continuar editando.
 */
export const confirmUnsaved = async () =>
  (!unsaved.size && !hasUnsavedSheet()) || (await confirmDiscard());

/**
 * Para quem troca de tela por fora dos formulários (um aviso do iPhone tocado): faz a pergunta de sempre e libera os que
 * estiverem abertos. `false` quando a pessoa prefere continuar editando.
 */
export async function releaseUnsaved(): Promise<boolean> {
  if (!(await confirmUnsaved())) return false;
  unsaved.forEach((release) => release());
  return true;
}

/**
 * Pergunta antes de sair com alterações e segura a saída enquanto um envio está em andamento. Devolve a função que libera
 * a saída, para chamar depois de salvar e antes de navegar.
 */
export function useUnsavedGuard(dirty: boolean, busy = false): () => void {
  const [leaving, setLeaving] = useState(false);
  // Liberada, a tela pode só ter ficado embaixo da que o aviso abriu: na volta, o que foi escrito continua nela.
  useFocusEffect(useCallback(() => setLeaving(false), []));
  const holding = (dirty || busy) && !leaving;
  const disable = usePreventRemove(holding, ({ repeat }) => {
    if (busy) return;
    void confirmDiscard().then((discard) => {
      if (!discard) return;
      setLeaving(true);
      repeat();
    });
  });
  const release = useCallback(() => {
    setLeaving(true);
    disable();
  }, [disable]);
  useEffect(() => {
    if (!holding) return;
    unsaved.add(release);
    return () => void unsaved.delete(release);
  }, [holding, release]);
  return release;
}

/** Grupo de campos com título. */
export function FormSection({
  title,
  required,
  description,
  children,
}: {
  title?: string;
  required?: boolean;
  description?: string;
  children: ReactNode;
}) {
  // Numa folha em cartões, o título se alinha com o texto de dentro deles.
  const aside = useGrouped() && styles.aside;
  return (
    <View style={styles.section}>
      {!!title && (
        <View style={[styles.sectionHeader, aside]}>
          <Text variant="heading" accessibilityRole="header">
            {title}
            {required && (
              <Text variant="heading" tone="danger">
                {' *'}
              </Text>
            )}
          </Text>
          {!!description && <Text tone="muted">{description}</Text>}
        </View>
      )}
      {children}
    </View>
  );
}

/**
 * Valores de um formulário com erros por campo. `submit` confere, envia e trata a recusa: erro de campo da API vai para o
 * campo; os demais viram aviso. O formulário só está alterado quando difere dos valores de abertura (ou do último
 * `reset`, para as telas que continuam abertas depois de salvar).
 */
export function useForm<V extends object>(initial: V) {
  const [opened, setOpened] = useState(initial);
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const running = useRef(false);
  /** Aviso da última falha. */
  const failure = useRef<number>(null);
  const toast = useToast();

  const set = useCallback((patch: Partial<V>) => {
    setValues((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = Object.fromEntries(
        Object.entries(current).filter(([field]) => !(field.split('.')[0] in patch)),
      );
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, []);

  /** Troca os valores e passa a considerá-los salvos. */
  const reset = useCallback((next: V) => {
    setOpened(next);
    setValues(next);
    setErrors({});
  }, []);

  /**
   * Devolve `false` quando não salvou; salvou, devolve `true` ou a navegação que `send` devolver. `send` devolve `false`
   * quando ela mesma já explicou por que não salvou. Toques repetidos durante o envio não repetem a operação.
   */
  const submit = useCallback(
    async (
      validate: () => Record<string, string>,
      send: () => Promise<Submitted | void>,
    ): Promise<Submitted> => {
      if (running.current) return false;
      // O aviso da falha dura mais que uma nova tentativa: na tela, contradiria o resultado dela.
      if (failure.current !== null) toast.dismiss(failure.current);
      failure.current = null;
      const found = validate();
      setErrors(found);
      if (Object.keys(found).length) {
        haptics.error();
        return false;
      }
      running.current = true;
      setSubmitting(true);
      try {
        return (await send()) ?? true;
      } catch (error) {
        const fields = error instanceof ApiError ? error.fieldErrors : {};
        if (Object.keys(fields).length) {
          setErrors(fields);
          haptics.error();
        } else failure.current = toast.error(error);
        return false;
      } finally {
        running.current = false;
        setSubmitting(false);
      }
    },
    [toast],
  );

  return {
    values,
    set,
    reset,
    errors,
    setErrors,
    submitting,
    submit,
    dirty: JSON.stringify(values) !== JSON.stringify(opened),
  };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    ...column,
    flexGrow: 1,
    gap: space.xl,
    padding: space.lg,
    paddingBottom: space.xxl,
  },
  cards: { gap: space.xxl },
  confirm: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: size.touch / 2,
    backgroundColor: colors.primary,
  },
  off: { opacity: 0.45 },
  section: { gap: space.lg },
  sectionHeader: { gap: space.xs },
  aside: { paddingHorizontal: space.xl },
});
