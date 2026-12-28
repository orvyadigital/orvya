import { QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { keys } from './api';
import { whatsappChanged } from './live';

afterEach(() => void vi.useRealTimers());

it('vários eventos seguidos viram uma atualização, com cada conversa uma vez', () => {
  vi.useFakeTimers();
  const qc = new QueryClient();
  const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
  whatsappChanged(qc, { connectionId: 'n1', conversationId: 'c1' });
  whatsappChanged(qc, { connectionId: 'n1', conversationId: 'c1' });
  whatsappChanged(qc, { connectionId: 'n1', conversationId: 'c2' });
  whatsappChanged(qc, null);
  expect(invalidate).not.toHaveBeenCalled();
  vi.advanceTimersByTime(400);
  expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
    keys.summary,
    keys.connections,
    keys.lists,
    keys.conversation('c1'),
    keys.conversation('c2'),
  ]);
});
