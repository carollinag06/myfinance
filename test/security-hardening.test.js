const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const bcrypt = require('bcrypt');

process.env.JWT_SECRET = 'myfinance-security-test-secret';

const app = require('../src/app');
const { Usuario, Cartao } = require('../src/models');
const codigoLogin = require('../src/services/codigoLogin');
const recuperacaoSenha = require('../src/services/recuperacaoSenha');

const originalConsoleLog = console.log;
after(() => { console.log = originalConsoleLog; });
console.log = () => {};

function stub(object, key, replacement) {
  const original = object[key];
  object[key] = replacement;
  return () => { object[key] = original; };
}

const immediate = () => new Promise((resolve) => setImmediate(resolve));

test('repetir início de login reutiliza o desafio sem enviar outro código nem limpar tentativas', async (t) => {
  const usuario = { id: 80101, nome: 'Ana', email: 'ana@example.com' };
  const enviados = [];
  for (const id of codigoLogin._pendentes.keys()) codigoLogin._pendentes.delete(id);
  t.after(() => codigoLogin._pendentes.clear());
  t.after(stub(codigoLogin.mailer, 'enviar', async (email, nome, codigo) => enviados.push(codigo)));

  const primeiro = await codigoLogin.iniciar(usuario);
  assert.equal(codigoLogin.verificar(primeiro.desafioId, '999999').tentativasRestantes, 4);
  const repetido = await codigoLogin.iniciar(usuario);
  assert.equal(repetido.desafioId, primeiro.desafioId);
  assert.equal(enviados.length, 1);
  assert.equal(codigoLogin.verificar(primeiro.desafioId, '999999').tentativasRestantes, 3);
});

test('recuperação não revela a existência da conta quando o SMTP falha', async (t) => {
  const respostas = [{ id: 80102, nome: 'Ana', email: 'ana@example.com' }, null];
  const logs = [];
  recuperacaoSenha._codigos.clear();
  t.after(() => recuperacaoSenha._codigos.clear());
  t.after(stub(Usuario, 'findOne', async () => respostas.shift()));
  t.after(stub(recuperacaoSenha.mailer, 'enviar', async () => { throw Object.assign(new Error('detalhes privados'), { name: 'SMTPError' }); }));
  t.after(stub(console, 'error', (...args) => logs.push(args)));

  const existente = await request(app).post('/usuarios/recuperacao-senha').send({ email: 'ana@example.com' });
  const inexistente = await request(app).post('/usuarios/recuperacao-senha').send({ email: 'nao-existe@example.com' });
  await immediate();

  assert.equal(existente.status, 202);
  assert.equal(inexistente.status, 202);
  assert.deepEqual(Object.keys(existente.body).sort(), Object.keys(inexistente.body).sort());
  assert.equal(existente.body.mensagem, inexistente.body.mensagem);
  assert.match(existente.body.desafioId, /^[a-f0-9]{64}$/);
  assert.equal(logs.flat().includes('detalhes privados'), false);
  assert.equal(logs.flat().includes('SMTPError'), true);
});

test('código de recuperação respeita o limite de cinco requisições por IP em 15 minutos', async () => {
  const respostas = [];
  for (let tentativa = 0; tentativa < 6; tentativa += 1) {
    respostas.push(await request(app).post('/usuarios/verificar-codigo-recuperacao').send({ desafioId: 'invalido', codigo: '000000' }));
  }
  assert.deepEqual(respostas.slice(0, 5).map((resposta) => resposta.status), [400, 400, 400, 400, 400]);
  assert.equal(respostas[5].status, 429);
});

