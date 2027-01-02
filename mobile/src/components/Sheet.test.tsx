import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Text, type AlertButton } from 'react-native';
import { size } from '@/theme';
import { onTablet } from '../../test/janela';
import { Sheet } from './Sheet';

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

const open = (onClose = jest.fn()) =>
  render(
    <Sheet open onClose={onClose} title="Filtros">
      <Text>Conteúdo</Text>
    </Sheet>,
  );

test('no iPhone, a folha vai de ponta a ponta; no iPad, é um cartão', async () => {
  await open();
  expect(screen.getByTestId('folha-de-vidro')).not.toHaveStyle({ maxWidth: size.sheet });
  await screen.unmount();
  onTablet(834);
  await open();
  expect(screen.getByTestId('folha-de-vidro')).toHaveStyle({ maxWidth: size.sheet });
});

test('com algo escrito, pergunta antes de fechar', async () => {
  const close = jest.fn();
  const answer = (discard: boolean) =>
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      (buttons as AlertButton[]).find(({ style }) => (style !== 'cancel') === discard)?.onPress?.();
    });
  await render(
    <Sheet open unsaved onClose={close} title="Anotação">
      <Text>Conteúdo</Text>
    </Sheet>,
  );
  const [outside] = screen.getAllByLabelText('Fechar');
  const alert = answer(false);
  await fireEvent.press(outside);
  await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
  expect(close).not.toHaveBeenCalled();
  answer(true);
  await fireEvent.press(outside);
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  alert.mockRestore();
});

test('fecha tocando fora, pelo puxador ou pelo gesto do VoiceOver', async () => {
  const close = jest.fn();
  await open(close);
  for (const target of screen.getAllByLabelText('Fechar')) await fireEvent.press(target);
  await fireEvent(screen.getByTestId('folha-de-vidro'), 'accessibilityEscape');
  expect(close).toHaveBeenCalledTimes(3);
});
