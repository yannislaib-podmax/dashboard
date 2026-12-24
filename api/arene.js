// Fonction serveur — Arène PodMax (classement public des equipes payees au resultat).
//
// Page publique /arene.html : operateurs studio, closers, setters, cold callers.
// Tout est calcule depuis Airtable (jamais de Sheet) et renvoye sous forme de LIGNES
// d'evenements anonymes (aucun nom de client, aucun contact) : le classement par
// periode (semaine, mois, mois dernier, perso) se fait cote page.
//
// Regles de remuneration (decision Yannis du 2026-12-03) :
//  - Setter prequalif (Simon) : 10 EUR par call PRESENT qu'il a prequalifie ; un seul payeur par call
//    (30 EUR au setter optin si c'est lui qui a declenche le booking, sinon 10 EUR au prequalif).
//  - Operateurs studio, setters, cold callers : 30 EUR par call PRESENT (statut
//    "Honore"), valides des que le call est honore. Calls de type Closing ou
//    Rattrapage uniquement (memes regles que api/sales-team.js).
//  - Closers : par contrat NOUVEAU de type Prestation, daté a la SIGNATURE, selon
//    le pack : Scale 300, Test 225, Essentiel 130 EUR. Le gain est PROJETE a la
//    signature et VALIDE quand le contrat est solde en totalite.
//    + Media Buying (option ou contrat seul) : 100 EUR par contrat, sur la 1re echeance uniquement, validee quand elle est soldee (pas sur la suite de l'abonnement).
//
// Attribution :
//  - Operateur studio : lien iClosed personnalise (utm_campaign=operateur, medium
//    affiliation ou canal "Operateur"), utm_content = prenom de l'operateur.
//  - Cold caller : utm_medium=cold_call, utm_content = prenom du caller.
//  - Setter : le LEAD du contact porte un Setter ; le call honore du meme
//    contactId lui est credite (meme logique que l'onglet Setting du dashboard).
//  - Closer : closer du premier call lie au contrat (comme sales-team.js).
//  - Objectif d'equipe closers : cash RECU dans le mois (table PAIEMENTS, date du paiement) sur ces memes contrats ;
//    part de chacun = objectif / nombre de closers actifs (call de vente honore sur les 30 derniers jours).
//
// Le jeton Airtable ne quitte jamais le serveur (AIRTABLE_TOKEN, Vercel).

const BASE_ID = "appL3hZhYJwCADFHm";
const TABLE_LEADS = "tblFfUo3I4ihrQmzr";
const TABLE_CALL_BOOKED = "tblaY2J8SD0grDEOK";
const TABLE_CONTRATS = "tbl3SDo8VkXxXdzdA";
const TABLE_PAIEMENTS = "tblUodmImuM0egrdk";

const TARIF_CALL = 30;
const TARIF_PREQUALIF = 10; // setter prequalif (Simon) : 10 EUR par call present, 30 EUR pour le setter optin / no-show
const TARIF_PACK = { scale: 300, test: 225, essentiel: 130 };
const TARIF_MEDIA_BUYING = 100; // par contrat Media Buying, sur le 1er paiement uniquement

// Prenoms affiches avec accent / casse particuliere (cle = prenom normalise).
const AFFICHAGE = { jose: "José", seidi: "Seidi" };

const CHAMPS_LEADS = {
  fldPQJPP97FujIbNm: "contactId",
  fldrhu8o1b2Oroz5b: "setter",
  fldsTCF9f3IolFvV1: "dateAssignation", // moment ou le setter s'est assigne le lead (iClosed)
};

const CHAMPS_CALLS = {
  fldhiaObnPFQjPioa: "bookingId",
  fldLSlGP0yarBWZB8: "contactId",
  fld1oLvpPAWeppnwM: "jourRdvDt",
  fldFPd5SGaSFfImIE: "typeAppel",
  fldbZUTmmr0Nc2N7B: "closer",
  fldUxmqK72q9MWwJe: "statut",
  fldOrfHds1MiMVehg: "prisLe", // moment ou le call a ete pris (booking)
  fldyUeNX457ZW6J75: "prequalifiePar", // setter prequalif (ex. Simon), ecrit par le scenario Make "Setter assigne"
  fldKOzi8a88A3EQ7O: "motif", // FOLLOW_UP_SCHEDULE = le prospect doit etre relance
  fldONsYE6GNJUI15C: "canal",
  fldMwFYDRawbXErDX: "utmMedium",
  fldSwOg00BaGNc9eH: "utmCampaign",
  fldTeh1hsGiPQGpN8: "utmContent",
  fldszCN4DEDuhjCzh: "contrats",
};

