/** O Android não desenha um documento dentro do app: a conferência mostra a primeira página (pdfCover) ou o ícone do tipo. */
export const canShowDocument = (_name: string) => false;

export const DocumentView = (_props: { uri: string; name: string; onError: () => void }) => null;
