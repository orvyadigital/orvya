import type { MaskName } from '@orvya/ui/masks';
import { Platform, StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { MaskField, RadioGroup } from './Field';

const OPTIONS = [
  { value: 'JUDICIAL', label: 'Judicial' },
  { value: 'EXTRAJUDICIAL', label: 'Extrajudicial' },
];

test('opções lado a lado: cada uma com a largura do próprio texto, e a escolha muda ao tocar', async () => {
  const change = jest.fn();
  await render(<RadioGroup inline value="JUDICIAL" onChange={change} options={OPTIONS} />);
  // Com `flex`, o texto ficaria com largura zero no iPhone. No navegador, o defeito não aparece.
  for (const { label } of OPTIONS)
    expect(StyleSheet.flatten(screen.getByText(label).parent?.props.style)).not.toHaveProperty('flex');
  await fireEvent.press(screen.getByRole('radio', { name: 'Judicial' }));
  expect(change).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('radio', { name: 'Extrajudicial' }));
  expect(change).toHaveBeenCalledWith('EXTRAJUDICIAL');
});

test('o CNPJ, que pode ter letras, abre um teclado que as tem; as outras máscaras, o de números', async () => {
  const change = jest.fn();
  const field = (mask: MaskName) => <MaskField mask={mask} label={mask} value="" onChangeText={change} />;
  await render(
    <>
      {field('cnpj')}
      {field('cpfCnpj')}
      {field('cpf')}
      {field('cep')}
      {field('phone')}
    </>,
  );
  const keyboard = (mask: MaskName) => screen.getByLabelText(mask).props.keyboardType;
  const withLetters = Platform.OS === 'android' ? 'visible-password' : 'numbers-and-punctuation';
  expect([keyboard('cnpj'), keyboard('cpfCnpj')]).toEqual([withLetters, withLetters]);
  expect([keyboard('cpf'), keyboard('cep'), keyboard('phone')]).toEqual([
    'number-pad',
    'number-pad',
    'phone-pad',
  ]);
  await fireEvent.changeText(screen.getByLabelText('cnpj'), '12abc34501de35');
  expect(change).toHaveBeenCalledWith('12.ABC.345/01DE-35');
});
