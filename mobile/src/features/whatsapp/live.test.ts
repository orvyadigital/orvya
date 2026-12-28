import { QueryClient } from '@tanstack/react-query';
import { keys } from './api';
import { whatsappUpdates } from './live';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('junta os eventos próximos numa atualização só, com cada conversa uma vez', () => {
  const client = new QueryClient();
  const invalidate = jest.spyOn(client, 'invalidateQueries').mockResolvedValue();
  const updates = whatsappUpdates(client);
  updates.changed('a');
  updates.changed('a');
  updates.changed('b');
  updates.changed(undefined);
  expect(invalidate).not.toHaveBeenCalled();
  jest.advanceTimersByTime(400);
  expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
    keys.summary,
    keys.lists,
    keys.conversation('a'),
    keys.conversation('b'),
  ]);
});

it('nada busca depois de o canal fechar', () => {
  const client = new QueryClient();
  const invalidate = jest.spyOn(client, 'invalidateQueries').mockResolvedValue();
  const updates = whatsappUpdates(client);
  updates.changed('a');
  updates.cancel();
  jest.advanceTimersByTime(1_000);
  expect(invalidate).not.toHaveBeenCalled();
});
