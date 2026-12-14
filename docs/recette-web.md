# Recette web sur Windows — 14 décembre 2026

Essais sur Minikube avec Docker Desktop, profil taskboard-valentin, namespace taskboard.
La version testée correspond à main au commit 1626fa1, avant les changements de la branche mathis/image-docker.

## T2 — Accès depuis le poste

Dans Git Bash, garder le tunnel ouvert pendant les tests.

```bash
minikube -p taskboard-valentin service web -n taskboard --url
```

Ouvrir l’URL affichée dans le navigateur. Le port local change à chaque lancement.
Edge a affiché les trois tâches, la version 1.0.0 et le Pod web-6d56c854b-nf9mw.
Le Service web associe le NodePort 30080 au port 80 du Service puis au port 3000 des Pods prêts.

## T5 — Remplacement d’un Pod

Sur un cluster de démonstration, vérifier que les deux Pods web sont prêts.
Dans un deuxième terminal, suivre les réponses de l’API. Ce script facultatif utilise
Python 3.8 ou plus récent, sans paquet supplémentaire. Remplacer le port par celui du tunnel.

```bash
python scripts/suivi_web.py http://127.0.0.1:2371 --nombre 60
```

Dans un troisième terminal Git Bash, remplacer NOM_WEB par le nom d’un seul Pod web.

```bash
k() { kubectl --context taskboard-valentin -n taskboard "$@"; }
k get pods -l tier=web
k delete pod NOM_WEB --wait=false
k get pods -w
```

Arrêter le suivi avec Ctrl+C quand les deux copies sont prêtes.
Le script renvoie 1 si une requête échoue ou donne un statut différent de 200.

Lors de la mesure initiale avec curl, les 25 requêtes après suppression de cd7gk ont reçu
HTTP 200. Le Pod nf9mw est resté prêt. Son nouveau voisin rbcq9 était à 0/1 à 7 secondes
et à 1/1 à 12 secondes. Aucune interruption n’a été observée sur cet échantillon.

## T6 — Disponibilité pendant une panne de PostgreSQL

Sur le cluster de démo uniquement, dans le terminal où la fonction k est définie,
relever les redémarrages puis arrêter la base. Cette étape interrompt le traitement des tâches.

```bash
k get pods
k scale statefulset db --replicas=0
k wait --for=condition=Ready=false pod -l tier=web --timeout=45s
k get pods
```

Rétablir immédiatement la base, même si le délai est dépassé.

```bash
k scale statefulset db --replicas=1
k wait --for=condition=Ready pod -l tier=web --timeout=100s
k get pods
```

Les deux mêmes Pods web sont passés de 1/1 à 0/1 puis à 1/1 avec zéro redémarrage.
La sonde /readyz dépend de PostgreSQL. La sonde /healthz vérifie uniquement le serveur.
Après reprise, /api/tasks a renvoyé les trois tâches initiales.

## Mesures et Ingress

Après activation de metrics-server, attendre le premier relevé puis lancer k top pods.

| Pod | CPU | Mémoire |
| --- | ---: | ---: |
| web-6d56c854b-cd7gk | 1m | 16 Mi |
| web-6d56c854b-nf9mw | 1m | 17 Mi |
| db-0 | 6m | 37 Mi |

Ces mesures ponctuelles précèdent T5 et ne représentent pas une charge maximale.
Pour tester la règle Ingress sans modifier le fichier hosts, lancer la redirection
temporaire dans un terminal et la requête dans un autre.

```bash
kubectl --context taskboard-valentin -n ingress-nginx port-forward svc/ingress-nginx-controller 18081:80
```

```bash
curl --noproxy '*' --resolve taskboard.local:18081:127.0.0.1 -i http://taskboard.local:18081/api/tasks
```

Le contrôleur NGINX a renvoyé HTTP 200 et les trois tâches. Ce test vérifie le routage
par nom sans valider la résolution permanente de taskboard.local sous Windows.
