import { act } from '@testing-library/react-native';
import type { PickedFile } from '@/lib/files';

/** Uma escolha que demora, como a foto que vem da nuvem: `files` vai no seletor, e `arrive` entrega (sem nada, desiste). */
export function slowPick() {
  let deliver = (_files: PickedFile[]) => {};
  const files = new Promise<PickedFile[]>((resolve) => (deliver = resolve));
  return { files, arrive: (...picked: PickedFile[]) => act(async () => deliver(picked)) };
}
