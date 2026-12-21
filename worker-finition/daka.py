"""Coup de pied raté par LTX : celui qui reçoit lève aussi la jambe et les deux se donnent un coup de pied.

Essai du 21/12/2026 (même plan « teep », trois graines) : une vidéo sur trois juste, LTX ne suit pas mieux le texte
quand on le lui dit. Qwen qui regarde les images se trompait deux fois sur quatre. YOLO-pose (yolov8n-pose, 6,5 Mo,
volume studio-pose) mesure les genoux et les chevilles de chaque personne : juste sur les quatre vidéos d'essai.

Une jambe est levée quand les deux chevilles sont à plus de 20 % de la taille du corps l'une de l'autre, ou les deux
genoux à plus de 13 %. Celui qui ne doit pas frapper a la jambe levée sur au moins JAMBE_MIN images (2 ; 15 par seconde,
de 0,3 à 3,5 s) : la vidéo est à refaire. Sans le modèle, rien n'est mesuré et la vidéo passe comme avant.
Mesures du 21/12 (celui qui reçoit) : vidéo juste 0 ; ratées 7, 3 et 2.
"""
import os
import sys

POSE = os.environ.get("DOSSIER_POSE", "/pose")
JAMBE_MIN = int(os.environ.get("DAKA_JAMBE_MIN", "2"))
_MODELE = [None]


def disponible():
    return os.path.isfile(os.path.join(POSE, "yolov8n-pose.pt"))


def _modele():
    if _MODELE[0] is None:
        sys.path.insert(0, os.path.join(POSE, "lib"))
        os.environ.setdefault("YOLO_OFFLINE", "1")
        os.environ.setdefault("YOLO_CONFIG_DIR", "/tmp/yolo")
        from ultralytics import YOLO
        _MODELE[0] = YOLO(os.path.join(POSE, "yolov8n-pose.pt"))
    return _MODELE[0]


def jambe_levee(k, h):
    """k : 17 points (x, y, confiance) de COCO ; h : hauteur du cadre de la personne."""
    vu = lambda j: k[j][2] > 0.5
    if vu(15) and vu(16) and abs(k[15][1] - k[16][1]) > 0.2 * h:
        return True
    return vu(13) and vu(14) and abs(k[13][1] - k[14][1]) > 0.13 * h


def mesurer(chemin, debut=0.3, fin=3.5, par_seconde=15):
    """Nombre d'images où la personne de gauche, puis celle de droite, a une jambe levée ; et le nombre d'images lues."""
    import cv2
    m = _modele()
    v = cv2.VideoCapture(chemin)
    fps = v.get(cv2.CAP_PROP_FPS) or 30
    gauche = droite = lues = 0
    i, prochaine = 0, debut
    while True:
        ok, img = v.read()
        if not ok:
            break
        t = i / fps
        i += 1
        if t > fin:
            break
        if t < prochaine:
            continue
        prochaine = t + 1 / par_seconde
        r = m(img, verbose=False, device="cpu", conf=0.35)[0]
        if r.keypoints is None or len(r.boxes) < 2:
            continue
        gens = sorted(((b[0] + b[2]) / 2, jambe_levee(k, b[3] - b[1]))
                      for b, k in zip(r.boxes.xyxy.tolist(), r.keypoints.data.tolist()))
        lues += 1
        gauche += gens[0][1]
        droite += gens[-1][1]
    v.release()
    return {"gauche": gauche, "droite": droite, "images": lues}


def rate(mesure, tireur):
    """tireur : « left » ou « right », celui qui donne le coup de pied d'après le texte."""
    autre = "droite" if tireur == "left" else "gauche"
    return mesure[autre] >= JAMBE_MIN
