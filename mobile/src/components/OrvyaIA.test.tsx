import { render, screen } from '@testing-library/react-native';
import { ORVYA_IA } from '@orvya/ui/orvya-ia-paths';
import { OrvyaIA } from './OrvyaIA';

const drawn = () => JSON.stringify(screen.toJSON());

test('com nome, ele é lido; ao lado do nome escrito, fica fora da leitura', async () => {
  await render(<OrvyaIA form="horizontal" width={112} label="Orvya IA" />);
  expect(screen.getByRole('image', { name: 'Orvya IA' })).toHaveStyle({ width: 112 });
  await screen.rerender(<OrvyaIA width={24} />);
  expect(screen.queryAllByRole('image')).toHaveLength(0);
});

test.each(['horizontal', 'sigla', 'letra'] as const)('a forma %s usa os traçados da marca', async (form) => {
  await render(<OrvyaIA form={form} width={form === 'horizontal' ? 112 : 24} />);
  expect(drawn()).toContain(ORVYA_IA[form].letras);
  expect(drawn()).toContain(ORVYA_IA[form].desenhoFaisca);
});
