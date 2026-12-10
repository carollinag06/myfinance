const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const fs = require('fs/promises');
const path = require('path');
require('dotenv').config();
const Usuario = require('../models/Usuario');
const { gerarHash, compararSenha } = require('../hash');
const { validarPoliticaSenha, mensagemPoliticaSenha } = require('../passwordPolicy');
const { sequelize } = require('../models');
const { ensureDefaultCategories } = require('../services/defaultCategories');
const codigoLogin = require('../services/codigoLogin');
const recuperacaoSenha = require('../services/recuperacaoSenha');
const googleClient = new OAuth2Client();

const UPLOADS_DIR = path.join(__dirname, '../../uploads');

// Hash de mentira, calculado uma vez: o login gasta o mesmo tempo com e-mail existente ou não.
const hashFalsoPromise = gerarHash(crypto.randomBytes(16).toString('hex')).catch(() => null);

const normalizarEmail = (email) => typeof email === 'string' ? email.trim().toLowerCase() : '';
const emailValido = (email) => email.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const buscarPorEmail = (email) => Usuario.findOne({
  where: sequelize.where(sequelize.fn('LOWER', sequelize.col('email')), email)
});

// Aceita só números inteiros positivos; qualquer outra coisa vira 400 em vez de erro de banco.
const parseId = (valor) => {
  const texto = String(valor);
  return /^\d{1,18}$/.test(texto) ? texto : null;
};

const ehAdmin = (req) => req.usuario?.tipoUsuario === 'admin';
const ehDono = (req, id) => req.usuario && String(req.usuario.id) === String(id);
const podeAcessar = (req, id) => ehAdmin(req) || ehDono(req, id);

// Apaga o arquivo enviado quando a requisição falha depois do upload.
const descartarUpload = (req) => {
  if (!req.file) return;
  const arquivo = req.file.path || (req.file.filename && path.join(UPLOADS_DIR, path.basename(req.file.filename)));
  if (arquivo) void fs.unlink(arquivo).catch(() => {});
};

// Apaga a foto antiga só se for um arquivo local (nunca a URL do Google).
const apagarFotoLocal = (foto) => {
  if (foto && path.basename(foto) === foto) {
    void fs.unlink(path.join(UPLOADS_DIR, foto)).catch(() => {});
  }
};

const dadosPublicos = (usuario) => {
  const { senha, googleSub, ...dados } = usuario.toJSON();
  return dados;
};

const criarUsuario = async (req, res) => {
  let sucesso = false;
  try {
    const body = req.body || {};
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
    const email = normalizarEmail(body.email);
    const senha = body.senha;
    const foto = req.file ? req.file.filename : null;

    if (!nome || nome.length > 100) {
      return res.status(400).json({ error: 'Informe um nome com até 100 caracteres.' });
    }
    if (!emailValido(email)) {
      return res.status(400).json({ error: 'Informe um endereço de e-mail válido com até 150 caracteres.' });
    }
    if (!validarPoliticaSenha(senha)) {
      return res.status(400).json({ error: mensagemPoliticaSenha });
    }

    if (await buscarPorEmail(email)) {
      return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
    }

    const senhaComHash = await gerarHash(senha);

    const novoUsuario = await sequelize.transaction(async (transaction) => {
      const usuario = await Usuario.create({
        nome,
        email,
        senha: senhaComHash,
        tipoUsuario: 'usuario',
        foto
      }, { transaction });
      await ensureDefaultCategories(usuario.id, transaction);
      return usuario;
    });

    sucesso = true;
    if (!codigoLogin.smtpConfigurado()) {
      return res.status(503).json({ error: 'Conta criada, mas o envio de e-mail não está configurado no servidor.' });
    }
    try {
      const { desafioId, expiraEm } = await codigoLogin.iniciar(novoUsuario);
      return res.status(201).json({ codigoNecessario: true, desafioId, expiraEm });
    } catch (error) {
      console.error('Falha ao enviar código de cadastro:', error.name);
      return res.status(503).json({ error: 'Conta criada, mas não foi possível enviar o código agora. Tente entrar novamente.' });
    }
  } catch (error) {
    console.error('Falha ao criar usuário:', error.name);
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
    }
    if (error.name === 'SequelizeValidationError') {
      return res.status(400).json({ error: 'Confira os dados informados.' });
    }
    return res.status(500).json({ error: 'Não foi possível criar a conta agora.' });
  } finally {
    if (!sucesso) descartarUpload(req);
  }
};

