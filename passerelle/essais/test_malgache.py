"""Couche malgache, sans IA ni réseau. Lancement : python passerelle/essais/test_malgache.py"""
import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import malgache as m
b = m.Base(tempfile.mkdtemp())
n = 0
def ok(c, d=""):
    global n
    n += 1
    assert c, d
for t in ("Mitsiky izy sady miteny amin'ny camera.", "Raiso ilay manga 003 dia asehoy ny camera", "raiso ilay baoty mena de asehoy", "Mitsiky izy", "Ataovy mihetsika ny tanany refa miteny izy", "tiko oe mitsiky foana izy", "Mandeha miadana ilay lehilahy, puis il sourit à la caméra"):
    ok(m.est_malgache(t), t)
for t in ("The woman talks to the camera, clear natural lip movements.", "Elle prend la boîte rouge et la montre à la caméra.", "epic cinematic action score, driving percussion and taiko drums", "She picks up one box marked 003 with her left hand.", "Une femme souriante, de la main gauche, prend le produit sur la table.", "La dame a un sac et une moto.", "", "003", "El hombre toma la caja y la muestra a la camara.", "blurry, distorted hands, extra fingers"):
    ok(not m.est_malgache(t), t)
    ok(not m.a_traduire(b, "local-video", {"prompt": t}))
p = 'A man shouts: "Andao isika handeha any an-tsena!" and walks away.'
ok(m.partie_malgache(p) is None, "réplique à dire")
p = "Mitsiky izy. Raiso ilay mena. The person talks naturally. Same face throughout."
d, f = m.partie_malgache(p)
ok(p[d:f] == "Mitsiky izy. Raiso ilay mena.", p[d:f])
ok("".join(m.phrases(p)) == p)
ok(m.a_traduire(b, "local-voix", {"texte": "Salama tompoko, tongasoa eto aminay"}) == {})
ok("prompt" in m.a_traduire(b, "moteur-futur", {"prompt": "Mitsiky izy sady mandihy."}))
s = {x[0]: x[1] for x in m.reconnus("nitsiky izy, noraisiny ny boaty manga maivana, tanany ankavia, fotsi be, totondry")}
ok(s["nitsiky"] == "smile" and s["manga maivana"] == "light blue" and s["tanany"] == "hand" and s["ankavia"] == "left", s)
ok(m.manquants("Raiso ilay manga amin'ny ankavia", "She takes the red box with the left hand") == ["manga = blue (the fruit: mango)"])
ok(m.manquants("Raiso ny boaty roa mena", "She picks up both red boxes") == [])
ok(m.manquants("Miandry 2 segondra", "She waits for two seconds") == [] and m.manquants("Miandry 2,5 segondra", "waits 2.5 seconds") == [])
ok(m.manquants("Miandry 12 segondra", "waits a bit") == ["12"])
c = {"systeme": "S", "demande": "Une femme sourit."}
ok(m.enrichir(b, c) is c)
b.corriger("mitopy", "jette un coup d'œil")
e = m.enrichir(b, {"systeme": "S", "demande": "Mitopy eny amin'ny boaty mena izy dia mitsiky"})
ok("jette un coup" in e["systeme"] and e["systeme"].endswith("\n\nS") and e["limite"] > 8000, e)
ok(b.importer("a.csv", "malgache;sens\nmikoriana;coule\nmifoha;se réveille\n") == (2, 0))
ok(b.importer("a.json", '{"mifofofofo":"souffle"}') == (1, 0) and b.importer("n.txt", "Ny famadihana dia fomba malagasy.\n\nNy lambahoany dia lamba.") == (0, 2))
ok(b.notes_pour("Mitafy lambahoany izy"))
vus = []
def faux(c):
    vus.append(c)
    return '{"en":"She takes the red box.","fr":"x","doutes":[]}' if len(vus) == 1 else '{"en":"She takes the blue box.","fr":"x","doutes":[]}'
r = m.comprendre(b, "Raiso ilay boaty manga", "local-video", faux)
ok(r["en"].endswith("blue box.") and not r["manque"] and len(vus) == 2)
ok(m.comprendre(b, "Raiso", "local-video", lambda c: "désolé") is None)
print(n, "vérifications réussies")
