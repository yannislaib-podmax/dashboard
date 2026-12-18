// Fonction serveur — données d'acquisition PodMax.
//
// La dépense pub (dépense/impressions/clics) vient de la table ADS_SPEND
// d'Airtable (une ligne par jour). Tout le reste (leads, RDV, honorés, ventes,
// contracté, clients) est compté ici depuis LEADS, CALL BOOKED et CONTRATS,
// rangé par clé "jour | canal | produit", en ne gardant que le rang R1 pour
// les RDV (même règle que le Tracking UTM). La table ACQUISITION n'existe plus.
//
// Le jeton Airtable ne quitte jamais le serveur. Il est lu depuis la variable
// d'environnement AIRTABLE_TOKEN, définie dans les réglages du projet Vercel.
//
// On interroge Airtable par IDENTIFIANT de champ et non par nom : renommer une
// colonne dans Airtable ne cassera donc pas le dashboard.

const BASE_ID = "appL3hZhYJwCADFHm";
// Dépense pub : table ADS_SPEND (ex ADS_SPEND), une ligne par jour et par campagne,
// toutes régies et tous comptes pub confondus (champs Régie pub, Compte pub, Devise).
// Alimentée par des scénarios Make quotidiens. La table ACQUISITION a été supprimée
// (décision 2026-11-06) : elle ne servait plus qu'à porter la dépense.
const TABLE_DEPENSE = "tblPuc3NBRorQRM8y";
// Valeurs par défaut quand Canal / Produit sont vides dans ADS_SPEND (historique = Facebook sur Podmax Ads).
const CANAL_DEPENSE = "Fb ads";
const PRODUIT_DEPENSE = "🎯 Podmax Ads";
const TABLE_CALL_BOOKED = "tblaY2J8SD0grDEOK";

// Correspondance identifiant Airtable → nom lisible côté page.
// Seule la dépense est lue dans Airtable ; les compteurs viennent du recalcul R1 plus bas.
const CHAMPS_DEPENSE = {
  fldq11wif0SsvyB8k: "jour",
  fldmLfDo3Kdx7vt9X: "depense", // Dépense (EUR) : déjà convertie si le compte pub est en USD (Depense × Taux vers EUR)
  fldCd7zt4RGUcXUmn: "impressions",
  fldZJreFybYhS3Jfh: "clics",
  fldtaf5JGEc5sOrSG: "produit", // Produit (liste de choix, vide = Podmax Ads)
  fld6CB3SDYg7GPXlu: "canal", // Canal (liste de choix, vide = Fb ads)
};

const CHAMPS_CALL_BOOKED = {
  fldOrfHds1MiMVehg: "prisLe",
  fld1oLvpPAWeppnwM: "jourRdvDt", // jour reel du RDV : honores / conclus / annules y sont ranges (decision 2026-11-24, = page Closing)
  fldLSlGP0yarBWZB8: "contactId", // sert a sortir du Rattrapage les calls d'un contact traite par un setter
  fldONsYE6GNJUI15C: "canal",
  fldChsnbeVQFDCmjy: "produit",
  fldS2brPeHHyuCRf3: "present",
  fldHub4Sw3d9ZiEzC: "conclu",
  fldwA9cRx6qHqForP: "vente",
  fld1GgVHXLLo54h8s: "montant",
  fldFPd5SGaSFfImIE: "typeAppel",
  fldhiaObnPFQjPioa: "bookingId", // "SETTER-" = call de setting synthetique, exclu du Rattrapage
  fldGrEX8JoVHL2wbD: "rangR",
  fld1v2skWq5Qt44Vq: "annule", // "Est annulé" (formule : Statut = "Annulé")
  fld9pKPcrZfuPuxlP: "relance", // campagne de relance "post-..." par laquelle le call a ete pris
  fldKOzi8a88A3EQ7O: "motif", // ADMIN_CANCELLED = annule par le closer, CONTACT_CANCELLED = annule par le prospect
};

// DECISION 2026-10-13 : on ne se sert plus du lien CALL BOOKED / LEADS -> ACQUISITION
// (source de la moitie des bugs). ACQUISITION ne fournit plus que la DEPENSE
// (depense/impressions/clics, saisie manuelle puis table ADS_SPEND). Tout le
// reste (leads, RDV, ventes, clients) est compte directement dans LEADS,
// CALL BOOKED et CONTRATS, range par jour (Paris) | canal | produit.
const CHAMPS_LEADS = {
  fldaUTHkR9vloCz2e: "capteLe",
  fldllUNg0J5M1xIhb: "canal",
  fldGQUwkMl7QTDgQP: "produit",
  fldPQJPP97FujIbNm: "contactId", // sert a reperer les contacts suivis par un setter
  fldrhu8o1b2Oroz5b: "setter", // Setter Owner iClosed : rempli = lead travaille par un setter
};
const SANS = "Non déterminé";

