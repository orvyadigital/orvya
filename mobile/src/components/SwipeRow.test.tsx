import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView, type Gesture } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { colors } from '@/theme';
import { closeSwipeRow, SwipeRow, type SwipeAction, type SwipeMenu } from './SwipeRow';
import { Text } from './Text';

const hidden = { includeHiddenElements: true };
const action = (label: string): SwipeAction => ({
  label,
  icon: 'check',
  color: colors.primary,
  onPress: jest.fn(),
});
const show = async (props: Partial<Parameters<typeof SwipeRow>[0]>) => {
  await render(
    <GestureHandlerRootView>
      <SwipeRow {...props}>
        <Text>Linha</Text>
      </SwipeRow>
    </GestureHandlerRootView>,
  );
  await fireEvent(screen.getByText('Linha').parent!.parent!, 'layout', {
    nativeEvent: { layout: { width: 400, height: 80 } },
  });
};
/** Arrasta a linha até `to` e solta. */
const drag = (to: number, velocityX = 0) =>
  act(async () => {
    fireGestureHandler<ReturnType<typeof Gesture.Pan>>(getByGestureTestId('arrastar-linha'), [
      { translationX: 0, velocityX: 0 },
      { translationX: to, velocityX },
      { translationX: to, velocityX },
    ]);
  });
/** Espera a linha voltar ao lugar: pega no meio do caminho, ela segue dali. */
const rest = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
const isOpen = () => !!screen.queryByTestId('fechar-linha', hidden);

test('passar da metade dos botões deixa a linha aberta; menos que isso, ela volta', async () => {
  await show({ trailing: [action('Arquivar'), action('Excluir')] });
  await drag(-40);
  expect(isOpen()).toBe(false);
  await drag(-100);
  expect(isOpen()).toBe(true);
});

test('os botões fecham a linha e fazem a ação', async () => {
  const [archive, remove] = [action('Arquivar'), action('Excluir')];
  await show({ trailing: [archive, remove] });
  await drag(-120);
  expect(archive.onPress).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Excluir', hidden));
  expect(remove.onPress).toHaveBeenCalledTimes(1);
  expect(isOpen()).toBe(false);
});

test('o "Mais" abre um menu, e a escolha fecha a linha', async () => {
  const read = jest.fn();
  const more: SwipeMenu = {
    label: 'Mais',
    icon: 'ellipsis-h',
    color: colors.gray,
    menu: { actions: [{ label: 'Marcar como lida', onPress: read }] },
  };
  await show({ trailing: [more] });
  await drag(-70);
  await fireEvent.press(screen.getByText('Mais', hidden));
  await fireEvent.press(screen.getByText('Marcar como lida', hidden));
  expect(read).toHaveBeenCalledTimes(1);
  expect(isOpen()).toBe(false);
});

test('levar a linha até longe faz a ação da ponta, só onde isso foi pedido', async () => {
  const [unread, pin, archive] = [action('Não lida'), action('Fixar'), action('Arquivar')];
  await show({ full: true, leading: [unread, pin], trailing: [archive] });
  await drag(260);
  expect(unread.onPress).toHaveBeenCalledTimes(1);
  expect(pin.onPress).not.toHaveBeenCalled();
  await rest();
  await drag(-260);
  expect(archive.onPress).toHaveBeenCalledTimes(1);
  expect(isOpen()).toBe(false);
});

test('sem o pedido, arrastar até longe só abre a linha', async () => {
  const remove = action('Excluir');
  await show({ trailing: [remove] });
  await drag(-300);
  expect(remove.onPress).not.toHaveBeenCalled();
  expect(isOpen()).toBe(true);
});

test('do lado direto, soltar já faz a ação e a linha volta', async () => {
  const [complete, remove] = [action('Concluir'), action('Excluir')];
  await show({ leading: [complete], trailing: [remove], direct: 'leading' });
  await drag(-60);
  expect(remove.onPress).not.toHaveBeenCalled();
  await act(async () => closeSwipeRow());
  await rest();
  await drag(80);
  expect(complete.onPress).toHaveBeenCalledTimes(1);
  expect(isOpen()).toBe(false);
});

test('rolar a lista ou tocar na linha a fecha', async () => {
  await show({ trailing: [action('Excluir')] });
  await drag(-70);
  await act(async () => closeSwipeRow());
  expect(isOpen()).toBe(false);
  await drag(-70);
  await fireEvent.press(screen.getByTestId('fechar-linha', hidden));
  expect(isOpen()).toBe(false);
});

test('sem ações, ou desligada, a linha não se move', async () => {
  await show({});
  await drag(-100);
  expect(isOpen()).toBe(false);
});
