// Fonction serveur — page « Leads » (Acquisition).
//
// Une ligne PAR LEAD, avec son score, ses calls, ses contrats et son cash.
// Contrairement a /api/tracking (une ligne par evenement, dates par evenement),
// ici tout est rattache au lead et date du jour de CAPTURE : c'est ce qui
// permet de comparer des cohortes de meme anciennete et de repondre a
// « le score predit-il les ventes ? ».
//
// Regles (identiques au rapport d'efficacite du scoring, 2026-12-18) :
//   - calls comptes : Closing + Rattrapage (Diagnostic sans prefixe SETTER-),
//     jamais les calls de setting synthetiques ;
//   - SIGNATURE = au moins un contrat non annule lie au lead ;
//   - VENTE = au moins 1 euro recu sur les contrats du lead ;
//   - contrats relies au lead par l'ID contact iClosed (CONTRATS.iClosed Contact ID).
//
// Lecture seule. Le jeton Airtable ne quitte jamais le serveur.

const BASE_ID = "appL3hZhYJwCADFHm";
const TABLE_LEADS = "tblFfUo3I4ihrQmzr";
const TABLE_CALL_BOOKED = "tblaY2J8SD0grDEOK";
const TABLE_CONTRATS = "tbl3SDo8VkXxXdzdA";

const CHAMPS_LEADS = {
  fldaUTHkR9vloCz2e: "capteLe",
  fldPsYc33WNxnbJx5: "source",
  fldllUNg0J5M1xIhb: "canal",
  fldGQUwkMl7QTDgQP: "produit",
  fldZdsEwaqcwqjqtg: "utmSource",
  fldptIrzRFTSHlI97: "utmCampaign",
  fldSuIDEn4U2QuUPv: "utmContent",
  fldQCGMkmpVKjia2f: "utmTerm",
  fldPQJPP97FujIbNm: "contactId",
  fldexPSPUGR3eMvEw: "score", // Lead score (0-100)
  flduJCaLfOwHf98JH: "classe", // "A - Lead chaud" ... "D - Froid"
};

const CHAMPS_CALL_BOOKED = {
  fldLSlGP0yarBWZB8: "contactId",
  fldUxmqK72q9MWwJe: "statut", // Confirme / Annule / Honore / No-show
  fldFPd5SGaSFfImIE: "typeAppel",
  fldhiaObnPFQjPioa: "bookingId", // prefixe "SETTER-" = call de setting synthetique
};

const CHAMPS_CONTRATS = {
  fldrEV0uK4ZS1vwiC: "contactId", // iClosed Contact ID
  fldIiqgAqlAgzvs2L: "produit",
  fldTBSFvLGbiZKter: "typeContrat", // Prestation / Abonnement
  fldz1nshv9SfQLn04: "montantTotal",
  fldcExyrANUkkgBP5: "montantRecu",
  fldy8OIvfHdsHTCCm: "caNet", // net recu apres remboursements
  fldjHO9Feh6daNVbg: "statutContrat",
};

function valeur(brut) {
  if (brut === undefined || brut === null) return null;
  if (Array.isArray(brut)) return brut.map((v) => (v && v.name !== undefined ? v.name : v)).join(", ");
  if (typeof brut === "object" && brut.name !== undefined) return brut.name;
  return brut;
}

