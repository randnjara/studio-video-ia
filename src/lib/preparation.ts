import { REGLES_RISQUES } from "@/lib/risques";
import { CATEGORIES, type Categorie } from "@/lib/categories";
import { ANGLES, CADRAGES } from "@/lib/libelles";

// Prompt de préparation : à coller dans un assistant (ChatGPT, Claude, Gemini…) avec la photo principale.
// Il découpe la voix off en plans et remplit le fichier vide du studio (format standard, CSV), qui se réimporte tel quel.
// Les règles reprennent les erreurs vues sur le Projet Mama, sans rien de propre à ce projet : gestes en boucle, poses de fin
// toutes identiques, texte répété dans chaque prompt, lieux qui changent d'un fichier à l'autre, consignes vidéo pas en anglais.

// Colonnes du fichier à remplir. « prompt_image » et « prompt_video » deviennent la description de la photo et le
// mouvement du plan ; « plan_continu » regroupe les lignes de 5 s qui gardent le même cadrage (prise unique, une seule photo pour le film) ;
// « geste » et « raccord » servent à relire le film (le studio les ignore à l'import). « debut » et « fin » servent aussi
// à découper la voix off en un morceau par plan, pour le lip-sync.
export const COLONNES_STANDARD = [
  "numero",
  "plan_continu",
  "debut",
  "fin",
  "voix",
  "qui_parle",
  "duree",
  "intention",
  "geste",
  "cadrage",
  "angle",
  "lieu",
  "raccord",
  "pose_debut",
  "pose_fin",
  "prompt_image",
  "prompt_video",
] as const;

type Ref = { nom: string; genre: string; description: string };

// Une ligne d'exemple, avec des noms inventés, montre à l'assistant le format et le niveau de détail attendus.
// Son numéro « EXEMPLE » la fait ignorer à l'import si elle reste dans le fichier.
export const LIGNE_EXEMPLE: Record<(typeof COLONNES_STANDARD)[number], string> = {
  numero: "EXEMPLE",
  plan_continu: "1",
  debut: "00:00",
  fin: "00:05",
  voix: "Tonga soa daholo, ry namana!",
  qui_parle: "",
  duree: "5",
  intention: "accueil chaleureux, un peu ému",
  geste: "main droite levée pour saluer",
  cadrage: "plan taille",
  angle: "3/4 gauche",
  lieu: "Jardin",
  raccord: "début de séquence",
  pose_debut: "debout près du portail, mains jointes devant la taille, regard vers la caméra",
  pose_fin: "main droite levée à hauteur d'épaule, large sourire, regard caméra",
  prompt_image:
    "Rova stands at the gate of the Jardin, waist shot, three-quarter left angle. Hands loosely joined in front of her waist, warm expectant smile, eyes toward the camera. Soft late-afternoon light from the left, flowering bushes behind her slightly out of focus.",
  prompt_video:
    "Static camera. 0-1s: Rova takes a small breath and her smile widens. 1-3s: she raises her right hand to shoulder height in a gentle greeting, warm expression. 3-4s: she nods slightly, eyes on the camera. 4-5s: she holds the raised hand still, smiling, mouth relaxed.",
};
const cellule = (v: string) => `"${v.replace(/"/g, '""')}"`;
const ligneExemple = () => COLONNES_STANDARD.map((c) => cellule(LIGNE_EXEMPLE[c])).join(";");

// Fichier à remplir par l'assistant : la ligne des colonnes et la ligne d'exemple. Même format que l'import.
export const FICHIER_A_REMPLIR = "tableau_a_remplir.csv";
export const tableauARemplir = (transcription?: Transcription | null) =>
  transcription?.repliques.length
    ? // Audio d'abord : une ligne par réplique audio, numero, debut, fin, duree et voix déjà remplis (à ne pas changer)
      `${COLONNES_STANDARD.join(";")}\n${ligneExemple()}\n${transcription.repliques
        .map((r, i) =>
          COLONNES_STANDARD.map((c) =>
            cellule(
              c === "numero"
                ? String(i + 1)
                : c === "debut"
                  ? mmss(r.debut)
                  : c === "fin"
                    ? mmss(r.fin)
                    : c === "duree"
                      ? (r.fin - r.debut).toFixed(2)
                      : c === "voix"
                        ? r.texte
                        : "",
            ),
          ).join(";"),
        )
        .join("\n")}\n`
    : `${COLONNES_STANDARD.join(";")}\n${ligneExemple()}\n`;