const CHAMPS_CONTRATS = {
  fldTBSFvLGbiZKter: "typeContrat",
  fldIiqgAqlAgzvs2L: "produit",
  fldzWxYVXBe3ZOqN5: "typeAchat",
  fldlhedw3iJNyAITQ: "dateSignature",
  fldz1nshv9SfQLn04: "montantTotal",
  fldcExyrANUkkgBP5: "montantRecu",
  fldjHO9Feh6daNVbg: "statutContrat",
  fldfDATKrrUGmTTFV: "closerContrat",
};

// Paiements : sert a l'objectif et au bonus des closers (cash RECU pendant le mois, a la date du paiement).
const CHAMPS_PAIEMENTS = {
  fldEOcNYA9u1DzLxR: "contrat",
  fldo1n4fRI9ZoLGeN: "recu",
  fldQTgnGDxV0v9wpr: "date",
  fldewT0l6tlK9RRpD: "rembourse",
  fldWJoZHWyeXsHNvM: "montant", // montant de l'echeance
  fldFI3itlnPWMt6Hn: "statutPaiement", // Paye / En attente / Impaye / Partiel / Rembourse / Annule
  fldn0PGI3k1IJJCjf: "datePaiement", // jour ou l'echeance a ete reglee
};

function valeur(brut) {
  if (brut === undefined || brut === null) return null;
  if (Array.isArray(brut)) return brut.map((v) => (v && v.name !== undefined ? v.name : v)).join(", ");
  if (typeof brut === "object" && brut.name !== undefined) return brut.name;
  return brut;
}