// Somente administradores listam todos os usuários.
const listarUsuarios = async (req, res) => {
  try {
    if (!ehAdmin(req)) {
      return res.status(403).json({ error: 'Acesso negado: requer privilégios de administrador.' });
    }
    const usuarios = await Usuario.findAll({
      attributes: { exclude: ['senha', 'googleSub'] }
    });
    return res.status(200).json(usuarios);
  } catch (error) {
    console.error('Falha ao listar usuários:', error.name);
    return res.status(500).json({ error: 'Não foi possível listar os usuários agora.' });
  }
};

const buscarUsuarioPorId = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
    if (!podeAcessar(req, id)) {
      return res.status(403).json({ error: 'Acesso negado: você só pode acessar seus próprios dados.' });
    }

    const usuario = await Usuario.findByPk(id, {
      attributes: { exclude: ['senha', 'googleSub'] }
    });

    if (!usuario) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    return res.status(200).json(usuario);
  } catch (error) {
    console.error('Falha ao buscar usuário:', error.name);
    return res.status(500).json({ error: 'Não foi possível buscar o usuário agora.' });
  }
};

const atualizarUsuario = async (req, res) => {
  let sucesso = false;
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
    if (!podeAcessar(req, id)) {
      return res.status(403).json({ error: 'Acesso negado: você só pode alterar seus próprios dados.' });
    }

    const body = req.body || {};
    const usuario = await Usuario.findByPk(id);

    if (!usuario) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    if (Object.prototype.hasOwnProperty.call(body, 'senha')) {
      return res.status(400).json({ error: 'Use a opção de troca de senha, informando sua senha atual.' });
    }

    const dadosAtualizacao = {};
    if (body.nome !== undefined) {
      if (typeof body.nome !== 'string' || !body.nome.trim() || body.nome.trim().length > 100) {
        return res.status(400).json({ error: 'Informe um nome com até 100 caracteres.' });
      }
      dadosAtualizacao.nome = body.nome.trim();
    }

    if (body.email !== undefined) {
      const email = normalizarEmail(body.email);
      if (!emailValido(email)) {
        return res.status(400).json({ error: 'Informe um endereço de e-mail válido com até 150 caracteres.' });
      }

      if (email !== normalizarEmail(usuario.email)) {
        // O código de login vai para este e-mail: trocar exige provar que é o dono da conta.
        // Administrador editando outra conta não precisa da senha do usuário.
        const adminEditandoOutro = ehAdmin(req) && !ehDono(req, id);
        if (!adminEditandoOutro) {
          if (typeof body.senhaAtual !== 'string' || !body.senhaAtual) {
            return res.status(400).json({ error: 'Para trocar o e-mail, informe sua senha atual.' });
          }
          if (!(await compararSenha(body.senhaAtual, usuario.senha))) {
            return res.status(400).json({ error: 'A senha atual está incorreta.' });
          }
        }

        const emailEmUso = await buscarPorEmail(email);
        if (emailEmUso && String(emailEmUso.id) !== String(usuario.id)) {
          return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
        }
        dadosAtualizacao.email = email;
      }
    }

    if (req.file) dadosAtualizacao.foto = req.file.filename;

    if (body.tipoUsuario !== undefined) {
      if (!ehAdmin(req)) {
        return res.status(403).json({ error: 'Somente administradores podem alterar o tipo de conta.' });
      }
      if (!['usuario', 'admin'].includes(body.tipoUsuario)) {
        return res.status(400).json({ error: 'Tipo de conta inválido.' });
      }
      dadosAtualizacao.tipoUsuario = body.tipoUsuario;
    }

    const fotoAntiga = usuario.foto;
    await usuario.update(dadosAtualizacao);
    sucesso = true;

    if (req.file) apagarFotoLocal(fotoAntiga);

    return res.status(200).json(dadosPublicos(usuario));
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
    }
    if (error.name === 'SequelizeValidationError') {
      return res.status(400).json({ error: 'Confira os dados informados.' });
    }
    console.error('Falha ao atualizar usuário:', error.name);
    return res.status(500).json({ error: 'Não foi possível atualizar o perfil agora.' });
  } finally {
    if (!sucesso) descartarUpload(req);
  }
};

