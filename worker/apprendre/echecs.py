"""Apprend à reconnaître les pièces d'échecs dessinées (worker/echecs.npz). Rien de réel n'est appris : les cases sont fabriquées, avec
les symboles d'échecs des polices installées sur ce PC et des pièces tracées au hasard.
    python echecs.py <dossier des polices> <sortie.npz> [police à ne pas apprendre] [secondes]"""
import os
import sys
import time

import cv2
import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont
from torch import nn

N, G = 48, 160  # case lue, case dessinée
rng = np.random.default_rng(int(os.environ.get("GRAINE", 1)))
u = lambda a, b: float(rng.uniform(a, b))
NOMS = ".KQRBNPkqrbnp?"


def police(chemin):
    """12 symboles : l'encre (0 à 1) dans un carré G. Les six premiers sont les blancs, au trait."""
    p, out = ImageFont.truetype(chemin, 400), []
    for c in range(0x2654, 0x2660):
        im = Image.new("L", (700, 700))
        ImageDraw.Draw(im).text((130, 100), chr(c), font=p, fill=255)
        out.append(np.array(im)[slice(*_bornes(im)[1::2]), slice(*_bornes(im)[0::2])])
    return out


def _bornes(im):
    x0, y0, x1, y1 = im.getbbox()
    return x0, y0, x1, y1


def plein(encre):
    """La silhouette : l'encre et tout ce qu'elle entoure."""
    m = (encre > 100).astype(np.uint8)
    m = cv2.copyMakeBorder(m, 9, 9, 9, 9, cv2.BORDER_CONSTANT)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    c, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out = np.zeros_like(m)
    cv2.drawContours(out, c, -1, 255, -1)
    return out[9:-9, 9:-9]


def dans_la_case(im, haut, large, x, y):
    """Le dessin mis à l'échelle, posé dans une case G x G."""
    h, l = im.shape
    k = min(haut * G / h, large * G / l)
    M = np.float64([[k, 0, G * (0.5 + x) - k * l / 2], [0, k, G * (0.5 + y) - k * h / 2]])
    return cv2.warpAffine(im, M, (G, G), flags=cv2.INTER_AREA)


