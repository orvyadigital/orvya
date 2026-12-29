import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { space } from '@/theme';

/** Altura do botão que flutua no canto de baixo das telas. */
export const FLOATING_HEIGHT = 52;
/** A partir de quantos pontos rolados o botão se recolhe. */
const SCROLLED = 8;

interface FloatingControl {
  scrolled: (y: number) => void;
  hide: () => () => void;
  lift: (height: number) => () => void;
}

export interface FloatingState {
  /** A tela rolou: o botão fica só com o ícone. */
  compact: boolean;
  /** Outra barra ocupa o lugar dele. */
  hidden: boolean;
  /** Altura da barra de ações da tela, acima da qual ele fica. */
  lift: number;
}

const Control = createContext<FloatingControl | null>(null);
const Room = createContext(0);

/**
 * Uma tela com um botão flutuante no canto de baixo: ele vai junto dela nas passagens e fica por trás das folhas. O que há
 * dentro avisa quando rola, quando tem a própria barra embaixo e quando ele deve sair da frente. Sem `button`, nada muda.
 */
export function FloatingSpace({
  button: Button,
  place,
  children,
}: {
  button: ComponentType<FloatingState> | null;
  /** O que está à vista: ao mudar (outra aba), o botão volta inteiro. */
  place?: string;
  children: ReactNode;
}) {
  const [compact, setCompact] = useState(false);
  const [covers, setCovers] = useState(0);
  const [lifts, setLifts] = useState<number[]>([]);
  const [shown, setShown] = useState(place);
  if (place !== shown) {
    setShown(place);
    setCompact(false);
  }
  const control = useMemo<FloatingControl>(
    () => ({
      scrolled: (y) => setCompact(y > SCROLLED),
      hide: () => {
        setCovers((count) => count + 1);
        return () => setCovers((count) => count - 1);
      },
      lift: (height) => {
        setLifts((list) => [...list, height]);
        return () =>
          setLifts((list) => {
            const at = list.indexOf(height);
            return list.filter((_, index) => index !== at);
          });
      },
    }),
    [],
  );
  return (
    <Control value={control}>
      <Room value={Button ? FLOATING_HEIGHT + space.md : 0}>
        {children}
        {Button && <Button compact={compact} hidden={covers > 0} lift={Math.max(0, ...lifts)} />}
      </Room>
    </Control>
  );
}

/** Espaço a mais no fim de uma lista, para o botão não cobrir a última linha. */
export const useFloatingRoom = () => use(Room);

/** Para o `onScroll` do que rola na tela: assim que ela desce, o botão se recolhe; de volta ao começo, abre. */
export function useFloatingScroll() {
  const control = use(Control);
  return useCallback(
    ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) =>
      control?.scrolled(nativeEvent.contentOffset.y),
    [control],
  );
}

/** Tira o botão da frente enquanto a tela tem outra coisa no lugar (seleção de vários itens, caixa de comentário). */
export function useFloatingHidden(hidden: boolean) {
  const control = use(Control);
  useEffect(() => (hidden ? control?.hide() : undefined), [control, hidden]);
}

/** Sobe o botão para cima de uma barra fixa no fim da tela. */
export function useFloatingLift(height: number) {
  const control = use(Control);
  useEffect(() => control?.lift(height), [control, height]);
}