const alterarSenha = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
    const { senhaAtual, novaSenha } = req.body || {};

    if (!ehDono(req, id)) {
      return res.status(403).json({ error: 'Você só pode alterar sua própria senha.' });
    }
    if (typeof senhaAtual !== 'string' || !senhaAtual || typeof novaSenha !== 'string') {
      return res.status(400).json({ error: 'Informe a senha atual e a nova senha.' });
    }
    if (!validarPoliticaSenha(novaSenha)) {
      return res.status(400).json({ error: mensagemPoliticaSenha });
    }

    const usuario = await Usuario.findByPk(id);
    if (!usuario) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (!(await compararSenha(senhaAtual, usuario.senha))) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' });
    }
    if (await compararSenha(novaSenha, usuario.senha)) {
      return res.status(400).json({ error: 'A nova senha deve ser diferente da senha atual.' });
    }

    usuario.senha = await gerarHash(novaSenha);
    usuario.senhaAlteradaEm = new Date();
    await usuario.save();
    return res.status(200).json({ mensagem: 'Senha alterada com sucesso.' });
  } catch (error) {
    console.error('Falha ao alterar senha:', error.name);
    return res.status(500).json({ error: 'Não foi possível alterar a senha agora.' });
  }
};

const deletarUsuario = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
    if (!podeAcessar(req, id)) {
      return res.status(403).json({ error: 'Acesso negado: você só pode remover sua própria conta.' });
    }

    const usuario = await Usuario.findByPk(id);

    if (!usuario) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    const foto = usuario.foto;
    await usuario.destroy();
    apagarFotoLocal(foto);
    return res.status(200).json({ mensagem: 'Usuário removido com sucesso' });
  } catch (error) {
    console.error('Falha ao deletar usuário:', error.name);
    return res.status(500).json({ error: 'Não foi possível remover o usuário agora.' });
  }
};

const login = async (req, res) => {
  try {
    const body = req.body || {};
    const email = normalizarEmail(body.email);
    const senha = body.senha;
    if (!email || typeof senha !== 'string' || !senha) {
      return res.status(400).json({ error: 'Informe seu e-mail e sua senha.' });
    }
    if (!emailValido(email)) return res.status(400).json({ error: 'Confira o formato do e-mail.' });

    const usuario = await buscarPorEmail(email);
    if (!usuario) {
      // Mesmo custo de uma senha errada, para não revelar quais e-mails existem pelo tempo de resposta.
      const falso = await hashFalsoPromise;
      if (falso) await compararSenha(senha, falso);
      return res.status(401).json({ error: 'Email ou senha invalidos' });
    }
    if (!(await compararSenha(senha, usuario.senha))) {
      return res.status(401).json({ error: 'Email ou senha invalidos' });
    }

    // Segunda etapa: o código vai para o e-mail salvo no banco, nunca para um e-mail vindo do cliente.
    return res.status(200).json(await emitirSessao(usuario));
  } catch (error) {
    console.error('Falha ao realizar login:', error.name);
    return res.status(500).json({ error: 'Não foi possível entrar agora.' });
  }
};

const emitirSessao = async (usuario) => {
  await ensureDefaultCategories(usuario.id);
  const payload = { id: usuario.id, nome: usuario.nome, email: usuario.email, tipoUsuario: usuario.tipoUsuario };
  const token = jwt.sign(payload, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });
  return { usuario: dadosPublicos(usuario), token };
};