test('token de recuperação só é consumido depois de atualizar a senha e só funciona uma vez', async (t) => {
  const usuario = {
    id: 80104,
    nome: 'Ana',
    email: 'ana@example.com',
    senha: 'hash-antigo',
    async update(valores) { Object.assign(this, valores); }
  };
  let codigo;
  let envios = 0;
  t.after(stub(recuperacaoSenha.mailer, 'enviar', async (_email, _nome, valor) => { codigo = valor; envios += 1; }));
  const novoDesafio = await recuperacaoSenha.iniciar({ ...usuario, id: 80104 });
  t.after(() => recuperacaoSenha._codigos.delete(novoDesafio.desafioId));
  const repetido = await recuperacaoSenha.iniciar({ ...usuario, id: 80104 });
  assert.equal(repetido.desafioId, novoDesafio.desafioId);
  await immediate();
  const incorreto = codigo === '000000' ? '111111' : '000000';
  assert.equal(recuperacaoSenha.verificar(novoDesafio.desafioId, incorreto).tentativasRestantes, 4);
  assert.equal((await recuperacaoSenha.iniciar({ ...usuario, id: 80104 })).desafioId, novoDesafio.desafioId);
  assert.equal(recuperacaoSenha.verificar(novoDesafio.desafioId, incorreto).tentativasRestantes, 3);
  assert.equal(envios, 1);
  const verificacao = recuperacaoSenha.verificar(novoDesafio.desafioId, codigo);
  assert.equal(verificacao.ok, true);

  t.after(stub(Usuario, 'findByPk', async () => usuario));
  t.after(stub(bcrypt, 'compare', async (senha) => senha === 'Atual123!'));
  t.after(stub(bcrypt, 'hash', async () => 'hash-novo'));
  t.after(stub(recuperacaoSenha.mailerAviso, 'enviar', async () => {}));

  const igual = await request(app).post('/usuarios/redefinir-senha-recuperada').send({ token: verificacao.token, novaSenha: 'Atual123!' });
  assert.equal(igual.status, 400);
  assert.equal(recuperacaoSenha.validarToken(verificacao.token).usuarioId, usuario.id);
  recuperacaoSenha.liberarToken(verificacao.token);

  const redefinida = await request(app).post('/usuarios/redefinir-senha-recuperada').send({ token: verificacao.token, novaSenha: 'NovaSenha123!' });
  assert.equal(redefinida.status, 200);
  assert.equal(usuario.senha, 'hash-novo');
  assert.ok(usuario.senhaAlteradaEm instanceof Date);
  const reutilizada = await request(app).post('/usuarios/redefinir-senha-recuperada').send({ token: verificacao.token, novaSenha: 'OutraSenha123!' });
  assert.equal(reutilizada.status, 400);
});

test('JWT emitido antes da alteração de senha é recusado', async (t) => {
  const emitidoEm = Math.floor((Date.now() - 60_000) / 1000);
  const token = jwt.sign({ id: 80105, iat: emitidoEm }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const usuario = { id: 80105, senhaAlteradaEm: new Date((emitidoEm + 30) * 1000) };
  t.after(stub(Usuario, 'findByPk', async () => usuario));
  t.after(stub(Cartao, 'findAll', async () => []));

  const resposta = await request(app).get('/cartoes').set('Authorization', `Bearer ${token}`);
  assert.equal(resposta.status, 401);
  assert.equal(resposta.body.error, 'Token invalido ou expirado');
});

test('os serviços removem desafios e tokens expirados dos Maps', () => {
  const antigo = Date.now() - 11 * 60 * 1000;
  codigoLogin._pendentes.set('desafio-expirado', { criadoEm: antigo });
  recuperacaoSenha._codigos.set('recuperacao-expirada', { criadoEm: antigo });
  recuperacaoSenha._autorizacoes.set('token-expirado', { usuarioId: 80106, expiraEm: antigo, emUso: false });

  codigoLogin.limparExpirados();
  recuperacaoSenha.limparCodigos();
  recuperacaoSenha.limparAutorizacoes();

  assert.equal(codigoLogin._pendentes.has('desafio-expirado'), false);
  assert.equal(recuperacaoSenha._codigos.has('recuperacao-expirada'), false);
  assert.equal(recuperacaoSenha._autorizacoes.has('token-expirado'), false);
});
