import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, FlatList } from 'react-native';
import { message } from '../../../test/dados/whatsapp';
import { MediaViewer } from './MediaViewer';
import type { Message } from './types';

jest.mock('@/components/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }));

const photo = (id: string) =>
  message(id, {
    type: 'image',
    body: `Legenda de ${id}`,
    media: { status: 'READY', mime: 'image/jpeg', name: null, size: 1000 },
  });
const onReply = jest.fn();
const viewer = (items: Message[], start: string) => (
  <MediaViewer
    items={items}
    start={start}
    authorOf={() => 'Marina Prates'}
    canReply={() => true}
    canForward={() => true}
    onReply={onReply}
    onReact={jest.fn()}
    onMoreReactions={jest.fn()}
    onForward={jest.fn()}
    onClose={jest.fn()}
  />
);

test('a foto aberta continua na tela quando chegam fotos mais antigas', async () => {
  const to = jest.spyOn(FlatList.prototype, 'scrollToOffset');
  await render(viewer([photo('f3'), photo('f4')], 'f3'));
  to.mockClear();
  await screen.rerender(viewer(['f1', 'f2', 'f3', 'f4'].map(photo), 'f3'));
  expect(screen.getByText('Legenda de f3')).toBeTruthy();
  expect(to).toHaveBeenCalledWith({ offset: 2 * Dimensions.get('window').width, animated: false });
  to.mockRestore();
  await fireEvent.press(screen.getByRole('button', { name: 'Responder' }));
  expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 'f3' }));
});

test('uma foto nova no fim não mexe na lista, que pode estar passando com o dedo', async () => {
  await render(viewer(['f1', 'f2'].map(photo), 'f2'));
  const to = jest.spyOn(FlatList.prototype, 'scrollToOffset');
  await screen.rerender(viewer(['f1', 'f2', 'f3'].map(photo), 'f2'));
  expect(screen.getByText('Legenda de f2')).toBeTruthy();
  expect(to).not.toHaveBeenCalled();
  to.mockRestore();
});

test('a que é apagada com a tela aberta dá lugar à seguinte', async () => {
  await render(viewer(['f1', 'f2', 'f3'].map(photo), 'f2'));
  await screen.rerender(viewer(['f0', 'f1', 'f2', 'f3'].map(photo), 'f2'));
  await screen.rerender(viewer(['f0', 'f1', 'f3'].map(photo), 'f2'));
  expect(screen.getByText('Legenda de f3')).toBeTruthy();
});

test('numa conversa com muitas fotos, só as miniaturas perto da aberta são montadas', async () => {
  const photos = Array.from({ length: 60 }, (_, at) => photo(`f${at + 1}`));
  await render(viewer(photos, 'f31'));
  expect(screen.getByRole('button', { name: 'Foto 31 de 60' })).toBeSelected();
  expect(screen.getAllByRole('button', { name: /^Foto \d+ de 60$/ }).length).toBeLessThan(20);
});
