/**
 * Janela de escolha de arquivos: o mesmo layout nos Documentos do Orvya, no Google Drive e no OneDrive (31/12/2026, pedido
 * do dono).
 */

/** Menos respiro entre o cabeçalho, a lista e o rodapé (31/12/2026, pedido do dono). */
export const PICKER_MODAL = '[&_[data-slot=modal-body]]:py-1!';

/** Altura fixa: a janela não muda de tamanho a cada pasta ou pesquisa. */
export const PICKER_LIST = '-mx-3 h-[min(22rem,45vh)] overflow-y-auto';

export const PICKER_ROW =
  'flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Rótulo do botão que confirma os marcados. */
export const pickerConfirmLabel = (count: number) => (count > 1 ? `Escolher ${count} arquivos` : 'Escolher');
