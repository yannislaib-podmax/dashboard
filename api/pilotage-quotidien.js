// Fonction serveur — pilotage quotidien PodMax.
//
// Distincte de /api/acquisition.js (qui lit la table ACQUISITION, rattachée
// au jour de RÉSERVATION du rendez-vous — la bonne base pour le CPA/CAC/ROAS
// et les taux de conversion, mais qui ne dit pas ce qui s'est passé
// aujourd'hui : un appel réservé il y a 4 jours peut avoir lieu aujourd'hui).
//
// Celle-ci lit directement la table CALL BOOKED et regroupe les appels par
// le jour où ils ont RÉELLEMENT eu lieu (champ "Date du rendez-vous"), pas
// par leur jour de réservation. Elle sert au pilotage opérationnel du jour
// (l'équipe est-elle productive aujourd'hui, y a-t-il un problème de
// no-show ce jour précis) — jamais au calcul de rentabilité publicitaire.
//
// Volontairement : que des COMPTAGES bruts, pas de taux de conversion. Un
// taux (% honorés, % closing) n'a de sens que rapporté à une cohorte
// complète ; le mélanger avec une vue "jour de l'appel" produirait un
// chiffre qui a l'air d'un taux de conversion mais n'en est pas un.
//
// Le jeton Airtable ne quitte jamais le serveur (AIRTABLE_TOKEN, Vercel).

const BASE_ID = "appL3hZhYJwCADFHm";
const TABLE_ID = "tblaY2J8SD0grDEOK"; // CALL BOOKED

const CHAMPS = {
  fldhiaObnPFQjPioa: "bookingId",
  fld1oLvpPAWeppnwM: "dateAppel", // Date du rendez-vous — jour réel de l'appel
  fldUxmqK72q9MWwJe: "statut", // Confirmé / Honoré / No-show / Annulé
  fldIJJbmVTPBFHt1o: "issue", // SALE / NO_SALE / NO_SHOW / Autre
  fld1GgVHXLLo54h8s: "montantDeal",
  fldONsYE6GNJUI15C: "canal",
  fldChsnbeVQFDCmjy: "produit",
  fldszCN4DEDuhjCzh: "contrats", // lien -> CONTRATS (pour l'encaissé)
};

const TABLE_CONTRATS = "tbl3SDo8VkXxXdzdA";
// CA net = reçu − remboursé (avant frais). Ventes et CA sont datés de la SIGNATURE du contrat (règle unique, 2026-11-24).
const CHAMPS_CONTRATS = { fldcExyrANUkkgBP5: "montantRecu", fldy8OIvfHdsHTCCm: "caNet", fldz1nshv9SfQLn04: "montantTotal", fldlhedw3iJNyAITQ: "dateSignature", fldm0apf8f0JU1AIF: "clients" };

async function lireEncaisseContrats(token) {
  const map = new Map();
  let offset;
  do {
    const url = new URL(`https://api.airtable.com/v0/${BASE_ID}/${TABLE_CONTRATS}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("returnFieldsByFieldId", "true");
    Object.keys(CHAMPS_CONTRATS).forEach((id) => url.searchParams.append("fields[]", id));
    if (offset) url.searchParams.set("offset", offset);
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Airtable a répondu ${r.status} : ${await r.text()}`);
    const d = await r.json();
    for (const enr of d.records) {
      const f = enr.fields;
      map.set(enr.id, {
        montantRecu: Number(f.fldcExyrANUkkgBP5) || 0, // cash collecté avant remboursement : une VENTE exige > 0 (règle 2026-12-08)
        caNet: Number(f.fldy8OIvfHdsHTCCm) || 0,
        montantTotal: Number(f.fldz1nshv9SfQLn04) || 0,
        dateSignature: String(f.fldlhedw3iJNyAITQ || "").slice(0, 10),
        clients: Array.isArray(f.fldm0apf8f0JU1AIF) ? f.fldm0apf8f0JU1AIF.join(",") : String(f.fldm0apf8f0JU1AIF || ""),
      });
    }
    offset = d.offset;
  } while (offset);
  return map;
}

function valeur(brut) {
  if (brut === undefined || brut === null) return null;
  if (Array.isArray(brut)) {
    return brut.map((v) => (v && v.name !== undefined ? v.name : v)).join(", ");
  }
  if (typeof brut === "object" && brut.name !== undefined) return brut.name;
  return brut;
}

