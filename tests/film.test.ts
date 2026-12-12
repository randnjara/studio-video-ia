// Film fini : la bonne vidéo de chaque plan, dans l'ordre. Lancer : npm run test:lipsync
import { videosDuFilm } from "../src/lib/film-choix.ts";

const vrai = (x: boolean, quoi: string) => {
  if (!x) throw new Error(quoi);
};
const e = (id: string, moteur: string, status: string, date: string) => ({ id, moteur, status, video_path: `${id}.mp4`, created_at: date });

const r = videosDuFilm([
  { position: 2, validated_take_id: null, takes: [e("b-video", "eco-720", "terminee", "2026-01-01")] },
  { position: 1, validated_take_id: null, takes: [e("a-video", "eco-720", "terminee", "2026-01-01"), e("a-parle", "lipsync", "terminee", "2026-01-02")] },
  { position: 3, validated_take_id: null, takes: [e("c-rate", "eco-720", "echouee", "2026-01-01")] },
]);
vrai(r?.chemins.join(",") === "a-parle.mp4,b-video.mp4", "ordre des plans, la vidéo qui parle d'abord, plan raté sauté");
vrai(videosDuFilm([{ position: 1, validated_take_id: null, takes: [e("x", "eco-720", "en_cours", "2026-01-01")] }]) === null, "attend les vidéos en cours");
vrai(videosDuFilm([{ position: 1, validated_take_id: null, takes: [e("x", "eco-720", "echouee", "2026-01-01")] }]) === null, "rien à montrer");
const v = videosDuFilm([{ position: 1, validated_take_id: "ancien", takes: [e("recent", "eco-720", "terminee", "2026-01-03"), e("ancien", "eco-720", "terminee", "2026-01-01")] }]);
vrai(v?.chemins[0] === "ancien.mp4", "la vidéo validée passe avant la plus récente");
console.log("film : OK");
