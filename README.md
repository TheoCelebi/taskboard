# TaskBoard — conteneurisation et orchestration

Application de gestion de tâches (Node.js + PostgreSQL), conteneurisée avec Docker
et déployée sur Kubernetes (minikube) : 2 réplicas web, base persistante,
configuration externalisée, aucun mot de passe dans le dépôt.

**Équipe :** Théo Celebi · Mathis Bernardé ([@MathisBernarde](https://github.com/MathisBernarde)) · Valentin Guichard ([@Uitrez](https://github.com/Uitrez)) — module Docker & Kubernetes, Bachelor A3.

```
Navigateur (poste hôte)
   │  http://<IP du nœud>:30080   (ou Ingress : http://taskboard.local)
   ▼
┌──────────────────────────── namespace : taskboard ────────────────────────────┐
│  Service "web" (NodePort 30080) ──► Deployment "web" (2 réplicas)             │
│                                       env ◄─ ConfigMap "web-config"           │
│                                       env ◄─ Secret "db-credentials"          │
│                                         │                                     │
│                                         ▼  db:5432 (DNS interne)              │
│  Service "db" (ClusterIP) ───────────► StatefulSet "db" (1 réplica)           │
│                                       volume ◄─ PVC "db-data-db-0" (1 Gi)     │
│                                       init   ◄─ ConfigMap "db-init" (SQL)     │
└───────────────────────────────────────────────────────────────────────────────┘
```

## Répartition du travail

Chaque membre a pris en charge une partie complète du projet, de la conception aux tests et à la documentation.

| | Théo Celebi ([@TheoCelebi](https://github.com/TheoCelebi)) | Mathis Bernardé ([@MathisBernarde](https://github.com/MathisBernarde)) | Valentin Guichard ([@Uitrez](https://github.com/Uitrez)) |
|---|---|---|---|
| **Partie** | Base de données et configuration | Application et image Docker | Déploiement web et exposition |
| **Fichiers** | `k8s/00` à `21` (namespace, ConfigMaps, Secret, StatefulSet, PVC, Service db), `k8s/50` (NetworkPolicy), `db/init.sql` | `app/` (code, Dockerfile, `.dockerignore`), `compose.yaml`, `.env.example` | `k8s/30` à `40` (Deployment, sondes, ressources, securityContext, Service web, Ingress) |
| **Tests** | T1, T4, T7 | T3, T8, T9 | T2, T5, T6 |
| **Bonus** | DB-7 (sonde `pg_isready`), SEC-3 (NetworkPolicy) | APP-6 (nom du Pod), DOC-7 (Trivy) | K8S-8 (Ingress) |
| **Documentation** | README : prérequis, déploiement ; rapport : introduction, architecture, base de données | README : Compose, API ; rapport : application et image, sécurité, autres environnements | README : recette, bonus, nettoyage ; rapport : déploiement, recette, difficultés, export PDF |

## Sommaire

1. [Prérequis et versions](#1-prérequis-et-versions)
2. [Structure du dépôt](#2-structure-du-dépôt)
3. [Lancement local avec Docker Compose](#3-lancement-local-avec-docker-compose)
4. [Déploiement sur Kubernetes pas à pas](#4-déploiement-sur-kubernetes-pas-à-pas)
5. [API](#5-api)
6. [Scénarios de recette T1 à T9](#6-scénarios-de-recette-t1-à-t9)
7. [Bonus](#7-bonus)
8. [Nettoyage](#8-nettoyage)

La répartition détaillée et la justification des choix techniques sont dans le rapport (`docs/rapport.pdf`).

---

## 1. Prérequis et versions

Versions relevées sur le poste de démonstration (macOS, Apple Silicon) avec `docker version`,
`minikube version`, `kubectl version` et `git --version` :

| Outil | Version utilisée |
|---|---|
| Docker (Docker Desktop) | 28.4.0 |
| minikube (driver docker) | v1.39.0 |
| Kubernetes (cluster) | v1.37.0 |
| kubectl | v1.37.2 (Kustomize v5.8.1) |
| Git | 2.51.0 |

**Sous Windows** : installer Docker Desktop (backend WSL 2), minikube et kubectl, puis lancer
toutes les commandes de ce README dans **Git Bash** (fourni avec Git for Windows), où elles
fonctionnent telles quelles. Dans PowerShell, la syntaxe diffère (`$env:URL=...` au lieu de
`export URL=...`, `curl.exe` au lieu de `curl`, pas de `grep`). Le fichier hosts pour l'Ingress est
`C:\Windows\System32\drivers\etc\hosts` (à modifier en administrateur).

Images utilisées : `node:22-alpine3.25` pour construire l'application, `alpine:3.25` + le binaire
`node` pour l'image finale (sans npm, voir DOC-7), et `postgres:16-alpine` pour la base.
Pile : Node.js 22, Express 4, pilote `pg` 8, PostgreSQL 16.

## 2. Structure du dépôt

```
taskboard/
├── app/                          # application Node.js
│   ├── src/                      # server.js (API + sondes), config.js, db.js
│   ├── public/index.html         # page HTML simple
│   ├── package.json / package-lock.json
│   ├── Dockerfile                # build multi-étapes, image finale sans npm, non-root
│   └── .dockerignore
├── db/init.sql                   # schéma + données d'exemple (utilisé par compose)
├── compose.yaml                  # lancement local (DOC-6)
├── .env.example                  # modèle des variables pour compose (sans vrai mot de passe)
├── k8s/
│   ├── 00-namespace.yaml
│   ├── 10-configmap.yaml         # DB_HOST, DB_PORT, DB_NAME, DB_USER, APP_PORT
│   ├── 11-secret.example.yaml    # modèle commenté, sans vrai mot de passe
│   ├── 12-db-init-configmap.yaml # script SQL monté dans /docker-entrypoint-initdb.d
│   ├── 20-db-statefulset.yaml    # PostgreSQL + volumeClaimTemplate 1 Gi
│   ├── 21-db-service.yaml        # ClusterIP "db"
│   ├── 30-web-deployment.yaml    # 2 réplicas, sondes, ressources, securityContext
│   ├── 31-web-service.yaml       # NodePort 30080
│   ├── 40-ingress.yaml           # bonus : taskboard.local
│   └── 50-networkpolicy.yaml     # bonus : seule l'appli web peut joindre la base
├── docs/
│   ├── architecture.png
│   ├── recette-web.md            # essais T2, T5, T6 et Ingress sous Windows
│   └── rapport.pdf
├── scripts/suivi_web.py          # T5 : suit les réponses HTTP pendant le remplacement d'un Pod
└── README.md
```

## 3. Lancement local avec Docker Compose

Copier le modèle, puis remplacer `changez-moi` par un vrai mot de passe dans `.env` :

```bash
cp .env.example .env
docker compose up --build
```

L'application est sur <http://localhost:3000>. La base n'expose aucun port vers l'hôte.
Arrêt : `docker compose down` (ajouter `-v` pour effacer aussi les données).

Le service `web` démarre seulement quand la base est `healthy` (`pg_isready`), puis passe
lui-même `healthy` grâce à un test sur `/healthz`. Il tourne avec les mêmes protections que
dans Kubernetes : disque du conteneur en lecture seule, aucune capacité Linux, pas d'élévation
de privilèges, utilisateur non-root (UID 1000).

Vérification : `db` et `web` doivent être `(healthy)`, et `/readyz` doit répondre `{"status":"ready"}`.

```bash
docker compose ps
curl -s http://localhost:3000/readyz
```

Sans fichier `.env`, `docker compose up` s'arrête avec le message
« Définir DB_PASSWORD dans .env (voir .env.example) » : aucun mot de passe par défaut.

## 4. Déploiement sur Kubernetes pas à pas

Toutes les commandes se lancent depuis la racine du dépôt. Les blocs de commandes de ce README
ne contiennent aucun commentaire : ils se collent tels quels dans zsh (macOS), bash (Linux) ou
Git Bash (Windows).

### 4.1 Démarrer le cluster

```bash
minikube start
```

Pour le bonus NetworkPolicy (SEC-3), démarrer plutôt avec `minikube start --cni=calico`.

### 4.2 Construire l'image et la charger dans le cluster (DOC-5)

```bash
docker build -t taskboard-web:1.0.0 --build-arg APP_VERSION=1.0.0 app/
minikube image load taskboard-web:1.0.0
```

Variante sans passer par le Docker de l'hôte :
`minikube image build -t taskboard-web:1.0.0 --build-opt=build-arg=APP_VERSION=1.0.0 app/`

### 4.3 Créer le namespace puis le Secret (SEC-1)

Le vrai mot de passe n'est jamais écrit dans le dépôt : on le donne directement à Kubernetes.

```bash
kubectl apply -f k8s/00-namespace.yaml
kubectl create secret generic db-credentials \
  --namespace taskboard \
  --from-literal=DB_PASSWORD='choisissez-un-mot-de-passe'
```

### 4.4 Déployer tout le reste en une commande (K8S-7)

```bash
kubectl apply -f k8s/
kubectl get all -n taskboard
kubectl wait --for=condition=Ready pod --all -n taskboard --timeout=120s
```

### 4.5 Accéder à l'application

```bash
minikube service web -n taskboard
```

Sous macOS et Windows (driver docker), cette commande ouvre un tunnel et le navigateur ;
il faut laisser le terminal ouvert. Sous Linux, l'adresse est aussi `http://$(minikube ip):30080`.

## 5. API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/tasks` | lister les tâches |
| GET | `/api/tasks/:id` | lire une tâche |
| POST | `/api/tasks` | créer — corps `{"titre": "..."}` |
| PATCH | `/api/tasks/:id` | modifier / terminer — corps `{"titre": "...", "terminee": true}` |
| DELETE | `/api/tasks/:id` | supprimer |
| GET | `/healthz` | 200 si le processus tourne (n'interroge pas la base) |
| GET | `/readyz` | 200 si la base répond, 503 sinon |
| GET | `/api/info` | nom du Pod (`HOSTNAME`) et version de l'image |

Une tâche contient `id`, `titre`, `terminee` et `date_creation`.

Variables d'environnement lues par l'application (aucune valeur par défaut, l'appli
s'arrête si l'une manque) : `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `APP_PORT`.

## 6. Scénarios de recette T1 à T9

Dans les commandes `curl`, remplacer `$URL` par l'adresse donnée par
`minikube service web -n taskboard --url` (garder ce terminal ouvert sous macOS/Windows).

Sous Linux :

```bash
export URL=$(minikube service web -n taskboard --url | head -1)
```

Sous macOS et Windows, lancer `minikube service web -n taskboard --url` dans un terminal à part
(il doit rester ouvert), puis copier l'adresse affichée : `export URL=http://127.0.0.1:<port>`.

**T1 — Déploiement complet** (après les étapes 4.1 à 4.3 : cluster démarré, image chargée,
namespace et Secret créés)
```bash
kubectl apply -f k8s/
kubectl get all -n taskboard
```
Attendu : `db-0` et les 2 Pods `web-…` sont `Running` et `1/1 Ready` en moins de 2 minutes.

**T2 — Accès externe**
```bash
minikube service web -n taskboard
```
Attendu : la page TaskBoard s'ouvre et affiche les 3 tâches d'exemple.

**T3 — Écriture et lecture**
```bash
for t in "Préparer la démo" "Relire le rapport" "Tester T4"; do
  printf '{"titre":"%s"}' "$t" |
    curl -s -X POST "$URL/api/tasks" -H 'Content-Type: application/json' --data-binary @-; echo
done
curl -s "$URL/api/tasks"
```
Attendu : les 3 nouvelles tâches apparaissent, aussi après un rafraîchissement de la page.
Le JSON passe par l'entrée standard (`--data-binary @-`) et non par `-d "..."` : sous Windows,
les accents écrits dans la ligne de commande ne partent pas en UTF-8, et l'API répond alors
400 « titre mal encodé ».

**T4 — Persistance**
```bash
kubectl delete pod db-0 -n taskboard
kubectl get pods -n taskboard -w
curl -s "$URL/api/tasks"
```
Attendre que `db-0` redevienne `1/1`, puis Ctrl+C avant le `curl`.
Attendu : `db-0` est recréé, rattaché au même PVC `db-data-db-0`, et les tâches sont toujours là.

**T5 — Auto-réparation**
```bash
kubectl get pods -n taskboard -l tier=web
kubectl delete pod <nom-d-un-pod-web> -n taskboard
kubectl get pods -n taskboard -l tier=web
curl -s "$URL/api/tasks"
```
Attendu : un nouveau Pod remplace l'ancien, et l'autre réplica répond pendant ce temps.
Pour mesurer l'absence de coupure, lancer dans un autre terminal, avant la suppression du Pod,
le script `scripts/suivi_web.py` (il interroge `/api/tasks` et compte les réponses 200 ;
60 requêtes par défaut, réglable avec `--nombre`) :
```bash
python3 scripts/suivi_web.py "$URL"
```
Sous Windows : `py scripts/suivi_web.py "$URL"`. Résultats des essais sous Windows : `docs/recette-web.md`.

**T6 — Readiness**
```bash
kubectl scale statefulset db --replicas=0 -n taskboard
kubectl get pods -n taskboard -l tier=web -w
```
Attendu : les Pods web passent à `0/1` en 10 s environ, et `RESTARTS` reste à 0. Ctrl+C, puis :
```bash
kubectl scale statefulset db --replicas=1 -n taskboard
kubectl get pods -n taskboard -w
```
Attendu : `db-0` puis les Pods web repassent à `1/1`.
Explication : `/healthz` (liveness) ne dépend pas de la base, donc Kubernetes ne
redémarre pas les Pods ; `/readyz` (readiness) renvoie 503, donc le Service arrête
simplement de leur envoyer du trafic.

**T7 — Isolation de la base**
```bash
kubectl get svc -n taskboard
```
Attendu : `db` est de type `ClusterIP`, sans NodePort ; seul `web` expose `30080`.

**T8 — Secrets**
```bash
git grep -n -i -E "password|passwd|mot de passe" -- . ':!README.md'
docker history --no-trunc taskboard-web:1.0.0 | grep -i -E "password|secret" || echo "rien dans l'image"
kubectl exec -n taskboard deploy/web -- env | grep DB_PASSWORD | sed 's/=.*/=*****/'
```
La dernière commande montre que `DB_PASSWORD` n'existe que dans le conteneur en cours
d'exécution (valeur masquée à l'écran).
Attendu : dans le dépôt, uniquement des noms de variables et des valeurs factices
(`changez-moi`, `<votre-mot-de-passe>`) ; rien dans l'historique de l'image.

**T9 — Mise à jour et retour arrière**
```bash
docker build -t taskboard-web:1.1.0 --build-arg APP_VERSION=1.1.0 app/
minikube image load taskboard-web:1.1.0
kubectl set image deployment/web web=taskboard-web:1.1.0 -n taskboard
kubectl rollout status deployment/web -n taskboard
```
La page affiche maintenant « version 1.1.0 ». Retour arrière :
```bash
kubectl rollout history deployment/web -n taskboard
kubectl rollout undo deployment/web -n taskboard
kubectl rollout status deployment/web -n taskboard
```
Pour vérifier l'absence de coupure, lancer dans un autre terminal pendant la mise à jour :
`while true; do curl -s -o /dev/null -w "%{http_code}\n" "$URL/api/tasks"; sleep 0.3; done`
(il ne doit afficher que des `200`).

## 7. Bonus

| ID | Bonus | Où |
|---|---|---|
| APP-6 | La page affiche le nom du Pod qui a servi la requête | `app/public/index.html`, `/api/info` |
| DB-7 | readinessProbe `pg_isready` sur la base | `k8s/20-db-statefulset.yaml` |
| K8S-8 | Ingress `taskboard.local` | `k8s/40-ingress.yaml` |
| SEC-3 | NetworkPolicy : seuls les Pods `tier: web` joignent le port 5432 | `k8s/50-networkpolicy.yaml` |
| DOC-7 | Analyse de vulnérabilités avec Trivy | voir ci-dessous et le rapport |

**Ingress (K8S-8)**
```bash
minikube addons enable ingress
kubectl apply -f k8s/40-ingress.yaml
```
Sous macOS et Windows (driver docker), lancer `minikube tunnel` dans un terminal à part, puis
ajouter la ligne `127.0.0.1 taskboard.local` dans `/etc/hosts` (Windows :
`C:\Windows\System32\drivers\etc\hosts`, en administrateur). Sous Linux, la ligne est
`<résultat de minikube ip> taskboard.local`.
Ouvrir <http://taskboard.local>.

**Trivy (DOC-7)**
```bash
trivy image taskboard-web:1.0.0
```
Sous Windows sans installation (Git Bash) :
```bash
MSYS_NO_PATHCONV=1 docker run --rm -v /var/run/docker.sock:/var/run/docker.sock \
  aquasec/trivy:latest image taskboard-web:1.0.0
```

Résultat avec Trivy 0.77.0 (14/12/2026, base de vulnérabilités du jour ; 18 paquets Alpine et 83 paquets npm analysés) :

| Image | Alpine | Paquets npm | Taille (disque / compressée) |
|---|---|---|---|
| Avant : étape finale `node:22-alpine` | 0 | 51 (1 critique, 34 hautes, 15 moyennes, 1 basse) | 246 Mo / 62,4 Mo |
| Après : étape finale `alpine:3.25` + binaire `node` | 0 | 0 | 202 Mo / 53,9 Mo |

Les 51 failles étaient toutes dans le **npm fourni avec l'image node** (`tar`, `cross-spawn`,
`brace-expansion`…), jamais dans le code ni dans ses dépendances (`express`, `pg`). npm ne sert
qu'à installer les dépendances : il reste dans l'étape de build et n'est plus copié dans l'image
finale. Limite : Trivy ne lit pas la version du binaire `node` lui-même (copié sans gestionnaire
de paquets) ; on suit donc les mises à jour de sécurité de Node 22 en reconstruisant l'image.

**NetworkPolicy (SEC-3)** — nécessite un plugin réseau qui applique les NetworkPolicy :
```bash
minikube delete
minikube start --driver=docker --cni=calico
kubectl get pods -n kube-system -l k8s-app=calico-node
```
Attendre que `calico-node` soit `1/1 Running`, redéployer (section 4), puis tester avec deux
Pods jetables :
```bash
kubectl run intrus --rm -it -n taskboard --image=postgres:16-alpine --restart=Never -- \
  pg_isready -h db -p 5432 -t 5
kubectl run autorise --rm -it -n taskboard --image=postgres:16-alpine --restart=Never \
  --labels=app=taskboard,tier=web -- pg_isready -h db -p 5432 -t 5
```
Résultat obtenu : `intrus` (sans label) → `db:5432 - no response` ; `autorise` (label `tier=web`)
→ `db:5432 - accepting connections`.

## 8. Nettoyage

```bash
kubectl delete namespace taskboard
minikube image rm taskboard-web:1.0.0 taskboard-web:1.1.0
minikube stop
```
`kubectl delete namespace` supprime tous les objets, PVC compris. Si la version Compose a été
lancée : `docker compose down -v`. Pour tout effacer, `minikube delete` à la place de
`minikube stop`.
