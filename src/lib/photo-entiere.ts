"use client";

// La vidéo sort dans un format standard (9:16, 16:9, 1:1). Une photo d'un autre rapport y était coupée. Ici elle reste entière :
// ce qui manque sur les bords est rempli par la photo elle-même, en miroir et très floue, pour que le décor semble continuer.
const RAPPORTS: Record<string, number> = { "9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1 };
const PERTE_INVISIBLE = 0.02;
const COTE_MAX = 1920;

const toile = (l: number, h: number) => {
  const c = document.createElement("canvas");
  [c.width, c.height] = [Math.max(1, Math.round(l)), Math.max(1, Math.round(h))];
  const d = c.getContext("2d")!;
  d.imageSmoothingQuality = "high";
  return [c, d] as const;
};

export async function photoEntiere(fichier: File, format: string): Promise<File> {
  const voulu = RAPPORTS[format];
  const image = voulu ? await createImageBitmap(fichier).catch(() => null) : null;
  if (!image) return fichier;
  const rapport = image.width / image.height;
  if (Math.min(rapport / voulu, voulu / rapport) > 1 - PERTE_INVISIBLE) return fichier;

  const [L0, H0] = rapport > voulu ? [image.width, image.width / voulu] : [image.height * voulu, image.height];
  const echelle = Math.min(1, COTE_MAX / Math.max(L0, H0));
  const [L, H, l, h] = [L0, H0, image.width, image.height].map((v) => Math.round(v * echelle));
  const [x, y] = [Math.round((L - l) / 2), Math.round((H - h) / 2)];

  // Flou par réduction puis agrandissement en deux fois : marche dans tous les navigateurs
  const petit = 28 / Math.max(L, H);
  const [mini, dm] = toile(L * petit, H * petit);
  dm.scale(mini.width / L, mini.height / H);
  for (let i = -3; i <= 3; i++) {
    dm.save();
    if (l < L) dm.translate(x + i * l, 0);
    else dm.translate(0, y + i * h);
    if (i % 2) {
      dm.translate(l < L ? l : 0, l < L ? 0 : h);
      dm.scale(l < L ? -1 : 1, l < L ? 1 : -1);
    }
    dm.drawImage(image, 0, 0, l, h);
    dm.restore();
  }
  const [moyen, dy] = toile(L / 6, H / 6);
  dy.drawImage(mini, 0, 0, moyen.width, moyen.height);
  const [finale, d] = toile(L, H);
  d.drawImage(moyen, 0, 0, L, H);
  d.drawImage(image, x, y, l, h);
  const contenu = await new Promise<Blob | null>((ok) => finale.toBlob(ok, "image/jpeg", 0.95));
  return contenu ? new File([contenu], fichier.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : fichier;
}
