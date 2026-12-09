const crypto = require('crypto');
const nodemailer = require('nodemailer');

const VALIDADE_MS = 10 * 60 * 1000;
const INTERVALO_REENVIO_MS = 60 * 1000;
const MAX_TENTATIVAS = 5;

const smtpConfigurado = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

function criarMailer({ assunto, texto, html }) {
  let transporter;
  function obterTransporter() {
    if (!transporter) transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
    return transporter;
  }
  return {
    async enviar(email, nome, codigo) {
      await obterTransporter().sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: email,
        subject: assunto,
        text: texto(nome || '', codigo),
        html: html(String(nome || '').replace(/[<>&"]/g, ''), codigo)
      });
    }
  };
}

/**
 * Desafios em memória não são compartilhados entre instâncias nem persistem em serverless;
 * use Redis ou armazenamento compartilhado antes de escalar horizontalmente.
 */
function criarServicoDesafioEmail({ enviar, mensagens, emSegundoPlano = false, contextoLog }) {
  const codigos = new Map();
  const gerarCodigo = () => crypto.randomInt(0, 1000000).toString().padStart(6, '0');

  function limparExpirados(agora = Date.now()) {
    for (const [id, item] of codigos) {
      if (agora - item.criadoEm > VALIDADE_MS) codigos.delete(id);
    }
  }

  function dispararEnvio(id, item) {
    void Promise.resolve().then(() => enviar(item.email, item.nome, item.codigo)).catch((error) => {
      console.error(`${contextoLog}:`, error.name);
      codigos.delete(id);
    });
  }

  async function iniciar(usuario) {
    const agora = Date.now();
    limparExpirados(agora);
    for (const [id, item] of codigos) {
      if (item.usuarioId !== usuario.id) continue;
      if (agora - item.enviadoEm < INTERVALO_REENVIO_MS) {
        return { desafioId: id, expiraEm: VALIDADE_MS / 1000 };
      }
      codigos.delete(id);
    }

    const desafioId = crypto.randomBytes(32).toString('hex');
    const item = { usuarioId: usuario.id, email: usuario.email, nome: usuario.nome, codigo: gerarCodigo(), criadoEm: agora, enviadoEm: agora, tentativas: 0 };
    codigos.set(desafioId, item);
    if (emSegundoPlano) dispararEnvio(desafioId, item);
    else {
      try { await enviar(item.email, item.nome, item.codigo); }
      catch (error) { codigos.delete(desafioId); throw error; }
    }
    return { desafioId, expiraEm: VALIDADE_MS / 1000 };
  }

  function iniciarFantasma() {
    limparExpirados();
    const desafioId = crypto.randomBytes(32).toString('hex');
    const agora = Date.now();
    codigos.set(desafioId, { usuarioId: null, email: '', nome: '', codigo: gerarCodigo(), criadoEm: agora, enviadoEm: agora, tentativas: 0 });
    return { desafioId, expiraEm: VALIDADE_MS / 1000 };
  }

  function verificar(desafioId, codigo) {
    const item = typeof desafioId === 'string' ? codigos.get(desafioId) : undefined;
    if (!item || Date.now() - item.criadoEm > VALIDADE_MS) {
      const expirou = item && Date.now() - item.criadoEm > VALIDADE_MS;
      if (item) codigos.delete(desafioId);
      return { ok: false, status: 400, error: expirou ? mensagens.codigoExpirado || mensagens.expirado : mensagens.expirado };
    }
    if (item.tentativas >= MAX_TENTATIVAS) {
      codigos.delete(desafioId);
      return { ok: false, status: 429, error: mensagens.muitasTentativas };
    }
    const esperado = Buffer.from(item.codigo);
    const recebido = Buffer.from(String(codigo || ''));
    if (recebido.length !== esperado.length || !crypto.timingSafeEqual(recebido, esperado)) {
      item.tentativas += 1;
      const restantes = MAX_TENTATIVAS - item.tentativas;
      if (!restantes) codigos.delete(desafioId);
      return { ok: false, status: restantes ? 400 : 429, error: restantes ? mensagens.codigoIncorreto(restantes) : mensagens.muitasTentativas, tentativasRestantes: restantes };
    }
    codigos.delete(desafioId);
    return { ok: true, usuarioId: item.usuarioId };
  }

  async function reenviar(desafioId) {
    const item = typeof desafioId === 'string' ? codigos.get(desafioId) : undefined;
    if (!item || Date.now() - item.criadoEm > VALIDADE_MS) {
      if (item) codigos.delete(desafioId);
      return { ok: false, status: 400, error: mensagens.expirado };
    }
    const espera = INTERVALO_REENVIO_MS - (Date.now() - item.enviadoEm);
    if (espera > 0) return { ok: false, status: 429, error: mensagens.aguarde(Math.ceil(espera / 1000)) };
    item.codigo = gerarCodigo();
    item.criadoEm = item.enviadoEm = Date.now();
    item.tentativas = 0;
    if (item.usuarioId !== null) {
      if (emSegundoPlano) dispararEnvio(desafioId, item);
      else await enviar(item.email, item.nome, item.codigo);
    }
    return { ok: true, expiraEm: VALIDADE_MS / 1000 };
  }

  const intervaloLimpeza = setInterval(limparExpirados, 60 * 1000);
  intervaloLimpeza.unref();

  return { iniciar, iniciarFantasma, verificar, reenviar, limparExpirados, codigos };
}

module.exports = { criarMailer, criarServicoDesafioEmail, smtpConfigurado, VALIDADE_MS, INTERVALO_REENVIO_MS };
