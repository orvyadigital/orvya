import { addressLabel, matchText } from './labels';

const address = {
  zipCode: '01310-100',
  street: 'Av. Exemplo',
  number: '100',
  district: 'Centro',
  city: 'São Paulo',
  state: 'SP',
  country: 'Brasil',
};

test('endereço numa linha só, com o país apenas quando é outro', () => {
  expect(addressLabel(address)).toBe('Av. Exemplo, 100 · Centro · São Paulo/SP · CEP 01310-100');
  expect(addressLabel({ ...address, complement: 'ap. 12', country: 'Portugal' })).toBe(
    'Av. Exemplo, 100 - ap. 12 · Centro · São Paulo/SP · CEP 01310-100 · Portugal',
  );
});

test('o que dois contatos têm de igual, numa frase', () => {
  expect(matchText(['phone'])).toBe('o mesmo telefone');
  expect(matchText(['document', 'email', 'phone'])).toBe(
    'o mesmo CPF/CNPJ, o mesmo e-mail e o mesmo telefone',
  );
});
