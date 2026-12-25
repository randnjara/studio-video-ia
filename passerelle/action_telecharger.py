"""Dans le conteneur : télécharge les modèles d'action un par un, repris là où ils se sont arrêtés.
Arguments : dossier|adresse|taille|sha256 … Un fichier ne prend son vrai nom que si son empreinte est la bonne."""

import hashlib
import os
import sys
import time

import requests


def prendre(dossier, url, taille, sha, racine="/hf/comfyui", pause=5):
    nom = url.rsplit("/", 1)[1]
    fichier = os.path.join(racine, dossier, nom)
    partiel = fichier + ".partiel"
    os.makedirs(os.path.dirname(fichier), exist_ok=True)
    if os.path.isfile(fichier):
        return f"DEJA {nom}"
    for _ in range(12):
        la = os.path.getsize(partiel) if os.path.exists(partiel) else 0
        if la >= taille:
            break
        try:
            with requests.get(url, stream=True, timeout=60, headers={"Range": f"bytes={la}-"} if la else {}) as r:
                r.raise_for_status()
                # 200 au lieu de 206 : le site renvoie tout, on repart du début
                with open(partiel, "ab" if r.status_code == 206 else "wb") as f:
                    for bout in r.iter_content(4 << 20):
                        f.write(bout)
        except (requests.RequestException, OSError) as e:
            print(f"Reprise de {nom} : {type(e).__name__}", flush=True)
            time.sleep(pause)
    if not os.path.exists(partiel) or os.path.getsize(partiel) < taille:
        return f"ECHEC {nom} (incomplet, à reprendre)"
    h = hashlib.sha256()
    with open(partiel, "rb") as f:
        while bout := f.read(8 << 20):
            h.update(bout)
    if h.hexdigest() != sha:
        os.remove(partiel)
        return f"ECHEC {nom} (empreinte fausse, effacé)"
    os.replace(partiel, fichier)
    return f"OK {nom}"


if __name__ == "__main__":
    bilan = []
    for ligne in sys.argv[1:]:
        dossier, url, taille, sha = ligne.split("|")
        bilan.append(prendre(dossier, url, int(taille), sha))
        print(bilan[-1], flush=True)
    sys.exit(any(b.startswith("ECHEC") for b in bilan))
