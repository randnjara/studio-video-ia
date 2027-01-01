import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { COUPURE, envoiAvecReprise } from "../src/lib/envoi-reprise.ts";

// Un vrai serveur qui coupe vraiment la connexion, et le vrai client de stockage
const recus = new Map<string, number>();
let plan: string[] = [];
let demandes = 0;
const serveur = createServer((q, r) => {
  demandes++;
  const morceaux: Buffer[] = [];
  const quoi = plan.shift() ?? "ok";
  if (quoi === "coupe") return void q.socket.destroy();
  q.on("data", (d) => morceaux.push(d));
  q.on("end", () => {
    const chemin = q.url!;
    const dire = (code: number, corps: object) => r.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(corps));
    if (quoi === "panne") return dire(503, {});
    if (quoi === "refus") return dire(403, { statusCode: "403", error: "Unauthorized", message: "refus" });
    if (recus.has(chemin)) return dire(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    recus.set(chemin, Buffer.concat(morceaux).length);
    if (quoi === "reponse-perdue") return void q.socket.destroy();
    dire(200, { Id: "1", Key: chemin });
  });
});
await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${(serveur.address() as { port: number }).port}`;
const attendus: number[] = [];
const client = createClient(url, "cle", { auth: { persistSession: false }, global: { fetch: envoiAvecReprise(fetch, [1, 2, 3], async (ms) => void attendus.push(ms)) } });
const envoyer = async (nom: string, etapes: string[], options = {}) => {
  plan = etapes;
  demandes = 0;
  attendus.length = 0;
  return client.storage.from("medias").upload(nom, new Blob([new Uint8Array(50_000)], { type: "image/jpeg" }), { contentType: "image/jpeg", ...options });
};

assert.equal((await envoyer("a.jpg", [])).error, null);
assert.equal(demandes, 1);
// Deux coupures et une panne : la photo repart entière
assert.equal((await envoyer("b.jpg", ["coupe", "panne", "coupe"])).error, null);
assert.deepEqual([demandes, attendus], [4, [1, 2, 3]]);
assert.ok(recus.get("/storage/v1/object/medias/b.jpg")! > 50_000);
// Photo arrivée mais réponse perdue : ce n'est pas une erreur
assert.equal((await envoyer("c.jpg", ["reponse-perdue"])).error, null);
// Un vrai refus et un vrai doublon ne sont ni répétés ni cachés
assert.match((await envoyer("d.jpg", ["refus"])).error!.message, /refus/);
assert.equal(demandes, 1);
assert.match((await envoyer("a.jpg", [])).error!.message, /already exists/);
assert.equal(demandes, 1);
// Coupure qui dure : message clair
assert.equal((await envoyer("e.jpg", ["coupe", "coupe", "coupe", "coupe"])).error!.message, COUPURE);
// Le reste du site n'est jamais rejoué
plan = ["coupe"];
demandes = 0;
assert.ok((await client.from("projects").insert({ x: 1 })).error);
assert.equal(demandes, 1);
serveur.close();
console.log("envoi des fichiers : reprise après coupure · OK");
