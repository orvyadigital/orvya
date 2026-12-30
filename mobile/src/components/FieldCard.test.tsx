import { fireEvent, render, screen } from '@testing-library/react-native';
import { AddCard, FieldCard, Removable, TypedRow } from './FieldCard';
import { TextField } from './Field';
import { FieldPair } from './FieldPair';

test('num cartão, o rótulo, o erro e o asterisco continuam na linha', async () => {
  await render(
    <FieldCard>
      <FieldPair>
        <TextField label="Nome" required value="" error="Informe o nome." onChangeText={jest.fn()} />
        <TextField
          label="Apelido"
          value=""
          hint="Como o escritório chama a pessoa."
          onChangeText={jest.fn()}
        />
      </FieldPair>
    </FieldCard>,
  );
  expect(screen.getByText(/^Nome \*$/)).toBeTruthy();
  expect(screen.getByText('Informe o nome.')).toBeTruthy();
  expect(screen.getByText('Como o escritório chama a pessoa.')).toBeTruthy();
});

test('ao lado do tipo, o campo não repete o rótulo na tela, mas o leitor o diz', async () => {
  const onRemove = jest.fn();
  await render(
    <FieldCard>
      <Removable label="Remover telefone 1" onRemove={onRemove}>
        <TypedRow type={null}>
          <TextField label="Número" value="" error="Obrigatório" onChangeText={jest.fn()} />
        </TypedRow>
      </Removable>
    </FieldCard>,
  );
  expect(screen.queryByText('Número')).toBeNull();
  expect(screen.getByLabelText('Número')).toBeTruthy();
  expect(screen.getByText('Obrigatório')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Remover telefone 1' }));
  expect(onRemove).toHaveBeenCalledTimes(1);
});

test('a pílula de adicionar é um botão com o próprio nome', async () => {
  const onPress = jest.fn();
  await render(<AddCard label="Adicionar telefone" onPress={onPress} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Adicionar telefone' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});
