import { BoutonEnvoi } from "@/components/bouton-envoi";
import { creerProjet } from "@/app/(studio)/actions";
import { FORMATS, LIBELLES_FORMAT } from "@/lib/libelles";

// Création d'un projet (film en plusieurs plans), dans « Créer une vidéo »
export function NouveauProjet({ espaces }: { espaces: { id: string; kind: "personnel" | "equipe" }[] }) {
  return (
    <div className="carte">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <span className="degrade flex size-7 items-center justify-center rounded-lg">+</span>
        Nouveau projet (film en plusieurs plans)
      </h2>
      <p className="mt-1 text-sm text-sourdine">
        Infos → ChatGPT / Claude → Plans → Clips → Montage. Le projet reste enregistré : en cours, il est ci-dessous ; dès qu&apos;une vidéo est faite, il passe dans « Projets ».
      </p>
      <form action={creerProjet} className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="title" className="etiquette">
            Titre
          </label>
          <input id="title" name="title" required className="champ" placeholder="Pub Hôtel Anjary" />
        </div>
        <div>
          <label htmlFor="client_name" className="etiquette">
            Client
          </label>
          <input id="client_name" name="client_name" className="champ" />
        </div>
        <div>
          <label htmlFor="aspect_ratio" className="etiquette">
            Format
          </label>
          <select id="aspect_ratio" name="aspect_ratio" className="champ" defaultValue="9:16">
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {LIBELLES_FORMAT[f]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="workspace_id" className="etiquette">
            Espace
          </label>
          <select id="workspace_id" name="workspace_id" className="champ">
            {espaces.map((e) => (
              <option key={e.id} value={e.id}>
                {e.kind === "personnel" ? "Mon espace (privé)" : "Équipe (partagé)"}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <BoutonEnvoi enCours="Création…" className="bouton w-full sm:w-auto">
            Créer le projet
          </BoutonEnvoi>
        </div>
      </form>
    </div>
  );
}