// Jour AAAA-MM-JJ en heure de Paris (meme regle que api/tracking.js).
function jourParis(brut) {
  if (!brut) return null;
  const s = String(brut);
  if (s.length <= 10) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
const cleLigne = (jour, canal, produit) => `${jour} | ${canal || SANS} | ${produit || SANS}`;
// Decision 2026-12-15 : le CA d'un client est range sous le produit de son CONTRAT (et non sous le produit du call / du lead
// d'origine). Famille de produit d'un contrat, avec les memes libelles que LEADS / ACQUISITION. Le Media Buying (abonnement
// pris en option) n'est pas un produit d'acquisition : null, on retombe alors sur le contrat principal ou sur le produit du lead.
function familleProduitContrat(k) {
  const p = String(k.produitContrat || "");
  if (/brand/i.test(p)) return "🎙️ Podmax Brand";
  if (/360/.test(p)) return "🚀 Podmax 360";
  if (/podmax ads/i.test(p)) return "🎯 Podmax Ads";
  return null;
}
// Produit d'acquisition d'un ensemble de contrats : celui du premier contrat qui a une famille, Prestation d'abord.
function produitDesContrats(contrats, parDefaut) {
  const tries = [...contrats].sort((a, b) => (a.typeContrat === "Abonnement") - (b.typeContrat === "Abonnement"));
  for (const k of tries) {
    const f = familleProduitContrat(k);
    if (f) return f;
  }
  return parDefaut;
}
const CHAMP_LIEN_LEAD = "fldHbTh0TKkb2IECE"; // lien CALL BOOKED -> LEADS
const CHAMP_LIEN_CONTRATS = "fldszCN4DEDuhjCzh"; // lien CALL BOOKED -> CONTRATS (source unique des ventes et du CA)

// Acquisition PAR CLIENT (decision 2026-10-05) : l'acquisition sert a obtenir un
// client, pas un contrat. Chemin : CONTRATS -> CLIENTS <- LEADS (champ "Client",
// ecrit par l'Intake Tally) -> ligne ACQUISITION. La ligne retenue est celle du
// call Closing R1 du lead (meme ligne que ses RDV, donc ventes et RDV restent
// alignes) ; a defaut, la ligne ACQUISITION du lead lui-meme.
const TABLE_LEADS = "tblFfUo3I4ihrQmzr";
const TABLE_CONTRATS = "tbl3SDo8VkXxXdzdA";
const CHAMP_LEAD_CLIENT = "fld4U3Hv6uYDDdgv8"; // LEADS -> CLIENTS
const CHAMP_CONTRAT_CLIENT = "fldm0apf8f0JU1AIF"; // CONTRATS -> CLIENTS
// PAIEMENTS : sert aux cohortes (encaisse mois par mois depuis l'acquisition).
const TABLE_PAIEMENTS = "tblUodmImuM0egrdk";
const CHAMP_PAIEMENT_CLIENT = "fldp86WBeIMehdpPo"; // PAIEMENTS -> CLIENTS
const CHAMPS_PAIEMENTS = {
  fldo1n4fRI9ZoLGeN: "montantRecu",
  fldQTgnGDxV0v9wpr: "datePaiement",
};
const CHAMPS_CONTRATS = {
  fldTBSFvLGbiZKter: "typeContrat", // Abonnement / Prestation
  fldIiqgAqlAgzvs2L: "produitContrat", // Produit / Pack du contrat (decision 2026-12-15 : le CA client est range sous CE produit)
  fldlhedw3iJNyAITQ: "dateSignature",
  fldz1nshv9SfQLn04: "montantTotal",
  fldcExyrANUkkgBP5: "montantRecu", // rollup : total encaisse sur ce contrat
  fldy8OIvfHdsHTCCm: "caNet", // CA net = montant recu - rembourse : encaisse AVANT frais plateforme (rembourse deduit)
};

// Un select Airtable arrive sous forme d'objet { id, name, color } ; un
// multipleSelects arrive en tableau d'objets ; un nombre arrive brut ; un
// champ vide n'arrive pas du tout.
function valeur(brut) {
  if (brut === undefined || brut === null) return null;
  if (Array.isArray(brut)) {
    return brut.map((v) => (v && v.name !== undefined ? v.name : v)).join(", ");
  }
  if (typeof brut === "object" && brut.name !== undefined) return brut.name;
  return brut;
}

async function lireTable(token, tableId, champs, champsBruts = []) {
  const lignes = [];
  let offset;
  const tousLesChamps = [...Object.keys(champs), ...champsBruts];

  do {
    const url = new URL(`https://api.airtable.com/v0/${BASE_ID}/${tableId}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("returnFieldsByFieldId", "true");
    tousLesChamps.forEach((id) => url.searchParams.append("fields[]", id));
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
      // Champs bruts (non passés dans `valeur()`) : on garde le tableau
      // d'IDs liés tel quel, sans le transformer en texte joint.
      for (const id of champsBruts) {
        ligne[id] = Array.isArray(enr.fields[id]) ? enr.fields[id] : [];
      }
      lignes.push(ligne);
    }

    offset = donnees.offset;
  } while (offset);

  return lignes;
}

// Compte rendezVous/rendezVousConclus/honores/ventes/contracte/annules par
// ligne jour | canal | produit, a partir des seuls calls Closing de rang R1
// (un lead qui relance, R2/R3..., ne compte pas comme un 2e rendez-vous).
// Decision 2026-11-10 : un call pris grace au travail d'un setter ou d'une campagne de relance
// "post-..." (et non par la pub) reste compte partout (Funnel, Tracking), mais est AUSSI cumule
// dans des champs miroirs "rel" + champ (relRendezVous, relHonoresR2...). Le dashboard les retranche
// des couts par call / vente et du ROAS quand la source filtree est "Ads". Les leads et la depense
// ne sont pas touches : c'est bien la pub qui a ramene le lead.
// "ventesJC" = ventes datees du jour du CALL (cohorte), pour Funnel : meme population que les honores.
// "ventes" / "contracte" restent dates de la signature (Paid Ads, pilotage de la depense).
const CHAMPS_CALLS = ["rendezVous", "rendezVousConclus", "honores", "rendezVousConclusRdv", "honoresRdv", "rendezVousRdv", "annulesRdv", "annulesCloserRdv", "annulesProspectRdv", "ventes", "ventesJC", "contracte", "encaisse", "signatures", "signeNonEncaisse", "annules", "annulesCloser", "annulesProspect"];
const nomRel = (f) => "rel" + f.charAt(0).toUpperCase() + f.slice(1);
const estRelance = (c, contactsSetter) => !!c.relance || (c.contactId != null && contactsSetter.has(c.contactId));

function recalculerDepuisCallBooked(callsBooked, contactsSetter) {
  // R1 = champs sans suffixe (comportement historique). R2+ = relances (R2, R3...),
  // dans des champs suffixes "R2" : le dashboard choisit R1 / R2+ / Tous.
  const champsVides = () => {
    const o = {};
    for (const suf of ["", "R2", "D", "DR2", "S"]) {
      for (const f of CHAMPS_CALLS) {
        o[f + suf] = 0;
        o[nomRel(f) + suf] = 0;
      }
    }
    return o;
  };
  const parCle = {};
  // Decision 2026-11-10 (option A, meme regle que Tracking UTM) : un call pris apres une relance du setter
  // (Closing ou Rattrapage) reste dans l'acquisition avec sa source d'origine. Les champs "S" restent a 0.
  for (const c of callsBooked) {
    // Rattrapage (Diagnostic) : champs suffixes "D", tous rangs confondus.
    // Rattrapage = type "Rattrapage" (nouveau) ou ancien "Diagnostic" sans prefixe SETTER- ;
    // un Diagnostic "SETTER-" est un call de setting : hors acquisition.
    const rattrapage = c.typeAppel === "Rattrapage" || (c.typeAppel === "Diagnostic" && !String(c.bookingId || "").startsWith("SETTER-"));
    if (c.typeAppel !== "Closing" && !rattrapage) continue;
    // Rattrapage : meme logique de rang que le Closing (R1 -> "D", R2+ -> "DR2").
    const suf = rattrapage ? (c.rangR === 1 ? "D" : c.rangR > 1 ? "DR2" : null) : c.rangR === 1 ? "" : c.rangR > 1 ? "R2" : null;
    if (suf === null) continue;
    const jour = jourParis(c.prisLe);
    if (!jour) continue;
    const cle = cleLigne(jour, c.canal, c.produit);
    const p = (parCle[cle] = parCle[cle] || champsVides());
    p["rendezVous" + suf] += 1;
    // Les calls REELLEMENT TENUS (conclus, honores) et les annulations sont ranges au jour du RDV, comme la page Closing :
    // un meme taux de show sur la meme periode. Les RDV pris (volume) restent au jour de reservation.
    p["rendezVousConclus" + suf] += c.conclu || 0;
    p["honores" + suf] += c.present || 0;
    p["annules" + suf] += c.annule || 0;
    // Jumeaux « Rdv » : memes calls conclus / honores mais ranges au JOUR DU RDV (= page Closing). Servent uniquement au
    // taux de presence / show, pour qu'il soit identique entre Funnel et Closing. Les couts (par call present) restent
    // sur la cohorte de reservation ci-dessus, alignee sur la depense.
    const jourRdv = jourParis(c.jourRdvDt) || jour;
    const pr = (parCle[cleLigne(jourRdv, c.canal, c.produit)] = parCle[cleLigne(jourRdv, c.canal, c.produit)] || champsVides());
    pr["rendezVousConclusRdv" + suf] += c.conclu || 0;
    pr["honoresRdv" + suf] += c.present || 0;
    pr["rendezVousRdv" + suf] += 1;
    pr["annulesRdv" + suf] += c.annule || 0;
    pr["annulesCloserRdv" + suf] += c.annule && String(c.motif || "").toUpperCase() === "ADMIN_CANCELLED" ? 1 : 0;
    pr["annulesProspectRdv" + suf] += c.annule && String(c.motif || "").toUpperCase() === "CONTACT_CANCELLED" ? 1 : 0;
    // DECISION 2026-11-11 : une vente et son CA comptent le jour de SIGNATURE du contrat, pas le jour ou le call
    // a ete pris (sinon la depense d'une periode est divisee par des ventes d'une autre periode). Sans date de
    // signature connue, on garde le jour du call.
    const jourVente = c.jourSignature || jour;
    const cleVente = cleLigne(jourVente, c.canal, c.produit);
    const pv = (parCle[cleVente] = parCle[cleVente] || champsVides());
    pv["ventes" + suf] += c.vente || 0;
    pv["ventesJC" + suf] += c.vente || 0; // 2026-11-24 : meme date de signature que les ventes (regle unique)
    pv["contracte" + suf] += c.montant || 0;
    pv["encaisse" + suf] += c.encaisse || 0;
    // Regle 2026-12-08 : SIGNATURE (formulaire Closing rempli) != VENTE (>= 1 euro encaisse).
    pv["signatures" + suf] += c.signature || 0;
    pv["signeNonEncaisse" + suf] += c.montantSigneNonEncaisse || 0;
    const motif = String(c.motif || "").toUpperCase();
    const parCloser = c.annule && motif === "ADMIN_CANCELLED" ? 1 : 0;
    const parProspect = c.annule && motif === "CONTACT_CANCELLED" ? 1 : 0;
    p["annulesCloser" + suf] += parCloser;
    p["annulesProspect" + suf] += parProspect;
    if (estRelance(c, contactsSetter)) {
      p["relAnnulesCloser" + suf] += parCloser;
      p["relAnnulesProspect" + suf] += parProspect;
      p["relRendezVous" + suf] += 1;
      p["relRendezVousConclus" + suf] += c.conclu || 0;
      p["relHonores" + suf] += c.present || 0;
      p["relAnnules" + suf] += c.annule || 0;
      pr["relRendezVousConclusRdv" + suf] += c.conclu || 0;
      pr["relHonoresRdv" + suf] += c.present || 0;
      pv["relVentes" + suf] += c.vente || 0;
      pv["relContracte" + suf] += c.montant || 0;
      pv["relEncaisse" + suf] += c.encaisse || 0;
      pv["relSignatures" + suf] += c.signature || 0;
      pv["relSigneNonEncaisse" + suf] += c.montantSigneNonEncaisse || 0;
    }
  }
  return parCle;
}

// Acquisition par client. Renvoie, par ID de ligne ACQUISITION :
//  - clients      : nombre de clients (avec au moins un contrat) issus de ce lead
//  - contracte1er : contracte du PREMIER achat (tous les contrats signes a la
//                   date du 1er contrat, abonnement Media Buying pris en
//                   option ce jour-la compris : 1re mensualite = CA
//                   d'acquisition ; les suivantes vont dans la LTV)
//  - encaisseTous : encaisse sur TOUS les contrats du client (a date)
function recalculerParClient(callsBooked, leads, contrats, paiements = [], contactsSetter = new Map()) {
  // lead -> ligne (jour|canal|produit) du call Closing R1
  const ligneParLeadViaCall = {};
  for (const c of callsBooked) {
    if (c.typeAppel !== "Closing" || c.rangR !== 1) continue;
    const jour = jourParis(c.prisLe);
    if (!jour) continue;
    for (const idLead of c[CHAMP_LIEN_LEAD] || []) {
      if (!ligneParLeadViaCall[idLead]) ligneParLeadViaCall[idLead] = { jour, canal: c.canal || SANS, produit: c.produit || SANS, rel: estRelance(c, contactsSetter) };
    }
  }

  // Type + rang d'un call d'acquisition : C1 / C2 = Closing R1 / R2+, D1 / D2 = Rattrapage R1 / R2+ (meme regle que
  // recalculerDepuisCallBooked). null = call hors acquisition (setting, rang inconnu...).
  const typeRang = (c) => {
    const rattrapage = c.typeAppel === "Rattrapage" || (c.typeAppel === "Diagnostic" && !String(c.bookingId || "").startsWith("SETTER-"));
    if (c.typeAppel !== "Closing" && !rattrapage) return null;
    const r = c.rangR === 1 ? "1" : c.rangR > 1 ? "2" : null;
    return r ? (rattrapage ? "D" : "C") + r : null;
  };
  const typeParContrat = {};
  const typeParLead = {};
  for (const c of callsBooked) {
    const t = typeRang(c);
    if (!t) continue;
    for (const idContrat of c[CHAMP_LIEN_CONTRATS] || []) if (!typeParContrat[idContrat]) typeParContrat[idContrat] = t;
    for (const idLead of c[CHAMP_LIEN_LEAD] || []) if (!typeParLead[idLead] || t === "C1") typeParLead[idLead] = t;
  }
  // Compteurs clients : total (champ de base) + ventilation par type de call (champ_C1, champ_C2, champ_D1, champ_D2),
  // que la page Paid Ads recompose selon ses toggles Closing / Rattrapage / Tous et R1 / R2+ / Tous.
  const champsClientVides = () => {
    const o = {};
    for (const f of ["clients", "contracte1er", "encaisse1er", "contracteTous", "encaisseTous", "relClients", "relContracte1er", "relEncaisse1er", "relContracteTous", "relEncaisseTous", "signaturesClients"]) {
      o[f] = 0;
      for (const t of ["C1", "C2", "D1", "D2"]) o[`${f}_${t}`] = 0;
    }
    return o;
  };

  // client -> contrats
  const contratsParClient = {};
  for (const k of contrats) {
    for (const idClient of k[CHAMP_CONTRAT_CLIENT] || []) {
      (contratsParClient[idClient] = contratsParClient[idClient] || []).push(k);
    }
  }

  // client -> paiements recus (dates + montants), pour les cohortes
  const paiementsParClient = {};
  for (const pa of paiements) {
    if (!pa.datePaiement || !(pa.montantRecu > 0)) continue;
    for (const idClient of pa[CHAMP_PAIEMENT_CLIENT] || []) {
      (paiementsParClient[idClient] = paiementsParClient[idClient] || []).push({
        jour: String(pa.datePaiement).slice(0, 10),
        montant: pa.montantRecu,
      });
    }
  }

  const parIdAcquisition = {};
  const detail = [];
  const clientsDejaVus = new Set();

  for (const lead of leads) {
    const idsClient = lead[CHAMP_LEAD_CLIENT] || [];
    if (!idsClient.length) continue;
    const idClient = idsClient[0];
    if (clientsDejaVus.has(idClient)) continue; // un client = un seul lead d'origine
    const tousContrats = contratsParClient[idClient] || [];
    if (!tousContrats.length) continue;
    // Regle 2026-12-08 : un client = au moins un contrat avec cash (montantRecu > 0). Les contrats signes non encaisses
    // ne comptent ni comme client ni dans contracteTous.
    const mesContrats = tousContrats.filter((k) => (k.montantRecu || 0) > 0);

    const ligneLead = ligneParLeadViaCall[lead._id] || (lead.capteLe ? { jour: jourParis(lead.capteLe), canal: lead.canal || SANS, produit: lead.produit || SANS } : null);
    if (!ligneLead) continue;
    if (!mesContrats.length) {
      // Signe mais jamais encaisse : pas un client. On le trace seulement dans "signaturesClients" (jour de 1re signature).
      const dSig = tousContrats.map((k) => String(k.dateSignature || "")).filter(Boolean).sort()[0] || "";
      const lg = cleLigne(dSig ? dSig.slice(0, 10) : ligneLead.jour, ligneLead.canal, produitDesContrats(tousContrats, ligneLead.produit));
      const ps = (parIdAcquisition[lg] = parIdAcquisition[lg] || champsClientVides());
      ps.signaturesClients += 1;
      continue;
    }
    clientsDejaVus.add(idClient);

    const dates = mesContrats.map((k) => String(k.dateSignature || "")).filter(Boolean).sort();
    const d0 = dates[0] || "";
    const duJour = mesContrats.filter((k) => String(k.dateSignature || "") === d0);
    // DECISION 2026-11-11 : un nouveau client compte le jour de SIGNATURE de son 1er contrat (et non le jour du
    // call), pour que la depense, les clients, les ventes et le CA d'une meme periode soient comparables.
    // Sans date de signature, on garde le jour du call.
    const jourClient = d0 ? d0.slice(0, 10) : ligneLead.jour;
    // 1er achat = TOUS les contrats du jour du 1er contrat, abonnement Media Buying
    // pris en option compris (decision 2026-10-20) : sa 1re mensualite est du CA
    // d'acquisition, les mensualites suivantes ne comptent que dans la LTV
    // (encaisseTous).
    const premier = duJour;
    const produitClient = produitDesContrats(premier, produitDesContrats(mesContrats, ligneLead.produit));
    const idLigne = cleLigne(jourClient, ligneLead.canal, produitClient);

    // Type et rang du call qui a donne la vente (pour les toggles Closing / Rattrapage et R1 / R2+) :
    // call lie a l'un des contrats du 1er jour, sinon a un contrat du client, sinon un call du lead ; par defaut Closing R1.
    const typeDuClient =
      premier.map((k) => typeParContrat[k._id]).find(Boolean) ||
      mesContrats.map((k) => typeParContrat[k._id]).find(Boolean) ||
      typeParLead[lead._id] ||
      "C1";

    const p = (parIdAcquisition[idLigne] = parIdAcquisition[idLigne] || champsClientVides());
    const c1 = premier.reduce((s, k) => s + (k.montantTotal || 0), 0);
    // Encaisse = CA net du contrat (recu moins rembourse, AVANT frais plateforme). Meme date de rattachement que le contracte.
    const e1 = premier.reduce((s, k) => s + (k.caNet || 0), 0);
    const cT = mesContrats.reduce((s, k) => s + (k.caNet || 0), 0);
    const cTcontracte = mesContrats.reduce((s, k) => s + (k.montantTotal || 0), 0);
    const ajouter = (champ, v) => {
      p[champ] += v;
      p[`${champ}_${typeDuClient}`] += v;
    };
    ajouter("clients", 1);
    p.signaturesClients += 1; // un client encaisse est aussi un client signe
    ajouter("contracte1er", c1);
    ajouter("encaisse1er", e1);
    ajouter("contracteTous", cTcontracte);
    ajouter("encaisseTous", cT);
    // Client venu par le travail d'un setter ou d'une campagne de relance : miroir "rel" (retranche des couts / du ROAS Ads).
    if (lead.setter || ligneLead.rel) {
      ajouter("relClients", 1);
      ajouter("relContracte1er", c1);
      ajouter("relEncaisse1er", e1);
      ajouter("relContracteTous", cTcontracte);
      ajouter("relEncaisseTous", cT);
    }

    detail.push({
      jour: jourClient,
      canal: ligneLead.canal,
      produit: produitClient,
      type: typeDuClient, // C1 / C2 (Closing R1 / R2+), D1 / D2 (Rattrapage R1 / R2+) : filtre des cohortes
      // nombre de prestations (hors abonnement) : >= 2 = client qui a renouvele
      prestations: mesContrats.filter((k) => k.typeContrat !== "Abonnement").length,
      paiements: paiementsParClient[idClient] || [],
    });
  }

  return { parIdAcquisition, detail };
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
    const [lignesDepense, callsBooked, leads, contrats, paiements] = await Promise.all([
      lireTable(token, TABLE_DEPENSE, CHAMPS_DEPENSE),
      lireTable(token, TABLE_CALL_BOOKED, CHAMPS_CALL_BOOKED, [CHAMP_LIEN_LEAD, CHAMP_LIEN_CONTRATS]),
      lireTable(token, TABLE_LEADS, CHAMPS_LEADS, [CHAMP_LEAD_CLIENT]),
      lireTable(token, TABLE_CONTRATS, CHAMPS_CONTRATS, [CHAMP_CONTRAT_CLIENT]),
      lireTable(token, TABLE_PAIEMENTS, CHAMPS_PAIEMENTS, [CHAMP_PAIEMENT_CLIENT]),
    ]);

    // Ventes et CA = CONTRATS (meme regle que api/sales-team.js, decision
    // 2026-10-05) : un call est une vente s'il est rattache a un contrat, son CA
    // est le montant de ce contrat. L'issue iClosed (SALE) n'est plus utilisee.
    // Tous les contrats comptent, abonnements compris (montant = 1er mois).
    // L'Intake ne relie au call que le contrat principal : on y ajoute les
    // contrats du meme client signes le meme jour (ex. abonnement Media Buying
    // pris en option avec un pack). Une seule vente, montant = somme.
    const montantContrat = new Map(contrats.map((k) => [k._id, k.montantTotal || 0]));
    const recuContrat = new Map(contrats.map((k) => [k._id, k.montantRecu || 0]));
    const encaisseContrat = new Map(contrats.map((k) => [k._id, k.caNet || 0]));
    const contratsParClientJour = new Map();
    const contratParId = new Map(contrats.map((k) => [k._id, k]));
    const cleClientJour = (idClient, k) => `${idClient}|${String(k.dateSignature || "").slice(0, 10)}`;
    for (const k of contrats) {
      for (const idClient of k[CHAMP_CONTRAT_CLIENT] || []) {
        const cle = cleClientJour(idClient, k);
        if (!contratsParClientJour.has(cle)) contratsParClientJour.set(cle, []);
        contratsParClientJour.get(cle).push(k._id);
      }
    }
    // Un contrat n'est compte qu'une fois (1er call chronologique qui le porte), comme Sales Team et Tracking.
    const reclames = new Set();
    for (const c of [...callsBooked].sort((a, b) => String(a.jourRdvDt || a.prisLe || "").localeCompare(String(b.jourRdvDt || b.prisLe || "")))) {
      const ids = new Set();
      for (const id of c[CHAMP_LIEN_CONTRATS] || []) {
        const k = contratParId.get(id);
        if (!k) continue;
        ids.add(id);
        for (const idClient of k[CHAMP_CONTRAT_CLIENT] || []) {
          for (const frere of contratsParClientJour.get(cleClientJour(idClient, k)) || []) ids.add(frere);
        }
      }
      for (const id of [...ids]) if (reclames.has(id)) ids.delete(id);
      ids.forEach((id) => reclames.add(id));
      // Regle 2026-12-08 : SIGNATURE = contrat existant ; VENTE = au moins un contrat avec montantRecu > 0.
      c.signature = ids.size > 0 ? 1 : 0;
      c.vente = [...ids].some((id) => (recuContrat.get(id) || 0) > 0) ? 1 : 0;
      c.montant = c.vente === 1 ? [...ids].reduce((t, id) => t + (montantContrat.get(id) || 0), 0) : 0;
      c.encaisse = c.vente === 1 ? [...ids].reduce((t, id) => t + (encaisseContrat.get(id) || 0), 0) : 0;
      c.montantSigneNonEncaisse = c.vente === 0 ? [...ids].reduce((t, id) => t + (montantContrat.get(id) || 0), 0) : 0;
      // Jour de signature (le plus ancien des contrats du call) : la vente et son CA sont rangés a cette date.
      const datesSignature = [...ids].map((id) => String((contratParId.get(id) || {}).dateSignature || "").slice(0, 10)).filter(Boolean).sort();
      c.jourSignature = datesSignature[0] || null;
    }

    // Contacts suivis par un setter (Setter Owner renseigne sur le lead) : leurs calls sont "relances".
    const contactsSetter = new Map(leads.filter((l) => l.contactId != null && l.setter).map((l) => [l.contactId, String(l.setter)]));
    const recalcul = recalculerDepuisCallBooked(callsBooked, contactsSetter);
    const { parIdAcquisition: parClient, detail: clientsDetail } = recalculerParClient(callsBooked, leads, contrats, paiements, contactsSetter);
    const vide = {};
    for (const suf of ["", "R2", "D", "DR2", "S"]) {
      for (const f of CHAMPS_CALLS) {
        vide[f + suf] = 0;
        vide[nomRel(f) + suf] = 0;
      }
    }
    const videClient = { signaturesClients: 0, clients: 0, contracte1er: 0, encaisse1er: 0, contracteTous: 0, encaisseTous: 0, relClients: 0, relContracte1er: 0, relEncaisse1er: 0, relContracteTous: 0, relEncaisseTous: 0 };

    // Lignes = depense ACQUISITION + comptages calcules. On cree une ligne des
    // qu'un lead, un call ou un client existe sur une cle sans depense.
    const parCle = new Map();
    const ligneDe = (jour, canal, produit) => {
      const cle = cleLigne(jour, canal, produit);
      if (!parCle.has(cle)) {
        parCle.set(cle, { cle, jour, canal: canal || SANS, produit: produit || SANS, depense: 0, impressions: 0, clics: 0, leads: 0 });
      }
      return parCle.get(cle);
    };
    for (const a of lignesDepense) {
      const jour = a.jour ? String(a.jour).slice(0, 10) : null;
      if (!jour) continue;
      // Produit / Canal saisis dans ADS_SPEND ; repli sur les valeurs
      // historiques quand la colonne est vide.
      const l = ligneDe(jour, a.canal || CANAL_DEPENSE, a.produit || PRODUIT_DEPENSE);
      l.depense += a.depense ?? 0;
      l.impressions += a.impressions ?? 0;
      l.clics += a.clics ?? 0;
    }
    for (const ld of leads) {
      const jour = jourParis(ld.capteLe);
      if (jour) ligneDe(jour, ld.canal, ld.produit).leads += 1;
    }
    for (const cle of Object.keys(recalcul)) {
      const [jour, canal, produit] = cle.split(" | ");
      ligneDe(jour, canal, produit);
    }
    for (const cle of Object.keys(parClient)) {
      const [jour, canal, produit] = cle.split(" | ");
      ligneDe(jour, canal, produit);
    }

    const lignes = [...parCle.values()].map((ligne) => {
      const r = recalcul[ligne.cle] || vide;
      const cl = parClient[ligne.cle] || videClient;
      return {
        ...ligne,
        ...r, // inclut les champs miroirs "rel*" (calls pris grace a un setter / une campagne de relance)
        ...cl,
        rendezVous: r.rendezVous,
        rendezVousConclus: r.rendezVousConclus,
        honores: r.honores,
        ventes: r.ventes,
        contracte: r.contracte,
        annules: r.annules,
        rendezVousR2: r.rendezVousR2,
        rendezVousConclusR2: r.rendezVousConclusR2,
        honoresR2: r.honoresR2,
        ventesR2: r.ventesR2,
        contracteR2: r.contracteR2,
        annulesR2: r.annulesR2,
        rendezVousD: r.rendezVousD,
        rendezVousConclusD: r.rendezVousConclusD,
        honoresD: r.honoresD,
        ventesD: r.ventesD,
        contracteD: r.contracteD,
        annulesD: r.annulesD,
        rendezVousDR2: r.rendezVousDR2,
        rendezVousConclusDR2: r.rendezVousConclusDR2,
        honoresDR2: r.honoresDR2,
        ventesDR2: r.ventesDR2,
        contracteDR2: r.contracteDR2,
        annulesDR2: r.annulesDR2,
        rendezVousS: r.rendezVousS,
        rendezVousConclusS: r.rendezVousConclusS,
        honoresS: r.honoresS,
        ventesS: r.ventesS,
        contracteS: r.contracteS,
        annulesS: r.annulesS,
        clients: cl.clients,
        contracte1er: cl.contracte1er,
        encaisse1er: cl.encaisse1er,
        contracteTous: cl.contracteTous,
        encaisseTous: cl.encaisseTous,
        signaturesClients: cl.signaturesClients,
        signatures: r.signatures,
        signeNonEncaisse: r.signeNonEncaisse,
      };
    });

    lignes.sort((a, b) => String(b.jour ?? "").localeCompare(String(a.jour ?? "")));

    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");

    return res.status(200).json({
      genereLe: new Date().toISOString(),
      nbLignes: lignes.length,
      lignes,
      clientsDetail,
    });
  } catch (erreur) {
    return res.status(502).json({ erreur: String(erreur.message || erreur) });
  }
}