function jourParis(brut) {
  if (!brut) return null;
  const s = String(brut);
  if (s.length <= 10) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

// Prenom normalise : minuscules, sans accents, sans espaces. "José", "Jose " -> "jose".
function norm(s) {
  return String(s || "")
    .split(",")[0]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}
function affiche(n) {
  return AFFICHAGE[n] || n.charAt(0).toUpperCase() + n.slice(1);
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

// Une seule personne = un seul nom. « Team Podmax » et « Ramzi Closer » sont Ramzi ; le champ Closer des
// contrats ("Peline Closer") et celui des calls ("Peline YILMAZ") designent aussi la meme personne.
const NOM_CLOSER = {
  ramzi: "Ramzi",
  team: "Ramzi", // « Team Podmax »
  peline: "Peline YILMAZ",
  rayan: "Rayan AWIDA",
  ryan: "Ramzi", // décision Yannis : les signatures de Ryan Khelil comptent pour Ramzi (closers uniquement)
  thibault: "Thibault Ducloux",
  thibaut: "Thibault Ducloux",
  fabrice: "Fabrice wamba",
};
function nomCloser(brut) {
  // Deux Hugo distincts : Jaillard et Roussel. Le nom de famille vient du call lie au contrat ; sans lui (champ Closer du
  // contrat = « Hugo Closer »), on garde « Hugo » plutot que de crediter la mauvaise personne.
  const texte = String(brut || "").toLowerCase();
  if (/^\s*hugo\b/.test(texte)) {
    if (texte.includes("roussel")) return "Hugo Roussel";
    if (texte.includes("jaillard")) return "Hugo Jaillard";
    return "Hugo";
  }
  const premier = norm(String(brut || "").trim().split(/\s+/)[0]);
  return NOM_CLOSER[premier] || String(brut || "").trim();
}

function packDe(produit) {
  const p = String(produit || "").toLowerCase();
  if (p.includes("pack scale")) return "scale";
  if (p.includes("pack test")) return "test";
  if (p.includes("pack essentiel")) return "essentiel";
  return null;
}

// Noms des cold callers EXACTEMENT comme dans le dash (onglets du Sheet cold call, via la web app Apps Script).
// Cle de rattachement = slug de (utm || nom d'onglet), identique a ccSlug() du dash. Si le Sheet est
// indisponible, on retombe sur le prenom de l'utm_content (comportement precedent).
const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
async function nomsCallersSheet() {
  const url = process.env.OUTBOUND_SHEET_URL;
  const jeton = process.env.OUTBOUND_SHEET_TOKEN;
  const noms = new Map();
  if (!url || !jeton) return noms;
  try {
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(`${url}?token=${encodeURIComponent(jeton)}`, { redirect: "follow", signal: ctrl.signal });
    clearTimeout(minuteur);
    const d = JSON.parse(await r.text());
    for (const c of d.callers || []) noms.set(slug(c.utm || c.caller), c.caller);
  } catch {
    // Sheet lent ou indisponible : repli sur l'utm_content.
  }
  return noms;
}

export default async function handler(req, res) {
  const token = process.env.AIRTABLE_TOKEN;
  if (!token) {
    return res.status(500).json({
      erreur: "AIRTABLE_TOKEN absent. Ajoute-le dans Vercel → Settings → Environment Variables, puis redéploie.",
    });
  }

  try {
    const [leads, calls, contrats, paiements, nomsCallers] = await Promise.all([
      lireTable(token, TABLE_LEADS, CHAMPS_LEADS),
      lireTable(token, TABLE_CALL_BOOKED, CHAMPS_CALLS),
      lireTable(token, TABLE_CONTRATS, CHAMPS_CONTRATS),
      lireTable(token, TABLE_PAIEMENTS, CHAMPS_PAIEMENTS),
      nomsCallersSheet(),
    ]);

    const setterDuContact = new Map();
    const assignationDuContact = new Map();
    for (const l of leads) {
      if (l.contactId != null && l.setter && !setterDuContact.has(l.contactId)) {
        setterDuContact.set(l.contactId, l.setter);
        assignationDuContact.set(l.contactId, l.dateAssignation ? Date.parse(l.dateAssignation) : NaN);
      }
    }

    const evenements = [];

    // 1) Calls PRESENTS (Honore) de vente : Closing / Rattrapage (ou ancien Diagnostic sans prefixe SETTER-).
    for (const c of calls) {
      if (c.statut !== "Honoré") continue;
      const estVente =
        c.typeAppel === "Closing" ||
        c.typeAppel === "Rattrapage" ||
        (c.typeAppel === "Diagnostic" && !String(c.bookingId || "").startsWith("SETTER-"));
      if (!estVente) continue;
      const date = jourParis(c.jourRdvDt);
      if (!date) continue;

      const medium = String(c.utmMedium || "").toLowerCase();
      const campagne = String(c.utmCampaign || "").toLowerCase();
      const prenom = norm(c.utmContent);

      if (prenom && medium.includes("cold_call")) {
        evenements.push({ equipe: "callers", personne: nomsCallers.get(slug(prenom)) || affiche(prenom), date, type: "show", gain: TARIF_CALL, valide: true });
      } else if (prenom && (campagne.includes("operateur") || medium.includes("affiliation") || c.canal === "Opérateur")) {
        evenements.push({
          equipe: "operateurs",
          personne: affiche(prenom),
          date,
          type: "show",
          gain: TARIF_CALL,
          valide: true,
        });
      }

      // Un seul payeur par call (30 EUR). Le setter paye est celui qui a declenche CE booking :
      //  1) le setter du lead (ex. Yacine) s'il etait assigne AVANT que le call soit pris (no-show recupere puis rebooke) ;
      //  2) sinon le setter prequalif ayant appele ce call (Simon) ;
      //  3) sinon le setter du lead (comportement historique).
      const setterLead = c.contactId != null ? setterDuContact.get(c.contactId) : null;
      const assigneLe = c.contactId != null ? assignationDuContact.get(c.contactId) : NaN;
      const priseLe = c.prisLe ? Date.parse(c.prisLe) : NaN;
      const leadAvant = setterLead && Number.isFinite(assigneLe) && Number.isFinite(priseLe) && assigneLe < priseLe;
      // Rémunération differente selon l'equipe : setter optin / no-show (Yacine) 30 EUR, setter prequalif (Simon) 10 EUR.
      if (!leadAvant && c.prequalifiePar && String(c.prequalifiePar).trim()) {
        evenements.push({ equipe: "prequalif", personne: String(c.prequalifiePar).trim(), date, type: "show", gain: TARIF_PREQUALIF, valide: true });
      } else {
        const setter = setterLead;
        if (setter) evenements.push({ equipe: "setters", personne: setter, date, type: "show", gain: TARIF_CALL, valide: true });
      }
    }

    // 2) Closers : contrats NOUVEAU / Prestation, packs Scale-Test-Essentiel, dates a la signature.
    const closerDuContrat = new Map();
    for (const c of calls) {
      if (!c.closer) continue;
      for (const id of String(c.contrats || "").split(", ").filter(Boolean)) {
        if (!closerDuContrat.has(id)) closerDuContrat.set(id, c.closer);
      }
    }
    let signaturesNonEncaissees = 0;
    let signeNonEncaisse = 0;
    const closerDesContratsEligibles = new Map(); // id contrat -> closer (contrats comptes dans l'Arène)
    for (const k of contrats) {
      if (k.typeAchat !== "NOUVEAU" || k.typeContrat !== "Prestation") continue;
      if (k.statutContrat === "Annulé" || k.statutContrat === "Remboursé") continue;
      // Règle 2026-12-08 : sans cash (montantRecu = 0) le contrat est signé non encaissé, pas une vente : aucun événement.
      if (!((k.montantRecu || 0) > 0)) {
        signaturesNonEncaissees += 1;
        signeNonEncaisse += k.montantTotal || 0;
        continue;
      }
      const pack = packDe(k.produit);
      const date = jourParis(k.dateSignature);
      if (!pack || !date) continue;
      const brut = closerDuContrat.get(k._id) || String(k.closerContrat || "").replace(/\s*Closer\s*$/i, "").trim();
      if (!brut || /\(CP\)/i.test(brut)) continue;
      const closer = nomCloser(brut);
      closerDesContratsEligibles.set(k._id, closer);
      const total = k.montantTotal || 0;
      const recu = k.montantRecu || 0;
      evenements.push({
        equipe: "closers",
        personne: closer,
        date,
        type: pack,
        gain: TARIF_PACK[pack],
        valide: total > 0 && recu >= total - 0.01, // valide au solde total du contrat
        paye: total > 0 ? Math.min(1, recu / total) : 0, // part deja encaissee (barre de projection)
        recu, // cash encaisse sur le contrat (objectif d'equipe en euros collectes, bonus closers)
      });
    }

    // 2 ter-bis) Media Buying (decision 2026-12-24) : 100 EUR par contrat Media Buying (option ou contrat seul), sur la 1re
    // echeance uniquement (pas sur la suite de l'abonnement). Meme logique que les packs : PROJETE a la signature (en attente),
    // VALIDE quand la 1re echeance DU CONTRAT Media Buying est soldee en totalite (le paiement du pack creatif ne compte pas).
    // Le cash de la 1re echeance entre dans les encaissements (objectif / bonus d'equipe) ; la suite de l'abonnement non.
    const echeancesDuContrat = new Map(); // id contrat -> echeances non annulees
    for (const p of paiements) {
      if (p.statutPaiement === "Annulé") continue;
      for (const id of String(p.contrat || "").split(", ").filter(Boolean)) {
        if (!echeancesDuContrat.has(id)) echeancesDuContrat.set(id, []);
        echeancesDuContrat.get(id).push(p);
      }
    }
    const cashMediaBuying = []; // 1re echeance de chaque contrat Media Buying : entre dans l'objectif / bonus d'equipe (pas la suite de l'abonnement)
    for (const k of contrats) {
      if (k.typeContrat !== "Abonnement" || !/media buying/i.test(String(k.produit || ""))) continue;
      if (k.statutContrat === "Annulé" || k.statutContrat === "Remboursé") continue;
      const premiere = (echeancesDuContrat.get(k._id) || []).sort((x, y) => String(jourParis(x.date) || "9").localeCompare(String(jourParis(y.date) || "9")))[0];
      const soldee = !!premiere && (Number(premiere.montant) || 0) > 0 && (Number(premiere.recu) || 0) - (Number(premiere.rembourse) || 0) >= (Number(premiere.montant) || 0) - 0.01;
      const date = (soldee && (jourParis(premiere.datePaiement) || jourParis(premiere.date))) || jourParis(k.dateSignature);
      if (!date) continue;
      const brut = closerDuContrat.get(k._id) || String(k.closerContrat || "").replace(/\s*Closer\s*$/i, "").trim();
      if (!brut || /\(CP\)/i.test(brut)) continue;
      const netPremiere = premiere ? (Number(premiere.recu) || 0) - (Number(premiere.rembourse) || 0) : 0;
      if (netPremiere > 0) cashMediaBuying.push({ personne: nomCloser(brut), date: jourParis(premiere.datePaiement) || jourParis(premiere.date) || date, montant: netPremiere });
      evenements.push({ equipe: "closers", personne: nomCloser(brut), date, type: "mediabuying", gain: TARIF_MEDIA_BUYING, valide: soldee, paye: soldee ? 1 : 0, recu: 0 });
    }

    // 2 bis) Encaissements des closers : cash RECU (net des remboursements), date = date du paiement.
    // Base de l'objectif d'equipe et du bonus : on ne compte que l'argent effectivement recu pendant le mois,
    // sur les memes contrats que les commissions (NOUVEAU / Prestation / packs).
    const encaissements = [];
    for (const p of paiements) {
      const date = jourParis(p.date);
      const net = (Number(p.recu) || 0) - (Number(p.rembourse) || 0);
      if (!date || net <= 0) continue;
      for (const id of String(p.contrat || "").split(", ").filter(Boolean)) {
        const closer = closerDesContratsEligibles.get(id);
        if (closer) {
          encaissements.push({ personne: closer, date, montant: net });
          break;
        }
      }
    }

    for (const c of cashMediaBuying) encaissements.push(c);

    // 2 ter) Closers actifs = au moins un call de vente honore comme closer sur les 30 derniers jours.
    // Sert a repartir l'objectif d'equipe (part = objectif / nombre de closers actifs).
    const jourJ = jourParis(new Date().toISOString());
    const limiteActifs = new Date(jourJ + "T00:00:00Z");
    limiteActifs.setUTCDate(limiteActifs.getUTCDate() - 30);
    const limiteTxt = limiteActifs.toISOString().slice(0, 10);
    const actifs = new Set();
    for (const c of calls) {
      if (c.statut !== "Honoré" || !c.closer || /\(CP\)/i.test(c.closer)) continue;
      if (c.typeAppel !== "Closing" && c.typeAppel !== "Rattrapage") continue;
      const date = jourParis(c.jourRdvDt);
      if (date && date >= limiteTxt && date <= jourJ) actifs.add(nomCloser(c.closer));
    }

    // 3) Follow-ups a relancer : calls de vente honores, motif FOLLOW_UP_SCHEDULE, sans contrat signe
    // (ni sur ce call, ni sur un autre call du meme contact). Aucune donnee de prospect n'est renvoyee.
    const contactsAvecContrat = new Set();
    for (const c of calls) {
      if (c.contactId != null && String(c.contrats || "").trim()) contactsAvecContrat.add(c.contactId);
    }
    const followups = [];
    for (const c of calls) {
      if (c.statut !== "Honoré" || !c.closer) continue;
      if (String(c.motif || "").toUpperCase() !== "FOLLOW_UP_SCHEDULE") continue;
      if (String(c.contrats || "").trim()) continue;
      if (c.contactId != null && contactsAvecContrat.has(c.contactId)) continue;
      const date = jourParis(c.jourRdvDt);
      if (date) followups.push({ personne: nomCloser(c.closer), date });
    }

    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json({
      genereLe: new Date().toISOString(),
      tarifs: { call: TARIF_CALL, prequalif: TARIF_PREQUALIF, pack: TARIF_PACK, mediaBuying: TARIF_MEDIA_BUYING },
      aujourdhui: jourParis(new Date().toISOString()),
      evenements,
      signaturesNonEncaissees,
      signeNonEncaisse,
      encaissements,
      closersActifs: [...actifs].sort(),
      followups,
    });
  } catch (erreur) {
    return res.status(502).json({ erreur: String(erreur.message || erreur) });
  }
}
