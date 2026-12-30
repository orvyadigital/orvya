import { joined, waveOf } from './speech';

test('junta os trechos com um espaço só', () => {
  expect(joined('', ' Bom dia')).toBe('Bom dia');
  expect(joined('Veja', 'os prazos ')).toBe('Veja os prazos');
  expect(joined('Veja\n', 'os prazos')).toBe('Veja\nos prazos');
  expect(joined('Veja', '')).toBe('Veja');
});

test('a onda fica entre o mínimo visível e a altura toda', () => {
  expect(waveOf(-2)).toBe(0.08);
  expect(waveOf(4)).toBe(0.5);
  expect(waveOf(30)).toBe(1);
});
