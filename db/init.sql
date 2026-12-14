-- Schéma de TaskBoard + données d'exemple.
-- Exécuté automatiquement par l'image postgres au PREMIER démarrage
-- (quand le répertoire de données est vide), depuis /docker-entrypoint-initdb.d.
-- Le même contenu est repris dans k8s/12-db-init-configmap.yaml (garder les deux identiques).

CREATE TABLE IF NOT EXISTS taches (
    id            SERIAL PRIMARY KEY,
    titre         VARCHAR(200) NOT NULL,
    terminee      BOOLEAN      NOT NULL DEFAULT FALSE,
    date_creation TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO taches (titre, terminee) VALUES
    ('Écrire le Dockerfile multi-étapes', TRUE),
    ('Déployer la base avec un StatefulSet', FALSE),
    ('Tester la persistance (T4)', FALSE);
