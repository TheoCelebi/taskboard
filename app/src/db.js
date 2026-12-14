const { Pool } = require('pg');
const config = require('./config');

// Le pool ne se connecte pas au démarrage : l'application peut démarrer
// même si la base n'est pas encore prête (/healthz répond, /readyz non).
const pool = new Pool({
  ...config.db,
  max: 5,
  connectionTimeoutMillis: 2000, // échoue vite si la base est injoignable (T6)
  idleTimeoutMillis: 10000,
});

// Évite qu'une erreur sur une connexion inactive (base arrêtée) fasse planter le processus.
pool.on('error', (err) => {
  console.error('[db] erreur sur une connexion inactive :', err.message);
});

module.exports = pool;
