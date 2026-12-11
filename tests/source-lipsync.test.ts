// « Visage fidèle puis lip-sync » : quel clip VACE le lip-sync double
import assert from "node:assert/strict";
import { clipADoubler } from "../src/lib/source-lipsync.ts";

const e = (id: string, moteur: string, status: string, video_path: string | null, created_at: string) => ({ id, moteur, status, video_path, created_at });

assert.equal(clipADoubler([], null), null, "sans clip VACE : la photo du plan");
assert.equal(clipADoubler([e("a", "lipsync", "terminee", "x/a.mp4", "2026-12-03T01")], null), null, "un lip-sync n'est pas une source");
assert.equal(clipADoubler([e("a", "fidele-480", "en_cours", null, "2026-12-03T01")], null), "attendre", "clip VACE en calcul : on attend");
const deux = [e("a", "fidele-480", "terminee", "x/a.mp4", "2026-12-03T01"), e("b", "fidele-480", "terminee", "x/b.mp4", "2026-12-03T02")];
assert.deepEqual(clipADoubler(deux, null), { chemin: "x/b.mp4" }, "le plus récent réussi");
assert.deepEqual(clipADoubler(deux, "a"), { chemin: "x/a.mp4" }, "celui validé d'abord");
assert.deepEqual(clipADoubler([...deux, e("c", "fidele-480", "echouee", null, "2026-12-03T03")], null), { chemin: "x/b.mp4" }, "un échec est ignoré");
console.log("lip-sync sur clip Visage fidèle · OK");

// Départ du lip-sync : dernière image du lip-sync du plan précédent
{
  const { departDuLipsync } = await import("../src/lib/source-lipsync.ts");
  const e = (id: string, moteur: string, status: string, created_at: string, last_frame_path: string | null = `${id}.jpg`) => ({ id, moteur, status, video_path: `${id}.mp4`, created_at, last_frame_path });
  assert.deepEqual(departDuLipsync([e("v", "fidele-480", "terminee", "1")], null), null);
  assert.deepEqual(departDuLipsync([e("a", "lipsync", "terminee", "1"), e("b", "lipsync", "terminee", "2")], null), { chemin: "b.jpg" });
  assert.deepEqual(departDuLipsync([e("a", "lipsync", "terminee", "1"), e("b", "lipsync", "terminee", "2")], "a"), { chemin: "a.jpg" });
  assert.equal(departDuLipsync([e("a", "lipsync", "terminee", "1"), e("c", "lipsync", "en_cours", "3", null)], null), "attendre");
  console.log("départ du lip-sync sur le plan précédent · OK");
}

// « Création rapide » avec paroles : la bouche est posée sur le clip d'action, quel que soit son moteur
{
  const { clipAParler } = await import("../src/lib/source-lipsync.ts");
  assert.equal(clipAParler([], null), null, "pas de clip d'action : rien sur quoi parler");
  assert.equal(clipAParler([e("a", "eco-720", "en_cours", null, "1")], null), "attendre", "clip d'action en calcul");
  assert.deepEqual(clipAParler([e("a", "eco-720", "terminee", "a.mp4", "1"), e("l", "lipsync", "en_cours", null, "2")], null), { chemin: "a.mp4" }, "le lip-sync lui-même n'est pas attendu");
  assert.deepEqual(clipAParler([e("a", "eco-480", "terminee", "a.mp4", "1"), e("b", "fidele-480", "terminee", "b.mp4", "2")], "a"), { chemin: "a.mp4" });
  assert.equal(clipAParler([e("a", "eco-720", "echouee", null, "1")], null), null, "clip d'action raté");
  console.log("paroles de la création rapide · OK");
}