export type Replique = { debut: number; fin: number; texte: string; ton?: string; description?: string };
export type Transcription = { nom?: string; duree?: number | null; repliques: Replique[] };

const mmss = (s: number) => {
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

// Section de la consigne : la voix off AUDIO transcrite, seule référence du minutage, avec le ton entendu
export function sectionTranscription(t: Transcription) {
  const lignes = t.repliques
    .map((r, i) => `${i + 1}. ${mmss(r.debut)} → ${mmss(r.fin)} | ton ${r.ton ?? "?"}${r.description ? ` (${r.description})` : ""} | ${r.texte}`)
    .join("\n");
  return `
=== VOIX OFF AUDIO${t.nom ? ` « ${t.nom} »` : ""} : TRANSCRIPTION HORODATÉE (LA RÉFÉRENCE DU MINUTAGE) ===
La voix off existe déjà en audio${t.duree ? ` (${mmss(t.duree)})` : ""} : c'est la SEULE référence. Le film dure exactement ce temps. Elle est déjà découpée en répliques de 5 s au plus, aux pauses et aux fins de phrases : une ligne du tableau = une réplique, dans cet ordre, avec ce numéro, ce début, cette fin et ce texte (déjà écrits dans le fichier à remplir). Le ton (calme, joyeux, ému, rieur, interrogatif) et ses indices (débit, pauses, volume, voix qui monte ou descend) sont mesurés dans l'audio : « intention », gestes, regard et prompt_video suivent ce sens ET cette émotion réelle (sans jamais toucher à la bouche, pilotée par l'audio).
${lignes}
`;
}

// Audio d'abord : les lignes et le minutage viennent de l'audio, l'assistant ne remplit que la mise en scène
const REGLES_LIGNES_AUDIO = `1. LIGNES IMPOSÉES PAR L'AUDIO. Le fichier « ${FICHIER_A_REMPLIR} » contient déjà UNE LIGNE PAR RÉPLIQUE de la voix off audio, avec « numero », « debut », « fin », « duree » et « voix » remplis d'après l'audio (transcription horodatée ci-dessus). Ne les change JAMAIS : ni le nombre de lignes, ni l'ordre, ni les numéros, ni un temps, ni un mot de « voix » (même mal orthographié : c'est ce qui est prononcé). Ne fusionne et ne coupe aucune ligne. Tu remplis UNIQUEMENT : plan_continu, intention, geste, cadrage, angle, lieu, raccord, pose_debut, pose_fin, prompt_image, prompt_video.
2. TEMPS RÉELS. Chaque ligne dure exactement « duree » (souvent moins de 5 s, avec des décimales). Les tranches de « prompt_video » couvrent exactement cette durée, calculée sur la vraie valeur (par exemple 2.8 s : "0-1s: … 1-2s: … 2-2.8s: …" ; 4.35 s : "0-1s: … 1-3s: … 3-4.35s: …"). L'intention et le geste suivent le sens de la réplique ET le ton mesuré dans l'audio.`;

export function promptPreparation(p: {
  titre: string;
  format: string;
  style: string;
  script: string;
  resume?: string;
  categorie: Categorie;
  refs: Ref[];
  // Voix off audio transcrite par Whisper (« Préparer le tableau depuis l'audio ») : répliques horodatées et ton
  transcription?: Transcription | null;
}) {
  const cat = CATEGORIES[p.categorie];
  const audio = Boolean(p.transcription?.repliques.length);
  const parGenre = (g: string) =>
    p.refs
      .filter((r) => r.genre === g)
      .map((r) => `${r.nom}${r.description ? ` (${r.description})` : ""}`)
      .join(", ") || "(aucun pour l'instant : propose-les en partie A)";
  const colonnes = COLONNES_STANDARD.join(";");

  return `Tu es à la fois réalisateur, scripte et directeur photo sur un film fait entièrement en vidéo générée par IA, plan par plan.
Je te joins : la ou les photos de référence du personnage principal, la voix off du film, et le fichier vide « ${FICHIER_A_REMPLIR} ».
Ta mission : remplir ce fichier avec TOUT ce dont mon studio a besoin pour fabriquer le film, en une seule fois, avec un niveau de qualité professionnel. Je l'importerai tel quel : rien ne sera corrigé à la main après toi.

FILM : « ${p.titre} » — format ${p.format} — catégorie : ${cat.libelle}
RÉSUMÉ / BUT DU FILM : ${p.resume?.trim() || "(non donné : déduis-le de la voix off)"}
STYLE DU FILM (le studio l'ajoute lui-même à chaque photo : ne le répète jamais dans les cellules) : ${p.style.trim() || "(à proposer en partie A)"}
PERSONNAGES (noms à écrire exactement ainsi) : ${parGenre("personnage")}
LIEUX AUTORISÉS (noms à écrire exactement ainsi, aucun autre lieu) : ${parGenre("lieu")}
Si aucun lieu n'est donné : choisis toi-même le MOINS de lieux possible (UN SEUL pour un film de 2 minutes ou moins ; 3 au plus pour 3 minutes), donne-leur un nom court, et utilise uniquement ces noms dans tout le tableau.
${
    p.refs.some((r) => r.genre === "produit")
      ? `PRODUIT À PROMOUVOIR (film de promotion, nom à écrire exactement ainsi) : ${[...new Set(p.refs.filter((r) => r.genre === "produit").map((r) => `${r.nom}${r.description ? ` (${r.description})` : ""}`))].join(", ")}
`
      : ""
  }OBJETS : ${parGenre("objet")}

=== SCRIPT DU FILM (voix off, dialogues, actions) ===
${p.script.trim() || "Je te le donne juste après cette consigne (ou en fichier joint), tel quel."}
LECTURE DU SCRIPT : il peut tout mêler (titres et minutages, descriptions d'action, style, message du film, répliques). Quand des répliques portent le nom de la personne qui parle (« Nom : texte »), SEULES ces répliques sont dites : elles vont dans « voix », sans le nom, mot pour mot ; les descriptions d'action, titres et indications ne vont JAMAIS dans « voix » : elles décident des images, des gestes, des actions et des prompts (une scène d'action décrite sans réplique donne des lignes avec « voix » vide). Les minutages du script (« 01:20 – 01:40 ») indiquent la durée voulue de chaque séquence. Le style et le message écrits dans le script valent pour STYLE et RÉSUMÉ s'ils ne sont pas donnés plus haut. PAROLES SEULEMENT SUR DEMANDE : rien n'est dit si le script ne le demande pas. Sont dites uniquement les répliques avec le nom de qui parle (« Nom : texte »), le texte entre guillemets qu'une personne dit (« … », "…"), et le texte marqué comme voix off ou narration (« Voix off : … », « Narrateur : … », « VO : … »). Un script qui ne fait que décrire (actions, lieux, ambiance) donne un film SANS parole ni voix off : « voix » vide sur toutes les lignes, et les gestes, regards et actions racontent l'histoire.
${p.transcription ? sectionTranscription(p.transcription) : ""}
=== LIGNE D'EXEMPLE (déjà dans le fichier) ===
Si le script ne demande aucune parole, oublie tout ce qui concerne la parole, le lip-sync et le découpage de la voix dans les règles ci-dessous : les lignes durent 5 s, « voix », « debut » et « fin » suivent simplement le film, et les gestes viennent des actions décrites.

Le fichier contient une ligne numérotée « EXEMPLE », avec des noms inventés (Rova, Jardin). Elle montre le format exact et le niveau de détail attendu pour CHAQUE ligne, prompts compris :
${COLONNES_STANDARD.join(";")}
${ligneExemple()}
N'en recopie pas le contenu (ni la voix, ni le geste, ni les noms) : chaque plan vient de la voix off du film. Supprime cette ligne dans le fichier que tu me rends.

=== COMMENT MON STUDIO UTILISE TON FICHIER ===
- Chaque ligne = un morceau de 5 s au plus (la limite du modèle vidéo). Le studio crée la photo de départ (Qwen-Image-Edit) à partir de « prompt_image » et des photos de référence, puis l'anime avec « prompt_video » (Wan 2.2, image vers vidéo), sur la durée « duree ».
- PRISE UNIQUE : le studio crée UNE SEULE photo pour tout le film (celle de la ligne 1) ; chaque ligne part de la DERNIÈRE IMAGE de la vidéo précédente, sur tout le film : aucune coupe. « plan_continu » : les lignes qui se suivent avec le même numéro gardent le même cadrage, caméra fixe. Un nouveau numéro = un nouveau cadrage, atteint par un lent mouvement de caméra AU MILIEU de sa première ligne, jamais par une coupe. Numérote 1, 2, 3… dans l'ordre.
- Une photo de référence n'est utilisée que si son nom est écrit dans « prompt_image » ou dans « lieu ». Au maximum 3 références par plan (par exemple 2 personnages + 1 lieu).
- Le studio ajoute LUI-MÊME à chaque photo : même visage, même âge, même tenue que la référence, style du film, image plein cadre sans texte ni bande floue, anatomie correcte des mains. Et à chaque vidéo : visage stable, gestes naturels, pas de déformation.
- Donc tes cellules ne contiennent QUE ce qui est propre au plan. Jamais de phrase générale recopiée de ligne en ligne (« photorealistic », « 4K », « same face », « cinematic lighting »…).
- Après l'import, le studio signale automatiquement : gestes répétés sur 10 lignes voisines, même cadrage + angle pour deux plans continus de suite, plan continu trop court ou trop long pour la catégorie, voix trop longue pour la durée, consignes vidéo pas en anglais. Vise zéro alerte.

=== RÈGLES ABSOLUES, VALABLES POUR TOUT LE FILM (elles passent avant toutes les autres) ===
1. COMPRENDRE AVANT D'AGIR. Lis et comprends toute la voix off, puis chaque réplique, AVANT de décider quoi que ce soit. Chaque geste, chaque mouvement de caméra, chaque changement de cadrage, de lieu ou de personnage doit venir de ce que dit le texte à ce moment précis. Si le texte ne le demande pas, rien ne change : la personne continue de parler dans le même cadre.
2. PRISE UNIQUE. Chaque vidéo commence par la DERNIÈRE IMAGE de la vidéo précédente, du début à la fin du film, y compris avant un changement de lieu ou de personnage. Aucune coupe, jamais.
3. CATÉGORIE. Respecte les règles de la catégorie « ${cat.libelle} » données plus bas : elles fixent le rythme du film.
4. CHANGEMENTS RARES ET AU MILIEU. Un zoom, un changement de cadrage, de lieu ou de personnage n'arrive que s'il est vraiment nécessaire, donc rarement. Il se fait toujours AU MILIEU de la ligne (pour une ligne de 5 s : entre 1 s et 4 s), jamais pendant la première ni pendant la dernière seconde : chaque ligne commence et finit sur une image calme, pour que le raccord avec la ligne d'avant et celle d'après ne se voie pas.

=== ÉTAPE 1 — ANALYSE (dans ta tête, avant d'écrire) ===
Lis le résumé et toute la voix off. Repère l'histoire, les moments forts, les changements d'émotion et les séquences (groupes de plans dans un même lieu et une même lumière). Décide la carte des lieux, l'ordre des séquences, puis les PLANS CONTINUS : regroupe d'abord la voix off en blocs de sens (une idée, un moment), un plan continu par bloc, et seulement ensuite coupe chaque bloc en lignes de 5 s au plus. Ce plan d'ensemble guide tout le tableau : un film, pas une suite de morceaux de 5 s.

=== ${cat.libelle.toUpperCase()} : RÈGLES PROPRES À CE FILM (elles passent avant les règles générales) ===
${cat.consigne}

=== GRAMMAIRE DU DÉCOUPAGE (comme un vrai réalisateur) ===
- SÉQUENCE = un lieu + un moment + un sujet. Tant que le lieu, l'heure et le sujet ne changent pas, on reste dans la même séquence et dans le même lieu.
- On CHANGE DE LIEU seulement si l'histoire change de temps, de lieu réel ou d'action (on part ailleurs, le lendemain…). Jamais pour « faire varier », jamais au milieu d'une phrase ou d'une idée. Un témoignage, une interview, une personne qui raconte un souvenir : un seul lieu pour tout le film.
- PLAN CONTINU ≠ LIGNE. La limite de 5 s est technique : elle ne doit jamais se voir. On ne change pas de cadrage parce que 5 s sont passées ; on en change quand le texte le demande (voir la catégorie ci-dessus). Tant que le cadrage ne change pas, les lignes gardent le même plan_continu.
- On CHANGE DE CADRAGE (plan large → plan américain → plan taille → plan poitrine) seulement en changeant de plan continu, par un lent mouvement de caméra (voir les règles de la catégorie). Le film s'ouvre sur le cadrage le plus large qu'il aura, puis ne fait que se resserrer au fil de l'émotion (ou garder le même cadrage) : jamais de recul ni de cadrage plus large en cours de film.
- Deux plans continus qui se suivent changent au moins le cadrage ou l'angle, sinon le mouvement de caméra ne sert à rien. Dans un même plan continu, au contraire, rien ne change : même cadrage, même angle.
- On GARDE L'AXE : la caméra reste du même côté de la personne pendant toute la séquence (règle des 180°), le regard part toujours du même côté.
- RYTHME : il dépend de la catégorie (durée des plans continus donnée plus haut : ${cat.planMin} à ${cat.planMax} s).
- Dans un même lieu, la pièce, les meubles, les objets et la lumière ne bougent jamais : seuls le cadrage, l'angle, la pose et le geste changent.
- Un film de 1 à 2 minutes est trop court pour changer de lieu : UN SEUL lieu. Ce qui fait vivre le film, c'est le GESTE (et le cadrage), pas le décor.${
    p.refs.some((r) => r.genre === "produit")
      ? `
- FILM DE PROMOTION : le produit est la vedette. Il apparaît clairement dès qu'on en parle, et au moins dans le premier plan où il est cité, dans un gros plan du produit seul et dans le plan de fin. Écris son nom exact dans « prompt_image » de chaque plan où il est visible (sinon sa photo n'est pas utilisée). Les gestes le montrent et l'utilisent (le présenter, l'allumer, poser la casserole dessus…), mains bien visibles, sans le cacher. Il ne change jamais de forme, de couleur ni de logo.`
      : ""
  }

=== ÉTAPE 2 — RÈGLES DU TABLEAU ===
${audio ? REGLES_LIGNES_AUDIO : `1. DÉCOUPAGE. Découpe toi-même la voix off en lignes, dans l'ordre : une ligne = une réplique, ou un morceau de réplique coupé à une pause naturelle (fin de phrase, virgule, respiration). Chaque mot prononcé apparaît une seule fois dans « voix », sans traduction, correction ni oubli, dans sa langue d'origine. Les titres, numéros, noms de locuteur et indications de mise en scène ne sont pas des paroles : ne les mets pas dans « voix », sers-t'en pour l'intention et les gestes. Un plan sans parole (respiration, regard, transition) est permis : « voix » vide.
2. NUMÉRO, DURÉE, MINUTAGE. « numero » : 1, 2, 3… sans trou. « duree » en secondes, nombre entier, JAMAIS plus de 5 : le modèle vidéo est fait pour des clips de 5 s, au-delà l'image se dégrade. 5 par défaut ; 3 ou 4 si la parole est très courte (mots ÷ 2,5, plus 1 s de respiration). Une parole de plus de 12 mots (2,5 mots par seconde) se coupe en deux lignes ou plus, à une pause naturelle (virgule, « ary », « dia », « fa »…), sans couper un mot ni un nom ; en général ces lignes restent dans le même plan continu (même numéro, même cadrage). « debut » et « fin » : minutage du plan dans la voix off, au format mm:ss ou mm:ss.d (dixièmes conseillés, ex. 00:04.6), aussi juste que possible (le premier plan commence à 00:00, chaque plan commence à la fin du précédent, et la coupure tombe dans une pause entre deux mots) : le studio coupe la voix off à ces temps pour le lip-sync.`}
3. INTENTION ET GESTE. « intention » : l'émotion précise du moment, en français, tirée du sens de la réplique (pas « joie » partout : tendresse, fierté amusée, inquiétude retenue…). « geste » : le geste principal du plan en quelques mots, en français (le même que dans « prompt_video »).
3 bis. QUI PARLE. Quand la photo du plan montre PLUSIEURS personnes (un dialogue entre un homme et une femme, par exemple), « qui_parle » dit laquelle prononce la réplique de la ligne : « gauche » ou « droite », sa place dans l'image (d'après le nom écrit avant « : » dans le script, et la photo). Une réplique = une seule personne qui parle : si deux personnes parlent dans la même réplique, coupe-la en deux lignes. L'autre personne écoute (regard vers celle qui parle, petit hochement de tête), sans parler. Une seule personne à l'image, ou un narrateur hors champ : laisse « qui_parle » vide.
4. CADRAGE ET ANGLE. « cadrage » parmi : ${CADRAGES.join(", ")}. « angle » parmi : ${ANGLES.join(", ")}. Écris-les exactement ainsi. Toutes les lignes d'un plan continu ont le même cadrage et le même angle. Jamais le même couple cadrage + angle pour deux plans continus qui se suivent. Le plus serré sur une personne est le PLAN POITRINE : jamais de plan rapproché, de gros plan ni de très gros plan sur un personnage (en prise unique, l'IA réinvente alors le visage, qui change ensuite d'un clip à l'autre). L'émotion forte passe par un lent zoom vers le plan poitrine et par l'expression ; le plan le plus large ouvre le film, ensuite on ne recule plus. Pendant que le personnage parle : face ou 3/4, jamais de dos ni de profil strict.
5. LIEU. Uniquement un nom de la liste des lieux autorisés, écrit exactement pareil. Comme un vrai tournage : le MOINS de lieux possible et de longues séquences dans chaque lieu (au moins 6 plans, souvent tout le film). D'un plan à l'autre dans un lieu, seuls le cadrage, l'angle et le geste changent ; la pièce, les meubles, la lumière et l'heure restent identiques. On change de lieu seulement quand le sujet change vraiment, JAMAIS au milieu d'une phrase ni d'une idée. Un témoignage ou une interview reste dans un seul lieu : quand la personne raconte un souvenir ailleurs, elle le raconte depuis ce lieu (pas de saut vers le lieu du souvenir). Quand le lieu change vraiment, la ligne part de la dernière image dans l'ancien lieu : écris dans son prompt_video comment on y va, au milieu de la ligne (la personne marche vers la porte, la caméra la suit dans la pièce voisine…). De même, un personnage qui arrive entre dans le cadre ou est rejoint par la caméra au milieu d'une ligne, il n'apparaît jamais d'un coup.
6. POSES ET RACCORDS. « pose_debut » et « pose_fin » : position précise du corps, de la tête, du regard et des deux mains, en français. « raccord » : comment la ligne s'enchaîne à la précédente, un choix parmi « début de séquence » (ligne 1), « même plan » (ligne qui continue le plan continu précédent) ou « mouvement de caméra » (première ligne d'un nouveau plan continu : lent rapprochement vers le nouveau cadrage, plus serré, au milieu de la ligne ; jamais de recul). SUR TOUT LE FILM, chaque ligne commence exactement là où finit la précédente (pose_debut = pose_fin de la ligne précédente, mot pour mot) : le studio part de la dernière image de la vidéo précédente. Chaque ligne finit sur une pose TENUE AU MILIEU DE LA CONVERSATION (par exemple une main encore à hauteur de poitrine, paume ouverte, ou les deux mains jointes devant le buste), lente et stable, jamais au milieu d'un geste rapide : la ligne suivante reprend ce geste là où il s'est arrêté et le prolonge, le change ou le termine. Les mains ne reviennent au repos (la position des mains de la photo du plan : le long du corps, sur les genoux, sur un bureau…) que pendant une vraie pause de la voix (fin de phrase suivie d'un silence), jamais à la fin de chaque ligne : sinon, d'un plan à l'autre, la personne revient sans cesse à la même pose et le film paraît recommencer.
7. « prompt_image » = PROMPT DE LA PHOTO DE DÉPART, EN ANGLAIS, 30 à 70 mots. Il est identique mot pour mot sur TOUTES les lignes du film et décrit le début de la ligne 1 (une seule photo est créée pour tout le film). L'instant figé au tout début du plan : qui (nom exact), où (nom exact du lieu), la pose_debut, l'expression du visage, le cadrage et l'angle, la lumière de la séquence. Aucun verbe de mouvement, aucune suite d'actions, aucun texte écrit dans l'image. Le décor vient de la photo du lieu : ne le décris pas à nouveau, et surtout n'invente rien d'un plan à l'autre (pas de nouveau banc, de nouvelles fleurs, de colonnes, d'autre couleur de ciel ou d'autre heure) ; au plus quelques mots sur ce que l'on voit derrière la personne dans CE cadrage. Si plusieurs personnages : qui est où dans le cadre et qui parle. Pas de phrase toute faite recopiée au début ou à la fin de chaque prompt (le studio ajoute déjà le style et les règles générales) : décris ce qui est propre au plan.
8. « prompt_video » = PROMPT DE LA VIDÉO, EN ANGLAIS, 40 à 80 mots, découpé en temps : "0-1s: … 1-3s: … 3-4s: … 4-5s: …" jusqu'à la durée du plan. Un geste principal, qui vient du sens de la réplique (pas un geste décoratif), ET, pendant toute la parole, le langage du corps d'une vraie conversation : 1 ou 2 gestes des mains par tranche de 5 s qui accompagnent les mots (paume ouverte vers la caméra, main sur le cœur, mains qui expliquent à hauteur de poitrine), la tête qui acquiesce et suit le rythme de la phrase, les sourcils et le regard expressifs. Chaque geste est LENT et FLUIDE et dure au moins 1,5 s (la main monte, tient, puis se pose) : écris "slowly", "smoothly", "gently" ; jamais "quickly", "suddenly", "waves", ni deux gestes dans la même seconde. Un geste rapide sort flou à l'image (mains floues, doigts déformés). Mains toujours entières dans le cadre, à hauteur de poitrine. Amplitude naturelle (ni figé, ni agité) : une personne qui parle ne garde jamais les mains posées tout le plan. LIP-SYNC : la bouche est animée automatiquement par la voix off (le studio donne à la vidéo le morceau de voix du plan) ; « prompt_video » ne décrit donc JAMAIS la parole (pas de "she speaks", "he says", "talking", ni de mouvement des lèvres ou de la bouche) : seulement les gestes, le regard, l'expression du visage et la caméra. « debut » et « fin » doivent suivre exactement la voix off (ils servent à la découper). GESTE SUR LE MOT (toutes catégories) : quand la personne à l'écran dit la réplique, chaque geste tombe sur le mot qu'il souligne ; quand une voix off raconte sans que la personne parle, c'est l'image (regard, geste, caméra) qui montre ce dont parle la voix, au moment où elle le dit. Place la tranche du geste à l'instant où ce mot est prononcé, d'après « debut », « fin » et la place du mot dans la réplique (environ 2,5 mots par seconde ; avec la transcription horodatée, prends ses temps). Un geste par idée forte, qui dit la même chose que les mots : soi-même ou « nous » → main sur la poitrine ; les autres, le public, « vous » → paume ouverte vers la caméra ; une négation ou un refus → petit non de la tête, main qui balaie doucement ; une énumération → la main marque chaque point d'un petit mouvement vers l'avant ; une question → sourcils levés, paumes vers le haut ; l'émotion, l'amour, la gratitude → main sur le cœur ; une chose grande ou lointaine → main qui s'ouvre vers le côté. Pas de geste au hasard pendant un mot neutre. La dernière tranche arrive exactement sur la pose_fin, tenue sans bouger pendant les 0,3 dernières secondes. Dans un plan continu, la première tranche des lignes suivantes reprend exactement le mouvement là où il s'est arrêté ("continues from the previous pose"). Caméra fixe, sauf dans la première ligne de chaque nouveau plan continu : un lent rapprochement ("slow push-in", jamais de "pull-back" ni de "zoom out") AU MILIEU de la ligne, pendant le geste (par exemple "0-1s: camera still, … 1-4s: the camera slowly pushes in to a chest-up shot, her eyes on the lens … 4-5s: camera still, …"), jamais dans la première ni la dernière seconde. Sur tout le film, la première tranche de chaque ligne reprend exactement là où la précédente s'est arrêtée. Aucun geste repris dans les 10 lignes voisines. Ce qui donne vie au plan, c'est le geste des mains, le regard et l'expression du visage : jamais un changement de décor. Termine par ce qui bouge doucement dans le fond du lieu, s'il y en a (feuilles et fleurs dans le vent, nuages qui passent, eau ou cascade qui coule, voilage qui flotte) : "Background: …". La première tranche (0-1s) décrit le départ propre à ce plan (pose, regard, respiration selon l'émotion) : jamais la même phrase d'un plan à l'autre.
8 bis. SCÈNES D'ACTION (combat, bagarre, course, saut, danse). Les gestes lents de la règle 8 valent pour les plans où l'on parle ; dans un plan d'action, le mouvement est vif et franc, et le studio le calcule en « mouvement fort ». Pour que les corps restent entiers et crédibles : plan large ou plan moyen, les deux corps ENTIERS dans le cadre de la tête aux pieds, de profil ou de 3/4 l'un face à l'autre, caméra fixe ou qui suit lentement. UNE seule action par tranche de 1 à 2 s, décrite avec le membre, la direction et la cible : "1-2s: the man throws a right punch toward the woman's face, she ducks under it, bending her knees" ; puis la réaction physique (recul, perte d'équilibre, pas en arrière). Poids et appuis ("weight shifts onto the front foot", "he staggers back two steps"). Jamais deux coups dans la même seconde, jamais de corps qui se traversent, pas d'armes tenues (l'IA les fait disparaître), pas de chute au sol (les membres se mélangent). Les verbes d'action sont en anglais dans « prompt_video » : punches, kicks, blocks, dodges, ducks, grabs the wrist, pushes, staggers back. La première tranche part de la pose de garde ; la dernière finit sur une pose de garde stable, tenue 0,3 s (raccord avec la ligne suivante).
9. CE QUE L'IA VIDÉO RATE (à éviter, voir aussi R1 à R7 ci-dessous) : mains devant le visage ou la bouche, bras croisés, doigts entremêlés, mains qui se touchent longtemps, manger ou boire, objets qui apparaissent, personnage qui sort du cadre ou se retourne complètement en parlant, gestes rapides (sauf scène d'action, règle 8 bis), plus de deux actions en 5 s, foule, reflets dans un miroir, texte à l'écran.
9 bis. ${REGLES_RISQUES}
Ces règles valent pour « prompt_video », « pose_debut », « pose_fin » et « intention ». Le studio calcule après l'import un score de risque par plan et propose une correction automatique : vise zéro plan à risque.
10. Toutes les cellules sont remplies, prompts compris (sauf « voix » d'un plan sans parole, et « qui_parle » quand une seule personne est à l'image). Jamais « à définir », « idem », « … » ni « etc. ». Un fichier sans prompt_image ou prompt_video est inutilisable.

=== ÉTAPE 3 — VÉRIFICATION AVANT DE RENDRE ===
Relis tout le tableau et corrige-le jusqu'à ce que tout soit vrai :
- Tout ce qui est dit se retrouve dans « voix », mot pour mot, dans l'ordre, sans doublon : seulement les répliques, le texte entre guillemets et la voix off que le script demande (sans le nom, sans les descriptions d'action ni les titres) ; aucune parole demandée = « voix » vide partout.
- Aucune phrase identique au début ou à la fin de tous les prompt_image ou de tous les prompt_video.
${audio ? "- Exactement une ligne par réplique audio, mêmes numero, debut, fin, duree et voix que dans le fichier fourni (jamais modifiés) ; les tranches « Xs-Ys » de chaque prompt_video couvrent exactement sa durée réelle." : `- Numéros continus ; aucune durée au-dessus de 5 ; chaque durée tient sa parole (mots ÷ 2,5 ≤ durée) ; « debut » et « fin » se suivent sans trou.`}
- « plan_continu » rempli sur chaque ligne (1, 2, 3… dans l'ordre) ; durée de chaque plan continu (somme de ses lignes) entre ${cat.planMin} et ${cat.planMax} s ; aucun changement de cadrage au milieu d'une phrase.
- Dans chaque plan continu : même cadrage, même angle, même lieu, même prompt_image mot pour mot, chaque pose_debut reprend mot pour mot la pose_fin de la ligne précédente, caméra fixe.
- Prise unique : prompt_image identique sur tout le film ; chaque pose_debut reprend la pose_fin de la ligne précédente, sur tout le film ; la première ligne de chaque nouveau plan continu a son mouvement de caméra AU MILIEU de la ligne, jamais dans la première ni la dernière seconde.
- Chaque geste, mouvement de caméra, changement de cadrage, de lieu ou de personnage vient du sens de la réplique à ce moment-là ; s'il n'est pas vraiment nécessaire, supprime-le.
- Aucun couple cadrage + angle répété pour deux plans continus de suite ; aucun geste répété dans 10 lignes voisines.
- Le moins de lieux possible (un seul pour 2 minutes ou moins) ; aucun changement de lieu au milieu d'une phrase ; aucun lieu tenu un seul plan ; même pièce, même lumière dans tout un lieu.
- Aucun plan ne viole R1 à R7 (recul ou cadrage plus large, corps qui entre dans le cadre, rire, tête penchée, émotion par la bouche, main près du visage, doigts détaillés, objet tenu, cheveux devant le visage, lumière qui change, arc de plus de 15°, parole ou bouche dans prompt_video).
- « prompt_image » et « prompt_video » remplis sur CHAQUE ligne, en anglais, sans phrase générale recopiée ; noms des personnages et des lieux exactement comme dans les listes ; au plus 3 références citées par plan.
- Le fichier est complet jusqu'au dernier plan, quel que soit le nombre de plans.

=== RÉPONSE ATTENDUE ===
A. Avant le fichier, seulement si besoin : les personnages ou lieux à créer (nom + description courte en français pour que je prépare leur photo), et une proposition de style si aucun n'est donné (une phrase, en anglais).
B. Le fichier « ${FICHIER_A_REMPLIR} » rempli, à télécharger (crée-le avec ton outil de fichiers ou d'analyse : c'est le seul moyen sûr pour un long film). Format exact : CSV, encodage UTF-8, séparateur point-virgule, chaque cellule entre guillemets doubles (un guillemet dans le texte s'écrit ""), aucune ligne vide, aucune autre colonne, première ligne :
${colonnes}
Si tu ne peux pas créer de fichier : le même contenu dans UN SEUL bloc de code CSV ; si c'est trop long pour un message, continue dans le message suivant sans répéter la première ligne, jusqu'au dernier plan.
C. Après le fichier : le nombre de lignes, le nombre de plans continus et la durée totale, puis les 3 plans les plus risqués (visage, mains, raccord) et pourquoi, en une phrase chacun.`;
}