// Jour AAAA-MM-JJ en heure de Paris (meme regle que /api/tracking).
function jourParis(brut) {
  if (!brut) return null;
  const s = String(brut);
  if (s.length <= 10) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

async function lireTable(token, tableId, champs) {
  const lignes = [];
  let offset;
  do {
    const url = new URL(`https://api.airtable.com/v0/${BASE_ID}/${tableId}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("returnFieldsByFieldId", "true");
    Object.keys(champs).forEach((id) => url.searchParams.append("fields[]", id));
    if (offset) url.searchParams.set("offset", offset);
    const reponse = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!reponse.ok) throw new Error(`Airtable a répondu ${reponse.status} : ${await reponse.text()}`);
    const donnees = await reponse.json();
    for (const enr of donnees.records) {
      const ligne = { _id: enr.id };
      for (const [id, nom] of Object.entries(champs)) ligne[nom] = valeur(enr.fields[id]);
      lignes.push(ligne);
    }
    offset = donnees.offset;
  } while (offset);
  return lignes;
}

// L'ID contact arrive en nombre (parfois en texte) : on le normalise en texte.
const cleContact = (v) => (v === null || v === undefined || v === "" ? null : String(Math.trunc(Number(v))));

const estRattrapage = (r) =>
  r.typeAppel === "Rattrapage" || (r.typeAppel === "Diagnostic" && !String(r.bookingId || "").startsWith("SETTER-"));
const estCallDeVente = (r) => r.typeAppel === "Closing" || estRattrapage(r);

export default async function handler(req, res) {
  const token = process.env.AIRTABLE_TOKEN;
  if (!token) {
    return res.status(500).json({
      erreur: "AIRTABLE_TOKEN absent. Ajoute-le dans Vercel → Settings → Environment Variables, puis redéploie.",
    });
  }

  try {
    const [leadsBrut, callsBrut, contratsBrut] = await Promise.all([
      lireTable(token, TABLE_LEADS, CHAMPS_LEADS),
      lireTable(token, TABLE_CALL_BOOKED, CHAMPS_CALL_BOOKED),
      lireTable(token, TABLE_CONTRATS, CHAMPS_CONTRATS),
    ]);

    // Calls par contact (Closing + Rattrapage uniquement).
    const callsParContact = new Map();
    for (const c of callsBrut) {
      if (!estCallDeVente(c)) continue;
      const k = cleContact(c.contactId);
      if (!k) continue;
      if (!callsParContact.has(k)) callsParContact.set(k, []);
      callsParContact.get(k).push(c);
    }

    // Contrats par contact (les annules ne comptent pas).
    const contratsParContact = new Map();
    for (const k of contratsBrut) {
      if (k.statutContrat === "Annulé") continue;
      const c = cleContact(k.contactId);
      if (!c) continue;
      if (!contratsParContact.has(c)) contratsParContact.set(c, []);
      contratsParContact.get(c).push(k);
    }

    // Un contact peut avoir plusieurs lignes LEADS : calls et contrats ne sont
    // rattaches qu'a la plus ancienne (pas de double comptage).
    const premiere = new Map();
    for (const l of leadsBrut) {
      const k = cleContact(l.contactId);
      if (!k) continue;
      const jour = jourParis(l.capteLe) || "9999";
      if (!premiere.has(k) || jour < premiere.get(k).jour) premiere.set(k, { jour, id: l._id });
    }

    const leads = leadsBrut.map((l) => {
      const k = cleContact(l.contactId);
      const porteur = k && premiere.get(k) && premiere.get(k).id === l._id;
      const calls = porteur ? callsParContact.get(k) || [] : [];
      const contrats = porteur ? contratsParContact.get(k) || [] : [];
      const compte = (s) => calls.filter((c) => c.statut === s).length;
      const cash = contrats.reduce((t, c) => t + (c.caNet || 0), 0);
      const recu = contrats.reduce((t, c) => t + (c.montantRecu || 0), 0);
      const classe = l.classe ? String(l.classe).trim().charAt(0).toUpperCase() : "";
      return {
        jour: jourParis(l.capteLe),
        canal: l.canal || "",
        source: l.source || "",
        produit: l.produit || "",
        utmSource: l.utmSource || "",
        utmCampaign: l.utmCampaign || "",
        utmContent: l.utmContent || "",
        utmTerm: l.utmTerm || "",
        score: typeof l.score === "number" ? l.score : null,
        classe: "ABCD".includes(classe) ? classe : "",
        // Calls (leur volume ; les taux sont calcules cote page, comme Sales Team).
        pris: calls.length,
        annules: compte("Annulé"),
        honores: compte("Honoré"),
        noShow: compte("No-show"),
        aVenir: compte("Confirmé"),
        // Contrats.
        signature: contrats.length > 0 ? 1 : 0,
        vente: recu > 0 ? 1 : 0,
        ca: contrats.reduce((t, c) => t + (c.montantTotal || 0), 0), // contracte
        cash, // encaisse net
        achats: contrats.map((c) => ({
          produit: c.produit || "",
          type: c.typeContrat || "",
          montant: c.montantTotal || 0,
          cash: c.caNet || 0,
        })),
      };
    });

    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json({
      genereLe: new Date().toISOString(),
      nbLeads: leads.length,
      nbScores: leads.filter((l) => l.classe).length,
      leads,
    });
  } catch (erreur) {
    return res.status(502).json({ erreur: String(erreur.message || erreur) });
  }
}
