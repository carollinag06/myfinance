const validarPoliticaSenha = (senha) => typeof senha === 'string'
  && [...senha].length >= 8
  && Buffer.byteLength(senha, 'utf8') <= 72
  && /\p{L}/u.test(senha)
  && /\p{N}/u.test(senha)
  && /[^\p{L}\p{N}]/u.test(senha);

const mensagemPoliticaSenha = 'A senha deve ter pelo menos 8 caracteres, incluindo 1 letra, 1 número e 1 caractere especial, e não pode exceder 72 bytes.';

module.exports = { validarPoliticaSenha, mensagemPoliticaSenha };
