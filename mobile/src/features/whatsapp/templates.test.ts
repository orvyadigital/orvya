import { fieldLabel, fillTemplate, firstValues, templateVariables } from './templates';

it('acha os campos do modelo, uma vez cada', () => {
  expect(templateVariables('Olá, {{nome}}. Dia {{ data }}, {{nome}}.')).toEqual(['nome', 'data']);
});

it('preenche o que foi informado e mostra o campo que falta', () => {
  expect(fillTemplate('Olá, {{nome}}. Dia {{data}}.', { nome: ' Ana ', data: ' ' })).toBe(
    'Olá, Ana. Dia {{data}}.',
  );
});

it('já traz o nome do cliente no campo que o pede', () => {
  expect(firstValues({ variables: ['nome', '1'] }, 'Ana')).toEqual({ nome: 'Ana', '1': '' });
  expect(fieldLabel('1')).toBe('Campo 1');
  expect(fieldLabel('data_hora')).toBe('data hora');
});
