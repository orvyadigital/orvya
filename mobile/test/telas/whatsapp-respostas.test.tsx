import { Stack } from 'expo-router';
import type { ComponentType } from 'react';
import { slowPick } from '../arquivos';
import { answerAlert } from '../dados/processos';
import { ATTENDANT, message, opened, summary, thread } from '../dados/whatsapp';
import { chooseFromMenus } from '../menu';
import { fireEvent, openScreen, screen, server, waitFor } from '../telas';
import { ConversationScreen } from '@/features/whatsapp/ConversationScreen';
import { QuickRepliesScreen } from '@/features/whatsapp/QuickReplies';
import type { QuickReply } from '@/features/whatsapp/types';
import * as files from '@/lib/files';

const reply = (changes: Partial<QuickReply> = {}): QuickReply => ({
  id: 'r1',
  shortcut: 'boasvindas',
  name: 'boasvindas',
  body: 'Olá! Como podemos ajudar?\nEscritório Exemplo',
  attachment: null,
  canEdit: true,
  updatedAt: '2026-12-22T14:00:00.000Z',
  ...changes,
});
const open = (path: string, items: QuickReply[], answers: Record<string, unknown> = {}) =>
  openScreen(
    path,
    {
      _layout: Stack as ComponentType,
      'conversas/[id]/index': ConversationScreen,
      'conversas/respostas': QuickRepliesScreen,
    },
    {
      'GET /whatsapp/summary': summary(),
      'GET /whatsapp/conversations/:id': opened(),
      'GET /whatsapp/conversations/:id/messages': thread(message('m1')),
      'GET /quick-replies': items,
      ...answers,
    },
    { me: ATTENDANT, others: ['conversas/[id]/contato'] },
  );
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

afterEach(() => jest.restoreAllMocks());

test('a barra abre a lista em cima da caixa, e a escolhida entra no texto', async () => {
  await open('/conversas/w1', [
    reply(),
    reply({ id: 'r2', shortcut: 'pix', name: 'pix', body: 'Segue o Pix.' }),
  ]);
  await fireEvent.changeText(await screen.findByLabelText('Mensagem'), '/pi');
  expect(screen.queryByRole('button', { name: /^boasvindas/ })).toBeNull();
  await press('pix: Segue o Pix.');
  await waitFor(() => expect(screen.getByLabelText('Mensagem').props.value).toBe('Segue o Pix.'));
});

test('"Editar" leva à tela das respostas, e o toque abre a folha preenchida', async () => {
  await open('/conversas/w1', [reply()]);
  await fireEvent.changeText(await screen.findByLabelText('Mensagem'), '/');
  await press('Editar respostas rápidas');
  await waitFor(() => expect(screen).toHavePathname('/conversas/respostas'));
  await press(/^boasvindas: /);
  expect((await screen.findByLabelText('Atalho')).props.value).toBe('boasvindas');
});

test('o confirmar espera o atalho e a mensagem, e a nova resposta é enviada', async () => {
  await open('/conversas/respostas', [], { 'POST /quick-replies': reply({ id: 'r3' }) });
  await press('Nova resposta rápida');
  expect(await screen.findByRole('button', { name: 'Salvar' })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('Atalho'), 'prazo');
  await fireEvent.changeText(screen.getByLabelText('Mensagem'), 'O prazo termina amanhã.');
  await press('Salvar');
  await waitFor(() => expect(server.sent('POST /quick-replies')).toHaveLength(1));
});

test('fechar com algo escrito pergunta antes; sem nada, fecha direto', async () => {
  const written = () => screen.queryByLabelText('Mensagem')?.props.value;
  const alert = answerAlert('Continuar editando');
  await open('/conversas/respostas', []);
  await press('Nova resposta rápida');
  await press('Cancelar');
  await waitFor(() => expect(written()).toBeUndefined());
  expect(alert).not.toHaveBeenCalled();

  await press('Nova resposta rápida');
  await fireEvent.changeText(await screen.findByLabelText('Mensagem'), 'O prazo termina amanhã.');
  await press('Cancelar');
  expect(alert).toHaveBeenCalledTimes(1);
  expect(written()).toBe('O prazo termina amanhã.');
  answerAlert('Descartar alterações');
  await press('Cancelar');
  await waitFor(() => expect(written()).toBeUndefined());
});

test('com anexo, o texto que não cabe na legenda não é salvo', async () => {
  const attachment = { name: 'tabela.pdf', mime: 'application/pdf', type: 'document', size: 1000 };
  await open('/conversas/respostas', [reply({ body: 'a'.repeat(1025), attachment })]);
  await press(/^boasvindas: /);
  await press('Salvar');
  expect(await screen.findByText('O texto pode ter até 1.024 caracteres com o anexo.')).toBeTruthy();
  expect(server.sent('POST /quick-replies/r1')).toEqual([]);
});

test('o confirmar espera também a mídia que ainda está chegando', async () => {
  const slow = slowPick();
  jest.spyOn(files, 'pickDocuments').mockReturnValue(slow.files);
  await open('/conversas/respostas', []);
  await press('Nova resposta rápida');
  await fireEvent.changeText(await screen.findByLabelText('Atalho'), 'tabela');
  await fireEvent.changeText(screen.getByLabelText('Mensagem'), 'Segue a tabela.');
  chooseFromMenus('Arquivo');
  await press('Anexar mídia');
  expect(await screen.findByRole('button', { name: 'Salvar' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Anexar mídia' })).toBeBusy();
  await slow.arrive({
    uri: 'file:///tabela.pdf',
    name: 'tabela.pdf',
    mime: 'application/pdf',
    size: 1000,
  });
  expect(await screen.findByText('tabela.pdf')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
});
