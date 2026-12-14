"""T5 : suivre les réponses de TaskBoard pendant le remplacement d'un Pod."""
import argparse
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url", help="URL donnée par minikube service web --url")
parser.add_argument("--nombre", type=int, default=60)
args = parser.parse_args()
if args.nombre < 1 or not args.url.startswith(("http://", "https://")):
    parser.error("Indiquer une URL HTTP et un nombre positif.")

api = args.url.rstrip("/") + "/api/tasks"
succes = 0
for numero in range(1, args.nombre + 1):
    try:
        with urlopen(api, timeout=3) as reponse:
            reponse.read()
            resultat = f"HTTP {reponse.status}"
            if reponse.status == 200:
                succes += 1
    except HTTPError as erreur:
        resultat = f"HTTP {erreur.code}"
    except (URLError, OSError) as erreur:
        resultat = str(erreur)
    print(f"{numero}/{args.nombre} - {resultat}", flush=True)
    if numero < args.nombre:
        time.sleep(0.3)

print(f"{succes}/{args.nombre} réponses HTTP 200")
raise SystemExit(0 if succes == args.nombre else 1)
