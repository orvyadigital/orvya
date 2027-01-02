import { confirm } from '@/lib/dialogs';

/**
 * Outra pessoa salvou o registro depois que o formulário abriu: oferece a versão atual, com os textos do web. Continuar
 * editando mantém o que foi digitado, sem gravar por cima dela.
 */
export async function offerCurrent(
  record: 'atendimento' | 'registro' | 'andamento',
  load: () => unknown,
): Promise<void> {
  const accepted = await confirm({
    title: `${record.charAt(0).toUpperCase()}${record.slice(1)} alterado por outra pessoa`,
    message: `Alguém salvou este ${record} enquanto você editava. Carregar a versão atual descarta o que você digitou aqui.`,
    confirmLabel: 'Carregar a versão atual',
    cancelLabel: 'Continuar editando',
    destructive: true,
  });
  if (accepted) load();
}
