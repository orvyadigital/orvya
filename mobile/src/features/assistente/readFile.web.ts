import type { PickedFile } from '@/lib/file-rules';

// Prévia no navegador, só em desenvolvimento.

export const isOnDevice = (_uri: string): boolean => true;

export const shrinkPhoto = async (photo: PickedFile): Promise<PickedFile> => photo;
