// Fonction serveur — Sales Team PodMax (Closing + Setting).
//
// Lit CALL BOOKED et LEADS (base HQ PODMAX AGENCY) pour piloter la performance
// individuelle de l'équipe de vente :
//  - Closing : les calls Closing de CALL BOOKED, par Closer (qui décroche R1,
//    R2... et combien ça rapporte).
//  - Setting : les leads assignés à un Setter, qui recouvrent deux familles
//    bien distinctes (décision du 2026-10-04) :
//      Famille 1 — Base de données : le setter s'assigne un vieux contact
//      iClosed jamais passé par le funnel (jamais disqualifié), l'appelle
//      lui-même et enregistre l'issue via le scénario "Issue d'appel
//      Diagnostic/Setting" (7688084), qui crée une ligne CALL BOOKED
//      synthétique dont le Booking ID commence par "SETTER-" (pas de vraie
//      réservation iClosed). Objectif : le taux de transfo direct en appel
//      de Closing booké.
//      Famille 2 — Rattrapage : le lead a été disqualifié par le funnel
//      normal, puis a lui-même réservé un vrai call Diagnostic (Booking ID
//      standard, pas de préfixe "SETTER-") que le setter traite. Objectif :
//      le taux de rattrapage, c'est-à-dire la part de ces disqualifiés qui
//      finissent quand même par booker un call de Closing grâce au setter.
//    On distingue les deux uniquement par le Booking ID du call Diagnostic
//    (préfixe "SETTER-" = Famille 1, sinon Famille 2) — c'est le seul signal
//    stable dans le temps (le Statut du lead change après coup, lui).
//
// Lignes brutes renvoyées (comme /api/tracking.js) : l'agrégation par
// closer/setter et par période se fait côté app.js, pour rester cohérente
// avec le filtre période global du dashboard. iClosed Contact ID est renvoyé
// sur les leads ET les calls pour permettre de relier un call Diagnostic à un
// éventuel call Closing du même contact (le "taux de transfo"/"rattrapage").
//
// Le jeton Airtable ne quitte jamais le serveur (AIRTABLE_TOKEN, Vercel).

const BASE_ID = "appL3hZhYJwCADFHm";
const TABLE_LEADS = "tblFfUo3I4ihrQmzr";
const TABLE_CALL_BOOKED = "tblaY2J8SD0grDEOK";

const CHAMPS_LEADS = {
  fldaUTHkR9vloCz2e: "capteLe",
  fldPQJPP97FujIbNm: "contactId",
  fldrhu8o1b2Oroz5b: "setter",
  fldE9CLUd3f08MQri: "statut",
  fldsTCF9f3IolFvV1: "dateAssignation",
  fldreiHMlZQd2xHX3: "nbCallsBookes",
  fldIV8czAyl8PtCln: "dateContacte", // passage au stage "Contacted" iClosed (scenario Make 8068615)
  fldEGieq4LaubJ0Pv: "stage", // stage iClosed ACTUEL du lead (ex. "Follow-Up Scheduled"), ecrase a chaque changement (scenario Make 8068615)
  // Qualification du lead : alimente les filtres Canal / Produit / Source de la barre.
  fldPsYc33WNxnbJx5: "source",
  fldllUNg0J5M1xIhb: "canal",
  fldGQUwkMl7QTDgQP: "produit",
};

