const MAX_DIGITOS = 12; // até 9.999.999.999,99

/**
 * Máscara de moeda enquanto digita: cada dígito entra pela direita, como em app de banco.
 * "5" -> "0,05" · "123" -> "1,23" · "1234567" -> "12.345,67"
 * Qualquer caractere que não seja dígito é ignorado (inclusive "R$", "." e ",").
 */
export function formatCentsInput(text: string): string {
  const digits = text.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITOS);
  if (!digits) return '';
  const padded = digits.padStart(3, '0');
  const inteiro = padded.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavos = padded.slice(-2);
  return inteiro + ',' + centavos;
}

/** "1.234,56" (ou "R$ 1.234,56") -> 1234.56. Vazio -> NaN. */
export function parseMasked(text: string): number {
  const digits = text.replace(/\D/g, '');
  return digits ? Number(digits) / 100 : NaN;
}

/** 1234.56 -> "1.234,56". Usado para preencher o campo ao editar uma transação. */
export function toMasked(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return formatCentsInput(String(Math.round(value * 100)));
}
