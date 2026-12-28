import { applyEdit, caretAfter, continueList } from './textInput';

it('acha o cursor depois de digitar, colar ou apagar', () => {
  expect(caretAfter('oi', 'oi /')).toBe(4);
  expect(caretAfter('a c', 'ab c')).toBe(2);
  expect(caretAfter('abc', 'ac')).toBe(1);
  expect(caretAfter('', '/')).toBe(1);
});

it('continua a lista na linha seguinte e a encerra na linha vazia', () => {
  const numbered = continueList('1. um', '1. um\n')!;
  expect(applyEdit('1. um', numbered)).toBe('1. um\n2. ');
  const finished = continueList('- um\n- ', '- um\n- \n')!;
  expect(applyEdit('- um\n- ', finished)).toBe('- um\n');
});

it('não mexe na linha comum nem no texto colado', () => {
  expect(continueList('um', 'um\n')).toBeNull();
  expect(continueList('- um', '- um dois\n')).toBeNull();
});