const CHAMPS_CALL_BOOKED = {
  fldhiaObnPFQjPioa: "bookingId",
  fldLSlGP0yarBWZB8: "contactId",
  fld1oLvpPAWeppnwM: "jourRdvDt", // Date du rendez-vous — jour réel de l'appel
  fldOrfHds1MiMVehg: "prisLe",
  fldFPd5SGaSFfImIE: "typeAppel", // Closing / Diagnostic
  fldbZUTmmr0Nc2N7B: "closer",
  fldGgYg63q8hUIzqK: "setter",
  fldUxmqK72q9MWwJe: "statut", // Confirmé / Annulé / Honoré / No-show
  fldIJJbmVTPBFHt1o: "issue",
  fldKOzi8a88A3EQ7O: "motif", // motif iClosed du call : ADMIN_CANCELLED = annule par le closer, CONTACT_CANCELLED = annule par le prospect
  fldGrEX8JoVHL2wbD: "rangR",
  fldyUeNX457ZW6J75: "prequalifiePar", // setter prequalif (ex. Simon) : rempli par Make 7687396 quand il s'assigne dans iClosed
  fldyS2Q5hyZQ13IAK: "datePrequalif", // moment exact de la prequalif (= assignation iClosed)
  fldMwFYDRawbXErDX: "utmMedium", // choix multiple ; « cold_call » = call issu du cold call (hors perimetre du setter prequalif)
  fld1GgVHXLLo54h8s: "montant",
  fldG440Cf4HAIkHEk: "source",
  fldONsYE6GNJUI15C: "canal",
  fldChsnbeVQFDCmjy: "produit",
  fldS2brPeHHyuCRf3: "present", // formule 0/1
  fldHub4Sw3d9ZiEzC: "conclu", // formule 0/1 (Honoré ou No-show)
  fldwA9cRx6qHqForP: "vente", // formule 0/1 (iClosed, plus utilisee : voir contrats)
  fldszCN4DEDuhjCzh: "contrats", // lien -> CONTRATS (ids), source unique des ventes et du CA
  fld7x3h5tgCtHY8Lc: "prospect", // nom du prospect (listes nominatives : leads a relancer, outcomes a renseigner)
};

// Ventes et CA (decision 2026-10-05) : une seule source, les CONTRATS. Un call
// est une vente s'il est rattache (lien CALL BOOKED -> CONTRATS) a un contrat
// signe, et son CA est le montant de ce contrat. iClosed ne sert plus qu'a
// compter les calls, la presence et les no-shows. Tous les contrats comptent,
// abonnements compris (montant = 1er mois).
const TABLE_CONTRATS = "tbl3SDo8VkXxXdzdA";
const CHAMPS_CONTRATS = {
  fldCzfvguNxkUzm83: "idContrat", // ex. PMA-2026-0046-NOM-PRENOM-SOCIETE-ADS-C1 : sert a nommer le client dans la liste « a encaisser »
  fldTBSFvLGbiZKter: "typeContrat", // Abonnement / Prestation
  fldz1nshv9SfQLn04: "montantTotal",
  fldlhedw3iJNyAITQ: "dateSignature",
  fldm0apf8f0JU1AIF: "clients", // lien CONTRATS -> CLIENTS (ids joints par ", ")
  fldjHO9Feh6daNVbg: "statutContrat", // Annulé = exclu du reste à encaisser
  fldcExyrANUkkgBP5: "montantRecu", // rollup : total reçu (avant remboursement)
  fldy8OIvfHdsHTCCm: "caNet", // CA net = montant recu - rembourse (encaisse AVANT frais plateforme)
  fldzWxYVXBe3ZOqN5: "typeAchat", // NOUVEAU / RENOUVELLEMENT / ADDITIONNEL : le cycle de vente ne se mesure que sur le 1er achat
};

