export const SENHA_MIN_CARACTERES = 8;
export const SENHA_MAX_BYTES = 72;

export function utf8ByteLength(value: string) {
  let length = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) || 0;
    length += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
  }
  return length;
}

export function senhaTemPoliticaValida(value: string) {
  return [...value].length >= SENHA_MIN_CARACTERES
    && utf8ByteLength(value) <= SENHA_MAX_BYTES
    && /\p{L}/u.test(value)
    && /\p{N}/u.test(value)
    && /[^\p{L}\p{N}]/u.test(value);
}

export const POLITICA_SENHA_TEXTO = 'Use pelo menos 8 caracteres, com 1 letra, 1 número e 1 caractere especial.';
