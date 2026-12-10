const jwt = require('jsonwebtoken');
const Usuario = require('../models/Usuario');
require('dotenv').config();

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET nao configurado');
}

const autenticar = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token nao fornecido' });
  }

  const token = authHeader.split(' ')[1];

  let payload;
  try {
    // Fixa o algoritmo para evitar aceitar tokens assinados de outra forma.
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (error) {
    return res.status(401).json({ error: 'Token invalido ou expirado' });
  }

  try {
    const usuario = await Usuario.findByPk(payload.id, { attributes: ['id', 'senhaAlteradaEm'] });
    if (!usuario) return res.status(401).json({ error: 'Token invalido ou expirado' });
    if (usuario.senhaAlteradaEm && (!Number.isFinite(payload.iat) || payload.iat * 1000 < usuario.senhaAlteradaEm.getTime())) {
      return res.status(401).json({ error: 'Token invalido ou expirado' });
    }
    req.usuario = payload;
  } catch (error) {
    console.error('Falha ao validar sessão:', error.name);
    return res.status(503).json({ error: 'Não foi possível validar a sessão agora.' });
  }
  return next();
};

/**
 * Use apenas em rotas em que o ID recebido e o ID de um usuario (ex.: /usuarios/:id).
 * Em rotas como /transacoes/:id, o :id e da transacao: nao use este middleware ali;
 * filtre sempre por req.usuario.id no controller.
 *
 * Todo ID informado (params.id, body.usuarioId, query.usuarioId) precisa ser valido
 * e igual ao do token. Se nenhum for informado, segue, e o controller deve usar
 * req.usuario.id.
 */
const verificarProprietario = (req, res, next) => {
  if (!req.usuario) {
    return res.status(401).json({ error: 'Usuario nao autenticado' });
  }

  if (req.usuario.tipoUsuario === 'admin') {
    return next();
  }

  const informados = [
    req.params && req.params.id,
    req.body && req.body.usuarioId,
    req.query && req.query.usuarioId,
  ].filter((valor) => valor !== undefined && valor !== null && valor !== '');

  const idToken = Number(req.usuario.id);

  for (const valor of informados) {
    const id = Number(valor);
    if (!Number.isInteger(id) || id !== idToken) {
      return res.status(403).json({ error: 'Acesso negado: voce so pode acessar seus proprios dados' });
    }
  }

  next();
};

const verificarAdmin = (req, res, next) => {
  if (!req.usuario) {
    return res.status(401).json({ error: 'Usuario nao autenticado' });
  }

  if (req.usuario.tipoUsuario !== 'admin') {
    return res.status(403).json({ error: 'Acesso negado: requer privilegios de administrador' });
  }

  next();
};

module.exports = {
  autenticar,
  verificarProprietario,
  verificarAdmin,
};
