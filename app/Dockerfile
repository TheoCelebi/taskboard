# syntax=docker/dockerfile:1
# Image de l'application web TaskBoard.
# Build multi-étapes (DOC-2) : l'étape "deps" installe les dépendances avec npm,
# l'étape finale ne garde que le code et node_modules de production.

# ---------------------------------------------------------------------------
# Étape 1 : installation des dépendances de production
# ---------------------------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
# On copie d'abord uniquement les fichiers de dépendances : tant qu'ils ne
# changent pas, Docker réutilise cette couche en cache.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---------------------------------------------------------------------------
# Étape 2 : image finale, légère
# ---------------------------------------------------------------------------
FROM node:22-alpine AS runtime

# Version de l'application, passée au build : docker build --build-arg APP_VERSION=1.1.0
ARG APP_VERSION=1.0.0
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION}

WORKDIR /app

# Ni npm, ni le cache, ni les outils de build : seulement le résultat de l'étape 1.
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

# DOC-3 : utilisateur non-root. L'image node fournit l'utilisateur "node" (UID 1000).
# On donne l'UID numérique pour que Kubernetes puisse vérifier runAsNonRoot.
USER 1000:1000

# Port documenté uniquement : le vrai port vient de APP_PORT.
EXPOSE 3000

# On lance node directement (pas "npm start") pour qu'il reçoive bien SIGTERM.
CMD ["node", "src/server.js"]
