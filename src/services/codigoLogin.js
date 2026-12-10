const { criarMailer, criarServicoDesafioEmail, smtpConfigurado } = require('./desafioEmail');

const mailer = criarMailer({
  assunto: 'Seu código de acesso ao MyFinance',
  texto: (nome, codigo) => `Olá, ${nome}\n\nSeu código de acesso é ${codigo}. Ele expira em 10 minutos.\nSe não foi você que tentou entrar, troque sua senha.`,
  html: (nome, codigo) => `<p>Olá, ${nome}</p><p>Seu código de acesso é <strong style="font-size:22px;letter-spacing:4px">${codigo}</strong>.</p><p>Ele expira em 10 minutos. Se não foi você que tentou entrar, troque sua senha.</p>`
});

const desafios = criarServicoDesafioEmail({
  enviar: (...args) => mailer.enviar(...args),
  contextoLog: 'Falha ao enviar código de login',
  mensagens: {
    expirado: 'Código expirado ou inválido. Entre novamente.',
    codigoExpirado: 'Código expirado. Entre novamente para receber outro.',
    muitasTentativas: 'Muitas tentativas. Entre novamente para receber outro código.',
    codigoIncorreto: (restantes) => `Código incorreto. Tentativas restantes: ${restantes}.`,
    aguarde: (segundos) => `Aguarde ${segundos} segundos para pedir outro código.`
  }
});

/** Cria a etapa pendente para um usuário já validado por senha e envia o código ao e-mail do banco. */
async function iniciar(usuario) {
  return desafios.iniciar(usuario);
}

/**
 * Confere o código. Retorna { ok: true, usuarioId } ou { ok: false, status, error, tentativasRestantes? }.
 */
function verificar(desafioId, codigo) {
  return desafios.verificar(desafioId, codigo);
}

/** Gera e envia um novo código para uma etapa ainda ativa. */
async function reenviar(desafioId) {
  return desafios.reenviar(desafioId);
}

module.exports = { iniciar, verificar, reenviar, smtpConfigurado, mailer, limparExpirados: desafios.limparExpirados, _pendentes: desafios.codigos };
