/**
 * A imagem copiada da tela chega do navegador sempre como "image.png": vai com um nome que diz de onde veio (02/01/2027,
 * pedido do dono). O arquivo copiado de uma pasta mantém o nome dele.
 */
export function namePasted(file: File): File {
  const extension = /^image\.([a-z0-9]+)$/i.exec(file.name)?.[1];
  if (!extension || !file.type.startsWith('image/')) return file;
  return new File([file], `Imagem da área de transferência.${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  });
}