async function lireTousLesAppels(token) {
  const enregistrements = [];
  let offset;

  do {
    const url = new URL(`https://api.airtable.com/v0/${BASE_ID}/${TABLE_ID}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("returnFieldsByFieldId", "true");
    Object.keys(CHAMPS).forEach((id) => url.searchParams.append("fields[]", id));
    if (offset) url.searchParams.set("offset", offset);

    const reponse = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!reponse.ok) {
      const detail = await reponse.text();
      throw new Error(`Airtable a répondu ${reponse.status} : ${detail}`);
    }

    const donnees = await reponse.json();

    for (const enr of donnees.records) {
      const appel = {};
      for (const [id, nom] of Object.entries(CHAMPS)) {
        appel[nom] = valeur(enr.fields[id]);
      }
      enregistrements.push(appel);
    }

    offset = donnees.offset;
  } while (offset);

  return enregistrements;
}

// Regroupe les appels par jour RÉEL d'appel (pas par jour de réservation),
// canal et produit — même granularité que l'ACQUISITION cohorte, mais sur
// une clé différente, pour que les deux ne soient jamais confondues.
function regrouperParJour(appels, encaisseContrat = new Map()) {
  const parCle = new Map();

  for (const a of appels) {
    if (!a.dateAppel) continue; // pas de date de rendez-vous : rien à classer

    const jour = String(a.dateAppel).slice(0, 10);
    const canal = a.canal || "Autre";
    const produit = a.produit || "Autre";
    const cle = `${jour} | ${canal} | ${produit}`;

    if (!parCle.has(cle)) {
      parCle.set(cle, {
        cle,
        jour,
        canal,
        produit,
        appelsPrevus: 0, // tous statuts, y compris "Confirmé" (pas encore passé)
        appelsConclus: 0, // Honoré ou No-show : l'issue est connue
        honores: 0,
        noShow: 0,
        annules: 0,
        ventes: 0,
        signatures: 0, // contrats signés (groupe client|jour), encaissés ou non
        signeNonEncaisse: 0, // montant total des signatures sans cash (ni vente, ni CA contracté)
        contracte: 0,
        encaisse: 0,
      });
    }

    const ligne = parCle.get(cle);
    ligne.appelsPrevus += 1;

    if (a.statut === "Honoré" || a.statut === "No-show") ligne.appelsConclus += 1;
    if (a.statut === "Honoré") ligne.honores += 1;
    if (a.statut === "No-show") ligne.noShow += 1;
    if (a.statut === "Annulé") ligne.annules += 1;

  }

  // Ventes / CA : datés du jour de SIGNATURE du contrat (et non du call), source = CONTRATS. Un contrat n'est compté
  // qu'une fois (1er call chronologique) ; les contrats du même client signés le même jour forment une seule vente.
  const parClientJour = new Map();
  for (const [id, k] of encaisseContrat) {
    for (const cl of String(k.clients || "").split(",").filter(Boolean)) {
      const c = `${cl}|${k.dateSignature}`;
      if (!parClientJour.has(c)) parClientJour.set(c, []);
      parClientJour.get(c).push(id);
    }
  }
  const reclames = new Set();
  [...appels]
    .filter((a) => a.contrats)
    .sort((a, b) => String(a.dateAppel || "").localeCompare(String(b.dateAppel || "")))
    .forEach((a) => {
      const ids = new Set();
      for (const id of String(a.contrats).split(", ").filter(Boolean)) {
        const k = encaisseContrat.get(id);
        if (!k) continue;
        ids.add(id);
        for (const cl of String(k.clients || "").split(",").filter(Boolean)) for (const f of parClientJour.get(`${cl}|${k.dateSignature}`) || []) ids.add(f);
      }
      const libres = [...ids].filter((id) => !reclames.has(id));
      if (!libres.length) return;
      libres.forEach((id) => reclames.add(id));
      const ks = libres.map((id) => encaisseContrat.get(id));
      const jour = ks.map((k) => k.dateSignature).filter(Boolean).sort()[0];
      if (!jour) return;
      const canal = a.canal || "Autre";
      const produit = a.produit || "Autre";
      const cle = `${jour} | ${canal} | ${produit}`;
      if (!parCle.has(cle)) {
        parCle.set(cle, { cle, jour, canal, produit, appelsPrevus: 0, appelsConclus: 0, honores: 0, noShow: 0, annules: 0, ventes: 0, signatures: 0, signeNonEncaisse: 0, contracte: 0, encaisse: 0 });
      }
      const l = parCle.get(cle);
      l.signatures += 1;
      const totalGroupe = ks.reduce((t, k) => t + k.montantTotal, 0);
      if (!ks.some((k) => k.montantRecu > 0)) {
        // Signé non encaissé : pas une vente, pas de CA contracté.
        l.signeNonEncaisse += totalGroupe;
        return;
      }
      l.ventes += 1;
      l.contracte += totalGroupe;
      l.encaisse += ks.reduce((t, k) => t + k.caNet, 0);
    });

  return [...parCle.values()];
}

export default async function handler(req, res) {
  const token = process.env.AIRTABLE_TOKEN;

  if (!token) {
    return res.status(500).json({
      erreur:
        "AIRTABLE_TOKEN absent. Ajoute-le dans Vercel → Settings → Environment Variables, puis redéploie.",
    });
  }

  try {
    const appels = await lireTousLesAppels(token);
    const encaisseContrat = await lireEncaisseContrats(token);
    const lignes = regrouperParJour(appels, encaisseContrat);

    lignes.sort((a, b) => String(b.jour ?? "").localeCompare(String(a.jour ?? "")));

    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");

    return res.status(200).json({
      genereLe: new Date().toISOString(),
      nbLignes: lignes.length,
      lignes,
    });
  } catch (erreur) {
    return res.status(502).json({ erreur: String(erreur.message || erreur) });
  }
}
