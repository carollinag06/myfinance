const { rateLimit } = require('express-rate-limit');

// A store padrão é local ao processo; configure um store compartilhado ao usar várias instâncias/serverless.
const criarLimitadorAutenticacao = () => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisições. Tente novamente mais tarde.' }
});

module.exports = { criarLimitadorAutenticacao };
