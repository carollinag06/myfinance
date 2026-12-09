const crypto = require('crypto');
const { criarMailer, criarServicoDesafioEmail, smtpConfigurado, VALIDADE_MS } = require('./desafioEmail');

const mailer = criarMailer({
  assunto: 'Código para redefinir sua senha do MyFinance',
  texto: (nome, codigo) => `Olá, ${nome}\n\nSeu código para redefinir a senha é ${codigo}. Ele expira em 10 minutos. Se você não solicitou a redefinição, ignore este e-mail.`,
  html: (nome, codigo) => `<p>Olá, ${nome}</p><p>Seu código para redefinir a senha é <strong style="font-size:22px;letter-spacing:4px">${codigo}</strong>.</p><p>Ele expira em 10 minutos. Se você não solicitou a redefinição, ignore este e-mail.</p>`
});

const mailerAviso = criarMailer({
  assunto: 'Sua senha do MyFinance foi alterada',
  texto: (nome) => `Olá, ${nome}\n\nSua senha do MyFinance foi alterada. Se você não fez essa alteração, entre em contato com o suporte.`,
  html: (nome) => `<p>Olá, ${nome}</p><p>Sua senha do MyFinance foi alterada. Se você não fez essa alteração, entre em contato com o suporte.</p>`
});

const desafios = criarServicoDesafioEmail({
  enviar: (...args) => mailer.enviar(...args),
  contextoLog: 'Falha ao enviar código de recuperação',
  emSegundoPlano: true,
  mensagens: {
    expirado: 'Código expirado ou inválido. Solicite outro.',
    muitasTentativas: 'Muitas tentativas. Solicite outro código.',
    codigoIncorreto: (restantes) => `Código incorreto. Tentativas restantes: ${restantes}.`,
    aguarde: (segundos) => `Aguarde ${segundos} segundos para pedir outro código.`
  }
});

const autorizacoes = new Map();

function limparAutorizacoes(agora = Date.now()) {
  for (const [token, item] of autorizacoes) {
    if (agora > item.expiraEm) autorizacoes.delete(token);
  }
}

const intervaloLimpeza = setInterval(limparAutorizacoes, 60 * 1000);
intervaloLimpeza.unref();

function verificar(desafioId, codigo) {
  const resultado = desafios.verificar(desafioId, codigo);
  if (!resultado.ok) return resultado;
  const token = crypto.randomBytes(32).toString('hex');
  autorizacoes.set(token, { usuarioId: resultado.usuarioId, expiraEm: Date.now() + VALIDADE_MS, emUso: false });
  return { ok: true, token };
}

function validarToken(token) {
  const item = typeof token === 'string' ? autorizacoes.get(token) : undefined;
  if (!item || item.expiraEm < Date.now() || item.emUso) {
    if (item && item.expiraEm < Date.now()) autorizacoes.delete(token);
    return null;
  }
  item.emUso = true;
  return { usuarioId: item.usuarioId };
}

function liberarToken(token) {
  const item = typeof token === 'string' ? autorizacoes.get(token) : undefined;
  if (item && item.expiraEm >= Date.now()) item.emUso = false;
}

function consumirToken(token) {
  autorizacoes.delete(token);
}

function enviarAviso(usuario) {
  void mailerAviso.enviar(usuario.email, usuario.nome, '').catch((error) => {
    console.error('Falha ao enviar aviso de alteração de senha:', error.name);
  });
}

module.exports = {
  smtpConfigurado,
  iniciar: desafios.iniciar,
  iniciarFantasma: desafios.iniciarFantasma,
  verificar,
  reenviar: desafios.reenviar,
  validarToken,
  liberarToken,
  consumirToken,
  enviarAviso,
  mailer,
  mailerAviso,
  limparCodigos: desafios.limparExpirados,
  limparAutorizacoes,
  _codigos: desafios.codigos,
  _autorizacoes: autorizacoes
};
