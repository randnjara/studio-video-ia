// Les tests de ce dossier questionnent la vraie IA du PC (passerelle sur 8000). Hors de « npm test » : ils demandent la carte.
import fs from "node:fs";
const ICI = new URL(".", import.meta.url);
const jeton = process.env.GPU_LOCAL_TOKEN ?? /^GPU_LOCAL_TOKEN\s*=\s*"?([^"\r\n]+)/m.exec(fs.readFileSync(process.env.ENVF ?? "C:/Users/ADMIN/Projets/studio-video-ia/passerelle/passerelle.env", "utf8"))[1];
export const lire = (f) => JSON.parse(fs.readFileSync(new URL(f, ICI), "utf8"));
export async function demander(systeme, demande, image_url) {
  for (;;) {
    const r = await fetch("http://127.0.0.1:8000/texte", { method: "POST", headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" }, body: JSON.stringify({ systeme, demande, max_tokens: 8000, limite: 60000, delai: 300, attendre: true, image_url }) });
    if (r.ok) return (await r.json()).texte;
    if (r.status < 500) throw new Error(`HTTP ${r.status} ${await r.text()}`);
    await new Promise((k) => setTimeout(k, 3000));
  }
}
