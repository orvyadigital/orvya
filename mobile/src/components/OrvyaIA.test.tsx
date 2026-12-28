import { render, screen } from '@testing-library/react-native';
import { ORVYA_IA, arcosDoOrvyaIA } from '@orvya/ui/orvya-ia-paths';
import { OrvyaIA } from './OrvyaIA';

const drawn = () => JSON.stringify(screen.toJSON());

test('com nome, ele é lido; ao lado do nome escrito, fica fora da leitura', async () => {
  await render(<OrvyaIA form="horizontal" width={144} label="Orvya IA" />);
  expect(screen.getByRole('image', { name: 'Orvya IA' })).toHaveStyle({ width: 144 });
  await screen.rerender(<OrvyaIA width={24} />);
  expect(screen.queryAllByRole('image')).toHaveLength(0);
});

test.each([
  ['horizontal', 144],
  ['vertical', 96],
  ['simbolo', 24],
  ['simbolo', 20],
] as const)('a forma %s com %i usa os traçados da marca', async (form, width) => {
  await render(<OrvyaIA form={form} width={width} />);
  for (const arc of arcosDoOrvyaIA(form, width)) expect(drawn()).toContain(arc);
  const name = ORVYA_IA[form].nome;
  if (name) expect(drawn()).toContain(name.d);
});

test('abaixo de 24, o símbolo usa o traço reforçado', () => {
  expect(arcosDoOrvyaIA('simbolo', 23)).not.toEqual(arcosDoOrvyaIA('simbolo', 24));
  expect(arcosDoOrvyaIA('horizontal', 23)).toEqual(arcosDoOrvyaIA('simbolo', 24));
});
