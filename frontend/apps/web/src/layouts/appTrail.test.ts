import { expect, it } from 'vitest';
import { appTrail } from './appTrail';

const labels = (path: string) => appTrail(path).map(({ label }) => label);

it('mostra a página do menu, a de cima e a aberta', () => {
  expect(labels('/app/workspace')).toEqual(['Início']);
  expect(labels('/app/contacts')).toEqual(['Contatos']);
  expect(appTrail('/app/contacts/c1/edit')).toEqual([
    { to: '/app/contacts', label: 'Contatos' },
    { to: '/app/contacts/c1', label: 'Contato' },
  ]);
  expect(labels('/app/matters/new')).toEqual(['Processos', 'Adicionar processo']);
  expect(labels('/app/documents/templates')).toEqual(['Documentos', 'Modelos de documento']);
});

it('as páginas das configurações partem delas, e a Caixa de entrada não parte do Kanban', () => {
  expect(appTrail('/app/profile/identification')[0]).toEqual({ to: '/app/config', label: 'Configurações' });
  expect(labels('/app/profile')).toEqual(['Configurações', 'Meu perfil']);
  expect(labels('/app/crm/conversas')).toEqual(['Caixa de entrada']);
});
