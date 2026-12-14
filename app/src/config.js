// Toute la configuration vient des variables d'environnement (exigence APP-3).
// Aucune valeur par défaut : si une variable manque, l'application s'arrête
// tout de suite avec un message clair, plutôt que de démarrer mal configurée.

const REQUIRED = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'APP_PORT'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`[config] Variables d'environnement manquantes : ${missing.join(', ')}`);
  process.exit(1);
}

module.exports = {
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },
  appPort: Number(process.env.APP_PORT),
  // Variables fournies par l'environnement d'exécution, pas par nous :
  // HOSTNAME = nom du Pod dans Kubernetes (APP-6), APP_VERSION = gravée dans l'image au build.
  hostname: process.env.HOSTNAME || 'inconnu',
  version: process.env.APP_VERSION || 'dev',
};
