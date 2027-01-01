/** Janela de 520 × 720, centralizada sobre a do Orvya. */
export function popupFeatures() {
  const [width, height] = [520, 720];
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  return `popup,width=${width},height=${height},left=${left},top=${top}`;
}
