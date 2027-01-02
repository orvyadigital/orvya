import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useMyPhoto } from './myPhoto';

it('o endereço da foto é de cada pessoa, e só existe para quem tem foto', () => {
  const address = (id: string, hasPhoto = true) =>
    renderHook(() => useMyPhoto({ id, hasPhoto })).result.current;
  expect(address('ana')).toBe(address('ana'));
  expect(address('bruno')).not.toBe(address('ana'));
  expect(address('ana', false)).toBeUndefined();
});