const verificarCodigoLogin = async (req, res) => {
  try {
    const { desafioId, codigo } = req.body || {};
    if (typeof desafioId !== 'string' || typeof codigo !== 'string' || !/^\d{6}$/.test(codigo)) {
      return res.status(400).json({ error: 'Informe o código de 6 dígitos.' });
    }
    const resultado = codigoLogin.verificar(desafioId, codigo);
    if (!resultado.ok) {
      const corpo = { error: resultado.error };
      if (resultado.tentativasRestantes !== undefined) corpo.tentativasRestantes = resultado.tentativasRestantes;
      return res.status(resultado.status).json(corpo);
    }
    const usuario = await Usuario.findByPk(resultado.usuarioId);
    if (!usuario) return res.status(401).json({ error: 'Conta não encontrada. Entre novamente.' });
    return res.status(200).json(await emitirSessao(usuario));
  } catch (error) {
    console.error('Falha ao verificar código de login:', error.name);
    return res.status(500).json({ error: 'Não foi possível concluir o login agora.' });
  }
};

const reenviarCodigoLogin = async (req, res) => {
  try {
    const resultado = await codigoLogin.reenviar((req.body || {}).desafioId);
    if (!resultado.ok) return res.status(resultado.status).json({ error: resultado.error });
    return res.status(200).json({ mensagem: 'Enviamos um novo código.', expiraEm: resultado.expiraEm });
  } catch (error) {
    console.error('Falha ao reenviar código de login:', error.name);
    return res.status(503).json({ error: 'Não foi possível enviar o código agora. Tente novamente.' });
  }
};

const solicitarRecuperacaoSenha = async (req, res) => {
  try {
    const email = normalizarEmail(req.body?.email);
    if (!emailValido(email)) return res.status(400).json({ error: 'Confira o formato do e-mail.' });
    const usuario = await buscarPorEmail(email);
    const { desafioId, expiraEm } = usuario
      ? await recuperacaoSenha.iniciar(usuario)
      : recuperacaoSenha.iniciarFantasma();
    return res.status(202).json({ mensagem: 'Se houver uma conta com esse e-mail, enviaremos um código.', desafioId, expiraEm });
  } catch (error) {
    console.error('Falha ao solicitar recuperação de senha:', error.name);
    return res.status(500).json({ error: 'Não foi possível solicitar a recuperação agora.' });
  }
};

const reenviarCodigoRecuperacao = async (req, res) => {
  try {
    const resultado = await recuperacaoSenha.reenviar((req.body || {}).desafioId);
    if (!resultado.ok) return res.status(resultado.status).json({ error: resultado.error });
    return res.status(200).json({ mensagem: 'Enviamos um novo código.', expiraEm: resultado.expiraEm });
  } catch (error) {
    console.error('Falha ao reenviar código de recuperação:', error.name);
    return res.status(503).json({ error: 'Não foi possível enviar o código agora. Tente novamente.' });
  }
};

const verificarCodigoRecuperacao = (req, res) => {
  const { desafioId, codigo } = req.body || {};
  if (typeof desafioId !== 'string' || typeof codigo !== 'string' || !/^\d{6}$/.test(codigo)) {
    return res.status(400).json({ error: 'Informe o código de 6 dígitos.' });
  }
  const resultado = recuperacaoSenha.verificar(desafioId, codigo);
  if (!resultado.ok) return res.status(resultado.status).json({ error: resultado.error });
  return res.status(200).json({ token: resultado.token, expiraEm: 600 });
};

const redefinirSenhaRecuperada = async (req, res) => {
  let tokenValidado = false;
  let tokenConsumido = false;
  try {
    const { token, novaSenha } = req.body || {};
    if (typeof token !== 'string' || !token || typeof novaSenha !== 'string') {
      return res.status(400).json({ error: 'Informe o código verificado e a nova senha.' });
    }
    if (!validarPoliticaSenha(novaSenha)) {
      return res.status(400).json({ error: mensagemPoliticaSenha });
    }
    const autorizado = recuperacaoSenha.validarToken(token);
    if (!autorizado) return res.status(400).json({ error: 'Verificação expirada ou inválida. Solicite outro código.' });
    tokenValidado = true;
    const usuario = await Usuario.findByPk(autorizado.usuarioId);
    if (!usuario) return res.status(400).json({ error: 'Conta não encontrada.' });
    if (await compararSenha(novaSenha, usuario.senha)) {
      return res.status(400).json({ error: 'A nova senha deve ser diferente da senha atual.' });
    }
    const senha = await gerarHash(novaSenha);
    await usuario.update({ senha, senhaAlteradaEm: new Date() });
    recuperacaoSenha.consumirToken(token);
    tokenConsumido = true;
    recuperacaoSenha.enviarAviso(usuario);
    return res.status(200).json({ mensagem: 'Senha redefinida com sucesso. Entre com sua nova senha.' });
  } catch (error) {
    console.error('Falha ao redefinir senha:', error.name);
    return res.status(500).json({ error: 'Não foi possível redefinir a senha agora.' });
  } finally {
    if (tokenValidado && !tokenConsumido) recuperacaoSenha.liberarToken(req.body?.token);
  }
};

