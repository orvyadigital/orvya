/** Número no formato do WhatsApp, com a mesma regra do servidor: 10 ou 11 dígitos são do Brasil; sem DDD, `null`. */
export function whatsAppNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits.length >= 12 && digits.length <= 15 ? digits : null;
}
