/** Entrega um arquivo pronto ao navegador, como download. `keepMs`: por quanto tempo o endereço temporário vale. */
export function saveBlob(blob: Blob, name: string, keepMs = 2000) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), keepMs);
}
