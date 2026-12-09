const { Router } = require('express');
const fotoUpload = require('../middleware/fotoUpload');
const { autenticar, verificarAdmin, verificarProprietario } = require('../middleware/auth');
const { criarLimitadorAutenticacao } = require('../middleware/authRateLimit');
const {
  criarUsuario,
  listarUsuarios,
  buscarUsuarioPorId,
  atualizarUsuario,
  alterarSenha,
  deletarUsuario,
  login,
  verificarCodigoLogin,
  reenviarCodigoLogin,
  reenviarCodigoRecuperacao,
  solicitarRecuperacaoSenha,
  verificarCodigoRecuperacao,
  redefinirSenhaRecuperada,
  loginGoogle
} = require('../controllers/usuarioController');

const router = Router();

router.post('/', fotoUpload, criarUsuario);
router.post('/login', criarLimitadorAutenticacao(), login);
router.post('/verificar-codigo-login', criarLimitadorAutenticacao(), verificarCodigoLogin);
router.post('/reenviar-codigo-login', criarLimitadorAutenticacao(), reenviarCodigoLogin);
router.post('/recuperacao-senha', criarLimitadorAutenticacao(), solicitarRecuperacaoSenha);
router.post('/verificar-codigo-recuperacao', criarLimitadorAutenticacao(), verificarCodigoRecuperacao);
router.post('/reenviar-codigo-recuperacao', criarLimitadorAutenticacao(), reenviarCodigoRecuperacao);
router.post('/redefinir-senha-recuperada', redefinirSenhaRecuperada);
router.post('/google', loginGoogle);

router.use(autenticar);

router.get('/', verificarAdmin, listarUsuarios);
router.put('/:id/senha', verificarProprietario, alterarSenha);
router.get('/:id', verificarProprietario, buscarUsuarioPorId);
router.put('/:id', verificarProprietario, fotoUpload, atualizarUsuario);
router.delete('/:id', verificarProprietario, deletarUsuario);

module.exports = router;
