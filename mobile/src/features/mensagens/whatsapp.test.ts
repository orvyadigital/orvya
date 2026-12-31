import { whatsAppNumber } from './whatsapp';

test.each([
  ['(11) 98765-4321', '5511987654321'],
  ['011 3232-1010', '551132321010'],
  // A regra do servidor: 11 dígitos são do Brasil.
  ['+1 415 555 2671', '5514155552671'],
  ['+351 912 345 678', '351912345678'],
  ['98765-4321', null],
  ['', null],
])('número do WhatsApp de %p', (phone, number) => {
  expect(whatsAppNumber(phone)).toBe(number);
});
