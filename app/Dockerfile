# syntax=docker/dockerfile:1
# Image de l'application web TaskBoard.
# Build multi-étapes (DOC-2) : l'étape "deps" installe les dépendances avec npm,
# l'étape finale ne garde que Node.js, le code et node_modules de production.
#
# Les deux étapes reposent sur la même version d'Alpine (3.25) : le binaire node
# copié de l'image officielle doit trouver les mêmes bibliothèques (musl, libstdc++).
# Pour changer de version : modifier ALPINE_VERSION, les deux étapes suivent.
ARG ALPINE_VERSION=3.25

# ---------------------------------------------------------------------------
# Étape 1 : installation des dépendances de production
# ---------------------------------------------------------------------------
FROM node:22-alpine${ALPINE_VERSION} AS deps
WORKDIR /app
# On copie d'abord uniquement les fichiers de dépendances : tant qu'ils ne
# changent pas, Docker réutilise cette couche en cache.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---------------------------------------------------------------------------
# Étape 2 : image finale, Alpine nue + le seul binaire node
# ---------------------------------------------------------------------------
# DOC-7 : l'image node:22-alpine embarque npm et yarn, inutiles à l'exécution.
# Trivy y trouvait 51 vulnérabilités (1 critique, 34 hautes), toutes dans npm.
# Sans npm ni yarn : 0 vulnérabilité, et 246 Mo -> 202 Mo sur disque.
FROM alpine:${ALPINE_VERSION} AS runtime

# libstdc++ : seule bibliothèque dont node a besoin en plus de celles d'Alpine.
# Utilisateur "node" (UID/GID 1000), comme dans l'image officielle.
RUN apk add --no-cache libstdc++ \
 && addgroup -g 1000 node \
 && adduser -u 1000 -G node -s /sbin/nologin -D -H node

COPY --from=deps /usr/local/bin/node /usr/local/bin/node

# Version de l'application, passée au build : docker build --build-arg APP_VERSION=1.1.0
ARG APP_VERSION=1.0.0
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION}

WORKDIR /app

# Ni npm, ni le cache, ni les outils de build : seulement le résultat de l'étape 1.
# Fichiers propriété de root : l'utilisateur 1000 peut les lire, pas les modifier.
# même sans readOnlyRootFilesystem, le processus ne peut pas modifier son propre code.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public

# DOC-3 : utilisateur non-root, donné par UID numérique pour que Kubernetes
# puisse vérifier runAsNonRoot.
USER 1000:1000

# Port documenté uniquement : le vrai port vient de APP_PORT.
EXPOSE 3000

# On lance node directement (pas "npm start", npm n'est d'ailleurs plus là) :
# node est le processus 1 et reçoit SIGTERM pour l'arrêt propre.
CMD ["node", "src/server.js"]
