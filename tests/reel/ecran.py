"""Banc de composition : six vrais clips de Wan à écran uni, déjà calculés (aucun calcul vidéo), reposés par worker/ecran.py.
Lancé par ecran.sh, dans l'image du worker. Attendus relevés à l'œil sur les images le 02/01/2027."""
import json
import sys

import cv2
import numpy as np

sys.path[:0] = ["/w", "/app"]
import ecran

# clip : (le doigt touche l'écran au plus tôt, la page bouge au plus tard, part de l'écran parcourue au moins)
ATTENDU = {"A-11": (1.0, 2.6, 1.0), "A-22": (1.0, 2.6, 1.0), "C-11": (1.0, 2.6, 0.5), "C-22": (0.7, 3.0, 0.3), "D-11": (1.0, 3.0, 1.0), "D-22": (1.2, 3.0, 0.8)}


def images(f):
    v, r = cv2.VideoCapture(f), []
    while True:
        b, i = v.read()
        if not b:
            return r
        r.append(i)


coins = [[x / 1000, y / 1000] for x, y in json.load(open("coins.json"))["corners"]]
rates = 0
for nom in sys.argv[1:]:
    debut_min, debut_max, loin = ATTENDU[nom]
    sortie, fautes = f"/tmp/{nom}.mp4", []
    r = ecran.montrer(f"g-{nom}.mp4", sortie, coins, jeu="capture.mp4", remplir="auto", caler=True, cle=(0, 200, 80))
    g = [x for x in r.get("gestes", []) if x["genre"] == "glisse" and x["effet"] == "défile"]
    avant, apres = images(f"g-{nom}.mp4"), images(sortie)
    if not g or not debut_min <= g[0]["debut"] <= debut_max:
        fautes.append(f"premier geste {g[0]['debut'] if g else 'absent'}")
    if sum(x["loin"] for x in g) < loin:
        fautes.append(f"page trop peu déplacée {sum(x['loin'] for x in g):.2f}")
    if any(x["genre"] == "tape" for x in r.get("gestes", [])):
        fautes.append("un glissement lu comme une tape")
    if len(avant) != len(apres):
        fautes.append(f"{len(avant)} images deviennent {len(apres)}")
    # Il ne reste rien de la couleur de calcul, ni sur l'écran ni au bord des doigts
    vert = max(float((((f[..., 1].astype(int) - f[..., 2]) > 70) & ((f[..., 1].astype(int) - f[..., 0]) > 70)).mean()) for f in apres[::4])
    if vert > 0.0015:
        fautes.append(f"vert restant {vert:.4f}")
    print(nom, "ok" if not fautes else "RATÉ : " + ", ".join(fautes), f"(vert {vert:.5f})", flush=True)
    rates += bool(fautes)
sys.exit(1 if rates else 0)