// Nombre de jours entre deux dates AAAA-MM-JJ (null si l'une manque ; jamais negatif).
function joursEntre(debut, fin) {
  if (!debut || !fin) return null;
  const a = Date.parse(`${String(debut).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(fin).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.max(0, Math.round((b - a) / 86400000));
}

// L'Intake ne relie au call que le contrat principal : on y ajoute les contrats
// du meme client signes le meme jour (ex. abonnement Media Buying pris en
// option avec un pack). Une seule vente, montant = somme des contrats.
function contratsAvecFreres(contratsBrut) {
  const parId = new Map(contratsBrut.map((k) => [k._id, k]));
  const parClientJour = new Map();
  const cle = (idClient, k) => `${idClient}|${String(k.dateSignature || "").slice(0, 10)}`;
  for (const k of contratsBrut) {
    for (const idClient of String(k.clients || "").split(", ").filter(Boolean)) {
      const c = cle(idClient, k);
      if (!parClientJour.has(c)) parClientJour.set(c, []);
      parClientJour.get(c).push(k._id);
    }
  }
  return (idsLies) => {
    const ids = new Set();
    for (const id of idsLies) {
      const k = parId.get(id);
      if (!k) continue;
      ids.add(id);
      for (const idClient of String(k.clients || "").split(", ").filter(Boolean)) {
        for (const frere of parClientJour.get(cle(idClient, k)) || []) ids.add(frere);
      }
    }
    return [...ids];
  };
}

function valeur(brut) {
  if (brut === undefined || brut === null) return null;
  if (Array.isArray(brut)) {
    return brut.map((v) => (v && v.name !== undefined ? v.name : v)).join(", ");
  }
  if (typeof brut === "object" && brut.name !== undefined) return brut.name;
  return brut;
}

// Jour AAAA-MM-JJ en heure de Paris (Airtable renvoie l'UTC : un evenement a
// 00h30 a Paris tomberait la veille). Meme regle que api/tracking.js.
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

    const reponse = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!reponse.ok) {
      const detail = await reponse.text();
      throw new Error(`Airtable a répondu ${reponse.status} : ${detail}`);
    }

    const donnees = await reponse.json();

    for (const enr of donnees.records) {
      const ligne = { _id: enr.id };
      for (const [id, nom] of Object.entries(champs)) {
        ligne[nom] = valeur(enr.fields[id]);
      }
      lignes.push(ligne);
    }

    offset = donnees.offset;
  } while (offset);

  return lignes;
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
    const [leadsBrut, callsBrut, contratsBrut] = await Promise.all([
      lireTable(token, TABLE_LEADS, CHAMPS_LEADS),
      lireTable(token, TABLE_CALL_BOOKED, CHAMPS_CALL_BOOKED),
      lireTable(token, TABLE_CONTRATS, CHAMPS_CONTRATS),
    ]);

    // Montant par contrat (abonnements compris : montant = 1er mois).
    const montantContrat = new Map(contratsBrut.map((k) => [k._id, k.montantTotal || 0]));
    // Encaisse (avant frais) par contrat : montant recu moins rembourse. Rattache a la date de signature, comme le contracte.
    const encaisseContrat = new Map(contratsBrut.map((k) => [k._id, k.caNet || 0]));

    // Contrats lies a un call.
    const etendre = contratsAvecFreres(contratsBrut);
    // Contacts dont les ventes ne comptent pas dans la sales team (decision 2026-12-15) : vente conclue hors closers actifs.
    // Terry Moubamba (5446883) : call d'origine Ryan Khelil, contrats portes par Ramzi. A retirer d'ici si la regle change.
    const CONTACTS_HORS_SALES_TEAM = new Set([5446883]);
    const liensContrats = (c) => (CONTACTS_HORS_SALES_TEAM.has(c.contactId) ? [] : etendre(String(c.contrats || "").split(", ").filter(Boolean)));
    // Regle 2026-12-08 : une VENTE = au moins un contrat du groupe avec du cash collecte (montantRecu > 0).
    const recuContrat = new Map(contratsBrut.map((k) => [k._id, k.montantRecu || 0]));
    const groupeEncaisse = (ids) => ids.some((id) => (recuContrat.get(id) || 0) > 0);
    const estVente = (c) => groupeEncaisse(liensContrats(c));

    const leads = leadsBrut
      .filter((l) => l.setter) // un lead jamais assigné à un setter n'a rien à faire ici
      .map((l) => ({
        jour: jourParis(l.capteLe),
        jourAssignation: jourParis(l.dateAssignation),
        jourContacte: jourParis(l.dateContacte),
        // Horodatages bruts (ISO) pour la réactivité du setter : délai capture → premier contact.
        capteIso: l.capteLe || null,
        contacteIso: l.dateContacte || null,
        stage: l.stage || null,
        contactId: l.contactId ?? null,
        setter: l.setter,
        statut: l.statut,
        nbCallsBookes: l.nbCallsBookes || 0,
        source: l.source,
        canal: l.canal,
        produit: l.produit,
      }));

    // Stock de leads actuellement au stage iClosed "Follow-Up Scheduled", AVEC ou SANS setter
    // assigne (la carte Setting est un etat courant, pas une cohorte d'assignation).
    const followUps = leadsBrut
      .filter((l) => /follow[\s-]*up/i.test(l.stage || ""))
      .map((l) => ({ setter: l.setter || null, source: l.source, canal: l.canal, produit: l.produit }));

    // Premiere issue setter ("SETTER-...") par contact : un call Rattrapage pris APRES est un
    // call du Setting, pas de l'acquisition (decision 2026-10-31). Il n'est plus "Rattrapage"
    // (viaSetting = true) : le front le compte dans le Setting uniquement.
    const premiereIssueSetter = new Map();
    for (const c of callsBrut) {
      if (c.contactId == null || c.typeAppel !== "Diagnostic" || !String(c.bookingId || "").startsWith("SETTER-")) continue;
      const t = String(c.prisLe || "");
      if (!premiereIssueSetter.has(c.contactId) || t < premiereIssueSetter.get(c.contactId)) premiereIssueSetter.set(c.contactId, t);
    }
    // Cycle de vente (en jours) : 1er RDV pris du contact (ou capture du lead) -> signature du contrat.
    // Mesure uniquement sur un 1er achat (Type d'achat NOUVEAU) et si le contact est identifie.
    const premierRdvContact = new Map();
    for (const c of callsBrut) {
      if (c.contactId == null || !c.prisLe) continue;
      const j = jourParis(c.prisLe);
      if (!premierRdvContact.has(c.contactId) || j < premierRdvContact.get(c.contactId)) premierRdvContact.set(c.contactId, j);
    }
    const captureContact = new Map();
    for (const l of leadsBrut) {
      if (l.contactId == null || !l.capteLe) continue;
      const j = jourParis(l.capteLe);
      if (!captureContact.has(l.contactId) || j < captureContact.get(l.contactId)) captureContact.set(l.contactId, j);
    }
    const cycleDe = (c) => {
      const ids = liensContrats(c);
      if (!ids.length || c.contactId == null) return { cycleRdv: null, cycleLead: null };
      const ks = ids.map((id) => contratsBrut.find((k) => k._id === id)).filter(Boolean);
      if (!ks.some((k) => k.typeAchat === "NOUVEAU")) return { cycleRdv: null, cycleLead: null };
      // Regle 2026-12-08 : pas de cycle de vente sans cash collecte (signe non encaisse = pas une vente).
      if (!ks.some((k) => (k.montantRecu || 0) > 0)) return { cycleRdv: null, cycleLead: null };
      const sig = ks.map((k) => String(k.dateSignature || "").slice(0, 10)).filter(Boolean).sort()[0];
      return {
        cycleRdv: joursEntre(premierRdvContact.get(c.contactId), sig),
        cycleLead: joursEntre(captureContact.get(c.contactId), sig),
      };
    };
    const callsBrutRetenus = callsBrut.filter((c) => c.typeAppel === "Closing" || c.typeAppel === "Diagnostic" || c.typeAppel === "Rattrapage");
    const calls = callsBrutRetenus
      .map((c) => {
        // Rattrapage = call de VENTE (prospect disqualifie remis devant l'equipe closer), memes rangs que le
        // Closing. Type "Rattrapage", ou ancien type "Diagnostic" sans prefixe "SETTER-" (historique).
        const rattrapageBrut = c.typeAppel === "Rattrapage" || (c.typeAppel === "Diagnostic" && !String(c.bookingId || "").startsWith("SETTER-"));
        const viaSetting =
          rattrapageBrut && c.contactId != null && premiereIssueSetter.has(c.contactId) && premiereIssueSetter.get(c.contactId) <= String(c.prisLe || "");
        const rattrapage = rattrapageBrut && !viaSetting;
        return {
          jour: jourParis(c.jourRdvDt),
          // Jour ou la ligne a ete creee (prise du RDV / saisie de l'issue par le setter) : sert a dater
          // les contacts travailles par un setter sans ligne LEADS assignee.
          jourPris: jourParis(c.prisLe),
          // Prequalif (setter qui appelle chaque call booke pour le confirmer) : horodatage exact du booking et de la
          // prequalif (assignation iClosed de Simon, ecrite par Make 7687396). Les lignes SETTER- ne sont pas des bookings reels.
          prisLeIso: c.prisLe || null,
          datePrequalif: c.datePrequalif || null,
          prequalifiePar: c.prequalifiePar || null,
          coldCall: /cold/i.test(String(c.utmMedium || "")),
          bookingReel: !String(c.bookingId || "").startsWith("SETTER-"),
          contactId: c.contactId ?? null,
          // "Diagnostic" = call de SETTING uniquement (Booking ID "SETTER-"). Le Rattrapage garde son propre type.
          typeAppel: viaSetting ? "Setting" : rattrapage ? "Rattrapage" : c.typeAppel,
          rattrapage,
          viaSetting,
          // Famille 1 (base de donnees, auto-assignation du setter) : calls Diagnostic uniquement ; null sinon.
          famille: c.typeAppel === "Diagnostic" && !rattrapage ? 1 : null,
          closer: c.closer,
          // Le champ Setter n'est rempli que par les issues saisies par le setter lui-meme (SETTER-...).
          setter: c.setter || null,
          statut: c.statut,
          prospect: c.prospect || null,
          issue: c.issue,
          motif: c.motif || null,
          rangR: c.rangR,
          montant: estVente(c) ? liensContrats(c).reduce((t, id) => t + montantContrat.get(id), 0) : 0,
          encaisse: estVente(c) ? liensContrats(c).reduce((t, id) => t + (encaisseContrat.get(id) || 0), 0) : 0,
          // SIGNATURE (contrat cree) vs VENTE (au moins 1 euro encaisse) : regle 2026-12-08.
          signature: liensContrats(c).length > 0 ? 1 : 0,
          signeNonEncaisse: !estVente(c) ? liensContrats(c).reduce((t, id) => t + montantContrat.get(id), 0) : 0,
          source: c.source,
          canal: c.canal,
          produit: c.produit,
          present: c.present || 0,
          conclu: c.conclu || 0,
          vente: estVente(c) ? 1 : 0,
          ...cycleDe(c),
        };
      });

    // Ventes datees a la SIGNATURE du contrat (decision 2026-11-24) : la vue Closing compte les ventes, le CA contracte
    // et le CA encaisse le jour ou le contrat est signe, pas le jour du call. La vente reste rattachee a son call (type
    // Closing/Rattrapage, closer, rang). Un contrat n'est compte qu'une fois (1er call chronologique qui le porte).
    // Les ventes directes (contrat sans call) n'y figurent pas.
    const parIdContrat = new Map(contratsBrut.map((k) => [k._id, k]));
    const reclames = new Set();
    const ventes = [];
    const signaturesNonEncaissees = [];
    callsBrutRetenus
      .map((brut, i) => ({ brut, ligne: calls[i] }))
      .sort((a, b) => String(a.brut.jourRdvDt || "").localeCompare(String(b.brut.jourRdvDt || "")))
      .forEach(({ brut, ligne }) => {
        const ids = liensContrats(brut).filter((id) => !reclames.has(id));
        if (!ids.length) return;
        ids.forEach((id) => reclames.add(id));
        const ks = ids.map((id) => parIdContrat.get(id)).filter(Boolean);
        const signature = ks.map((k) => String(k.dateSignature || "").slice(0, 10)).filter(Boolean).sort()[0];
        if (!signature) return;
        if (!groupeEncaisse(ids)) {
          // Signe non encaisse : ni vente, ni CA contracte/encaisse. Trace a part (meme grain que les ventes).
          signaturesNonEncaissees.push({
            ...ligne,
            jour: signature,
            venteSeule: true,
            statut: "Signe non encaisse",
            issue: null,
            motif: null,
            present: 0,
            conclu: 0,
            vente: 0,
            signature: 1,
            montant: 0,
            encaisse: 0,
            signeNonEncaisse: ks.reduce((t, k) => t + (k.montantTotal || 0), 0),
          });
          return;
        }
        ventes.push({
          ...ligne,
          jour: signature,
          // Ligne de vente seule : ni RDV, ni present, ni statut de call.
          venteSeule: true,
          statut: "Vente",
          issue: null,
          motif: null,
          present: 0,
          conclu: 0,
          vente: 1,
          signature: 1,
          signeNonEncaisse: 0,
          montant: ks.reduce((t, k) => t + (k.montantTotal || 0), 0),
          encaisse: ks.reduce((t, k) => t + (k.caNet || 0), 0),
        });
      });

    // Reste à encaisser par closer : contracté − reçu sur TOUS les contrats rattachés à ses calls, quelles que soient la
    // période, le rang ou le type du call (stock courant, pas une cohorte). Un contrat n'est compté qu'une fois,
    // chez le closer du premier call qui y est lié ; les contrats annulés sont exclus.
    const closerDuContrat = new Map();
    for (const c of callsBrut) {
      if (!c.closer || CONTACTS_HORS_SALES_TEAM.has(c.contactId)) continue;
      for (const id of String(c.contrats || "").split(", ").filter(Boolean)) {
        if (!closerDuContrat.has(id)) closerDuContrat.set(id, c.closer);
      }
    }
    const soldes = {};
    const soldesDetail = []; // un contrat par ligne : qui doit encaisser combien, depuis quand
    for (const k of contratsBrut) {
      const closer = closerDuContrat.get(k._id);
      if (!closer || k.statutContrat === "Annulé") continue;
      const reste = Math.max(0, (k.montantTotal || 0) - (k.montantRecu || 0));
      if (reste <= 0) continue;
      soldes[closer] = soldes[closer] || { reste: 0, nb: 0 };
      soldes[closer].reste += reste;
      soldes[closer].nb += 1;
      soldesDetail.push({
        closer,
        contrat: k.idContrat || null,
        signature: String(k.dateSignature || "").slice(0, 10) || null,
        montant: k.montantTotal || 0,
        recu: k.montantRecu || 0,
        reste,
      });
    }

    // Compteurs par closer et global (meme grain que les ventes : groupe call -> contrats, date de signature).
    const signaturesParCloser = {};
    const cumul = (l, estV) => {
      const nom = l.closer || "Sans closer";
      const o = (signaturesParCloser[nom] = signaturesParCloser[nom] || { signatures: 0, ventes: 0, signeNonEncaisse: 0 });
      o.signatures += 1;
      if (estV) o.ventes += 1;
      else o.signeNonEncaisse += l.signeNonEncaisse || 0;
    };
    ventes.forEach((l) => cumul(l, true));
    signaturesNonEncaissees.forEach((l) => cumul(l, false));
    const signaturesGlobal = Object.values(signaturesParCloser).reduce(
      (t, o) => ({ signatures: t.signatures + o.signatures, ventes: t.ventes + o.ventes, signeNonEncaisse: t.signeNonEncaisse + o.signeNonEncaisse }),
      { signatures: 0, ventes: 0, signeNonEncaisse: 0 },
    );

    // TRAITEMENT du setter (page Setting) : ce qu'il DOIT traiter vs ce qu'il a vraiment traite.
    //  - Opt-ins : leads captes sans call booke (ou deja pris en charge par un setter : un lead transforme en call
    //    grace au setter reste dans le lot, sinon son succes ferait baisser le taux). Traite = setter assigne ET contacte.
    //  - No-shows : calls de vente (Closing / Rattrapage, bookings reels) au statut No-show. Traite = le contact a un lead
    //    avec setter assigne ET contacte a partir du jour du RDV manque.
    // « Contacte » = meme definition que la carte « Leads contactes » du dash : le stage iClosed ACTUEL fait foi
    // (Contacted, Follow-Up, Ghosting, Approved, Rejected). Sans stage, on retombe sur la Date contacte.
    const estContacte = (l) => {
      const st = String(l.stage || "").trim().toLowerCase();
      if (st) return st === "contacted" || /^follow[\s-]*up/.test(st) || /^ghost/.test(st) || st === "approved" || st === "rejected";
      return !!l.dateContacte;
    };
    // Etat du lead pour l'entonnoir de traitement : "issue" (Approved / Rejected), "attente" (Follow-Up / Ghosting),
    // "contacte" (Contacted sans issue), "nouveau" (pas contacte).
    const etatLead = (l) => {
      const st = String(l.stage || "").trim().toLowerCase();
      if (st === "approved" || st === "rejected") return "issue";
      if (/^follow[\s-]*up/.test(st) || /^ghost/.test(st)) return "attente";
      return estContacte(l) ? "contacte" : "nouveau";
    };
    const leadsParContact = new Map();
    for (const l of leadsBrut) {
      if (l.contactId == null) continue;
      if (!leadsParContact.has(l.contactId)) leadsParContact.set(l.contactId, []);
      leadsParContact.get(l.contactId).push(l);
    }
    const aTraiterOptins = leadsBrut
      .filter((l) => l.capteLe && (!(l.nbCallsBookes > 0) || l.setter))
      .map((l) => ({
        jour: jourParis(l.capteLe),
        contactId: l.contactId ?? null,
        assigne: !!l.setter,
        traite: !!(l.setter && estContacte(l)),
        etat: l.setter ? etatLead(l) : "nouveau",
        setter: l.setter || null,
        source: l.source,
        canal: l.canal,
        produit: l.produit,
      }));
    const aTraiterNoShows = callsBrutRetenus
      .filter((c) => (c.statut === "No-show" || c.statut === "Annulé") && !String(c.bookingId || "").startsWith("SETTER-"))
      .map((c) => {
        const jour = jourParis(c.jourRdvDt);
        const lies = c.contactId != null ? leadsParContact.get(c.contactId) || [] : [];
        // Traite apres le RDV manque : lead assigne au setter le jour du RDV ou apres, ou contacte a partir de ce jour.
        const sourceLead = lies.find(
          (l) => l.setter && estContacte(l) && ((l.dateAssignation && jourParis(l.dateAssignation) >= jour) || (l.dateContacte && jourParis(l.dateContacte) >= jour)),
        );
        return {
          jour,
          type: c.statut === "Annulé" ? "annule" : "noshow",
          contactId: c.contactId ?? null,
          assigne: lies.some((l) => l.setter),
          traite: !!sourceLead,
          etat: sourceLead ? etatLead(sourceLead) : "nouveau",
          setter: (sourceLead && sourceLead.setter) || (lies.find((l) => l.setter) || {}).setter || null,
          source: c.source,
          canal: c.canal,
          produit: c.produit,
        };
      })
      .filter((r) => r.jour);

    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");

    return res.status(200).json({
      aTraiterOptins,
      aTraiterNoShows,
      soldes,
      soldesDetail,
      genereLe: new Date().toISOString(),
      nbLeads: leads.length,
      followUps,
      nbCalls: calls.length,
      leads,
      calls,
      ventes,
      signaturesNonEncaissees,
      signaturesParCloser,
      signaturesGlobal,
    });
  } catch (erreur) {
    return res.status(502).json({ erreur: String(erreur.message || erreur) });
  }
}