def tracee(type_):
    """Une pièce tracée au hasard (silhouette, traits intérieurs) : d'autres proportions que celles des polices."""
    S = 4 * G
    m, t = np.zeros((S, S), np.uint8), np.zeros((S, S), np.uint8)
    P = lambda *pts: np.int32([[S * (0.5 + x), S * y] for x, y in pts])
    poly = lambda *pts: cv2.fillPoly(m, [P(*pts)], 255)
    rond = lambda x, y, r, ry=None: cv2.ellipse(m, (int(S * (0.5 + x)), int(S * y)), (int(S * r), int(S * (ry or r))), 0, 0, 360, 255, -1)
    trait = lambda a, b, e=0.012: cv2.line(t, tuple(P(a)[0]), tuple(P(b)[0]), 255, max(1, int(S * e)))
    b, e = u(0.22, 0.34), u(0.05, 0.1)  # demi-largeur et hauteur du pied
    poly((-b, 0.95), (b, 0.95), (b, 0.95 - e), (-b, 0.95 - e))
    pied = 0.95 - e
    trait((-b * 0.9, pied), (b * 0.9, pied))
    if rng.random() < 0.5:
        b *= u(0.7, 0.9)
        poly((-b, pied), (b, pied), (b, pied - 0.05), (-b, pied - 0.05))
        pied -= 0.05
        trait((-b, pied), (b, pied))
    if type_ == "P":
        r, y, c = u(0.1, 0.16), u(0.3, 0.42), u(0.04, 0.09)
        poly((-b * 0.9, pied + 0.02), (b * 0.9, pied + 0.02), (c, y), (-c, y))
        rond(0, y, r)
        if rng.random() < 0.6:
            rond(0, y + r * 1.05, r * u(0.8, 1.2), 0.03)
    elif type_ == "R":
        c, y, w = u(0.13, 0.2), u(0.22, 0.34), u(0.2, 0.28)
        poly((-c * u(1, 1.3), pied + 0.02), (c * u(1, 1.3), pied + 0.02), (c, y), (-c, y))
        poly((-w, y + 0.03), (w, y + 0.03), (w, y - 0.07), (-w, y - 0.07))
        d, g = u(0.06, 0.1), int(rng.integers(3, 5))
        for i in range(g):
            x = -w + (2 * w) * i / (g - 0.5) if g > 3 else -w + w * 0.8 * i
            poly((x, y - 0.05), (min(w, x + w * 0.42), y - 0.05), (min(w, x + w * 0.42), y - 0.07 - d), (x, y - 0.07 - d))
        trait((-w, y), (w, y))
        trait((-c, pied - 0.03), (c, pied - 0.03))
    elif type_ == "B":
        r, ry, y = u(0.12, 0.18), u(0.17, 0.24), u(0.38, 0.45)
        poly((-b * 0.8, pied + 0.02), (b * 0.8, pied + 0.02), (r * 0.6, y + ry * 0.6), (-r * 0.6, y + ry * 0.6))
        rond(0, y, r, ry)
        poly((-r * 0.75, y - ry * 0.5), (r * 0.75, y - ry * 0.5), (0, y - ry * u(1.2, 1.4)))
        rond(0, y - ry * 1.25, u(0.03, 0.05))
        rond(0, y + ry * 0.85, r * u(0.9, 1.2), 0.03)
        if rng.random() < 0.6:
            trait((0, y - 0.08), (0, y + 0.08), 0.02), trait((-0.06, y - 0.02), (0.06, y - 0.02), 0.02)
        else:
            trait((0.02, y - 0.02), (r * 0.8, y - ry * 0.6), 0.025)
    elif type_ == "Q":
        n, w, y, h = int(rng.choice([5, 5, 5, 7, 4])), u(0.3, 0.4), u(0.2, 0.3), u(0.55, 0.66)
        c, creux, boule = u(0.2, 0.28), u(0.1, 0.2), u(0.025, 0.05)
        pts = []
        for i in range(n):
            a = 2 * i / (n - 1) - 1
            yy = y - 0.05 * (1 - a * a) * u(0.5, 1.5)
            pts.append((a * w, yy))
            rond(a * w, yy, boule)
            if i < n - 1:
                pts.append(((a + 1 / (n - 1)) * w * 0.85, yy + creux + 0.1))
        poly((-c, h), *pts, (c, h))
        poly((-c, h - 0.02), (c, h - 0.02), (b * 0.85, pied + 0.02), (-b * 0.85, pied + 0.02))
        trait((-c, h), (c, h)), trait((-c, h + 0.08), (c, h + 0.08))
    elif type_ == "K":
        y, w, h = u(0.36, 0.44), u(0.28, 0.38), u(0.62, 0.7)
        z, e2 = u(0.05, 0.08), u(0.018, 0.03)
        poly((-e2, y), (e2, y), (e2, 0.06), (-e2, 0.06))
        poly((-z, 0.12 - e2), (z, 0.12 - e2), (z, 0.12 + e2), (-z, 0.12 + e2))
        if rng.random() < 0.6:  # deux lobes
            rond(-w * 0.52, y + 0.1, w * 0.5, u(0.1, 0.15)), rond(w * 0.52, y + 0.1, w * 0.5, u(0.1, 0.15))
            rond(0, y + 0.02, u(0.05, 0.09), 0.12)
            poly((-w * 0.8, y + 0.15), (w * 0.8, y + 0.15), (b * 0.85, pied + 0.02), (-b * 0.85, pied + 0.02))
            trait((0, y + 0.1), (0, h))
        else:  # couronne évasée
            c = u(0.1, 0.16)
            poly((-w * 0.75, y), (w * 0.75, y), (c, h), (-c, h))
            rond(0, y, w * 0.75, 0.06)
            poly((-c, h - 0.03), (c, h - 0.03), (b * 0.85, pied + 0.02), (-b * 0.85, pied + 0.02))
        trait((-b * 0.8, h + 0.06), (b * 0.8, h + 0.06))
    else:
        j = lambda x, y: (x + u(-0.025, 0.025), y + u(-0.025, 0.025))
        poly((-b * 0.7, pied + 0.02), j(-0.12, 0.7), j(0.0, 0.55), j(-0.12, 0.53), j(-0.24, 0.6), j(-0.32, 0.55), j(-0.31, 0.47), j(-0.2, 0.3), j(-0.14, 0.2), j(-0.12, 0.1), j(-0.05, 0.17),
             j(0.0, 0.09), j(0.04, 0.17), j(0.2, 0.28), j(0.29, 0.5), j(0.3, 0.72), (b, pied + 0.02))
        rond(-0.13 + u(-0.02, 0.02), 0.31, 0.0001)
        cv2.circle(t, tuple(P((-0.13, 0.32))[0]), int(S * 0.014), 255, -1)
        if rng.random() < 0.5:
            trait((0.12, 0.3), (0.22, 0.6)), trait((0.22, 0.6), (0.22, 0.8))
    if rng.random() < 0.6 and type_ != "N":
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN if rng.random() < 0.3 and type_ in "RP" else cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    x0, y0, l, h = cv2.boundingRect(m)
    return m[y0: y0 + h, x0: x0 + l], cv2.min(t, m)[y0: y0 + h, x0: x0 + l]


