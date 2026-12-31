import hashlib
import os
import subprocess
import tempfile

import cv2

import musique as M

ff = lambda *a: subprocess.run([M._ffmpeg(), "-v", "error", "-y", *a], check=True, capture_output=True).stdout
image = lambda f: hashlib.md5(ff("-i", f, "-map", "0:v", "-c", "copy", "-f", "h264", "-")).hexdigest()


def tranche(f, a, b):
    ff("-ss", str(a), "-t", str(b - a), "-i", f, "-vn", f + ".wav")
    return M.niveau(f + ".wav")


with tempfile.TemporaryDirectory() as d:
    p = lambda n: os.path.join(d, n)
    # Voix (parle de 0 à 3 s, puis se tait) et musique plus courte que la vidéo
    ff("-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", p("muet.mp4"))
    ff("-i", p("muet.mp4"), "-f", "lavfi", "-i", "sine=300:d=3,volume=4dB", "-c:v", "copy", "-c:a", "aac", p("voix.mp4"))
    ff("-f", "lavfi", "-i", "sine=900:d=2.5", p("m.mp3"))
    ff("-f", "lavfi", "-i", "anullsrc=d=2", p("rien.mp3"))
    seuls = []
    for volume in ("doux", "normal", "fort"):
        M.poser(p("muet.mp4"), p("m.mp3"), p("a.mp4"), False, volume)
        v = cv2.VideoCapture(p("a.mp4"))
        assert v.get(cv2.CAP_PROP_FRAME_COUNT) == 180 and image(p("a.mp4")) == image(p("muet.mp4"))
        seuls.append(tranche(p("a.mp4"), 0.5, 3.9))
        assert abs(seuls[-1] - M.NIVEAUX[volume][0]) < 2.5, seuls
    assert seuls[0] < seuls[1] < seuls[2]
    M.poser(p("voix.mp4"), p("m.mp3"), p("b.mp4"), True, "normal")
    assert image(p("b.mp4")) == image(p("voix.mp4"))
    # La voix garde son niveau ; la musique continue quand elle se tait, bien plus bas
    assert abs(tranche(p("b.mp4"), 0.5, 2.5) - tranche(p("voix.mp4"), 0.5, 2.5)) < 0.7
    apres = tranche(p("b.mp4"), 3.6, 4.4)
    assert apres is not None and -36 < apres < -22, apres
    # Vidéo importée sans voix : son propre son revient, avec ou sans musique ; muette, elle reste comme elle est
    propre = tranche(p("voix.mp4"), 0.5, 2.5)
    for m in (None, p("m.mp3")):
        M.poser(p("muet.mp4"), m, p("d.mp4"), False, "normal", p("voix.mp4"))
        assert abs(tranche(p("d.mp4"), 0.5, 2.5) - propre) < 0.7 and image(p("d.mp4")) == image(p("muet.mp4"))
        assert (tranche(p("d.mp4"), 3.6, 4.4) is None) == (m is None)
    M.poser(p("muet.mp4"), None, p("e.mp4"), False, "normal", p("muet.mp4"))
    assert image(p("e.mp4")) == image(p("muet.mp4"))
    M.poser(p("muet.mp4"), p("m.mp3"), p("e.mp4"), False, "normal", p("muet.mp4"))
    assert abs(tranche(p("e.mp4"), 0.5, 3.9) - M.NIVEAUX["normal"][0]) < 2.5
    for mauvais in ("rien.mp3", "absent.mp3"):
        try:
            M.poser(p("muet.mp4"), p(mauvais), p("c.mp4"), False)
            raise SystemExit("aurait dû refuser")
        except ValueError:
            pass
print("musique de fond : ok")
