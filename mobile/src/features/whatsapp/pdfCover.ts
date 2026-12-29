/** A primeira página de um PDF guardado no aparelho e quantas ele tem, quando dá para saber. */
export interface PdfCover {
  uri: string;
  pages: number | null;
}

/** O iPhone desenha a primeira página de um PDF como uma foto qualquer: não há o que preparar. */
export const readCover = async (uri: string, _name: string): Promise<PdfCover> => ({ uri, pages: null });