def couleur(clair):
    v = u(200, 255) if clair else u(0, 70)
    return np.float32([np.clip(v + u(-18, 18), 0, 255) for _ in range(3)])


def fond():
    """Les deux couleurs du plateau, claire et foncée."""
    t, s = u(0, 180), u(0, 200)
    c = [cv2.cvtColor(np.uint8([[[t, min(255, s * k), v]]]), cv2.COLOR_HSV2RGB)[0, 0].astype(np.float32) for k, v in ((u(0.2, 0.7), u(190, 250)), (1, u(75, 200)))]
    return c if np.linalg.norm(c[0] - c[1]) > 50 else fond()


def case(polices, decors):
    """Une case fabriquée et sa classe."""
    y = int(rng.choice(14, p=[0.16] + [0.065] * 12 + [0.06]))
    clair, fonce = fond()
    a, b = (clair, fonce) if rng.random() < 0.5 else (fonce, clair)
    im = np.repeat(np.repeat(a[None, None], G, 0), G, 1).copy()
    if rng.random() < 0.5:  # bois
        im += cv2.GaussianBlur(rng.normal(0, 60, (G, G)).astype(np.float32), (0, 0), sigmaX=u(8, 30), sigmaY=u(0.5, 3))[..., None] * u(0.2, 1.5)
    if rng.random() < 0.12:  # dernier coup montré
        im = im * 0.6 + np.float32([u(120, 230), u(180, 230), u(40, 120)]) * 0.4
    if y == 0 and rng.random() < 0.25:  # coup possible, coordonnée
        if rng.random() < 0.5:
            cv2.circle(im, (G // 2, G // 2), int(G * u(0.08, 0.2)), (a * u(0.6, 0.85)).tolist(), -1, cv2.LINE_AA)
        else:
            cv2.putText(im, str(rng.choice(list("abcdefgh12345678"))), (int(G * 0.05), int(G * u(0.2, 0.95))), 0, u(0.7, 1.4), b.tolist(), 2, cv2.LINE_AA)
    if 1 <= y <= 12:
        t, blanc = (y - 1) % 6, y <= 6
        if polices and rng.random() < 0.6:
            f = polices[rng.integers(len(polices))]
            k = t + (0 if blanc or rng.random() < 0.35 else 6)
            s, tr = plein(f[k]), f[k].copy()
            if k >= 6:  # symbole noir : les vides de l'encre sont ses traits clairs
                tr = cv2.subtract(s, tr)
                tr[tr < 90] = 0
        else:
            s, tr = tracee("KQRBNP"[t])
        haut = u(0.62, 0.95) * (0.86 if t == 5 else 1)
        o = (haut, u(0.75, 0.95), u(-0.06, 0.06), u(-0.05, 0.06))
        s, tr = (dans_la_case(v, *o).astype(np.float32) / 255 for v in (s, tr))
        corps = couleur(blanc)
        trait = couleur(not blanc) if rng.random() < 0.8 else corps * (0.7 if blanc else 1) + (0 if blanc else u(20, 70))
        bord = couleur(False) if blanc or rng.random() < 0.7 else couleur(True)
        r = int(rng.integers(0, 4)) * 2 + 1
        gros = cv2.dilate(s, np.ones((r, r)))
        if rng.random() < 0.3:  # ombre portée
            o = cv2.GaussianBlur(np.roll(gros, (int(u(0, 8)), int(u(-6, 8))), (0, 1)), (0, 0), u(2, 8))[..., None]
            im = im * (1 - o * u(0.2, 0.6))
        im = im * (1 - gros[..., None]) + bord * gros[..., None]
        if rng.random() < 0.35:  # volume
            corps = corps + (np.linspace(-1, 1, G)[None, :, None] * u(-45, 45) + np.linspace(-1, 1, G)[:, None, None] * u(-30, 30)).astype(np.float32)
        im = im * (1 - s[..., None]) + corps * s[..., None]
        im = im * (1 - tr[..., None]) + trait * tr[..., None]
    # Vue penchée, case mal calée, cases voisines au bord
    coins = np.float32([[0, 0], [G, 0], [G, G], [0, G]])
    d = coins + rng.uniform(-0.05, 0.05, (4, 2)).astype(np.float32) * G + np.float32([u(-0.04, 0.04), u(-0.04, 0.04)]) * G
    im = cv2.warpPerspective(im.astype(np.float32), cv2.getPerspectiveTransform(coins, d), (G, G), borderValue=b.tolist())
    if y == 13 or (rng.random() < 0.08 and len(decors)):  # quelque chose passe devant : on ne sait pas
        z = decors[rng.integers(len(decors))]
        q = int(min(z.shape[:2]) * u(0.05, 0.3))
        yy, xx = int(rng.integers(0, z.shape[0] - q)), int(rng.integers(0, z.shape[1] - q))
        z = cv2.resize(z[yy: yy + q, xx: xx + q], (G, G)).astype(np.float32)
        t = u(0, 6.28)
        gy, gx = np.mgrid[0:G, 0:G] / G - 0.5
        cache = 0.5 - (u(0.35, 1.2) if y == 13 else u(0.02, 0.1))
        m = cv2.GaussianBlur((gx * np.cos(t) + gy * np.sin(t) > cache - 0.0).astype(np.float32), (0, 0), 2)[..., None]
        im = im * (1 - m) + z * m
    # Petit écran flou, compression, lumière
    k = int(np.exp(u(np.log(13), np.log(90))))
    if k < G:
        im = cv2.resize(cv2.GaussianBlur(im, (0, 0), G / k * u(0.2, 0.55)), (k, k), interpolation=cv2.INTER_AREA)
    im = np.clip(im * u(0.65, 1.1) + u(-10, 25) + rng.normal(0, u(0, 5), im.shape), 0, 255).astype(np.uint8)
    if rng.random() < 0.5:
        im = cv2.imdecode(cv2.imencode(".jpg", im, [1, int(u(45, 95))])[1], 1)
    return cv2.resize(im, (N, N), interpolation=cv2.INTER_CUBIC if im.shape[0] < N else cv2.INTER_AREA), y


def reseau():
    b = lambda a, c, s: [nn.Conv2d(a, c, 3, s, 1, bias=False), nn.BatchNorm2d(c), nn.ReLU()]
    return nn.Sequential(*b(3, 24, 1), *b(24, 32, 2), *b(32, 48, 1), *b(48, 64, 2), *b(64, 96, 1), *b(96, 128, 2), *b(128, 128, 1), nn.AdaptiveAvgPool2d(3), nn.Flatten(), nn.Dropout(0.3), nn.Linear(128 * 9, 14))


def lot(args):
    global rng
    graine, n, polices, decors = args
    cv2.setNumThreads(1)
    rng = np.random.default_rng(graine)
    c = [case(polices, decors) for _ in range(n)]
    return np.stack([x for x, _ in c]), np.int64([y for _, y in c])


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor

    dossier, sortie = sys.argv[1:3]
    sauf = sys.argv[3] if len(sys.argv) > 3 else "-"
    duree = float(sys.argv[4]) if len(sys.argv) > 4 else 600
    toutes = {f: police(os.path.join(dossier, f)) for f in sorted(os.listdir(dossier)) if f.lower().endswith((".ttf", ".ttc", ".otf"))}
    polices = [v for f, v in toutes.items() if not f.startswith(sauf)]
    ailleurs = os.environ.get("DECORS")
    decors = [im[..., ::-1].copy() for f in (sorted(os.listdir(ailleurs)) if ailleurs else []) if (im := cv2.imread(os.path.join(ailleurs, f))) is not None]
    ou = "cuda" if torch.cuda.is_available() else "cpu"
    r = reseau().to(ou)
    opt = torch.optim.AdamW(r.parameters(), 2e-3, weight_decay=0.02)
    fils = int(os.environ.get("FILS", 4))
    X, Y, t0, tour = [], [], time.time(), 0
    with ProcessPoolExecutor(fils) as p:
        examen = [lot((9, 1500, [v], decors)) for f, v in toutes.items() if f.startswith(sauf)]
        prochains = [p.submit(lot, (100 + i, 600, polices, decors)) for i in range(fils * 2)]
        while time.time() - t0 < duree:
            for i, f in enumerate(prochains):
                if f.done() or not X:
                    x, y = f.result()
                    X.append(torch.from_numpy(x)), Y.append(torch.from_numpy(y))
                    prochains[i] = p.submit(lot, (1000 + len(X), 600, polices, decors))
            x, y = torch.cat(X[-160:]), torch.cat(Y[-160:])
            r.train()
            for g in opt.param_groups:
                g["lr"] = 2e-3 * min(1, (tour + 1) / 100) * (0.02 + 0.98 * 0.5 * (1 + np.cos(np.pi * min(1, (time.time() - t0) / duree))))
            for _ in range(20):
                k = torch.randint(len(x), (256,))
                perte = nn.functional.cross_entropy(r(x[k].to(ou).permute(0, 3, 1, 2).float() / 127.5 - 1), y[k].to(ou), label_smoothing=0.03)
                opt.zero_grad()
                perte.backward()
                opt.step()
                tour += 1
            if tour % 400 == 0:
                print(int(time.time() - t0), "s", tour, sum(map(len, X)), "cases", round(float(perte), 3), flush=True)
    r.eval()
    for x, y in examen:
        with torch.no_grad():
            o = r(torch.from_numpy(x).to(ou).permute(0, 3, 1, 2).float() / 127.5 - 1).softmax(1).cpu().numpy()
        v, k = o.max(1), o.argmax(1)
        print("police jamais vue :", round((k == y).mean(), 3), "| sûres :", round((v > 0.85).mean(), 3), "dont justes :", round((k == y)[v > 0.85].mean(), 4))
    np.savez_compressed(sortie, **{n: v.cpu().numpy().astype(np.float16 if v.is_floating_point() else np.int32) for n, v in r.state_dict().items()})
    print(os.path.getsize(sortie) // 1024, "Ko")
