const path = require('path');
const express = require('express');
const config = require('./config');
const pool = require('./db');

const app = express();
app.use(express.json());

// ---------------------------------------------------------------------------
// Sondes de santé
// ---------------------------------------------------------------------------

// APP-4 : le processus tourne. On n'interroge PAS la base, sinon une panne de
// la base ferait redémarrer les Pods web en boucle (livenessProbe).
app.get('/healthz', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Passe à true à la réception de SIGTERM (voir shutdown en bas du fichier).
let arretEnCours = false;

// APP-5 : prêt à recevoir du trafic seulement si la base répond.
app.get('/readyz', async (req, res) => {
  if (arretEnCours) return res.status(503).json({ status: 'arrêt en cours' });
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'not ready', error: err.message });
  }
});

// Informations affichées par la page d'accueil (APP-6 : nom du Pod).
app.get('/api/info', (req, res) => {
  res.json({ hostname: config.hostname, version: config.version });
});

// ---------------------------------------------------------------------------
// API REST des tâches (APP-1, APP-2)
// ---------------------------------------------------------------------------

const COLUMNS = 'id, titre, terminee, date_creation';

// Petit utilitaire : transmet les erreurs async à Express.
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);

function parseId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'id invalide' });
    return null;
  }
  return id;
}

// Un texte envoyé dans un autre encodage que l'UTF-8 (ex. curl sous Windows avec
// des accents dans la ligne de commande) arrive avec des caractères de remplacement
// « \uFFFD » : on le refuse plutôt que d'enregistrer un titre abîmé.
const MAL_ENCODE = /\uFFFD/;

// Lister
app.get('/api/tasks', handle(async (req, res) => {
  const { rows } = await pool.query(`SELECT ${COLUMNS} FROM taches ORDER BY id`);
  res.json(rows);
}));

// Lire une tâche
app.get('/api/tasks/:id', handle(async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { rows } = await pool.query(`SELECT ${COLUMNS} FROM taches WHERE id = $1`, [id]);
  if (rows.length === 0) return res.status(404).json({ error: 'tâche introuvable' });
  res.json(rows[0]);
}));

// Créer
app.post('/api/tasks', handle(async (req, res) => {
  const titre = typeof req.body.titre === 'string' ? req.body.titre.trim() : '';
  if (!titre) return res.status(400).json({ error: 'le champ "titre" est obligatoire' });
  if (MAL_ENCODE.test(titre)) return res.status(400).json({ error: 'titre mal encodé (UTF-8 attendu)' });
  const { rows } = await pool.query(
    `INSERT INTO taches (titre) VALUES ($1) RETURNING ${COLUMNS}`,
    [titre.slice(0, 200)],
  );
  res.status(201).json(rows[0]);
}));

// Modifier (titre et/ou terminee) — sert aussi à « terminer » une tâche
app.patch('/api/tasks/:id', handle(async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { titre, terminee } = req.body;
  if (titre === undefined && terminee === undefined) {
    return res.status(400).json({ error: 'rien à modifier (titre ou terminee attendu)' });
  }
  if (titre !== undefined && (typeof titre !== 'string' || !titre.trim())) {
    return res.status(400).json({ error: 'titre invalide' });
  }
  if (titre !== undefined && MAL_ENCODE.test(titre)) {
    return res.status(400).json({ error: 'titre mal encodé (UTF-8 attendu)' });
  }
  if (terminee !== undefined && typeof terminee !== 'boolean') {
    return res.status(400).json({ error: 'terminee doit être un booléen' });
  }
  const { rows } = await pool.query(
    `UPDATE taches
        SET titre    = COALESCE($2, titre),
            terminee = COALESCE($3, terminee)
      WHERE id = $1
      RETURNING ${COLUMNS}`,
    [id, titre === undefined ? null : titre.trim().slice(0, 200), terminee === undefined ? null : terminee],
  );
  if (rows.length === 0) return res.status(404).json({ error: 'tâche introuvable' });
  res.json(rows[0]);
}));

// Supprimer
app.delete('/api/tasks/:id', handle(async (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  const { rowCount } = await pool.query('DELETE FROM taches WHERE id = $1', [id]);
  if (rowCount === 0) return res.status(404).json({ error: 'tâche introuvable' });
  res.status(204).end();
}));

// ---------------------------------------------------------------------------
// Page HTML simple
// ---------------------------------------------------------------------------
app.use(express.static(path.join(__dirname, '..', 'public')));

// Gestion des erreurs : base indisponible => 503, sinon 500.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // Corps JSON illisible ou trop gros : c'est une erreur du client (400, 413), pas du serveur.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'corps JSON invalide' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'corps de requête trop gros' });
  }
  console.error('[api]', err.message);
  const dbDown = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', '57P03'].includes(err.code)
    || /timeout|terminated/i.test(err.message);
  res.status(dbDown ? 503 : 500).json({ error: dbDown ? 'base de données indisponible' : 'erreur interne' });
});

// ---------------------------------------------------------------------------
// Démarrage et arrêt propre (Kubernetes envoie SIGTERM avant d'arrêter un Pod)
// ---------------------------------------------------------------------------
const server = app.listen(config.appPort, () => {
  console.log(`TaskBoard ${config.version} à l'écoute sur le port ${config.appPort} (pod : ${config.hostname})`);
});

// Kubernetes envoie SIGTERM et, en même temps, retire le Pod du Service : ce retrait
// met un peu de temps à atteindre kube-proxy, qui envoie encore quelques requêtes au Pod.
// En fermant le port tout de suite, ces requêtes échouaient (4 sur 400 pendant T9).
// On continue donc à répondre quelques secondes avant de fermer. Hors Kubernetes
// (docker compose), personne ne nous envoie de trafic après SIGTERM : pas d'attente.
const DELAI_RETRAIT_MS = process.env.KUBERNETES_SERVICE_HOST ? 5000 : 0;

function shutdown(signal) {
  if (arretEnCours) return;
  arretEnCours = true;
  console.log(`${signal} reçu, arrêt propre dans ${DELAI_RETRAIT_MS / 1000} s…`);
  setTimeout(() => {
    server.close(() => pool.end().finally(() => process.exit(0)));
  }, DELAI_RETRAIT_MS);
  // Filet de sécurité, bien avant les 30 s après lesquelles Kubernetes tue le Pod.
  setTimeout(() => process.exit(0), DELAI_RETRAIT_MS + 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