// Aceita só a URL de foto do próprio Google (https em *.googleusercontent.com) e que caiba na coluna.
const fotoGoogleValida = (url) => {
  if (typeof url !== 'string' || url.length > 255) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.endsWith('.googleusercontent.com') ? url : null;
  } catch {
    return null;
  }
};

const loginGoogle = async (req, res) => {
  const clientIds = (process.env.GOOGLE_CLIENT_IDS || '').split(',').map((id) => id.trim()).filter(Boolean);
  if (!clientIds.length) return res.status(503).json({ error: 'Login Google não configurado no servidor.' });
  const idToken = req.body?.idToken;
  if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) {
    return res.status(400).json({ error: 'Token Google inválido.' });
  }

  try {
    let ticket;
    try {
      ticket = await googleClient.verifyIdToken({ idToken, audience: clientIds });
    } catch (e) {
      // Ex.: "Wrong recipient, payload audience != requiredAudience" = GOOGLE_CLIENT_IDS sem o ID Web.
      console.error('Falha ao verificar id_token Google:', e.name);
      return res.status(401).json({ error: 'Token Google inválido ou expirado.' });
    }
    const profile = ticket.getPayload();
    const email = normalizarEmail(profile?.email);
    if (!profile?.sub || profile.email_verified !== true || !emailValido(email)) {
      return res.status(401).json({ error: 'Conta Google sem e-mail verificado.' });
    }

    let usuario = await Usuario.findOne({ where: { googleSub: profile.sub } });
    if (!usuario) {
      const existing = await buscarPorEmail(email);
      if (existing) {
        // O Google confirmou o e-mail: vincula à conta que já existe (o login por senha continua
        // exigindo código no e-mail, então quem cadastrou o e-mail de outra pessoa não entra).
        if (existing.googleSub && existing.googleSub !== profile.sub) {
          return res.status(409).json({ error: 'Este e-mail já está vinculado a outra conta Google.' });
        }
        await existing.update({ googleSub: profile.sub });
        usuario = existing;
      } else {
        const nome = (typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : email.split('@')[0]).slice(0, 100);
        usuario = await sequelize.transaction(async (transaction) => {
          const created = await Usuario.create({
            nome,
            email,
            senha: await gerarHash(crypto.randomBytes(32).toString('hex')),
            googleSub: profile.sub,
            tipoUsuario: 'usuario',
            foto: fotoGoogleValida(profile.picture)
          }, { transaction });
          await ensureDefaultCategories(created.id, transaction);
          return created;
        });
      }
    }

    if (!usuario.foto) {
      // Sem foto enviada pelo usuário: usa a do Google. Uma foto enviada nunca é substituída.
      const fotoGoogle = fotoGoogleValida(profile.picture);
      if (fotoGoogle) await usuario.update({ foto: fotoGoogle });
    }

    return res.status(200).json(await emitirSessao(usuario));
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'Conta já cadastrada. Tente entrar novamente.' });
    if (error.name === 'SequelizeValidationError') return res.status(400).json({ error: 'Dados da conta Google inválidos.' });
    console.error('Falha no login Google:', error.name);
    return res.status(503).json({ error: 'Não foi possível verificar o login Google agora.' });
  }
};

module.exports = {
  criarUsuario,
  listarUsuarios,
  buscarUsuarioPorId,
  atualizarUsuario,
  alterarSenha,
  deletarUsuario,
  login,
  verificarCodigoLogin,
  reenviarCodigoLogin,
  solicitarRecuperacaoSenha,
  reenviarCodigoRecuperacao,
  verificarCodigoRecuperacao,
  redefinirSenhaRecuperada,
  loginGoogle
};
