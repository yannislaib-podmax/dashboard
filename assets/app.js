// Pilotage PodMax — section Acquisition.
// Les données sont chargées une seule fois, les quatre sous-vues les partagent.

const euros = (n) => {
  const v = n || 0;
  const decimales = Number.isInteger(v) ? 0 : 2;
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(v);
};

const pourcent = (v) => {
  if (v === null || v === undefined) return "—";
  const p = v * 100;
  const arrondi = Math.round(p * 10) / 10;
  return (Number.isInteger(arrondi) ? arrondi : arrondi.toFixed(1).replace(".", ",")) + " %";
};

const nombre = (n) => new Intl.NumberFormat("fr-FR").format(n || 0);

const jourCourt = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });
};

const cellule = (v, f = nombre) => `<td${!v ? ' class="zero"' : ""}>${f(v)}</td>`;

// `refDate` (optionnel) : sur quelle date repose le chiffre (« à la prise de RDV », « au jour du RDV », « à la signature »).
const carte = (libelle, chiffre, note, ecart, refDate) => `
  <div class="glass carte rv">
    <div class="libelle">${libelle}</div>
    <div class="chiffre">${chiffre}</div>
    ${ecart ? `<div class="ecart ${ecart.classe}">${ecart.texte}</div>` : ""}
    ${note ? `<div class="note">${note}</div>` : ""}
    ${refDate ? `<div class="ref-date">${refDate}</div>` : ""}
  </div>`;
const REF = { prise: "à la prise de RDV", rdv: "au jour du RDV", signature: "à la signature", lead: "à la capture du lead" };

// Carte du Funnel : même gabarit que carte(), mais avec TOUJOURS 5 emplacements (libellé, chiffre, écart, note, date de
// référence), vides si besoin. Avec la classe .alignees du conteneur (sous-grille CSS), ça aligne à l'horizontale les
// chiffres, les écarts et les notes d'une carte à l'autre, même quand un libellé passe sur 2 lignes.
const carteGrille = (libelle, chiffre, note, ecart, refDate) => `
  <div class="glass carte rv">
    <div class="libelle">${libelle}</div>
    <div class="chiffre">${chiffre}</div>
    ${ecart ? `<div class="ecart ${ecart.classe}">${ecart.texte}</div>` : `<div class="ecart vide"></div>`}
    ${note ? `<div class="note">${note}</div>` : `<div class="note vide"></div>`}
    ${refDate ? `<div class="ref-date">${refDate}</div>` : `<div class="ref-date vide"></div>`}
  </div>`;

const somme = (lignes, champ) => lignes.reduce((s, l) => s + (l[champ] || 0), 0);

// Decision 2026-11-10 : un call (ou un client) venu du travail d'un setter ou d'une campagne de relance "post-..."
// n'a pas ete obtenu par la pub. Quand la source filtree est "Ads", on le retranche des couts par call / vente / client
// et du ROAS. Les leads et la depense restent entiers (c'est la pub qui a ramene le lead). L'API fournit les champs
// miroirs "rel" + champ (relHonores, relRendezVousR2, relClients...), qui suivent les memes toggles que les champs de base.
const nomRel = (champ) => "rel" + champ.charAt(0).toUpperCase() + champ.slice(1);
// Qui a annule un call : motif iClosed ADMIN_CANCELLED = le closer, CONTACT_CANCELLED = le prospect.
const estAnnuleCloser = (c) => c.statut === "Annulé" && String(c.motif || "").toUpperCase() === "ADMIN_CANCELLED";
const estAnnuleProspect = (c) => c.statut === "Annulé" && String(c.motif || "").toUpperCase() === "CONTACT_CANCELLED";
// Detail en petit sous une carte « Taux d'annulation » (vide s'il n'y a aucune annulation).
const detailAnnulation = (total, closer, prospect) => {
  if (!(total > 0)) return "";
  const autre = total - closer - prospect;
  return `<br><small>${nombre(closer)} par le closer · ${nombre(prospect)} par le prospect${autre > 0 ? ` · ${nombre(autre)} autre` : ""}</small>`;
};
// Décision 2026-11-11 : les calls/clients issus d'un setter ou d'une relance « post- » restent
// attribués à la pub d'origine du lead (le coût du setter se traite en ligne de coût, pas en attribution).
// Remettre `SOURCE === "Ads"` pour réactiver le retrait des champs rel*.
const horsRelances = () => false;
const sommeAds = (lignes, champ) => somme(lignes, champ) - (horsRelances() ? somme(lignes, nomRel(champ)) : 0);

// Base de calcul du CA dans « Paid Ads » (décision 2026-10-05) :
//  - "call"    : CA des ventes saisies dans iClosed au call (historique) ;
//  - "premier" : CA du 1er achat de chaque client acquis (contrats Airtable) ;
//  - "tous"    : CA encaissé sur tous les contrats de ces clients, à date.
let CA_MODE = "premier";
const CA_MODES = {
  // Décision 2026-11-17 : la valeur principale est l'ENCAISSÉ (avant frais plateforme, remboursements déduits, daté de la
  // signature) ; le contracté est affiché en dessous. "champ" = encaissé, "champCon" = contracté.
  call: { champ: "encaisse", champCon: "contracte", libelle: "CA encaissé", note: "CA encaissé des ventes rattachées au call (daté de la signature du contrat)." },
  premier: { champ: "encaisse1er", champCon: "contracte1er", libelle: "CA encaissé du 1er achat", note: "Encaissé du premier achat de chaque nouveau client (contrats Airtable), daté du jour de signature. Mesure ce que coûte un nouveau client. Les ventes d'avant le formulaire Tally n'y figurent pas." },
  tous: { champ: "encaisseTous", champCon: "contracteTous", libelle: "CA encaissé (tous contrats)", note: "Tout ce que les clients acquis ont payé depuis, à date (renouvellements compris). Mesure ce qu'un client rapporte. Les ventes d'avant le formulaire Tally n'y figurent pas." },
};
const caChamp = () => CA_MODES[CA_MODE].champ;
const caChampCon = () => CA_MODES[CA_MODE].champCon;
const caLibelle = () => CA_MODES[CA_MODE].libelle;
const caLibelleCon = () => caLibelle().replace("encaissé", "contracté");
// Carte à deux niveaux : chiffre principal (encaissé) puis, en dessous, le contracté.
const sousChiffre = (libelle, valeur) => `<span class="sous-chiffre">${libelle} : <b>${valeur}</b></span>`;

/* ------------------------------------------------------------------ */
/*  Infobulle partagée                                                 */
/* ------------------------------------------------------------------ */

const info = (html) => ` data-info="${html.replace(/"/g, "&quot;")}"`;

let INFOBULLE = null;

function brancherInfobulles(racine) {
  if (!INFOBULLE) {
    INFOBULLE = document.createElement("div");
    INFOBULLE.className = "infobulle";
    document.body.appendChild(INFOBULLE);
  }

  const placer = (evt) => {
    const marge = 16;
    const r = INFOBULLE.getBoundingClientRect();
    let gauche = evt.clientX + marge;
    let haut = evt.clientY - r.height - marge;
    if (gauche + r.width > window.innerWidth - 8) gauche = evt.clientX - r.width - marge;
    if (haut < 8) haut = evt.clientY + marge;
    INFOBULLE.style.left = gauche + "px";
    INFOBULLE.style.top = haut + "px";
  };

  racine.querySelectorAll("[data-info]").forEach((el) => {
    el.addEventListener("mouseenter", (evt) => {
      INFOBULLE.innerHTML = el.dataset.info;
      INFOBULLE.classList.add("on");
      placer(evt);
    });
    el.addEventListener("mousemove", placer);
    el.addEventListener("mouseleave", () => INFOBULLE.classList.remove("on"));
  });
}

/* ------------------------------------------------------------------ */
/*  Données, période, canal et produit                                 */
/* ------------------------------------------------------------------ */

let TOUTES = [];

// Pilotage quotidien — données de /api/pilotage-quotidien, séparées de TOUTES
// à dessein : jour de l'APPEL, pas jour de réservation (voir ce fichier API).
// Ne participe jamais aux filtres période/canal/produit de la vue cohorte.
let QUOT = [];

let DEBUT = null;
let FIN = null;

const JOUR_MS = 86400000;
const enIso = (d) => d.toISOString().slice(0, 10);
const enDate = (iso) => new Date(iso + "T12:00:00");
const AUJOURDHUI = enIso(new Date());

// Granularité des graphiques en bâtonnés (Dépense/CA et CA contracté/encaissé) :
// "semaine" = tranches glissantes de 7 jours (comportement historique),
// "mois" = un bâton par mois calendaire. Chaque graphique garde son état et
// ses dernières données pour pouvoir se redessiner seul au clic sur le toggle.
let GRANULARITE_CA = "semaine";
let GRANULARITE_DIRECTION = "semaine";
let GRANULARITE_QUOTIDIEN = "semaine";
let GRANULARITE_TRACKING = "semaine";
let DERNIERES_LIGNES_CA = [];
let DERNIERS_CONTRATS_DIRECTION = [];
let DERNIERS_PAIEMENTS_DIRECTION = [];
let DERNIERS_JOURS_QUOTIDIEN = [];

const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

// Graphique "Temporalité de l'acquisition" (sous les cartes de conversion) :
// regroupe Leads / RDV bookés / Ventes par jour de semaine, semaine du mois
// ou mois de l'année, toutes années confondues — pour repérer des créneaux
// structurellement plus ou moins performants (ex. pas de lead le week-end).
let GRANULARITE_TEMPO = "jour"; // "jour" (Lun-Dim) | "semaine" (S1-S4) | "mois" (Janv-Déc)
let DERNIERES_LIGNES_TEMPO = [];
const JOURS_SEMAINE_LONGS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const MOIS_LONGS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

// Découpe une plage de dates (triées, format ISO) en blocs {debut, fin} selon
// la granularité choisie. En semaine : tranches glissantes de 7 jours en
// remontant depuis la plus récente (comportement historique). En mois : un
// bloc par mois calendaire complet couvrant la plage.
function decoupagePeriodes(joursTries, granularite) {
  if (!joursTries.length) return [];
  const premier = joursTries[0];
  const dernier = joursTries[joursTries.length - 1];

  if (granularite === "mois") {
    const blocs = [];
    let curDebut = new Date(enDate(premier).getFullYear(), enDate(premier).getMonth(), 1, 12);
    const limite = enDate(dernier);
    for (let garde = 0; garde < 60; garde++) {
      const curFin = new Date(curDebut.getFullYear(), curDebut.getMonth() + 1, 0, 12);
      blocs.push({ debut: enIso(curDebut), fin: enIso(curFin) });
      if (curFin >= limite) break;
      curDebut = new Date(curDebut.getFullYear(), curDebut.getMonth() + 1, 1, 12);
    }
    return blocs;
  }

  const blocs = [];
  let fin = enDate(dernier);
  for (let garde = 0; garde < 60; garde++) {
    const debut = new Date(fin - 6 * JOUR_MS);
    blocs.unshift({ debut: enIso(debut), fin: enIso(fin) });
    if (enIso(debut) <= premier) break;
    fin = new Date(debut - JOUR_MS);
  }
  return blocs;
}

function libellePeriode(b, granularite) {
  const jourMois = (iso) => {
    const d = enDate(iso);
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  if (granularite === "mois") {
    const d = enDate(b.debut);
    return `${MOIS_COURTS[d.getMonth()]} ${d.getFullYear()}`;
  }
  return `${jourMois(b.debut)} – ${jourMois(b.fin)}`;
}

// Découpage étendu (jour/semaine/mois/année) pour la courbe Tracking — les
// graphiques en bâtonnés n'ont que semaine/mois, décline ici le même principe
// en délégant à decoupagePeriodes() pour ces deux-là.
function decoupagePeriodesEtendu(joursTries, granularite) {
  if (!joursTries.length) return [];

  if (granularite === "jour") return joursTries.map((j) => ({ debut: j, fin: j }));

  if (granularite === "annee") {
    const premier = joursTries[0];
    const dernier = joursTries[joursTries.length - 1];
    const blocs = [];
    for (let an = enDate(premier).getFullYear(); an <= enDate(dernier).getFullYear(); an++) {
      blocs.push({ debut: `${an}-01-01`, fin: `${an}-12-31` });
    }
    return blocs;
  }

  return decoupagePeriodes(joursTries, granularite); // "semaine" | "mois"
}

const JOUR_MOIS_COURT = (iso) => {
  const d = enDate(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function libellePeriodeEtendu(b, granularite) {
  if (granularite === "jour") return JOUR_MOIS_COURT(b.debut);
  if (granularite === "annee") return String(enDate(b.debut).getFullYear());
  return libellePeriode(b, granularite); // "semaine" | "mois"
}

// Boutons "Semaine / Mois" injectés dans un graphique en bâtonnés.
function toggleGranulariteHtml(granulariteActuelle, avecJour = false) {
  return `
    <div class="toggle-granularite">
      ${avecJour ? `<button type="button" class="${granulariteActuelle === "jour" ? "actif" : ""}" data-granularite="jour">Jour</button>` : ""}
      <button type="button" class="${granulariteActuelle === "semaine" ? "actif" : ""}" data-granularite="semaine">Semaine</button>
      <button type="button" class="${granulariteActuelle === "mois" ? "actif" : ""}" data-granularite="mois">Mois</button>
    </div>`;
}

function brancherToggleGranularite(cible, onChange) {
  cible.querySelectorAll(".toggle-granularite button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      onChange(btn.dataset.granularite);
    });
  });
}

const dansPeriode = (l) => {
  if (!DEBUT && !FIN) return true;
  if (!l.jour) return false;
  return (!DEBUT || l.jour >= DEBUT) && (!FIN || l.jour <= FIN);
};

let CANAL = "tout";
let PRODUIT = "tout";
let SOURCE = "tout";

// La table ACQUISITION (dépense/impressions/clics) n'a pas de champ Source
// propre : seul Canal y existe. Mais chaque valeur de Canal correspond sans
// ambiguïté à une Source (confirmé avec Yannis le 02/10) — on dérive donc
// Source depuis Canal au lieu de redemander une saisie manuelle chaque matin.
// Ça permet de filtrer dépense/impressions/clics par Source comme le reste.
const CANAL_VERS_SOURCE = {
  "Fb ads": "Ads",
  "Tiktok ads": "Ads",
  "Google ads": "Ads",
  Instagram: "Organique",
  "Instagram Studio": "Organique",
  "Instagram Agency": "Organique",
  TikTok: "Organique",
  YouTube: "Organique",
  Facebook: "Organique",
  LinkedIn: "Organique",
  "Site web": "Organique",
  // Outbound = UNIQUEMENT la prospection a froid (Cold Call), decision du 29/10
  // (remplace celle du 07/10). Un lead travaille par un setter garde sa source
  // d'origine : "passe par un setter" est une dimension a part (champ Setter).
  "Setting Call": "Autre",
  "Cold Call": "Outbound",
  Autre: "Autre",
};
const CANAL_VERS_SOURCE_MIN = Object.fromEntries(Object.entries(CANAL_VERS_SOURCE).map(([k, v]) => [k.toLowerCase(), v]));
const deriverSource = (canal) => CANAL_VERS_SOURCE_MIN[String(canal || "").toLowerCase()] || "Autre";

const parCanalEtProduit = (lignes) =>
  lignes.filter(
    (l) =>
      (CANAL === "tout" || l.canal === CANAL) &&
      (PRODUIT === "tout" || l.produit === PRODUIT) &&
      (SOURCE === "tout" || l.source === SOURCE)
  );

const lignesFiltrees = () => parCanalEtProduit(TOUTES.filter(dansPeriode));

let COMPARAISON = "precedente";

const BAISSE_EST_BONNE = new Set(["salesCycle", "trackCycle", "coutClient", "coutVente", "coutAppel", "coutRdv", "coutLead", "cpm", "cpc", "dirResiliations"]);
const SANS_JUGEMENT = new Set(["depense"]);

const SEUIL_STABLE_PCT = 5;
const SEUIL_STABLE_PTS = 2;

function plagePrecedente() {
  if (COMPARAISON === "aucune" || !DEBUT || !FIN) return null;

  let a, b;

  if (COMPARAISON === "annee") {
    const recule = (iso) => {
      const d = enDate(iso);
      d.setFullYear(d.getFullYear() - 1);
      return enIso(d);
    };
    a = recule(DEBUT);
    b = recule(FIN);
  } else {
    const duree = Math.round((enDate(FIN) - enDate(DEBUT)) / JOUR_MS) + 1;
    const finPrec = new Date(enDate(DEBUT) - JOUR_MS);
    a = enIso(new Date(finPrec - (duree - 1) * JOUR_MS));
    b = enIso(finPrec);
  }

  return [a, b];
}

function lignesPrecedentes() {
  const plage = plagePrecedente();
  if (!plage) return null;
  const [a, b] = plage;

  return parCanalEtProduit(TOUTES.filter((l) => l.jour && l.jour >= a && l.jour <= b));
}

function ecartDe(actuel, precedent, cle) {
  if (precedent === null || precedent === undefined || actuel === null) return null;
  if (precedent === 0) {
    return actuel > 0 ? { classe: "plat", texte: "rien d'équivalent avant" } : null;
  }

  const p = Math.round(((actuel - precedent) / precedent) * 100);

  if (Math.abs(p) <= SEUIL_STABLE_PCT) {
    return {
      classe: SANS_JUGEMENT.has(cle) ? "neutre" : "stable",
      texte: p === 0 ? "→ stable" : `→ ${Math.abs(p)} %`,
    };
  }

  const monte = p > 0;
  const classe = SANS_JUGEMENT.has(cle) ? "neutre" : (BAISSE_EST_BONNE.has(cle) ? !monte : monte) ? "bon" : "mauvais";

  return { classe, texte: `${monte ? "↑" : "↓"} ${Math.abs(p)} %` };
}

/* ------------------------------------------------------------------ */
/*  Indicateurs                                                        */
/* ------------------------------------------------------------------ */

const ratio = (a, b) => (b > 0 ? a / b : null);

const INDICATEURS = {
  depense: (l) => somme(l, "depense"),
  contracte: (l) => sommeAds(l, caChamp()), // encaissé du mode actif (clé historique conservée)
  roas: (l) => ratio(sommeAds(l, caChamp()), somme(l, "depense")), // ROAS encaissé
  caContracte: (l) => sommeAds(l, caChampCon()),
  roasContracte: (l) => ratio(sommeAds(l, caChampCon()), somme(l, "depense")),
  contracteTous: (l) => somme(l, "contracteTous"),
  roasTousContracte: (l) => ratio(sommeAds(l, "contracteTous"), somme(l, "depense")),
  clients: (l) => somme(l, "clients"),
  encaisse: (l) => somme(l, "encaisseTous"),
  roasTous: (l) => ratio(sommeAds(l, "encaisseTous"), somme(l, "depense")),
  ltv: (l) => ratio(somme(l, "encaisseTous"), somme(l, "clients")),
  // LTV / coût d'acquisition : > 1 = chaque client rapporte plus qu'il n'a coûté.
  // Marge par client : ce qu'il a rapporté à date moins ce qu'il a coûté à acquérir.
  margeClient: (l) => {
    const n = somme(l, "clients");
    return n > 0 ? (somme(l, "encaisseTous") - somme(l, "depense")) / n : null;
  },
  // (margeClient et LTV restent sur tous les clients : ce sont des valeurs client, pas des couts d'acquisition pub.)
  // Combien de fois le 1er achat est dépassé par la valeur à date du client.
  multipleLtv: (l) => ratio(somme(l, "encaisseTous"), somme(l, "contracte1er")),
  ltvSurCout: (l) => ratio(ratio(sommeAds(l, "encaisseTous"), sommeAds(l, "clients")), ratio(somme(l, "depense"), sommeAds(l, "clients"))),
  coutClient: (l) => ratio(somme(l, "depense"), sommeAds(l, "clients")),
  // Dépense « mûre » : la part de la dépense dont les RDV ont une issue connue (Honoré, No-show
  // ou Annulé). Les RDV encore à venir ne peuvent pas avoir produit d'appel honoré ni de vente :
  // les laisser dans la dépense gonflerait mécaniquement le coût par appel honoré et par vente.
  // Répartition au prorata des RDV (la dépense d'un jour est supposée répartie à égalité entre ses RDV).
  depenseMure: (l) => {
    const dep = somme(l, "depense");
    const rdv = sommeAds(l, "rendezVous");
    if (!(rdv > 0)) return dep;
    const resolus = sommeAds(l, "rendezVousConclus") + sommeAds(l, "annules");
    return dep * Math.min(1, resolus / rdv);
  },
  coutVente: (l) => ratio(INDICATEURS.depenseMure(l), sommeAds(l, "ventes")),
  coutAppel: (l) => ratio(INDICATEURS.depenseMure(l), sommeAds(l, "honores")),
  // Coût par call booké : dépense rapportée aux RDV pris (call confirmé),
  // tous statuts confondus — avant même de savoir s'ils seront honorés.
  coutRdv: (l) => ratio(somme(l, "depense"), sommeAds(l, "rendezVous")),
  coutLead: (l) => ratio(somme(l, "depense"), somme(l, "leads")),

  cpm: (l) => {
    const imp = somme(l, "impressions");
    return imp > 0 ? (somme(l, "depense") / imp) * 1000 : null;
  },
  cpc: (l) => ratio(somme(l, "depense"), somme(l, "clics")),
  ctr: (l) => ratio(somme(l, "clics"), somme(l, "impressions")),

  leads: (l) => somme(l, "leads"),
  rendezVous: (l) => somme(l, "rendezVous"),
  rendezVousConclus: (l) => somme(l, "rendezVousConclus"),
  honores: (l) => somme(l, "honores"),
  ventes: (l) => somme(l, "ventes"),
  annules: (l) => somme(l, "annules"),

  // Taux de présence : honorés rapportés aux rendez-vous CONCLUS (Honoré ou
  // No-show), pas à tous les rendez-vous pris. Un rendez-vous encore
  // "Confirmé" (pas encore passé) ne doit pas compter comme une absence :
  // le compter aurait fait chuter artificiellement le taux tant que la
  // période contient des RDV à venir.
  // Taux de presence au JOUR DU RDV (= page Closing) ; les couts restent sur la cohorte de reservation.
  tauxPresence: (l) => ratio(somme(l, "honoresRdv"), somme(l, "rendezVousConclusRdv")),

  // Taux de closing : ventes rapportées aux appels réellement honorés.
  // Closing, annulation et presence au JOUR DU RDV (= page Closing) ; volumes et couts restent sur la reservation.
  tauxClosing: (l) => ratio(somme(l, "ventes"), somme(l, "honoresRdv")),

  // Taux d'annulation : annulés rapportés à TOUS les rendez-vous pris (pas
  // aux seuls rendez-vous conclus) — l'annulation se joue avant que le call
  // ait lieu, donc sa base est le total réservé, comme le taux de closing se
  // base sur les honorés et le taux de présence sur les conclus.
  tauxAnnulation: (l) => ratio(somme(l, "annulesRdv"), somme(l, "rendezVousRdv")),
};

const SEUIL_FIABILITE = 10;

/* ------------------------------------------------------------------ */
/*  Conversion                                                         */
/* ------------------------------------------------------------------ */

const ETAPES = [
  { cle: "leads", nom: "Leads" },
  { cle: "rendezVous", nom: "Rendez-vous pris" },
  { cle: "rendezVousConclus", nom: "RDV conclus" },
  { cle: "honores", nom: "Rendez-vous honorés" },
  { cle: "ventes", nom: "Ventes" },
];

// `parNature` (mode « Tous » uniquement) : [lignes Closing, lignes Rattrapage], pour détailler chaque carte par origine
// comme l'onglet Sales Team > Closing (null dans les autres modes).
function vueConversion(lignes, precedentes, parNature = null) {
  const ecart = (cle) => {
    const f = INDICATEURS[cle];
    return precedentes ? ecartDe(f(lignes), f(precedentes), cle) : null;
  };

  const valeurs = ETAPES.map((e) => INDICATEURS[e.cle](lignes));
  const valeursPrec = precedentes ? ETAPES.map((e) => INDICATEURS[e.cle](precedentes)) : null;

  // Meme jeu de cartes que l'onglet Tracking UTM : + CA encaisse (contracte en sous-chiffre).
  const caEnc = somme(lignes, "encaisse");
  const caEncPrec = precedentes ? somme(precedentes, "encaisse") : null;
  // Mêmes sous-textes que l'onglet Closing : définition de la carte, ou — en mode « Tous » — la répartition
  // Closing / Rattrapage (leads : pas de répartition, un lead ne dépend pas du type de call).
  const modeTous = Array.isArray(parNature);
  const NOMS_NATURE = ["Closing", "Rattrapage"];
  const repart = (calcul, format = nombre) => parNature.map((ls, i) => `<b>${format(calcul(ls))}</b> ${NOMS_NATURE[i]}`).join("<br>");
  const typeCall = enRattrapage() ? "Rattrapage" : "Closing";
  const suffixe = suffixeDeRang(FUNNEL_RANG);
  const notes = {
    leads: null,
    rendezVous: modeTous ? repart(INDICATEURS.rendezVous) : `calls ${typeCall} pris dans la période${suffixe}`,
    rendezVousConclus: modeTous ? repart(INDICATEURS.rendezVousConclus) : "Honoré ou No-show (hors RDV encore à venir)",
    honores: modeTous ? repart(INDICATEURS.honores) : `calls ${typeCall} réellement tenus`,
    ventes:
      (modeTous ? repart(INDICATEURS.ventes) : valeurs[3] ? `sur ${nombre(valeurs[3])} honoré${valeurs[3] > 1 ? "s" : ""}` : "aucun call honoré") +
      `<br>${sousChiffre("Signatures", nombre(somme(lignes, "signatures")))}`,
  };
  const ventesTotal = valeurs[4];
  const noteCA = [
    sousChiffre("Contracté", euros(somme(lignes, "contracte"))),
    modeTous ? repart((ls) => somme(ls, "encaisse"), euros) : ventesTotal ? `${nombre(ventesTotal)} vente${ventesTotal > 1 ? "s" : ""}` : "aucune vente",
  ].join("<br>");
  document.getElementById("conv").innerHTML = ETAPES.map((e, i) =>
    carteGrille(e.nom, nombre(valeurs[i]), notes[e.cle], ecart(e.cle), e.cle === "leads" ? REF.lead : e.cle === "ventes" ? REF.signature : REF.prise)
  ).join("") +
    carteGrille("CA encaissé", euros(caEnc), noteCA, precedentes ? ecartDe(caEnc, caEncPrec, "contracte") : null, REF.signature);

  const presence = INDICATEURS.tauxPresence(lignes);
  const presencePrec = precedentes ? INDICATEURS.tauxPresence(precedentes) : null;
  const rdvConclus = somme(lignes, "rendezVousConclus");
  const rdvConclusJourRdv = somme(lignes, "rendezVousConclusRdv"); // base du taux de presence (jour du RDV)

  const closing = INDICATEURS.tauxClosing(lignes);
  const closingPrec = precedentes ? INDICATEURS.tauxClosing(precedentes) : null;
  const appels = somme(lignes, "honoresRdv"); // base du taux de closing (jour du RDV)

  // Taux d'annulation sur R1 Closing uniquement : `lignes` vient toujours de
  // TOUTES (/api/acquisition), déjà recalculée en ne gardant que les calls
  // Closing de rang R1 — cf. commentaire en tête de ce fichier API.
  const annulation = INDICATEURS.tauxAnnulation(lignes);
  const annulationPrec = precedentes ? INDICATEURS.tauxAnnulation(precedentes) : null;
  const rdvPris = somme(lignes, "rendezVous");
  const rdvPrevusJourRdv = somme(lignes, "rendezVousRdv"); // base du taux d'annulation (jour du RDV)
  const annulesJourRdv = somme(lignes, "annulesRdv");

  // Pour expliquer le taux "Rendez-vous pris -> RDV conclus" dans l'entonnoir :
  // ce qui n'est ni conclu ni annule est encore "a venir" (RDV futur, pas un souci).
  const annulesCount = somme(lignes, "annules");
  const aVenir = Math.max(0, rdvPris - rdvConclus - annulesCount);

  const fragile = (base) => (base > 0 && base < SEUIL_FIABILITE ? " · trop peu pour conclure" : "");

  const bloc = document.getElementById("qualite");
  if (bloc) {
    bloc.innerHTML =
      carte(
        "Taux d'annulation",
        pourcent(annulation),
        rdvPrevusJourRdv === 0 ? "aucun rendez-vous prévu sur la période" : `sur ${nombre(rdvPrevusJourRdv)} rendez-vous prévus dans la période (closing${suffixeDeRang(FUNNEL_RANG)})${fragile(rdvPrevusJourRdv)}` + detailAnnulation(annulesJourRdv, somme(lignes, "annulesCloserRdv"), somme(lignes, "annulesProspectRdv")),
        annulation !== null && annulationPrec !== null ? ecartPoints(annulation, annulationPrec, true) : null,
        REF.rdv
      ) +
      carte(
        "Taux de présence",
        pourcent(presence),
        rdvConclusJourRdv === 0 ? "aucun rendez-vous conclu sur la période" : `sur ${nombre(rdvConclusJourRdv)} rendez-vous conclu${rdvConclusJourRdv > 1 ? "s" : ""} (RDV tenus dans la période, hors RDV à venir)${fragile(rdvConclusJourRdv)}`,
        presence !== null && presencePrec !== null ? ecartPoints(presence, presencePrec) : null,
        REF.rdv
      ) +
      carte(
        "Taux de closing",
        pourcent(closing),
        appels === 0 ? "aucun appel honoré sur la période" : `sur ${nombre(appels)} appel${appels > 1 ? "s" : ""} honoré${appels > 1 ? "s" : ""}${fragile(appels)}`,
        closing !== null && closingPrec !== null ? ecartPoints(closing, closingPrec) : null,
        "ventes à la signature · honorés au jour du RDV"
      );
  }

  courbeKpiPage("kpi-funnel", {
    defaut: "ventes",
    groupes: [
      ["Volumes", ["leads", "rendezVous", "rendezVousConclus", "honores", "ventes"]],
      ["Taux", ["tauxAnnulation", "tauxPresence", "tauxClosing", "cycle"]],
    ],
    metriques: {
      cycle: { libelleCourt: "Cycle de vente (jours)", format: jours1, decimal: true },
      leads: { libelleCourt: "Leads", format: nombre },
      rendezVous: { libelleCourt: "Rendez-vous pris", format: nombre },
      rendezVousConclus: { libelleCourt: "RDV conclus", format: nombre },
      honores: { libelleCourt: "Rendez-vous honorés", format: nombre },
      ventes: { libelleCourt: "Ventes", format: nombre },
      tauxAnnulation: { libelleCourt: "Taux d'annulation", format: pourcent, decimal: true },
      tauxPresence: { libelleCourt: "Taux de présence", format: pourcent, decimal: true },
      tauxClosing: { libelleCourt: "Taux de closing", format: pourcent, decimal: true },
    },
    jours: lignes.map((l) => l.jour),
    // Cycle de vente (capture du lead -> signature, 1er achat) : lit les calls de /api/tracking, tous rangs
    // confondus (la vente peut etre sur un R2), avec les memes filtres Canal/Produit/Source que la barre.
    // Date = jour de prise du RDV de la vente.
    calcul: (cle, b) =>
      cle === "cycle"
        ? statsCycle(parCanalEtProduitTrack(TRACK_RDV_TOUS.filter((r) => dansBloc(r.jour, b))), "cycleLead").cycle
        : INDICATEURS[cle](lignes.filter((l) => dansBloc(l.jour, b))),
  });

  graphiqueTemporalite(lignes);

  // Base de chaque marche : la valeur de la marche précédente. Depuis l'ajout
  // du step "RDV conclus" (Honoré + No-show, hors RDV encore "Confirmé" à
  // venir) juste avant "Rendez-vous honorés", ce step précédent EST déjà la
  // bonne base pour "honorés" — plus besoin de cas particulier ici (c'était
  // nécessaire avant que "RDV conclus" n'existe comme marche à part entière).
  const bases = (jeu, vals) => ETAPES.map((e, i) => (i === 0 ? null : vals[i - 1]));

  entonnoir("entonnoir", ETAPES, valeurs, valeursPrec, bases(lignes, valeurs), valeursPrec ? bases(precedentes, valeursPrec) : null, {
    aVenir,
    annulesCount,
    annulationPct: annulation,
  });
  camembertsConversion(lignes);
}

// `baisseEstBonne` : par défaut une hausse est "bon" (présence, closing...).
// Pour un taux dont la baisse est souhaitable (annulation), passer true.
function ecartPoints(actuel, precedent, baisseEstBonne = false) {
  if (actuel === null || precedent === null) return null;

  const brut = (actuel - precedent) * 100;
  const pts = Math.abs(brut) < 10 ? Math.round(brut * 10) / 10 : Math.round(brut);

  const valeur = Math.abs(pts).toString().replace(".", ",");
  const unite = `pt${Math.abs(pts) >= 2 ? "s" : ""}`;

  if (Math.abs(pts) <= SEUIL_STABLE_PTS) {
    return { classe: "stable", texte: pts === 0 ? "→ stable" : `→ ${valeur} ${unite}` };
  }

  const monte = pts > 0;
  const classe = (baisseEstBonne ? !monte : monte) ? "bon" : "mauvais";

  return { classe, texte: `${monte ? "↑" : "↓"} ${valeur} ${unite}` };
}

const marqueur = (e) => (e ? ` <span class="ecart-inline ${e.classe}">${e.texte}</span>` : "");

function entonnoir(cibleId, ETAPES, valeurs, valeursPrec, bases, basesPrec, extra = {}) {
  const cible = document.getElementById(cibleId);
  if (!cible) return;

  const base = valeurs[0];
  const max = Math.max(...valeurs);

  if (!max) {
    cible.innerHTML = `<div style="color:var(--txt3)">Pas encore de données sur cette période.</div>`;
    return;
  }

  const L = 1000, H = 300, MARGE = 62, CY = H / 2, DEMI_MAX = 116, PLANCHER = 6;
  const pas = (L - 2 * MARGE) / (ETAPES.length - 1);
  const x = (i) => MARGE + i * pas;
  const demi = (i) => Math.max(PLANCHER, (valeurs[i] / max) * DEMI_MAX);

  const bord = (signe) => {
    let d = `M ${x(0)} ${CY + signe * demi(0)}`;
    for (let i = 1; i < ETAPES.length; i++) {
      const x0 = x(i - 1), x1 = x(i);
      const y0 = CY + signe * demi(i - 1), y1 = CY + signe * demi(i);
      d += ` C ${x0 + pas / 2} ${y0} ${x1 - pas / 2} ${y1} ${x1} ${y1}`;
    }
    return d;
  };

  const dernier = ETAPES.length - 1;

  let bas = "";
  for (let i = ETAPES.length - 1; i > 0; i--) {
    const x0 = x(i), x1 = x(i - 1);
    const y0 = CY + demi(i), y1 = CY + demi(i - 1);
    bas += ` C ${x0 - pas / 2} ${y0} ${x1 + pas / 2} ${y1} ${x1} ${y1}`;
  }
  const silhouette = bord(-1) + ` L ${x(dernier)} ${CY + demi(dernier)}` + bas + " Z";

  const etiquettes = ETAPES.map(
    (e, i) => `<div class="etq" style="left:${(x(i) / L) * 100}%">
      <span class="etq-nb">${nombre(valeurs[i])}</span>
      <span class="etq-nom">${e.nom}</span>
    </div>`
  ).join("");

  const zones = ETAPES.map((e, i) => {
    const partBase = base ? Math.round((valeurs[i] / base) * 100) : null;
    const versPrec =
      i > 0 && valeurs[i - 1]
        ? `<span>Depuis ${ETAPES[i - 1].nom.toLowerCase()}<b>${Math.round((valeurs[i] / valeurs[i - 1]) * 100)} %</b></span>`
        : "";
    const bulle = `<strong>${e.nom}</strong>
      <span>Volume<b>${nombre(valeurs[i])}</b></span>
      ${versPrec}
      ${partBase !== null && i > 0 ? `<span class="bulle-pied">Des leads<b>${partBase} %</b></span>` : ""}`;
    return `<div class="zone-etage" style="left:${((x(i) - pas / 2) / L) * 100}%;width:${(pas / L) * 100}%"${info(bulle)}></div>`;
  }).join("");

  const taux = ETAPES.slice(1)
    .map((e, k) => {
      const i = k + 1;
      const avant = bases[i];
      const milieu = ((x(i - 1) + x(i)) / 2 / L) * 100;

      if (!avant) {
        return `<div class="taux" style="left:${milieu}%"><span class="muet">—</span></div>`;
      }

      const t = Math.round((valeurs[i] / avant) * 100);
      const anomalie = t > 100;
      const avantP = basesPrec ? basesPrec[i] : null;
      const ecart = valeursPrec && avantP ? ecartPoints(valeurs[i] / avant, valeursPrec[i] / avantP) : null;

      // Base personnalisee d'une etape (ex. taux de show-up calcule sur les calls conclus, pas sur les calls bookes).
      const nomBase = (extra.nomsBase && extra.nomsBase[i]) || ETAPES[i - 1].nom;
      const libelleBase = nomBase.toLowerCase();

      // "Rendez-vous pris → RDV conclus" : ce taux mélange de base les RDV
      // encore "Confirmé" (pas encore passés, pas un souci) et les vrais
      // annulés (un souci). On l'affiche quand meme, mais avec le detail
      // (RDV a venir + taux d'annulation) pour que le pourcentage se
      // comprenne sans ambiguite, au lieu du "—" muet d'avant.
      if (e.cle === "rendezVousConclus") {
        const { aVenir = 0, annulesCount = 0, annulationPct = null } = extra;
        const bulle = `<strong>${ETAPES[i - 1].nom} → ${e.nom}</strong>
          <span>Taux<b>${t} %</b></span>
          <span>Base<b>${nombre(avant)} ${libelleBase}</b></span>
          <span>Conclus<b>${nombre(valeurs[i])}</b></span>
          <span class="bulle-pied">Dont ${nombre(aVenir)} encore à venir (pas un souci) et ${nombre(annulesCount)} annulés, soit un taux d'annulation de ${pourcent(annulationPct)}.</span>`;

        return `<div class="taux" style="left:${milieu}%"${info(bulle)}>
          <span class="t-valeur">${t} %</span>${marqueur(ecart)}
          <span class="t-base">dont ${nombre(aVenir)} à venir</span>
        </div>`;
      }

      const bulle = `<strong>${nomBase} → ${e.nom}</strong>
        <span>Taux<b>${t} %</b></span>
        <span>Base<b>${nombre(avant)} ${libelleBase}</b></span>
        <span>Arrivés<b>${nombre(valeurs[i])}</b></span>`;

      return `<div class="taux${anomalie ? " anomalie" : ""}" style="left:${milieu}%"${info(bulle)}>
        <span class="t-valeur">${t} %</span>${marqueur(ecart)}
        ${anomalie ? '<span class="t-note">étage plus large que le précédent</span>' : ""}
      </div>`;
    })
    .join("");

  // ID de dégradé unique par cible : plusieurs entonnoirs sur la même page
  // (Performance + Sales Team Closing + Setting) avec le même id de gradient
  // entrent en collision — le navigateur ne résout alors qu'un seul des deux
  // <linearGradient>, et les autres entonnoirs se retrouvent avec un
  // remplissage transparent (silhouette vide à l'intérieur).
  const idDegrade = `degrade-entonnoir-${cibleId}`;

  const morceaux = [
    `<div class="entonnoir-fig">
      <div class="etiquettes">${etiquettes}</div>
      <svg class="entonnoir-svg" viewBox="0 0 ${L} ${H}" preserveAspectRatio="none">
        <defs>
          <linearGradient id="${idDegrade}" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="rgba(201,166,255,.42)"></stop>
            <stop offset="55%" stop-color="rgba(201,166,255,.24)"></stop>
            <stop offset="100%" stop-color="rgba(230,25,176,.34)"></stop>
          </linearGradient>
        </defs>
        <path d="${silhouette}" fill="url(#${idDegrade})"
          stroke="rgba(201,166,255,.42)" stroke-width="1.5"
          vector-effect="non-scaling-stroke"></path>
      </svg>
      <div class="zones">${zones}</div>
      <div class="taux-rangee">${taux}</div>
    </div>`,
  ];

  const ventes = valeurs[valeurs.length - 1];
  const baseP = valeursPrec ? valeursPrec[0] : null;
  const ecartGlobal =
    valeursPrec && baseP && base ? ecartPoints(ventes / base, valeursPrec[valeursPrec.length - 1] / baseP) : null;

  const global = base
    ? `<strong>${((ventes / base) * 100).toFixed(1).replace(".", ",")} %</strong>
       des leads aboutissent à une vente${marqueur(ecartGlobal)}`
    : `Chaîne complète incalculable : aucun lead sur la période.`;

  cible.innerHTML = morceaux.join("") + `<div class="entonnoir-global">${global}</div>`;
  brancherInfobulles(cible);
}

/* ------------------------------------------------------------------ */
/*  Dépense et chiffre d'affaires, par tranche de 7 jours              */
/* ------------------------------------------------------------------ */

function tranches7(lignes, granularite) {
  const jours = lignes.map((l) => l.jour).filter(Boolean).sort();
  if (!jours.length) return [];

  const blocs = decoupagePeriodesEtendu(jours, granularite); // jour | semaine | mois

  return blocs
    .map((b) => {
      const dedans = lignes.filter((l) => l.jour >= b.debut && l.jour <= b.fin);
      const premier = somme(dedans, "encaisse1er");
      const encaisse = somme(dedans, "encaisseTous");
      // Renouvellements = ce que ces clients ont payé en plus de leur 1er achat.
      return { ...b, depense: somme(dedans, "depense"), contracte: premier, premierCon: somme(dedans, "contracte1er"), renouv: Math.max(0, encaisse - premier), total: Math.max(premier, encaisse) };
    })
    // On n'affiche une tranche que si elle a une dépense ou un CA à montrer :
    // des colonnes vides à hauteur minimale poussaient le graphique hors de
    // son cadre quand la période couvrait beaucoup de semaines/mois inactifs.
    .filter((b) => b.depense > 0 || b.total > 0);
}

function graphiqueCa(lignes) {
  DERNIERES_LIGNES_CA = lignes;

  const cible = document.getElementById("graph-ca");
  if (!cible) return;

  const granularite = GRANULARITE_CA;
  const blocs = tranches7(lignes, granularite);
  const toggle = toggleGranulariteHtml(granularite, true);

  if (!blocs.length) {
    cible.innerHTML = toggle + `<div style="color:var(--txt3)">Pas encore de données.</div>`;
    brancherToggleGranularite(cible, (g) => {
      GRANULARITE_CA = g;
      graphiqueCa(DERNIERES_LIGNES_CA);
    });
    return;
  }

  const max = Math.max(1, ...blocs.flatMap((b) => [b.depense, b.total]));
  const h = (v) => Math.round((v / max) * 100);

  const legende = `
    <div class="legende-graph">
      <span><i class="b-depense"></i>Dépense pub</span>
      <span><i class="b-contracte"></i>1er achat encaissé des clients acquis</span>
      <span><i class="b-renouv"></i>Renouvellements (LTV à date)</span>
    </div>
    <p class="note-graph">Chaque période montre ce que les clients <em>acquis cette période</em> ont payé à date : les périodes récentes sont plus basses, les clients n'ont pas encore renouvelé.</p>`;

  const colonnes = blocs
    .map((b) => {
      const roas1 = b.depense > 0 ? (b.contracte / b.depense).toFixed(2).replace(".", ",") + " ×" : "—";
      const roas1Con = b.depense > 0 ? (b.premierCon / b.depense).toFixed(2).replace(".", ",") + " ×" : "—";
      const roasT = b.depense > 0 ? (b.total / b.depense).toFixed(2).replace(".", ",") + " ×" : "—";
      const libelle = libellePeriodeEtendu(b, granularite);
      const bulle = `<strong>${libelle}</strong>
        <span><i class="p-depense"></i>Dépense pub<b>${euros(b.depense)}</b></span>
        <span><i class="p-contracte"></i>1er achat encaissé<b>${euros(b.contracte)}</b></span>
        <span class="bulle-pied">1er achat contracté<b>${euros(b.premierCon)}</b></span>
        <span><i class="p-renouv"></i>Renouvellements<b>${euros(b.renouv)}</b></span>
        <span class="bulle-pied">ROAS 1er achat encaissé<b>${roas1}</b></span>
        <span class="bulle-pied">ROAS 1er achat contracté<b>${roas1Con}</b></span>
        <span class="bulle-pied">ROAS encaissé tous contrats<b>${roasT}</b></span>`;
      return `<div class="barre-col"${info(bulle)}>
        <div class="valeur">${roasT}</div>
        <div class="zone">
          <div class="groupe-barres">
            <div class="barre b-depense" data-hauteur="${h(b.depense)}"></div>
            <div class="barre pile" data-hauteur="${h(b.total)}">
              <div class="b-renouv" style="flex:${b.renouv}"></div>
              <div class="b-contracte" style="flex:${b.contracte}"></div>
            </div>
          </div>
        </div>
        <div class="jour">${libelle}</div>
      </div>`;
    })
    .join("");

  cible.innerHTML = toggle + legende + `<div class="histo-barres">${colonnes}</div>`;
  brancherInfobulles(cible);
  brancherToggleGranularite(cible, (g) => {
    GRANULARITE_CA = g;
    graphiqueCa(DERNIERES_LIGNES_CA);
  });

  requestAnimationFrame(() =>
    setTimeout(() => {
      cible.querySelectorAll(".barre").forEach((b) => {
        b.style.height = b.dataset.hauteur + "%";
      });
    }, 120)
  );
}

/* ------------------------------------------------------------------ */
/*  Temporalité de l'acquisition (jour de semaine / semaine du mois /   */
/*  mois de l'année) — repérer les créneaux les plus performants.      */
/* ------------------------------------------------------------------ */

// Regroupe les lignes filtrées (toutes années confondues) dans les buckets
// du mode choisi. Les buckets vides restent dans le résultat (contrairement
// à tranches7) : un bâton à zéro, par exemple le dimanche, EST l'information
// recherchée — il ne faut pas le faire disparaître.
// Clé de regroupement d'un jour selon le mode (même règle pour les volumes et
// pour le décompte des jours calendaires de chaque bucket).
function cleTemporalite(d, mode) {
  if (mode === "jour") return JOURS_SEMAINE_LONGS[(d.getDay() + 6) % 7]; // getDay() : 0=dimanche -> on remet Lundi en premier
  if (mode === "semaine") return `Semaine ${Math.min(4, Math.ceil(d.getDate() / 7))}`; // jours 29-31 rattachés à la semaine 4
  return MOIS_LONGS[d.getMonth()];
}

function bucketsTemporalite(lignes, mode) {
  const ordre = mode === "jour" ? JOURS_SEMAINE_LONGS : mode === "semaine" ? ["Semaine 1", "Semaine 2", "Semaine 3", "Semaine 4"] : MOIS_LONGS;

  const parBucket = {};
  ordre.forEach((cle) => (parBucket[cle] = { cle, leads: 0, rendezVous: 0, ventes: 0, nbJours: 0 }));

  lignes.forEach((l) => {
    if (!l.jour) return;
    const b = parBucket[cleTemporalite(enDate(l.jour), mode)];
    if (!b) return;
    b.leads += l.leads || 0;
    b.rendezVous += l.rendezVous || 0;
    b.ventes += l.ventes || 0;
  });

  // Jours calendaires couverts par bucket : un mardi de plus dans la période ne
  // doit pas faire passer le mardi pour un « temps fort ». Les comparaisons se
  // font donc par jour couvert (volume moyen par jour), pas en volume brut.
  const jours = lignes.map((l) => l.jour).filter(Boolean).sort();
  if (jours.length) {
    const fin = enDate(jours[jours.length - 1]);
    for (let d = enDate(jours[0]); d <= fin; d.setDate(d.getDate() + 1)) {
      const b = parBucket[cleTemporalite(d, mode)];
      if (b) b.nbJours += 1;
    }
  }

  return ordre.map((cle) => parBucket[cle]);
}

// Lecture rapide du graphique : où sont les temps forts ? Un bucket est « fort »
// s'il fait au moins 20 % de plus que la moyenne par jour, « faible » s'il fait
// au moins 20 % de moins (indice = moyenne par jour du bucket / moyenne par jour globale).
function analyseTemporalite(blocs, mode) {
  const totalJours = blocs.reduce((t, b) => t + b.nbJours, 0);
  const lire = (champ) => {
    const total = blocs.reduce((t, b) => t + b[champ], 0);
    const moyJour = totalJours ? total / totalJours : 0;
    const lignes = blocs
      .filter((b) => b.nbJours > 0)
      .map((b) => ({ b, part: total ? b[champ] / total : 0, indice: moyJour ? b[champ] / b.nbJours / moyJour : 0 }));
    return { total, lignes };
  };
  const leads = lire("leads");
  const rdv = lire("rendezVous");
  const ventes = lire("ventes");
  const phrases = [];
  const nomBucket = (b) => (mode === "jour" ? b.cle.toLowerCase() : b.cle.toLowerCase());
  const indiceTxt = (i) => "×" + i.toFixed(1).replace(".", ",");

  const forts = (r) => r.lignes.filter((x) => x.indice >= 1.2).sort((a, b) => b.indice - a.indice);
  const faibles = (r) => r.lignes.filter((x) => x.indice <= 0.8).sort((a, b) => a.indice - b.indice);

  const phraseVolume = (libelle, r, minTotal) => {
    if (r.total < minTotal) return null;
    const f = forts(r).slice(0, 2);
    const w = faibles(r).slice(0, 2);
    if (!f.length && !w.length) return `${libelle} : répartition homogène, aucun créneau ne se détache de la moyenne.`;
    const partFort = f.length ? `temps fort ${f.map((x) => `${nomBucket(x.b)} (${pourcent(x.part)} du total, ${indiceTxt(x.indice)} la moyenne)`).join(", ")}` : "";
    const partFaible = w.length ? `temps faible ${w.map((x) => `${nomBucket(x.b)} (${pourcent(x.part)}, ${indiceTxt(x.indice)})`).join(", ")}` : "";
    return `${libelle} : ${[partFort, partFaible].filter(Boolean).join(" ; ")}.`;
  };

  phrases.push(phraseVolume("Leads", leads, 20));
  phrases.push(phraseVolume("RDV bookés", rdv, 10));

  // Taux de booking par créneau : RDV bookés / leads (créneaux avec au moins 10 leads).
  const tauxGlobal = leads.total ? rdv.total / leads.total : null;
  const tauxBuckets = blocs.filter((b) => b.leads >= 10).map((b) => ({ b, taux: b.rendezVous / b.leads }));
  if (tauxGlobal !== null && tauxBuckets.length >= 2) {
    tauxBuckets.sort((a, b) => b.taux - a.taux);
    const haut = tauxBuckets[0];
    const bas = tauxBuckets[tauxBuckets.length - 1];
    if (haut.taux - bas.taux >= 0.05) {
      phrases.push(
        `Taux de RDV par lead (moyenne ${pourcent(tauxGlobal)}) : le meilleur est ${nomBucket(haut.b)} à ${pourcent(haut.taux)}, le plus faible ${nomBucket(bas.b)} à ${pourcent(bas.taux)}.`
      );
    }
  }

  if (ventes.total >= 5) phrases.push(phraseVolume("Ventes", ventes, 5));
  else if (ventes.total > 0) phrases.push(`Ventes : seulement ${nombre(ventes.total)} sur la période, trop peu pour dégager un temps fort.`);

  if (leads.total < 30) phrases.push("Échantillon court : élargis la période pour que ces repères soient fiables.");
  return phrases.filter(Boolean);
}

function toggleTemporaliteHtml(modeActuel) {
  return `
    <div class="toggle-granularite">
      <button type="button" class="${modeActuel === "jour" ? "actif" : ""}" data-mode-tempo="jour">Jour de la semaine</button>
      <button type="button" class="${modeActuel === "semaine" ? "actif" : ""}" data-mode-tempo="semaine">Semaine du mois</button>
      <button type="button" class="${modeActuel === "mois" ? "actif" : ""}" data-mode-tempo="mois">Mois de l'année</button>
    </div>`;
}

function brancherToggleTemporalite(cible, onChange) {
  cible.querySelectorAll("[data-mode-tempo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      onChange(btn.dataset.modeTempo);
    });
  });
}

function graphiqueTemporalite(lignes) {
  DERNIERES_LIGNES_TEMPO = lignes;

  const cible = document.getElementById("graph-temporalite");
  if (!cible) return;

  const mode = GRANULARITE_TEMPO;
  const blocs = bucketsTemporalite(lignes, mode);
  const toggle = toggleTemporaliteHtml(mode);
  const rebrancher = () =>
    brancherToggleTemporalite(cible, (m) => {
      GRANULARITE_TEMPO = m;
      graphiqueTemporalite(DERNIERES_LIGNES_TEMPO);
    });

  const aucuneActivite = !blocs.some((b) => b.leads || b.rendezVous || b.ventes);
  if (aucuneActivite) {
    cible.innerHTML = toggle + `<div style="color:var(--txt3)">Pas encore de données.</div>`;
    rebrancher();
    return;
  }

  const max = Math.max(1, ...blocs.flatMap((b) => [b.leads, b.rendezVous, b.ventes]));
  const h = (v) => Math.round((v / max) * 100);

  const legende = `
    <div class="legende-graph">
      <span><i class="b-temp-leads"></i>Leads</span>
      <span><i class="b-temp-rdv"></i>RDV bookés</span>
      <span><i class="b-temp-ventes"></i>Ventes</span>
    </div>`;

  const totalLeads = blocs.reduce((t, b) => t + b.leads, 0);
  const totalRdv = blocs.reduce((t, b) => t + b.rendezVous, 0);
  const totalVentes = blocs.reduce((t, b) => t + b.ventes, 0);
  const part = (v, total) => (total ? v / total : null);

  const colonnes = blocs
    .map((b) => {
      const tauxRdv = b.leads ? b.rendezVous / b.leads : null;
      const bulle = `<strong>${b.cle}</strong>
        <span><i class="p-temp-leads"></i>Leads<b>${nombre(b.leads)} · ${pourcent(part(b.leads, totalLeads))}</b></span>
        <span><i class="p-temp-rdv"></i>RDV bookés<b>${nombre(b.rendezVous)} · ${pourcent(part(b.rendezVous, totalRdv))}</b></span>
        <span><i class="p-temp-ventes"></i>Ventes<b>${nombre(b.ventes)} · ${pourcent(part(b.ventes, totalVentes))}</b></span>
        <span>Taux de RDV par lead<b>${pourcent(tauxRdv)}</b></span>
        <span>Jours couverts<b>${nombre(b.nbJours)}</b></span>`;
      return `<div class="barre-col"${info(bulle)}>
        <div class="zone">
          <div class="groupe-barres">
            <div class="barre b-temp-leads"  data-hauteur="${h(b.leads)}"></div>
            <div class="barre b-temp-rdv"    data-hauteur="${h(b.rendezVous)}"></div>
            <div class="barre b-temp-ventes" data-hauteur="${h(b.ventes)}"></div>
          </div>
        </div>
        <div class="jour">${b.cle}</div>
        <div class="jour" style="opacity:.75;font-size:.8em">${pourcent(part(b.leads, totalLeads))} des leads</div>
        <div class="jour" style="opacity:.75;font-size:.8em">${tauxRdv === null ? "—" : pourcent(tauxRdv) + " en RDV"}</div>
      </div>`;
    })
    .join("");

  const phrasesAnalyse = analyseTemporalite(blocs, mode);
  const analyse = phrasesAnalyse.length
    ? `<div class="convention rv" style="margin-top:16px"><strong>Lecture rapide.</strong><ul style="margin:8px 0 0 18px;padding:0">${phrasesAnalyse
        .map((p) => `<li style="margin:4px 0">${p}</li>`)
        .join("")}</ul><p style="margin:10px 0 0;opacity:.75">Un créneau est « fort » s'il fait au moins 20 % de plus que la moyenne par jour, « faible » s'il fait au moins 20 % de moins. Les volumes sont comparés par jour couvert, pas en brut.</p></div>`
    : "";

  cible.innerHTML = toggle + legende + `<div class="histo-barres">${colonnes}</div>` + analyse;
  brancherInfobulles(cible);
  rebrancher();

  requestAnimationFrame(() =>
    setTimeout(() => {
      cible.querySelectorAll(".barre").forEach((b) => {
        b.style.height = b.dataset.hauteur + "%";
      });
    }, 120)
  );
}

/* ------------------------------------------------------------------ */
/*  Répartition par canal                                              */
/* ------------------------------------------------------------------ */

const PALETTE = ["#C9A6FF", "#E619B0", "#6FD3A3", "#F0B95A", "#7FE3E3", "#F08585", "#9B6BFF"];
let COULEUR_CANAL = {};

function fixerCouleurs() {
  const canaux = [...new Set(TOUTES.map((l) => l.canal).filter(Boolean))].sort();
  COULEUR_CANAL = Object.fromEntries(canaux.map((c, i) => [c, PALETTE[i % PALETTE.length]]));
}

// Dimension de la repartition Paid Ads : "canal" ou "produit" (selecteur au-dessus des blocs).
let REPART_DIM = "canal";
function couleurDim(dim, nom) {
  if (dim === "canal") return COULEUR_CANAL[nom] || "#8895A7";
  const noms = [...new Set(TOUTES.map((l) => l.produit).filter(Boolean))].sort();
  const i = noms.indexOf(nom);
  return i < 0 ? "#8895A7" : PALETTE[i % PALETTE.length];
}

function camembert(titre, lignes, champ, format, dim = "canal") {
  const parTotal = {};
  lignes.forEach((l) => {
    const c = l[dim] || "Inconnu";
    parTotal[c] = (parTotal[c] || 0) + (l[champ] || 0);
  });

  const parts = Object.entries(parTotal)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([nom, valeur]) => [nom, valeur, couleurDim(dim, nom)]);

  return disque(titre, parts, format);
}

function disque(titre, parts, format, centre = null) {
  const total = parts.reduce((s, [, v]) => s + v, 0);

  if (!total) {
    return `<div class="glass camembert rv">
      <h3>${titre}</h3>
      <div class="vide">Rien à répartir sur cette période.</div>
    </div>`;
  }

  const bulle = ([nom, valeur, , second]) =>
    `<strong>${nom}</strong>
     <span>Volume<b>${format(valeur)}</b></span>
     <span>Part du total<b>${Math.round((valeur / total) * 100)} %</b></span>
     ${second ? `<span class="bulle-pied">${second}</span>` : ""}`;

  // Au-delà de 10 valeurs (courant sur une dimension UTM à forte cardinalité
  // comme Content ou Campagne) : la légende ET l'anneau lui-même devenaient
  // illisibles (plein de tranches fines indiscernables). On plafonne les deux
  // — l'anneau agrège le surplus dans une tranche "Autres", la légende le
  // garde en détail derrière un "voir plus".
  const LIMITE_LEGENDE = 10;
  const visiblesParts = parts.slice(0, LIMITE_LEGENDE);
  const masquees = parts.slice(LIMITE_LEGENDE);
  const sommeAutres = masquees.reduce((s, p) => s + p[1], 0);
  const partsArc = masquees.length
    ? [...visiblesParts, [`Autres (${masquees.length} valeurs)`, sommeAutres, "#8895A7", null]]
    : visiblesParts;
  const iAutres = LIMITE_LEGENDE; // index de la tranche "Autres" dans partsArc/arcs

  let cumul = 0;
  const arcs = partsArc
    .map((p, i) => {
      const pct = (p[1] / total) * 100;
      const arc = `<circle class="part" data-i="${i}"${info(bulle(p))} cx="21" cy="21" r="15.915" fill="none"
        stroke="${p[2]}" stroke-width="6.5"
        stroke-dasharray="${pct.toFixed(2)} ${(100 - pct).toFixed(2)}"
        stroke-dashoffset="${(100 - cumul).toFixed(2)}"></circle>`;
      cumul += pct;
      return arc;
    })
    .join("");

  const ligne = (p, i) => `<div class="part-ligne" data-i="${i}"${info(bulle(p))}>
        <i style="background:${p[2]}"></i>
        <span class="nom">${p[0]}${p[3] ? `<em class="taux-etape">${p[3]}</em>` : ""}</span>
        <span class="pct">${Math.round((p[1] / total) * 100)} %</span>
        <span class="montant">${format(p[1])}</span>
      </div>`;

  const visibles = visiblesParts.map(ligne).join("");

  // Les lignes masquées n'ont pas de tranche individuelle dans l'anneau (elles
  // sont fondues dans "Autres") : leur survol pointe toutes vers cette même
  // tranche agrégée, pas vers un index inexistant.
  const legende =
    visibles +
    (masquees.length
      ? `<div class="parts-plus" hidden>${masquees.map((p) => ligne(p, iAutres)).join("")}</div>
         <button type="button" class="parts-voir-plus" data-n="${masquees.length}">Voir ${masquees.length} de plus</button>`
      : "");

  const centres = partsArc
    .map((p) => JSON.stringify({ v: format(p[1]), n: Math.round((p[1] / total) * 100) + " %" }))
    .join(",");

  return `<div class="glass camembert rv">
    <h3>${titre}</h3>
    <div class="disque-enveloppe" data-centres="[${centres.replace(/"/g, "&quot;")}]">
      <svg class="disque" viewBox="0 0 42 42" role="img" aria-label="${titre}">
        <circle class="fond" cx="21" cy="21" r="15.915" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="6.5"></circle>
        ${arcs}
      </svg>
      <div class="disque-centre">
        <span class="c-valeur">${centre ? centre.valeur : format(total)}</span>
        <span class="c-nom">${centre ? centre.nom : "total"}</span>
      </div>
    </div>
    <div class="parts">${legende}</div>
  </div>`;
}

const formatRoas = (v) => (v === null || v === undefined ? "—" : v.toFixed(2).replace(".", ",") + " ×");

// Disque d'un RATIO (ROAS, CAC) par canal ou produit : chaque tranche = la valeur de l'element
// rapportee a la somme des valeurs (lecture relative : qui pese le plus dans l'efficacite).
// Le centre affiche la valeur GLOBALE reelle (ratio sur l'ensemble), pas la somme des ratios.
function camembertRatio(titre, lignes, calcul, format, dim, nomCentre) {
  const groupes = {};
  lignes.forEach((l) => {
    const c = l[dim] || "Inconnu";
    (groupes[c] = groupes[c] || []).push(l);
  });
  const parts = Object.entries(groupes)
    .map(([nom, ls]) => [nom, calcul(ls), somme(ls, "depense")])
    .filter(([, v, dep]) => v !== null && v !== undefined && isFinite(v) && v > 0 && dep > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([nom, v, dep]) => [nom, v, couleurDim(dim, nom), `Dépense pub : ${euros(dep)}`]);
  const global = calcul(lignes);
  return disque(titre, parts, format, { valeur: global === null || global === undefined || !isFinite(global) ? "—" : format(global), nom: nomCentre });
}

function camemberts(lignes) {
  const cible = document.getElementById("camemberts");
  if (!cible) return;

  const unite = REPART_DIM === "produit" ? "produit" : "canal";
  const choix = document.getElementById("camemberts-dim");
  if (choix) {
    choix.innerHTML = `<div class="toggle-granularite">
      <button type="button" class="${unite === "canal" ? "actif" : ""}" data-dim="canal">Par canal</button>
      <button type="button" class="${unite === "produit" ? "actif" : ""}" data-dim="produit">Par produit</button>
    </div>`;
    choix.querySelectorAll("button").forEach((btn) =>
      btn.addEventListener("click", () => {
        if (btn.classList.contains("actif")) return;
        REPART_DIM = btn.dataset.dim;
        camemberts(lignes);
      })
    );
  }

  // Les camemberts restent affichés même avec un seul canal / produit (disque plein) ; message seulement sans aucune dépense.
  const nomsDepense = [...new Set(lignes.filter((l) => l.depense > 0).map((l) => (unite === "produit" ? l.produit : l.canal)))];
  if (nomsDepense.length < 1) {
    cible.innerHTML = `<div class="vide">Aucune dépense sur la période.</div>`;
    return;
  }

  cible.innerHTML = [
    // Allocation du budget et efficacite. Rendez-vous, ventes et CA par canal vivent deja dans Tracking UTM.
    camembert("Dépense pub", lignes, "depense", euros, unite),
    camembertRatio(`CAC par ${unite}`, lignes, (ls) => INDICATEURS.coutClient(ls), euros, unite, "CAC global"),
    camembertRatio(`ROAS par ${unite}`, lignes, (ls) => INDICATEURS.roas(ls), formatRoas, unite, "ROAS global"),
  ].join("");

  // Les blocs viennent d'etre reconstruits : l'observateur d'apparitions ne les
  // a jamais vus, ils resteraient invisibles (ou en transition) apres le toggle.
  // On les affiche tout de suite, sans transition.
  cible.querySelectorAll(".rv").forEach((e) => {
    e.style.transition = "none";
    e.classList.add("on");
  });

  brancherSurvol(cible);
}

/* ------------------------------------------------------------------ */
/*  Camemberts de la section Conversion                                */
/* ------------------------------------------------------------------ */

const TEINTES_PERTE = {
  sansRdv: "#F0B95A",
  nonHonores: "#F08585",
  sansVente: "#C9A6FF",
  vente: "#6FD3A3",
};

function camembertsConversion(lignes) {
  const cible = document.getElementById("camemberts-conv");
  if (!cible) return;

  const v = {
    leads: somme(lignes, "leads"),
    rdv: somme(lignes, "rendezVous"),
    // Base des "non honorés" : seulement les RDV dont l'issue est connue
    // (Honoré/No-show). Un RDV encore "Confirmé" (à venir) n'est pas une
    // absence — l'ignorer ici évite de gonfler artificiellement cette perte.
    rdvConclus: somme(lignes, "rendezVousConclus"),
    honores: somme(lignes, "honores"),
    ventes: somme(lignes, "ventes"),
  };

  const perte = (a, b) => Math.max(0, a - b);
  const tauxPerte = (perdus, base) => (base > 0 ? `${Math.round((perdus / base) * 100)} % de l'étape` : null);

  const pertes = [
    ["Leads sans rendez-vous", perte(v.leads, v.rdv), TEINTES_PERTE.sansRdv, tauxPerte(perte(v.leads, v.rdv), v.leads)],
    ["Rendez-vous non honorés", perte(v.rdvConclus, v.honores), TEINTES_PERTE.nonHonores, tauxPerte(perte(v.rdvConclus, v.honores), v.rdvConclus)],
    ["Appels sans vente", perte(v.honores, v.ventes), TEINTES_PERTE.sansVente, tauxPerte(perte(v.honores, v.ventes), v.honores)],
    ["Ventes", v.ventes, TEINTES_PERTE.vente, null],
  ].filter(([, valeur]) => valeur > 0);

  // Pertes par canal : combien de leads, canal par canal, n'ont finalement
  // abouti à aucune vente. Complète le camembert de gauche (QUELLE étape fait
  // le plus perdre) par le QUEL canal fait le plus perdre — contrairement à
  // "Ventes par canal" (retiré), qui montrait une réussite, pas une perte,
  // et n'avait donc pas sa place dans une section "Où ça se perd".
  const parCanal = {};
  lignes.forEach((l) => {
    const c = l.canal || "Inconnu";
    const perteLigne = Math.max(0, (l.leads || 0) - (l.ventes || 0));
    parCanal[c] = (parCanal[c] || 0) + perteLigne;
  });
  const pertesParCanal = Object.entries(parCanal)
    .filter(([, val]) => val > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([nom, valeur]) => [nom, valeur, COULEUR_CANAL[nom] || "#8895A7"]);

  cible.innerHTML = [disque("Où la chaîne se perd", pertes, nombre), disque("Pertes par canal", pertesParCanal, nombre)].join("");

  brancherSurvol(cible);
}

function brancherSurvol(cible) {
  cible.querySelectorAll(".camembert").forEach((carteEl) => {
    const svg = carteEl.querySelector(".disque");
    if (!svg) return;

    const enveloppe = carteEl.querySelector(".disque-enveloppe");
    const cValeur = carteEl.querySelector(".c-valeur");
    const cNom = carteEl.querySelector(".c-nom");
    const centres = JSON.parse(enveloppe.dataset.centres || "[]");
    const total = { v: cValeur.textContent, n: cNom.textContent };

    const montrer = (i) => {
      const c = i === null ? total : centres[i];
      if (c) {
        cValeur.textContent = c.v;
        cNom.textContent = c.n;
      }

      svg.classList.toggle("survol", i !== null);
      svg.querySelectorAll(".part").forEach((p) => p.classList.toggle("actif", Number(p.dataset.i) === i));
      carteEl.querySelectorAll(".part-ligne").forEach((l) => l.classList.toggle("actif", Number(l.dataset.i) === i));
    };

    [...svg.querySelectorAll(".part"), ...carteEl.querySelectorAll(".part-ligne")].forEach((el) => {
      el.addEventListener("mouseenter", () => montrer(Number(el.dataset.i)));
      el.addEventListener("mouseleave", () => montrer(null));
    });
  });

  cible.querySelectorAll(".parts-voir-plus").forEach((bouton) => {
    bouton.addEventListener("click", () => {
      const bloc = bouton.previousElementSibling;
      const masque = !bloc.hidden;
      bloc.hidden = masque;
      bouton.textContent = masque ? `Voir ${bouton.dataset.n} de plus` : "Réduire";
    });
  });

  brancherInfobulles(cible);
}

/* ------------------------------------------------------------------ */
/*  Vue d'ensemble                                                     */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Cohortes : l'encaissé des clients acquis, mois après mois          */
/* ------------------------------------------------------------------ */

// Cohorte = mois d'acquisition (jour de la ligne ACQUISITION du client).
// Pour chaque cohorte : encaissé cumulé aux mois M0, M+1, M+2... rapporté à la
// dépense pub de ce même mois (= ROAS cumulé). La courbe "toutes cohortes" ne
// compare chaque mois qu'aux cohortes assez anciennes pour l'avoir vécu : sans
// ça, les cohortes récentes tireraient la courbe vers le bas.
const moisIndex = (cle) => Number(cle.slice(0, 4)) * 12 + Number(cle.slice(5, 7)) - 1;

function calculerCohortes(lignes) {
  // Les cohortes suivent aussi les toggles Closing / Rattrapage / Tous et R1 / R2+ / Tous (type du call de chaque client).
  const typesOk = typesClientsSelonToggles();
  const clients = parCanalEtProduit(CLIENTS_DETAIL.filter((c) => c.jour && dansPeriode(c) && typesOk.includes(c.type || "C1")));
  const aujourdhui = new Date();
  const moisCourant = aujourdhui.getFullYear() * 12 + aujourdhui.getMonth();

  const parCohorte = {};
  const cohorte = (cle) =>
    (parCohorte[cle] = parCohorte[cle] || { cle, clients: 0, renouvele: 0, depense: 0, flux: {} });

  lignes.forEach((l) => {
    if (l.jour && l.depense > 0) cohorte(l.jour.slice(0, 7)).depense += l.depense;
  });

  clients.forEach((c) => {
    const k = cohorte(c.jour.slice(0, 7));
    k.clients += 1;
    if (c.prestations >= 2) k.renouvele += 1;
    c.paiements.forEach((p) => {
      const m = Math.max(0, moisIndex(p.jour) - moisIndex(c.jour));
      k.flux[m] = (k.flux[m] || 0) + p.montant;
    });
  });

  // Seules les cohortes avec une dépense connue sont comparables.
  const cohortes = Object.values(parCohorte)
    .filter((k) => k.depense > 0)
    .sort((x, y) => x.cle.localeCompare(y.cle))
    .map((k) => {
      const age = moisCourant - moisIndex(k.cle);
      const cumul = [];
      let somme = 0;
      for (let m = 0; m <= age; m++) {
        somme += k.flux[m] || 0;
        cumul.push(somme);
      }
      return { ...k, age, cumul, roas: cumul.map((v) => v / k.depense) };
    });

  const ageMax = cohortes.reduce((mx, k) => Math.max(mx, k.age), 0);
  const global = [];
  for (let m = 0; m <= ageMax; m++) {
    const ok = cohortes.filter((k) => k.age >= m);
    const dep = ok.reduce((s, k) => s + k.depense, 0);
    if (!dep) break;
    global.push(ok.reduce((s, k) => s + k.cumul[m], 0) / dep);
  }

  const idxPayback = global.findIndex((v) => v >= 1);
  const nbClients = clients.length;
  const renouveles = clients.filter((c) => c.prestations >= 2).length;

  return {
    cohortes,
    global,
    // Au moins 2 cohortes mensuelles déjà terminées : en dessous, la courbe et le délai de rentabilité
    // ne montrent qu'un trou de données (clients qui n'ont pas encore eu le temps de payer).
    recul: cohortes.filter((k) => k.age >= 1).length >= 2,
    payback: idxPayback, // -1 = pas encore rentabilisé
    roasM3: global.length > 3 ? global[3] : null,
    nbClients,
    tauxRenouv: nbClients > 0 ? renouveles / nbClients : null,
  };
}

function courbeCohortes(cible, co) {
  if (!co.cohortes.length || !co.global.length) {
    cible.innerHTML = `<div class="vide">Pas encore assez de données : il faut des clients acquis avec une dépense pub renseignée sur le même mois.</div>`;
    return;
  }
  if (!co.recul) {
    cible.innerHTML = `<div class="vide">Pas encore assez de recul : il faut au moins 2 mois d'acquisition terminés pour que la courbe de cohorte soit lisible.</div>`;
    return;
  }

  const recentes = co.cohortes.slice(-6);
  const L = 1000, H = 300, M_HAUT = 16, M_BAS = 34, M_GAUCHE = 46, M_DROITE = 40;
  const nMois = Math.max(1, co.global.length - 1);
  const max = Math.max(1.25, ...co.global, ...recentes.flatMap((k) => k.roas));
  const x = (m) => M_GAUCHE + (m * (L - M_GAUCHE - M_DROITE)) / nMois;
  const y = (v) => M_HAUT + (H - M_HAUT - M_BAS) * (1 - v / max);
  const chemin = (vals) => vals.map((v, m) => `${m ? "L" : "M"}${x(m).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const fmt = (v) => v.toFixed(2).replace(".", ",") + " ×";

  const grille = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const yy = y(max * t).toFixed(1);
      return `<line x1="${M_GAUCHE}" x2="${L - M_DROITE}" y1="${yy}" y2="${yy}" class="courbe-grille"/>
        <text x="${M_GAUCHE - 10}" y="${yy}" class="courbe-axe-y" text-anchor="end" dominant-baseline="middle">${(max * t).toFixed(1).replace(".", ",")}×</text>`;
    })
    .join("");

  const axeX = co.global
    .map((_, m) => `<text x="${x(m).toFixed(1)}" y="${H - 10}" class="courbe-axe" text-anchor="middle">${m === 0 ? "M0" : "M+" + m}</text>`)
    .join("");

  const couleurs = Object.fromEntries(recentes.map((k, i) => [k.cle, PALETTE[i % PALETTE.length]]));
  const lignesCohortes = recentes
    .map((k) => `<path d="${chemin(k.roas)}" fill="none" stroke="${couleurs[k.cle]}" stroke-width="2" stroke-opacity=".8" class="courbe-ligne"><title>Cohorte ${libelleMois(k.cle)} : ${k.clients} client${k.clients > 1 ? "s" : ""}, ${fmt(k.roas[k.roas.length - 1])} à date</title></path>`)
    .join("");

  const ligneGlobale = `<path d="${chemin(co.global)}" fill="none" stroke="#fff" stroke-width="3.5" class="courbe-ligne"/>` +
    co.global.map((v, m) => `<circle cx="${x(m).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4.5" fill="#fff"><title>M${m ? "+" + m : "0"} : ${fmt(v)} (toutes cohortes assez anciennes)</title></circle>`).join("");

  const seuil = `<line x1="${M_GAUCHE}" x2="${L - M_DROITE}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}" stroke="var(--vert)" stroke-width="1.5" stroke-dasharray="6 5"/>
    <text x="${L - M_DROITE}" y="${(y(1) - 7).toFixed(1)}" text-anchor="end" fill="var(--vert)" font-size="12">rentabilisé</text>`;

  const legende = `<div class="legende-graph">
      <span><i style="background:#fff"></i>Toutes cohortes</span>
      ${recentes.map((k) => `<span><i style="background:${couleurs[k.cle]}"></i>${libelleMois(k.cle)}</span>`).join("")}
    </div>`;

  cible.innerHTML = legende + `<svg viewBox="0 0 ${L} ${H}" class="courbe-svg" role="img" aria-label="ROAS cumulé par mois depuis l'acquisition">${grille}${seuil}${lignesCohortes}${ligneGlobale}${axeX}</svg>
    <p class="note-graph">Ligne blanche : toutes les cohortes, en ne comparant chaque mois qu'aux cohortes assez anciennes pour l'avoir vécu. Sous la ligne verte, la dépense n'est pas encore remboursée.</p>`;
}

const libelleMois = (cle) => `${MOIS_LONGS[Number(cle.slice(5, 7)) - 1].slice(0, 4).toLowerCase()}. ${cle.slice(2, 4)}`;

// Evolution dans le temps de tous les KPI des cartes Performance : un KPI a la fois (unites
// differentes), en points, avec jour / semaine / mois. Les cartes de cohorte (renouvellement,
// delai de rentabilite, ROAS M+3) sont calculees par mois d'acquisition : hors de ce graphique.
let PERF_COURBE_METRIQUE = "roas";
let GRANULARITE_PERF = "semaine";
const formatKpiRoas = (v) => (v === null || v === undefined ? "—" : v.toFixed(2).replace(".", ",") + " ×");
const PERF_METRIQUES = {
  depense: { libelleCourt: "Dépense pub", cle: "depense", format: euros },
  contracte: { libelleCourt: "CA encaissé", cle: "contracte", format: euros },
  caContracte: { libelleCourt: "CA contracté", cle: "caContracte", format: euros },
  roas: { libelleCourt: "ROAS encaissé", cle: "roas", format: formatKpiRoas, decimal: true },
  roasContracte: { libelleCourt: "ROAS contracté", cle: "roasContracte", format: formatKpiRoas, decimal: true },
  clients: { libelleCourt: "Nouveaux clients", cle: "clients", format: nombre },
  coutClient: { libelleCourt: "Coût par client", cle: "coutClient", format: euros },
  coutVente: { libelleCourt: "Coût par vente", cle: "coutVente", format: euros },
  coutAppel: { libelleCourt: "Coût par appel honoré", cle: "coutAppel", format: euros },
  coutRdv: { libelleCourt: "Coût par call booké", cle: "coutRdv", format: euros },
  coutLead: { libelleCourt: "Coût par lead", cle: "coutLead", format: euros },
  cpm: { libelleCourt: "CPM", cle: "cpm", format: euros },
  cpc: { libelleCourt: "CPC", cle: "cpc", format: euros, decimal: true },
  ctr: { libelleCourt: "CTR", cle: "ctr", format: pourcent, decimal: true },
  encaisse: { libelleCourt: "CA encaissé", cle: "encaisse", format: euros },
  ltv: { libelleCourt: "LTV moyenne", cle: "ltv", format: euros },
  multipleLtv: { libelleCourt: "LTV / 1er achat", cle: "multipleLtv", format: formatKpiRoas, decimal: true },
  roasTous: { libelleCourt: "ROAS tous contrats", cle: "roasTous", format: formatKpiRoas, decimal: true },
  margeClient: { libelleCourt: "Marge par client", cle: "margeClient", format: euros },
  ltvSurCout: { libelleCourt: "LTV / coût client", cle: "ltvSurCout", format: formatKpiRoas, decimal: true },
};

// Un menu deroulant par categorie de KPI : celui de la categorie active affiche le KPI choisi,
// les autres affichent leur nom de categorie. Choisir un KPI dans un menu l'active.
function menusCategoriesKpi(zoneId, groupes, metriques, actif, onChoix) {
  const zone = document.getElementById(zoneId);
  if (!zone) return;
  zone.innerHTML = groupes
    .map(([titre, cles]) => {
      const dedans = cles.includes(actif);
      return `<select class="choix${dedans ? " actif" : ""}" aria-label="${titre}">
        ${dedans ? "" : `<option value="" selected disabled hidden>${titre}</option>`}
        ${cles.map((c) => `<option value="${c}"${c === actif ? " selected" : ""}>${metriques[c].libelleCourt}</option>`).join("")}
      </select>`;
    })
    .join("");
  zone.querySelectorAll("select").forEach((sel) =>
    sel.addEventListener("change", (e) => {
      if (e.target.value) onChoix(e.target.value);
    })
  );
}

// Courbe "Evolution des KPI" commune a toutes les pages a cartes : un menu deroulant par
// categorie de KPI, un KPI a la fois, jour / semaine / mois. `cfg` :
//   defaut   cle du KPI affiche au depart
//   groupes  [[titre, [cles]]]
//   metriques { cle: { libelleCourt, format, decimal? } }
//   jours    dates ISO ou le KPI peut avoir une valeur
//   calcul   (cle, bloc) => nombre | null (null = periode non tracee)
// Ids attendus dans la page : `${id}-courbe-metrique` et `${id}-courbe`.
const COURBES_KPI = {};
function courbeKpiPage(id, cfg) {
  if (!document.getElementById(`${id}-courbe`)) return;
  const st = (COURBES_KPI[id] = COURBES_KPI[id] || { metrique: cfg.defaut, granul: cfg.granulDefaut || "semaine", compare: [] });
  st.cfg = cfg;
  if (!st.compare) st.compare = [];
  if (!cfg.metriques[st.metrique]) st.metrique = cfg.defaut;
  // cfg.comparables { cle: [cles] } : liste restreinte des KPI pertinents a comparer avec chaque KPI (sinon tous ceux de la section).
  const comparablesDe = (m) => {
    const tous = cfg.groupes.flatMap(([, k]) => k).filter((k) => k !== m);
    return cfg.comparables && cfg.comparables[m] ? tous.filter((k) => cfg.comparables[m].includes(k)) : tous;
  };
  st.compare = st.compare.filter((k) => k !== st.metrique && cfg.metriques[k] && comparablesDe(st.metrique).includes(k));
  menusCategoriesKpi(`${id}-courbe-metrique`, cfg.groupes, cfg.metriques, st.metrique, (v) => {
    st.metrique = v;
    courbeKpiPage(id, st.cfg);
  });
  // Comparaison (opt-in : cfg.comparer) : on ajoute d'autres KPI de la section sur le meme graphique pour reperer des correlations.
  let zoneCompare = null;
  if (cfg.comparer) {
    zoneCompare = document.getElementById(`${id}-courbe-comparer`);
    if (!zoneCompare) {
      zoneCompare = document.createElement("div");
      zoneCompare.id = `${id}-courbe-comparer`;
      zoneCompare.className = "kpi-comparer";
      document.getElementById(`${id}-courbe-metrique`).after(zoneCompare);
    }
    const autres = comparablesDe(st.metrique);
    zoneCompare.innerHTML =
      autres.length === 0
        ? ""
        : `<span class="kpi-comparer-lib">Comparer avec</span><div class="toggle-granularite">${autres
            .map((k) => `<button type="button" class="${st.compare.includes(k) ? "actif" : ""}" data-k="${k}">${cfg.metriques[k].libelleCourt}</button>`)
            .join("")}</div>${st.compare.length ? `<span class="kpi-comparer-note">Chaque courbe est ramenée à 100 % de son maximum sur la période pour être comparable ; les valeurs réelles sont dans la bulle au survol.</span>` : ""}`;
    zoneCompare.querySelectorAll("button").forEach((btn) =>
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-k");
        st.compare = st.compare.includes(k) ? st.compare.filter((x) => x !== k) : [...st.compare, k];
        courbeKpiPage(id, st.cfg);
      })
    );
  }
  const def = cfg.metriques[st.metrique];
  const jours = [...new Set(cfg.jours.filter(Boolean))].sort();
  const valide = (v) => (v === null || v === undefined || !isFinite(v) ? null : v);
  const onGranul = (g) => {
    st.granul = g;
    courbeKpiPage(id, st.cfg);
  };

  if (st.compare.length) {
    const blocs = decoupagePeriodesEtendu(jours, st.granul);
    const cles = [st.metrique, ...st.compare];
    const series = cles.map((k, i) => {
      const brut = blocs.map((b) => valide(cfg.calcul(k, b)) ?? 0);
      const max = Math.max(...brut, 0) || 1;
      const fmt = cfg.metriques[k].format;
      return { nom: cfg.metriques[k].libelleCourt, couleur: i === 0 ? "#C9A6FF" : PALETTE[(i + 1) % PALETTE.length], points: brut.map((v) => v / max), secondaires: brut.map((v) => fmt(v)) };
    });
    courbeMultiSeries(`${id}-courbe`, blocs, series, pourcent, st.granul, onGranul, {
      granularites: ["jour", "semaine", "mois", "annee"],
      plancherMax: 1,
      axeExact: true,
      bulleSecondaire: true,
      sansMoyenne: true,
    });
    return;
  }

  const tranches = decoupagePeriodesEtendu(jours, st.granul)
    .map((b) => ({ ...b, v: valide(cfg.calcul(st.metrique, b)) }))
    .filter((b) => b.v !== null);
  courbeMultiSeries(
    `${id}-courbe`,
    tranches,
    (() => {
      const series = [{ nom: def.libelleCourt, couleur: "#C9A6FF", points: tranches.map((b) => b.v) }];
      // Metrique « compagnon » (ex. CA contracte a cote du CA encaisse) : tracee en second, plus discrete.
      const comp = cfg.compagnons && cfg.compagnons[st.metrique];
      if (comp && cfg.metriques[comp]) {
        series.push({
          nom: cfg.metriques[comp].libelleCourt,
          couleur: "#E619B0",
          points: tranches.map((b) => valide(cfg.calcul(comp, b)) ?? 0),
        });
      }
      return series;
    })(),
    def.format,
    st.granul,
    onGranul,
    { granularites: ["jour", "semaine", "mois", "annee"], plancherMax: def.decimal ? 0.0001 : 1, axeExact: !!def.decimal, points: !!cfg.points }
  );
}
const dansBloc = (jour, b) => !!jour && jour >= b.debut && jour <= b.fin;

function courbePerformance(lignes) {
  if (!document.getElementById("perf-courbe")) return;
  menusCategoriesKpi(
    "perf-courbe-metrique",
    [
      ["Budget et résultats", ["depense", "contracte", "caContracte", "roas", "roasContracte", "clients"]],
      ["Coûts d'acquisition", ["coutClient", "coutVente", "coutAppel", "coutRdv", "coutLead"]],
      ["Média", ["cpm", "cpc", "ctr"]],
      ["Valeur client (LTV)", ["encaisse", "ltv", "multipleLtv", "roasTous", "margeClient", "ltvSurCout"]],
    ],
    PERF_METRIQUES,
    PERF_COURBE_METRIQUE,
    (v) => {
      PERF_COURBE_METRIQUE = v;
      courbePerformance(DERNIERES_LIGNES_PERF);
    }
  );
  DERNIERES_LIGNES_PERF = lignes;
  const def = PERF_METRIQUES[PERF_COURBE_METRIQUE];
  const jours = [...new Set(lignes.map((l) => l.jour).filter(Boolean))].sort();
  // Un ratio sans denominateur (pas de depense, pas de client...) n'est pas un zero : la periode
  // n'est tout simplement pas tracee, sinon des semaines vides ecrasent la courbe.
  const tranches = decoupagePeriodesEtendu(jours, GRANULARITE_PERF)
    .map((b) => {
      const dedans = lignes.filter((l) => l.jour >= b.debut && l.jour <= b.fin);
      const v = dedans.length ? INDICATEURS[def.cle](dedans) : null;
      return { ...b, v: v === null || v === undefined || !isFinite(v) ? null : v };
    })
    .filter((b) => b.v !== null);
  const blocs = tranches;
  const points = tranches.map((b) => b.v);
  courbeMultiSeries(
    "perf-courbe",
    blocs,
    [{ nom: def.libelleCourt, couleur: "#C9A6FF", points }],
    def.format,
    GRANULARITE_PERF,
    (g) => {
      GRANULARITE_PERF = g;
      courbePerformance(DERNIERES_LIGNES_PERF);
    },
    { granularites: ["jour", "semaine", "mois", "annee"], plancherMax: def.decimal ? 0.0001 : 1, axeExact: !!def.decimal }
  );
}
let DERNIERES_LIGNES_PERF = [];

// Onglet de la page Paid Ads : "perf" (ce que la pub coûte et rapporte au 1er achat, simulateur)
// ou "ltv" (valeur des clients acquis dans le temps : LTV, cohortes, dépense face à la valeur).
let PAID_VUE = "perf";

function appliquerPaidVue() {
  const zone = document.getElementById("paid-mode");
  const blocPerf = document.getElementById("paid-bloc-perf");
  const blocLtv = document.getElementById("paid-bloc-ltv");
  const blocPerfB = document.getElementById("paid-bloc-perf-b");
  if (!zone || !blocPerf || !blocLtv) return;
  blocPerf.style.display = PAID_VUE === "perf" ? "" : "none";
  if (blocPerfB) blocPerfB.style.display = PAID_VUE === "perf" ? "" : "none";
  blocLtv.style.display = PAID_VUE === "ltv" ? "" : "none";
  zone.innerHTML =
    `<button type="button" class="${PAID_VUE === "perf" ? "actif" : ""}" data-paid-vue="perf">Performance</button>` +
    `<button type="button" class="${PAID_VUE === "ltv" ? "actif" : ""}" data-paid-vue="ltv">LTV</button>`;
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      PAID_VUE = btn.getAttribute("data-paid-vue");
      // Le bloc qui vient d'apparaitre est rendu a nouveau (largeurs des graphiques).
      rendre();
    });
  });
}

// Bandeau « dépense non saisie » : jours (hors aujourd'hui) où un canal qui dépense d'habitude a des leads
// mais aucune dépense. Sans lui, un oubli de saisie fausse silencieusement le ROAS et les coûts.
function alerteSaisieDepense(lignes) {
  const zone = document.getElementById("paid-alerte-saisie");
  if (!zone) return;
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  // Seuls les 14 derniers jours sont signalés : ce sont ceux qu'on peut encore saisir. Plus loin,
  // un jour sans dépense est le plus souvent une vraie pause de campagne, pas un oubli.
  const limite = new Date(Date.now() - 14 * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const canauxPayants = new Set(lignes.filter((l) => l.depense > 0).map((l) => l.canal));
  const parJour = {};
  lignes.forEach((l) => {
    if (!l.jour || l.jour >= aujourdhui || l.jour < limite || !canauxPayants.has(l.canal)) return;
    const j = (parJour[l.jour] = parJour[l.jour] || { leads: 0, depense: 0 });
    j.leads += l.leads || 0;
    j.depense += l.depense || 0;
  });
  const manquants = Object.entries(parJour)
    .filter(([, j]) => j.leads > 0 && j.depense === 0)
    .map(([jour]) => jour)
    .sort();
  if (!manquants.length) {
    zone.hidden = true;
    zone.innerHTML = "";
    return;
  }
  const fmt = (iso) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
  const liste = manquants.length > 8 ? `${manquants.slice(0, 8).map(fmt).join(", ")}…` : manquants.map(fmt).join(", ");
  zone.hidden = false;
  zone.classList.add("on");
  zone.innerHTML = `<strong>Dépense non saisie sur ${manquants.length} jour${manquants.length > 1 ? "s" : ""} (${liste}).</strong> Ces jours ont des leads mais aucune dépense : le ROAS et les coûts de la période sont sous-estimés tant que ADS_SPEND n'est pas rempli.`;
}

function vueEnsemble(lignes, precedentes, lignesTotal) {
  appliquerPaidVue();
  // Part des ads : source "Ads" / toutes les lignes, avec les mêmes filtres que la page.
  const zonePart = document.getElementById("perf-part-ads");
  if (zonePart && lignesTotal) {
    const adsL = lignesTotal.filter((l) => l.source === "Ads");
    const part = (champ, fmt) => {
      const a = somme(adsL, champ), t = somme(lignesTotal, champ);
      return { v: pourcent(t > 0 ? a / t : 0), n: `${fmt(a)} sur ${fmt(t)} au total` };
    };
    const rdvP = part("rendezVous", nombre), venteP = part("ventes", nombre), caP = part(caChamp(), euros);
    zonePart.innerHTML = [
      carte("Part des calls bookés", rdvP.v, rdvP.n, null),
      carte("Part des ventes", venteP.v, venteP.n, null),
      carte(`Part du ${caLibelle()}`, caP.v, caP.n, null),
    ].join("");
  }
  alerteSaisieDepense(lignes);
  const ecart = (cle) => {
    const f = INDICATEURS[cle];
    return precedentes ? ecartDe(f(lignes), f(precedentes), cle) : null;
  };

  const depense = somme(lignes, "depense");
  const ventes = somme(lignes, "ventes");
  const impressions = somme(lignes, "impressions");
  const clics = somme(lignes, "clics");

  const enEuros = (v) => (v === null ? "—" : euros(v));
  const enRoas = (v) => (v === null ? "—" : v.toFixed(2).replace(".", ",") + " ×");
  const val = (cle) => INDICATEURS[cle](lignes);

  const sansDepense = depense === 0 ? "dépense non saisie" : null;

  // RDV pris mais dont l'issue n'est pas encore connue (ni Honoré, ni
  // No-show, ni Annulé) : ils pèsent dans la dépense de la période mais pas
  // encore dans "honorés"/"ventes", donc "Coût par appel honoré" et "Coût
  // par vente" sont mécaniquement surestimés tant qu'ils n'ont pas eu lieu.
  // Les annulés ont une issue (ils ne sont jamais « à venir ») : on les retire du compte.
  const rdvAVenir = Math.max(0, sommeAds(lignes, "rendezVous") - sommeAds(lignes, "rendezVousConclus") - sommeAds(lignes, "annules"));
  // Source "Ads" : les calls pris grace a un setter ou a une campagne de relance sont exclus des couts par call / vente et du ROAS.
  const nbRel = horsRelances() ? somme(lignes, "relRendezVous") : 0;
  const noteRel = nbRel > 0 ? `hors ${nombre(nbRel)} call${nbRel > 1 ? "s" : ""} relancé${nbRel > 1 ? "s" : ""} (setter / campagne post)` : null;
  const avecRel = (n) => [n, noteRel].filter(Boolean).join("<br>") || null;
  const depenseMure = INDICATEURS.depenseMure(lignes);
  const noteAVenir =
    rdvAVenir > 0
      ? `calculé sur ${euros(depenseMure)} de dépense (RDV conclus) : ${nombre(rdvAVenir)} RDV encore à venir exclus`
      : null;

  const modeClient = CA_MODE !== "call";
  const nbClients = val("clients");
  const sansClient = modeClient && nbClients === 0 ? "aucun client rattaché sur la période" : null;
  // Rattrapage : les chiffres par client (1er achat, LTV, cohortes) ne sont pas encore
  // decoupes par type d'appel. On affiche du vide plutot que des chiffres de Closing.
  const ND = false; // Paid Ads montre toujours tous les calls (Closing + Rattrapage)
  const NA = "non découpé par type d'appel";
  const vide = (v) => (ND ? "—" : v);
  const noteND = (n) => (ND ? NA : n);
  const ecartND = (e) => (ND ? null : e);
  const caClientND = ND && modeClient;

  document.getElementById("perf").innerHTML = [
    carte("Dépense pub", euros(depense), depense === 0 ? "aucune dépense renseignée" : null, ecart("depense")),
    carte(caLibelle(), caClientND ? "—" : enEuros(val("contracte")), caClientND ? NA : [sansClient, sousChiffre(caLibelleCon(), enEuros(val("caContracte")))].filter(Boolean).join("<br>"), caClientND ? null : ecart("contracte")),
    carte("ROAS encaissé", caClientND ? "—" : enRoas(val("roas")), caClientND ? NA : avecRel([sansDepense, sousChiffre("ROAS contracté", enRoas(val("roasContracte")))].filter(Boolean).join("<br>")), caClientND ? null : ecart("roas")),
    carte("Nouveaux clients", vide(nombre(nbClients)), noteND(null), ecartND(ecart("clients"))),
  ].join("");

  const sansLtv = nbClients === 0 ? "aucun client rattaché sur la période" : null;
  // Ligne 1 : ce que rapporte un client. Ligne 2 : ce que ça donne face à la dépense.
  document.getElementById("perf-ltv").innerHTML = [
    carte("CA encaissé (tous contrats)", vide(enEuros(val("encaisse"))), noteND([sansLtv || "tout ce que ces clients ont payé à date", sousChiffre("Contracté (tous contrats)", enEuros(val("contracteTous")))].join("<br>")), ecartND(ecart("encaisse"))),
    carte("LTV moyenne par client", vide(enEuros(val("ltv"))), noteND(sansLtv || "encaissé à date, par client acquis"), ecartND(ecart("ltv"))),
    carte("LTV / 1er achat", vide(enRoas(val("multipleLtv"))), noteND(sansLtv || "combien de fois le 1er contrat est dépassé"), ecartND(ecart("multipleLtv"))),
  ].join("");
  document.getElementById("perf-ltv-rentab").innerHTML = [
    carte("ROAS encaissé tous contrats", vide(enRoas(val("roasTous"))), noteND([sansDepense || "encaissé total / dépense pub", sousChiffre("ROAS contracté", enRoas(val("roasTousContracte")))].join("<br>")), ecartND(ecart("roasTous"))),
    carte("Marge par client", vide(enEuros(val("margeClient"))), noteND(sansLtv || sansDepense || "LTV à date moins coût par client"), ecartND(ecart("margeClient"))),
    carte("LTV / coût par client", vide(enRoas(val("ltvSurCout"))), noteND(sansLtv || sansDepense || "au-dessus de 1 ×, un client rapporte plus qu'il n'a coûté"), ecartND(ecart("ltvSurCout"))),
  ].join("");

  const co = calculerCohortes(lignes);
  const sansCohorte = co.nbClients === 0 ? "aucun client rattaché sur la période" : null;
  const carteDelai = carte(
    "Délai de rentabilité",
    vide(!co.recul ? "—" : co.payback >= 0 ? (co.payback === 0 ? "dès M0" : `M+${co.payback}`) : "pas encore"),
    noteND(!co.recul ? "pas assez de recul (moins de 2 mois d'acquisition terminés)" : co.global.length ? (co.payback >= 0 ? "mois après l'acquisition où l'encaissé couvre la dépense" : "l'encaissé n'a pas encore couvert la dépense") : "pas assez de données"),
    null
  );
  document.getElementById("perf-ltv-cycle").innerHTML = [
    carte("Taux de renouvellement", vide(co.tauxRenouv === null ? "—" : pourcent(co.tauxRenouv)), noteND(sansCohorte || "clients avec au moins 2 prestations"), null),
    carteDelai,
    carte("ROAS à M+3", vide(co.roasM3 === null || !co.recul ? "—" : enRoas(co.roasM3)), noteND(!co.recul ? "pas assez de recul" : co.roasM3 === null ? "pas encore de cohorte de 3 mois" : "encaissé cumulé 3 mois après l'acquisition / dépense"), null),
  ].join("");
  // Rappel en bas de l'onglet Performance : les deux chiffres qui justifient d'accepter
  // l'équilibre sur le 1er contrat, avec renvoi vers l'onglet LTV.
  const lienLtv = document.getElementById("perf-lien-ltv");
  if (lienLtv) {
    lienLtv.innerHTML = [
      // « LTV / coût par client » = « ROAS tous contrats » (même rapport encaissé / dépense) : on n'en garde qu'un.
      carte("ROAS encaissé tous contrats", vide(enRoas(val("roasTous"))), noteND([sansDepense || "encaissé total / dépense pub", sousChiffre("ROAS contracté", enRoas(val("roasTousContracte")))].join("<br>")), ecartND(ecart("roasTous"))),
      carte("Marge par client", vide(enEuros(val("margeClient"))), noteND(sansLtv || sansDepense || "LTV à date moins coût par client"), ecartND(ecart("margeClient"))),
      carteDelai,
    ].join("");
  }

  if (ND) {
    document.getElementById("perf-cohortes").innerHTML = `<div class="vide">Courbe de cohorte non découpée par type d'appel : disponible en mode Closing ou Tous.</div>`;
  } else {
    courbeCohortes(document.getElementById("perf-cohortes"), co);
  }

  document.getElementById("perf-couts").innerHTML = [
    modeClient
      ? carte("Coût par client", vide(enEuros(val("coutClient"))), noteND(avecRel(sansClient || sansDepense)), ecartND(ecart("coutClient")))
      : carte("Coût par vente", enEuros(val("coutVente")), avecRel((depense > 0 && ventes === 0 ? "aucune vente sur la période" : sansDepense) || noteAVenir), ecart("coutVente")),
    carte("Coût par appel honoré", enEuros(val("coutAppel")), avecRel(sansDepense || noteAVenir), ecart("coutAppel")),
    carte("Coût par call booké", enEuros(val("coutRdv")), avecRel(sansDepense), ecart("coutRdv")),
    carte("Coût par lead", enEuros(val("coutLead")), sansDepense, ecart("coutLead")),
  ].join("");

  document.getElementById("perf-couts-media").innerHTML = [
    carte("CPM", enEuros(val("cpm")), impressions === 0 ? "impressions non saisies" : `sur ${nombre(impressions)} impressions`, ecart("cpm")),
    carte("CPC", enEuros(val("cpc")), clics === 0 ? "clics non saisis" : `sur ${nombre(clics)} clics`, ecart("cpc")),
    carte("CTR", impressions === 0 ? "—" : pourcent(val("ctr")), impressions === 0 ? "impressions non saisies" : `${nombre(clics)} clics sur ${nombre(impressions)} impressions`, ecart("ctr")),
  ].join("");

  if (ND) {
    const g = document.getElementById("graph-ca");
    if (g) g.innerHTML = `<div class="vide">Dépense et valeur des clients non découpées par type d'appel : disponible en mode Closing ou Tous.</div>`;
  } else {
    graphiqueCa(lignes);
  }
  camemberts(lignes);
  courbePerformance(lignes);

  requestAnimationFrame(() =>
    setTimeout(() => {
      document.querySelectorAll(".barre").forEach((b) => {
        b.style.height = b.dataset.hauteur + "%";
      });
    }, 120)
  );
}

/* ------------------------------------------------------------------ */
/*  Détail par jour                                                    */
/* ------------------------------------------------------------------ */

function vueJour(lignes) {
  if (!lignes.length) {
    document.getElementById("table-jour").innerHTML = `<div style="padding:28px;color:var(--txt3)">Aucune donnée.</div>`;
    return;
  }

  const corps = lignes
    .map((l) => {
      const oubli = !l.depense && l.leads > 0;
      return `<tr>
        <td>${l.jour ?? "—"}</td>
        <td><span class="pastille">${l.canal ?? "—"}</span></td>
        <td class="${oubli ? "manquant" : !l.depense ? "zero" : ""}">${l.depense ? euros(l.depense) : "—"}</td>
        ${cellule(l.leads)}
        ${cellule(l.rendezVous)}
        ${cellule(l.honores)}
        ${cellule(l.ventes)}
        ${cellule(l.encaisse, euros)}
        ${cellule(l.contracte, euros)}
      </tr>`;
    })
    .join("");

  document.getElementById("table-jour").innerHTML = `
    <table>
      <thead><tr>
        <th>Jour</th><th>Canal</th><th>Dépense</th>
        <th>Leads</th><th>RDV</th><th>Honorés</th><th>Ventes</th><th>Encaissé</th><th>Contracté</th>
      </tr></thead>
      <tbody>${corps}</tbody>
    </table>`;
}

/* ------------------------------------------------------------------ */
/*  Par canal                                                          */
/* ------------------------------------------------------------------ */

function vueCanal(lignes) {
  const champs = ["depense", "leads", "rendezVous", "honores", "ventes", "encaisse", "contracte"];

  const parCanal = {};
  lignes.forEach((l) => {
    const c = l.canal || "Inconnu";
    parCanal[c] ||= Object.fromEntries(champs.map((f) => [f, 0]));
    champs.forEach((f) => (parCanal[c][f] += l[f] || 0));
  });

  const canaux = Object.entries(parCanal).sort((a, b) => b[1].leads - a[1].leads);

  if (!canaux.length) {
    document.getElementById("table-canal").innerHTML = `<div style="padding:28px;color:var(--txt3)">Aucune donnée.</div>`;
    return;
  }

  const ligne = (nom, d, classe = "") => {
    const parRdv = d.depense > 0 && d.rendezVous > 0 ? euros(d.depense / d.rendezVous) : "—";
    return `<tr class="${classe}">
      <td>${classe ? "<strong>Total</strong>" : `<span class="pastille">${nom}</span>`}</td>
      <td class="${!d.depense ? "zero" : ""}">${d.depense ? euros(d.depense) : "—"}</td>
      ${cellule(d.leads)}
      ${cellule(d.rendezVous)}
      ${cellule(d.honores)}
      ${cellule(d.ventes)}
      ${cellule(d.encaisse, euros)}
      ${cellule(d.contracte, euros)}
      <td class="${parRdv === "—" ? "zero" : ""}">${parRdv}</td>
    </tr>`;
  };

  const total = Object.fromEntries(champs.map((f) => [f, somme(lignes, f)]));

  document.getElementById("table-canal").innerHTML = `
    <table>
      <thead><tr>
        <th>Canal</th><th>Dépense</th><th>Leads</th>
        <th>RDV</th><th>Honorés</th><th>Ventes</th><th>Encaissé</th><th>Contracté</th><th>Coût / RDV</th>
      </tr></thead>
      <tbody>
        ${canaux.map(([nom, d]) => ligne(nom, d)).join("")}
        ${ligne("", total, "total")}
      </tbody>
    </table>`;
}

/* ------------------------------------------------------------------ */
/*  Dépenses média                                                     */
/* ------------------------------------------------------------------ */

function vueDepenses(lignes) {
  if (!lignes.length) {
    document.getElementById("table-depenses").innerHTML = `<div style="padding:28px;color:var(--txt3)">Aucune donnée.</div>`;
    return;
  }

  const corps = lignes
    .map((l) => {
      const oubli = !l.depense && l.leads > 0;
      const etat = l.depense ? "Saisie" : l.leads > 0 ? "À saisir" : "Sans activité";
      return `<tr>
        <td>${l.jour ?? "—"}</td>
        <td><span class="pastille">${l.canal ?? "—"}</span></td>
        <td class="${oubli ? "manquant" : !l.depense ? "zero" : ""}">${l.depense ? euros(l.depense) : "—"}</td>
        ${cellule(l.leads)}
        ${cellule(l.rendezVous)}
        <td class="${oubli ? "manquant" : "zero"}">${etat}</td>
      </tr>`;
    })
    .join("");

  const aSaisir = lignes.filter((l) => !l.depense && l.leads > 0).length;

  document.getElementById("table-depenses").innerHTML = `
    <table>
      <thead><tr>
        <th>Jour</th><th>Canal</th><th>Dépense</th><th>Leads</th><th>RDV</th><th>État</th>
      </tr></thead>
      <tbody>${corps}</tbody>
    </table>`;

  const pied = document.querySelector("#vue-depenses .sous-titre");
  if (pied) {
    pied.textContent = aSaisir
      ? `${aSaisir} journée${aSaisir > 1 ? "s" : ""} avec de l'activité mais sans montant saisi.`
      : "Toutes les journées avec activité ont un montant saisi.";
  }
}

/* ------------------------------------------------------------------ */
/*  Simulateur                                                         */
/* ------------------------------------------------------------------ */

let OBJECTIF = 20000;

const HYP = { panier: null, closing: null, presence: null, conclusion: null, leadRdv: null, coutLead: null };

function mesures(lignes) {
  const s = (c) => somme(lignes, c);

  return {
    panier: ratio(s("contracte"), s("ventes")),
    closing: ratio(s("ventes"), s("honoresRdv")),
    // Même correctif que partout ailleurs : la base du taux de présence est
    // les RDV CONCLUS (Honoré/No-show), pas tous les RDV pris — sinon les
    // RDV "Confirmé" à venir font chuter artificiellement le taux.
    presence: ratio(s("honoresRdv"), s("rendezVousConclusRdv")),
    // Étape que le simulateur oubliait : parmi les RDV pris, ceux qui arrivent
    // à un verdict (Honoré ou No-show). Le reste = annulés + encore à venir.
    conclusion: ratio(s("rendezVousConclus"), s("rendezVous")),
    leadRdv: ratio(s("rendezVous"), s("leads")),
    coutLead: ratio(s("depense"), s("leads")),
    reel: { ventes: s("ventes"), honores: s("honores"), rendezVousConclus: s("rendezVousConclus"), rendezVous: s("rendezVous"), leads: s("leads"), depense: s("depense") },
    bases: { ventes: s("ventes"), honores: s("honores"), rendezVous: s("rendezVous"), rendezVousConclus: s("rendezVousConclus"), leads: s("leads") },
  };
}

const HYPOTHESES = [
  { cle: "leadRdv", nom: "Lead → rendez-vous", unite: "%", base: "leads", groupe: "taux" },
  { cle: "conclusion", nom: "RDV pris → conclus", unite: "%", base: "rendezVous", groupe: "taux" },
  { cle: "presence", nom: "Taux de présence", unite: "%", base: "rendezVousConclus", groupe: "taux" },
  { cle: "closing", nom: "Taux de closing", unite: "%", base: "honores", groupe: "taux" },
  { cle: "panier", nom: "Panier moyen", unite: "€", base: "ventes", groupe: "eco" },
  { cle: "coutLead", nom: "Coût par lead", unite: "€", base: "leads", groupe: "eco" },
];

function simulateur(lignes) {
  const cible = document.getElementById("simu");
  if (!cible) return;

  const m = mesures(lignes);
  const valeur = (cle) => (HYP[cle] !== null ? HYP[cle] : m[cle]);

  const champ = (h) => {
    const v = valeur(h.cle);
    const affiche = v === null ? "" : h.unite === "%" ? Math.round(v * 1000) / 10 : Math.round(v * 100) / 100;
    const maigre = m.bases[h.base] < SEUIL_FIABILITE;
    return `<label class="hyp${HYP[h.cle] !== null ? " forcee" : ""}">
      <span class="hyp-nom">${h.nom}</span>
      <span class="hyp-saisie">
        <input type="number" step="any" min="0" data-hyp="${h.cle}"
          value="${affiche}" placeholder="${v === null ? "non mesuré" : ""}">
        <em>${h.unite}</em>
      </span>
      <span class="hyp-note${maigre ? " maigre" : ""}">${
        HYP[h.cle] !== null
          ? "forcé · " + (v === null ? "aucun repère" : "mesuré : " + (h.unite === "%" ? Math.round(m[h.cle] * 100) + " %" : euros(m[h.cle])))
          : maigre
          ? `mesuré sur ${nombre(m.bases[h.base])} — trop peu`
          : `mesuré sur ${nombre(m.bases[h.base])}`
      }</span>
    </label>`;
  };

  const groupe = (nom, cles) => {
    const html = HYPOTHESES.filter((h) => cles.includes(h.cle)).map(champ).join("");
    return html ? `<div class="hyp-groupe"><h4>${nom}</h4><div class="hypotheses">${html}</div></div>` : "";
  };

  const forcees = HYPOTHESES.filter((h) => HYP[h.cle] !== null).length;

  cible.innerHTML = `
    <div class="simu-objectif">
      <label>
        <span class="hyp-nom">Objectif de CA contracté</span>
        <span class="hyp-saisie grand">
          <input type="number" step="1000" min="0" id="simu-cible" value="${OBJECTIF}">
          <em>€</em>
        </span>
      </label>
      <button type="button" class="synchro${forcees ? " active" : ""}" id="simu-synchro" ${forcees ? "" : "disabled"}>
        Synchroniser au réel${forcees ? ` · ${forcees} forcée${forcees > 1 ? "s" : ""}` : ""}
      </button>
    </div>

    ${groupe("Taux de conversion", ["leadRdv", "conclusion", "presence", "closing"])}
    ${groupe("Hypothèses économiques", ["panier", "coutLead"])}
    <div id="simu-resultat"></div>`;

  cible.querySelector("#simu-synchro").addEventListener("click", () => {
    HYPOTHESES.forEach((h) => (HYP[h.cle] = null));
    simulateur(lignes);
  });

  const recalculer = () => resultatSimulation(m);

  cible.querySelector("#simu-cible").addEventListener("input", (e) => {
    OBJECTIF = Number(e.target.value) || 0;
    recalculer();
  });

  cible.querySelectorAll("[data-hyp]").forEach((input) => {
    input.addEventListener("input", (e) => {
      const cle = e.target.dataset.hyp;
      const brut = e.target.value.trim();
      const h = HYPOTHESES.find((x) => x.cle === cle);
      HYP[cle] = brut === "" ? null : h.unite === "%" ? Number(brut) / 100 : Number(brut);
      e.target.closest(".hyp").classList.toggle("forcee", HYP[cle] !== null);

      const n = HYPOTHESES.filter((x) => HYP[x.cle] !== null).length;
      const bouton = cible.querySelector("#simu-synchro");
      bouton.disabled = n === 0;
      bouton.classList.toggle("active", n > 0);
      bouton.textContent = n ? `Synchroniser au réel · ${n} forcée${n > 1 ? "s" : ""}` : "Synchroniser au réel";

      recalculer();
    });
  });

  recalculer();
}

function avancement(reel, requis, neutre) {
  if (!requis) return null;
  const pct = Math.round((reel / requis) * 100);
  if (neutre) return { classe: "neutre", texte: `${pct} % du budget` };
  if (pct >= 100) return { classe: "bon", texte: `↑ objectif dépassé` };
  if (pct >= 95) return { classe: "stable", texte: `→ ${pct} % — presque` };
  return { classe: "mauvais", texte: `↓ ${pct} % atteint` };
}

function resultatSimulation(m) {
  const cible = document.getElementById("simu-resultat");
  if (!cible) return;

  const v = (cle) => (HYP[cle] !== null ? HYP[cle] : m[cle]);
  const manquantes = HYPOTHESES.filter((h) => v(h.cle) === null || v(h.cle) === 0);

  if (manquantes.length) {
    cible.innerHTML = `<div class="simu-bloque">
      <strong>Chaîne incomplète.</strong> Impossible de remonter l'entonnoir sans
      ${manquantes.map((h) => h.nom.toLowerCase()).join(", ")}.
      Force ces valeurs à la main, ou élargis la période.
    </div>`;
    return;
  }

  const ventes = OBJECTIF / v("panier");
  const honores = ventes / v("closing");
  const conclus = honores / v("presence");
  const rdv = conclus / v("conclusion");
  const leads = rdv / v("leadRdv");
  const depense = leads * v("coutLead");

  const arrondi = (x) => Math.ceil(x - 1e-9);

  const etages = [
    ["Ventes", ventes, m.reel.ventes],
    ["Rendez-vous honorés", honores, m.reel.honores],
    ["RDV conclus", conclus, m.reel.rendezVousConclus],
    ["Rendez-vous pris", rdv, m.reel.rendezVous],
    ["Leads", leads, m.reel.leads],
  ];

  const lignesHtml = etages
    .map(([nom, requis, reel]) => {
      const e = avancement(reel, requis, false);
      const barre = requis ? Math.min(100, Math.round((reel / requis) * 100)) : 0;
      return `<div class="simu-ligne">
        <span class="s-nom">${nom}</span>
        <span class="s-requis">${nombre(arrondi(requis))}</span>
        <span class="s-jauge"><i style="width:${barre}%"></i></span>
        <span class="s-reel">${nombre(reel)}</span>
        ${e ? `<span class="ecart-inline ${e.classe}">${e.texte}</span>` : "<span></span>"}
      </div>`;
    })
    .join("");

  const eBudget = avancement(m.reel.depense, depense, true);
  const roas = OBJECTIF / depense;

  cible.innerHTML = `
    <div class="simu-tableau">
      <div class="simu-entete"><span></span><span>Nécessaire</span><span></span><span>Réalisé</span><span></span></div>
      ${lignesHtml}
      <div class="simu-ligne budget">
        <span class="s-nom">Dépense publicitaire</span>
        <span class="s-requis">${euros(depense)}</span>
        <span class="s-jauge"><i style="width:${depense ? Math.min(100, Math.round((m.reel.depense / depense) * 100)) : 0}%"></i></span>
        <span class="s-reel">${euros(m.reel.depense)}</span>
        ${eBudget ? `<span class="ecart-inline ${eBudget.classe}">${eBudget.texte}</span>` : "<span></span>"}
      </div>
    </div>
    <div class="simu-pied">
      ROAS attendu <strong>${roas.toFixed(2).replace(".", ",")} ×</strong>
      · coût par vente <strong>${euros(depense / ventes)}</strong>
    </div>`;
}

/* ------------------------------------------------------------------ */
/*  Simulateur Outbound                                                */
/* ------------------------------------------------------------------ */
// Même principe que le simulateur Paid Ads : un objectif de CA contracté, la chaîne
// remontée à l'envers (vente → honoré → conclu → booké → décroché → appelé), mais le
// "budget" est la rémunération des callers (prime par call honoré) et non une dépense pub.

let OUT_OBJECTIF = 20000;
const OUT_HYP = { tReponse: null, tBook: null, tConclusion: null, tPresence: null, tClosing: null, panier: null, prime: null, appelsJour: null };

const OUT_HYPOTHESES = [
  { cle: "tReponse", nom: "Taux de réponse (décrochés / appelés)", unite: "%", groupe: "taux" },
  { cle: "tBook", nom: "Appel décroché → call booké", unite: "%", groupe: "taux" },
  { cle: "tConclusion", nom: "Call booké → conclu", unite: "%", groupe: "taux" },
  { cle: "tPresence", nom: "Taux de présence", unite: "%", groupe: "taux" },
  { cle: "tClosing", nom: "Taux de closing", unite: "%", groupe: "taux" },
  { cle: "panier", nom: "Panier moyen", unite: "€", groupe: "eco" },
  { cle: "prime", nom: "Prime par call honoré (R1)", unite: "€", groupe: "eco" },
  { cle: "appelsJour", nom: "Appels par jour travaillé (par caller)", unite: "", groupe: "eco" },
];

function simulateurOutbound(m) {
  const cible = document.getElementById("simu-outbound");
  if (!cible) return;

  const valeur = (cle) => (OUT_HYP[cle] !== null ? OUT_HYP[cle] : m[cle]);
  const lisible = (h, v) => (v === null ? "" : h.unite === "%" ? Math.round(v * 1000) / 10 : Math.round(v * 100) / 100);

  const champ = (h) => {
    const v = valeur(h.cle);
    const base = m.bases[h.cle] || 0;
    const maigre = base < SEUIL_FIABILITE;
    const mesure = m[h.cle] === null ? "aucun repère" : h.unite === "%" ? Math.round(m[h.cle] * 100) + " %" : h.unite === "€" ? euros(m[h.cle]) : String(Math.round(m[h.cle]));
    return `<label class="hyp${OUT_HYP[h.cle] !== null ? " forcee" : ""}">
      <span class="hyp-nom">${h.nom}</span>
      <span class="hyp-saisie">
        <input type="number" step="any" min="0" data-out-hyp="${h.cle}" value="${lisible(h, v)}" placeholder="${v === null ? "non mesuré" : ""}">
        <em>${h.unite}</em>
      </span>
      <span class="hyp-note${maigre ? " maigre" : ""}">${
        OUT_HYP[h.cle] !== null
          ? "forcé · mesuré : " + mesure
          : maigre
          ? `mesuré sur ${nombre(base)} — trop peu`
          : `mesuré sur ${nombre(base)}`
      }</span>
    </label>`;
  };

  const groupe = (nom, g) => {
    const html = OUT_HYPOTHESES.filter((h) => h.groupe === g).map(champ).join("");
    return html ? `<div class="hyp-groupe"><h4>${nom}</h4><div class="hypotheses">${html}</div></div>` : "";
  };

  const nbForcees = () => OUT_HYPOTHESES.filter((h) => OUT_HYP[h.cle] !== null).length;
  const forcees = nbForcees();

  cible.innerHTML = `
    <div class="simu-objectif">
      <label>
        <span class="hyp-nom">Objectif de CA contracté (Outbound)</span>
        <span class="hyp-saisie grand">
          <input type="number" step="1000" min="0" id="simu-out-cible" value="${OUT_OBJECTIF}">
          <em>€</em>
        </span>
      </label>
      <button type="button" class="synchro${forcees ? " active" : ""}" id="simu-out-synchro" ${forcees ? "" : "disabled"}>
        Synchroniser au réel${forcees ? ` · ${forcees} forcée${forcees > 1 ? "s" : ""}` : ""}
      </button>
    </div>
    ${groupe("Taux de conversion", "taux")}
    ${groupe("Hypothèses économiques et rythme", "eco")}
    <div id="simu-out-resultat"></div>`;

  const recalculer = () => resultatSimulationOutbound(m);

  cible.querySelector("#simu-out-synchro").addEventListener("click", () => {
    OUT_HYPOTHESES.forEach((h) => (OUT_HYP[h.cle] = null));
    simulateurOutbound(m);
  });
  cible.querySelector("#simu-out-cible").addEventListener("input", (e) => {
    OUT_OBJECTIF = Number(e.target.value) || 0;
    recalculer();
  });
  cible.querySelectorAll("[data-out-hyp]").forEach((input) => {
    input.addEventListener("input", (e) => {
      const cle = e.target.dataset.outHyp;
      const brut = e.target.value.trim();
      const h = OUT_HYPOTHESES.find((x) => x.cle === cle);
      OUT_HYP[cle] = brut === "" ? null : h.unite === "%" ? Number(brut) / 100 : Number(brut);
      e.target.closest(".hyp").classList.toggle("forcee", OUT_HYP[cle] !== null);
      const n = nbForcees();
      const bouton = cible.querySelector("#simu-out-synchro");
      bouton.disabled = n === 0;
      bouton.classList.toggle("active", n > 0);
      bouton.textContent = n ? `Synchroniser au réel · ${n} forcée${n > 1 ? "s" : ""}` : "Synchroniser au réel";
      recalculer();
    });
  });

  recalculer();
}

function resultatSimulationOutbound(m) {
  const cible = document.getElementById("simu-out-resultat");
  if (!cible) return;

  const v = (cle) => (OUT_HYP[cle] !== null ? OUT_HYP[cle] : m[cle]);
  // Le rythme (appels / jour) sert seulement à convertir en jours de travail : il n'est pas bloquant.
  const manquantes = OUT_HYPOTHESES.filter((h) => h.cle !== "appelsJour" && (v(h.cle) === null || v(h.cle) === 0));
  if (manquantes.length) {
    cible.innerHTML = `<div class="simu-bloque">
      <strong>Chaîne incomplète.</strong> Impossible de remonter l'entonnoir sans
      ${manquantes.map((h) => h.nom.toLowerCase()).join(", ")}.
      Force ces valeurs à la main, ou élargis la période / choisis « Tous les rangs ».
    </div>`;
    return;
  }

  const ventes = OUT_OBJECTIF / v("panier");
  const honores = ventes / v("tClosing");
  const conclus = honores / v("tPresence");
  const bookes = conclus / v("tConclusion");
  const reponse = bookes / v("tBook");
  const appeles = reponse / v("tReponse");
  const remun = honores * v("prime");
  const arrondi = (x) => Math.ceil(x - 1e-9);

  const etages = [
    ["Ventes", ventes, m.reel.ventes],
    ["Calls honorés", honores, m.reel.honores],
    ["Calls conclus", conclus, m.reel.conclus],
    ["Calls bookés", bookes, m.reel.bookes],
    ["Appels décrochés", reponse, m.reel.reponse],
    ["Appels passés", appeles, m.reel.appeles],
  ];

  const lignesHtml = etages
    .map(([nom, requis, reel]) => {
      const e = avancement(reel, requis, false);
      const barre = requis ? Math.min(100, Math.round((reel / requis) * 100)) : 0;
      return `<div class="simu-ligne">
        <span class="s-nom">${nom}</span>
        <span class="s-requis">${nombre(arrondi(requis))}</span>
        <span class="s-jauge"><i style="width:${barre}%"></i></span>
        <span class="s-reel">${nombre(reel)}</span>
        ${e ? `<span class="ecart-inline ${e.classe}">${e.texte}</span>` : "<span></span>"}
      </div>`;
    })
    .join("");

  const eRemun = avancement(m.reel.remun, remun, true);
  const joursCaller = v("appelsJour") > 0 ? appeles / v("appelsJour") : null;
  const retour = remun > 0 ? OUT_OBJECTIF / remun : null;

  cible.innerHTML = `
    <div class="simu-tableau">
      <div class="simu-entete"><span></span><span>Nécessaire</span><span></span><span>Réalisé</span><span></span></div>
      ${lignesHtml}
      <div class="simu-ligne budget">
        <span class="s-nom">Rémunération des callers</span>
        <span class="s-requis">${euros(remun)}</span>
        <span class="s-jauge"><i style="width:${remun ? Math.min(100, Math.round((m.reel.remun / remun) * 100)) : 0}%"></i></span>
        <span class="s-reel">${euros(m.reel.remun)}</span>
        ${eRemun ? `<span class="ecart-inline ${eRemun.classe}">${eRemun.texte}</span>` : "<span></span>"}
      </div>
    </div>
    <div class="simu-pied">
      ${joursCaller !== null ? `≈ <strong>${nombre(arrondi(joursCaller))} jour${arrondi(joursCaller) > 1 ? "s" : ""} de travail</strong> (un caller à ${nombre(Math.round(v("appelsJour")))} appels / jour)<br>` : ""}
      Retour sur rémunération attendu <strong>${retour !== null ? "x" + retour.toFixed(1).replace(".", ",") : "—"}</strong>
      · coût par vente <strong>${euros(remun / ventes)}</strong>
    </div>`;
}

/* ------------------------------------------------------------------ */
/*  Direction — Tableau de bord                                        */
/* ------------------------------------------------------------------ */

let DIRECTION_CONTRATS = [];
let DIRECTION_PAIEMENTS = [];

const idLie = (v) => (Array.isArray(v) ? v[0] : null);

function contratsDirectionFiltres() {
  return DIRECTION_CONTRATS.filter((c) => {
    if (DEBUT || FIN) {
      if (!c.dateSignature) return false;
      if (DEBUT && c.dateSignature < DEBUT) return false;
      if (FIN && c.dateSignature > FIN) return false;
    }
    if (CANAL !== "tout" && c.canal !== CANAL) return false;
    if (PRODUIT !== "tout" && c.produit !== PRODUIT) return false;
    if (SOURCE !== "tout" && c.source !== SOURCE) return false;
    return true;
  });
}

function paiementsDirectionFiltres() {
  const parContrat = Object.fromEntries(DIRECTION_CONTRATS.map((c) => [c.id, c]));

  return DIRECTION_PAIEMENTS.filter((p) => {
    if (DEBUT || FIN) {
      if (!p.datePaiement) return false;
      if (DEBUT && p.datePaiement < DEBUT) return false;
      if (FIN && p.datePaiement > FIN) return false;
    }
    if (CANAL !== "tout" || PRODUIT !== "tout" || SOURCE !== "tout") {
      const c = parContrat[idLie(p.contrat)];
      if (CANAL !== "tout" && (!c || c.canal !== CANAL)) return false;
      if (PRODUIT !== "tout" && (!c || c.produit !== PRODUIT)) return false;
      if (SOURCE !== "tout" && (!c || c.source !== SOURCE)) return false;
    }
    return true;
  });
}

function contratsDirectionDansPlage(a, b) {
  return DIRECTION_CONTRATS.filter((c) => {
    if (!c.dateSignature || c.dateSignature < a || c.dateSignature > b) return false;
    if (CANAL !== "tout" && c.canal !== CANAL) return false;
    if (PRODUIT !== "tout" && c.produit !== PRODUIT) return false;
    if (SOURCE !== "tout" && c.source !== SOURCE) return false;
    return true;
  }).filter((c) => c.statut !== "Annulé");
}

function paiementsDirectionDansPlage(a, b) {
  const parContrat = Object.fromEntries(DIRECTION_CONTRATS.map((c) => [c.id, c]));

  return DIRECTION_PAIEMENTS.filter((p) => {
    if (!p.datePaiement || p.datePaiement < a || p.datePaiement > b) return false;
    if (CANAL !== "tout" || PRODUIT !== "tout" || SOURCE !== "tout") {
      const c = parContrat[idLie(p.contrat)];
      if (CANAL !== "tout" && (!c || c.canal !== CANAL)) return false;
      if (PRODUIT !== "tout" && (!c || c.produit !== PRODUIT)) return false;
      if (SOURCE !== "tout" && (!c || c.source !== SOURCE)) return false;
    }
    return true;
  });
}

function resiliationsDansPlage(a, b) {
  return DIRECTION_CONTRATS.filter((c) => {
    if (!c.dateResiliation || c.dateResiliation < a || c.dateResiliation > b) return false;
    if (CANAL !== "tout" && c.canal !== CANAL) return false;
    if (PRODUIT !== "tout" && c.produit !== PRODUIT) return false;
    if (SOURCE !== "tout" && c.source !== SOURCE) return false;
    return true;
  }).length;
}

function mesuresDirection(contrats, paiements, resiliations) {
  // Règle 08/12/2026 : SIGNATURE = formulaire Closing rempli (contrat créé) ; VENTE = au moins un euro encaissé sur le contrat.
  // Le CA contracté suit toutes les signatures ; ventes, clients et panier moyen ne comptent que les contrats encaissés.
  const caContracte = somme(contrats, "montantTotal");
  const contratsVendus = contrats.filter((c) => (c.montantLtv || 0) > 0);
  const caContracteVendu = somme(contratsVendus, "montantTotal");
  const nbSignatures = new Set(contrats.map((c) => (idLie(c.client) || c.id) + "|" + c.dateSignature)).size;
  const caSigneNonEncaisse = somme(contrats.filter((c) => !((c.montantLtv || 0) > 0)), "montantTotal");
  // CA encaissé = net reçu sur les contrats signés dans la période (règle unique 2026-11-24), pas la date de chaque paiement.
  const caEncaisse = somme(contrats, "caNet");
  const nbClients = new Set(contratsVendus.map((c) => idLie(c.client)).filter(Boolean)).size;
  // Une vente = un client par jour de signature (comme Sales Team / Funnel / Tracking) : les contrats
  // d'un même client signés le même jour comptent pour une seule vente.
  const nbVentes = new Set(contratsVendus.map((c) => (idLie(c.client) || c.id) + "|" + c.dateSignature)).size;

  // Le taux de recouvrement ne doit compter que les échéances déjà ÉCHUES
  // (date passée). Une échéance à venir n'a simplement pas encore son tour —
  // la compter comme "prévue mais pas reçue" ferait chuter artificiellement
  // le taux alors qu'il n'y a rien d'anormal.
  // Les échéances Annulé / Remboursé n'ont plus rien à recouvrer : exclues (comme dans le bilan acquisition).
  const paiementsEchus = paiements.filter(
    (p) => p.datePaiement && p.datePaiement <= AUJOURDHUI && p.statutPaiement !== "Annulé" && p.statutPaiement !== "Remboursé"
  );
  const montantPrevuEchu = somme(paiementsEchus, "montantPrevu");
  const montantRecuEchu = somme(paiementsEchus, "montantRecu");

  return {
    caContracte,
    caEncaisse,
    nbClients,
    nbVentes,
    nbSignatures,
    caSigneNonEncaisse,
    panierMoyen: nbVentes ? caContracteVendu / nbVentes : null,
    tauxRecouvrement: montantPrevuEchu > 0 ? montantRecuEchu / montantPrevuEchu : null,
    ltvMoyenne: nbClients ? somme(contrats, "montantLtv") / nbClients : null,
    resiliations,
  };
}

function tranches7Direction(contrats, paiements, granularite) {
  const jours = contrats
    .map((c) => c.dateSignature)
    .filter(Boolean)
    .sort();
  if (!jours.length) return [];

  const blocs = decoupagePeriodes(jours, granularite);

  return blocs
    .map((b) => ({
      ...b,
      contracte: contrats
        .filter((c) => c.dateSignature >= b.debut && c.dateSignature <= b.fin)
        .reduce((s, c) => s + (c.montantTotal || 0), 0),
      encaisse: contrats
        .filter((c) => c.dateSignature >= b.debut && c.dateSignature <= b.fin)
        .reduce((s, c) => s + (c.caNet || 0), 0),
    }))
    .filter((b) => b.contracte > 0 || b.encaisse > 0);
}

function grapheDirection(contrats, paiements) {
  DERNIERS_CONTRATS_DIRECTION = contrats;
  DERNIERS_PAIEMENTS_DIRECTION = paiements;

  const cible = document.getElementById("direction-graph");
  if (!cible) return;

  const granularite = GRANULARITE_DIRECTION;
  const blocs = tranches7Direction(contrats, paiements, granularite);
  const toggle = toggleGranulariteHtml(granularite);
  const rebrancherToggle = () =>
    brancherToggleGranularite(cible, (g) => {
      GRANULARITE_DIRECTION = g;
      grapheDirection(DERNIERS_CONTRATS_DIRECTION, DERNIERS_PAIEMENTS_DIRECTION);
    });

  if (!blocs.length) {
    cible.innerHTML = toggle + `<div style="color:var(--txt3)">Pas encore de données.</div>`;
    rebrancherToggle();
    return;
  }

  const max = Math.max(1, ...blocs.flatMap((b) => [b.contracte, b.encaisse]));
  const h = (v) => Math.round((v / max) * 100);

  const legende = `
    <div class="legende-graph">
      <span><i class="b-dir-contracte"></i>CA contracté</span>
      <span><i class="b-dir-encaisse"></i>CA encaissé</span>
    </div>`;

  const colonnes = blocs
    .map((b) => {
      const libelle = libellePeriode(b, granularite);
      const bulle = `<strong>${libelle}</strong>
        <span><i class="p-dir-contracte"></i>CA contracté<b>${euros(b.contracte)}</b></span>
        <span><i class="p-dir-encaisse"></i>CA encaissé<b>${euros(b.encaisse)}</b></span>`;
      return `<div class="barre-col"${info(bulle)}>
        <div class="zone">
          <div class="groupe-barres">
            <div class="barre b-dir-contracte" data-hauteur="${h(b.contracte)}"></div>
            <div class="barre b-dir-encaisse"  data-hauteur="${h(b.encaisse)}"></div>
          </div>
        </div>
        <div class="jour">${libelle}</div>
      </div>`;
    })
    .join("");

  cible.innerHTML = toggle + legende + `<div class="histo-barres">${colonnes}</div>`;
  brancherInfobulles(cible);
  rebrancherToggle();

  requestAnimationFrame(() =>
    setTimeout(() => {
      cible.querySelectorAll(".barre").forEach((b) => {
        b.style.height = b.dataset.hauteur + "%";
      });
    }, 120)
  );
}

function camembertsDirection(contrats) {
  const cible = document.getElementById("direction-camemberts");
  if (!cible) return;

  const parClef = (clef) => {
    const totaux = {};
    contrats.forEach((c) => {
      const nom = c[clef] || "Inconnu";
      totaux[nom] = (totaux[nom] || 0) + (c.montantTotal || 0);
    });
    return Object.entries(totaux)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([nom, valeur], i) => [nom, valeur, PALETTE[i % PALETTE.length]]);
  };

  cible.innerHTML = [
    disque("Répartition par Closer", parClef("closer"), euros),
    disque("Répartition par Produit", parClef("produit"), euros),
  ].join("");

  brancherSurvol(cible);
}

/* Evolution des KPI de la page Tableau de bord (courbe, 1 KPI a la fois) */
let DIRECTION_COURBE_METRIQUE = "caContracte";
let GRANULARITE_DIRECTION_COURBE = "semaine";
const DIRECTION_METRIQUES = {
  caContracte: { libelleCourt: "CA contracté", format: euros },
  caEncaisse: { libelleCourt: "CA encaissé", format: euros },
  nbClients: { libelleCourt: "Clients signés", format: nombre },
  panierMoyen: { libelleCourt: "Panier moyen", format: euros },
  tauxRecouvrement: { libelleCourt: "Taux de recouvrement", format: pourcent, decimal: true },
  ltvMoyenne: { libelleCourt: "LTV moyenne", format: euros },
  resiliations: { libelleCourt: "Résiliations", format: nombre },
};
let DERNIERS_DIRECTION_COURBE = null;

function courbeDirection(contrats, paiements) {
  if (!document.getElementById("direction-courbe")) return;
  DERNIERS_DIRECTION_COURBE = { contrats, paiements };
  menusCategoriesKpi(
    "direction-courbe-metrique",
    [
      ["Ventes", ["caContracte", "nbClients", "panierMoyen"]],
      ["Trésorerie", ["caEncaisse", "tauxRecouvrement"]],
      ["Clients", ["ltvMoyenne", "resiliations"]],
    ],
    DIRECTION_METRIQUES,
    DIRECTION_COURBE_METRIQUE,
    (v) => {
      DIRECTION_COURBE_METRIQUE = v;
      courbeDirection(DERNIERS_DIRECTION_COURBE.contrats, DERNIERS_DIRECTION_COURBE.paiements);
    }
  );
  const def = DIRECTION_METRIQUES[DIRECTION_COURBE_METRIQUE];
  const datesResil = DIRECTION_CONTRATS.filter((c) => c.dateResiliation && (!DEBUT || c.dateResiliation >= DEBUT) && (!FIN || c.dateResiliation <= FIN)).map((c) => c.dateResiliation);
  const jours = [...new Set([...contrats.map((c) => c.dateSignature), ...paiements.map((p) => p.datePaiement), ...datesResil].filter(Boolean))].sort();
  // Un ratio sans denominateur (aucun contrat, aucune echeance echue...) n'est pas un zero : la periode n'est pas tracee.
  const tranches = decoupagePeriodesEtendu(jours, GRANULARITE_DIRECTION_COURBE)
    .map((b) => {
      const c = contrats.filter((x) => x.dateSignature >= b.debut && x.dateSignature <= b.fin);
      const p = paiements.filter((x) => x.datePaiement >= b.debut && x.datePaiement <= b.fin);
      const m = mesuresDirection(c, p, resiliationsDansPlage(b.debut, b.fin));
      const v = m[DIRECTION_COURBE_METRIQUE];
      return { ...b, v: v === null || v === undefined || !isFinite(v) ? null : v };
    })
    .filter((b) => b.v !== null);
  courbeMultiSeries(
    "direction-courbe",
    tranches,
    [{ nom: def.libelleCourt, couleur: "#C9A6FF", points: tranches.map((b) => b.v) }],
    def.format,
    GRANULARITE_DIRECTION_COURBE,
    (g) => {
      GRANULARITE_DIRECTION_COURBE = g;
      courbeDirection(DERNIERS_DIRECTION_COURBE.contrats, DERNIERS_DIRECTION_COURBE.paiements);
    },
    { granularites: ["jour", "semaine", "mois", "annee"], plancherMax: def.decimal ? 0.0001 : 1, axeExact: !!def.decimal }
  );
}

function vueDirection() {
  const cible = document.getElementById("direction-cartes");
  if (!cible) return;

  const contrats = contratsDirectionFiltres().filter((c) => c.statut !== "Annulé");
  const paiements = paiementsDirectionFiltres();
  const resiliations = resiliationsDansPlage(DEBUT || "", FIN || "9999-99-99");
  const m = mesuresDirection(contrats, paiements, resiliations);

  const plage = plagePrecedente();
  const mPrec = plage
    ? mesuresDirection(
        contratsDirectionDansPlage(plage[0], plage[1]),
        paiementsDirectionDansPlage(plage[0], plage[1]),
        resiliationsDansPlage(plage[0], plage[1])
      )
    : null;

  const ecart = (cleObjet, cleSens) => (mPrec ? ecartDe(m[cleObjet], mPrec[cleObjet], cleSens || cleObjet) : null);

  cible.innerHTML = [
    carte("CA contracté", euros(m.caContracte), contrats.length ? null : "aucun contrat signé sur la période", ecart("caContracte")),
    carte("CA encaissé", euros(m.caEncaisse), null, ecart("caEncaisse")),
    carte("Clients signés", nombre(m.nbClients), null, ecart("nbClients")),
    carte("Panier moyen", m.panierMoyen === null ? "—" : euros(m.panierMoyen), contrats.length ? null : "aucun contrat sur la période", ecart("panierMoyen")),
  ].join("");

  const bloc = document.getElementById("direction-sante");
  if (bloc) {
    bloc.innerHTML = [
      carte("Taux de recouvrement", m.tauxRecouvrement === null ? "—" : pourcent(m.tauxRecouvrement), m.tauxRecouvrement === null ? "aucune échéance échue sur la période" : "sur les échéances déjà passées, hors à venir", ecart("tauxRecouvrement")),
      carte("Signatures non encaissées", euros(m.caSigneNonEncaisse), `${nombre(m.nbSignatures - m.nbVentes)} signature${m.nbSignatures - m.nbVentes > 1 ? "s" : ""} sans paiement · ${nombre(m.nbVentes)} vente${m.nbVentes > 1 ? "s" : ""} (au moins 1 € encaissé) sur ${nombre(m.nbSignatures)} signées`, null),
      carte("LTV moyenne", m.ltvMoyenne === null ? "—" : euros(m.ltvMoyenne), m.nbClients ? null : "aucun client signé sur la période", ecart("ltvMoyenne")),
      carte("Résiliations", nombre(m.resiliations), null, ecart("resiliations", "dirResiliations")),
    ].join("");
  }

  courbeDirection(contrats, paiements);
  camembertsDirection(contrats);
}

/* ------------------------------------------------------------------ */
/*  Direction — Trésorerie (encaissé réel + prévisionnel)              */
/* ------------------------------------------------------------------ */

const STATUTS_PAIEMENT_CLOS = ["Payé", "Annulé", "Remboursé"];
const STATUTS_CONTRAT_MORT = ["Annulé", "Remboursé", "Résilié", "Terminé"];

function moisPlus(ym, n) {
  const [a, m] = ym.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1, 12);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

function libelleMoisTreso(ym) {
  const [a, m] = ym.split("-").map(Number);
  return `${MOIS_COURTS[m - 1]} ${a}`;
}

function vueTresorerie() {
  const cartes = document.getElementById("tresorerie-cartes");
  if (!cartes) return;

  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  const parContrat = Object.fromEntries(DIRECTION_CONTRATS.map((c) => [c.id, c]));
  const contratDe = (p) => parContrat[idLie(p.contrat)];
  const passeFiltres = (p) => {
    const c = contratDe(p);
    if (CANAL !== "tout" && (!c || c.canal !== CANAL)) return false;
    if (PRODUIT !== "tout" && (!c || c.produit !== PRODUIT)) return false;
    if (SOURCE !== "tout" && (!c || c.source !== SOURCE)) return false;
    return true;
  };

  const aujourdhui = AUJOURDHUI;
  const moisCourant = aujourdhui.slice(0, 7);

  // --- Encaissé réel (brut) : tout paiement avec un montant reçu, daté du jour réel d'encaissement
  // (Date encaissement, écrite par Make depuis le 08/12/2026) ; avant, on retombe sur la date d'échéance.
  const dEnc = (p) => p.dateEncaissement || p.datePaiement;
  const recus = DIRECTION_PAIEMENTS.filter((p) => dEnc(p) && num(p.montantRecu) > 0 && passeFiltres(p)).map((p) => ({ ...p, dEnc: dEnc(p) }));
  const recusPeriode = recus.filter((p) => (!DEBUT || p.dEnc >= DEBUT) && (!FIN || p.dEnc <= FIN));
  const encaissePeriode = somme(recusPeriode, "montantRecu");
  const anterieur = recusPeriode.reduce((s, p) => {
    const c = contratDe(p);
    return c && c.dateSignature && c.dateSignature.slice(0, 7) < p.dEnc.slice(0, 7) ? s + num(p.montantRecu) : s;
  }, 0);
  const encaisseMois = recus.filter((p) => p.dEnc.slice(0, 7) === moisCourant).reduce((s, p) => s + num(p.montantRecu), 0);

  // --- Retard de paiement : écart entre la date réelle d'encaissement et l'échéance (jours),
  // uniquement là où la date réelle est connue. Un paiement en avance compte pour 0 jour de retard.
  const mesures = recusPeriode.filter((p) => p.dateEncaissement && p.datePaiement);
  const retardsJours = mesures.map((p) => Math.max(0, Math.round((enDate(p.dateEncaissement) - enDate(p.datePaiement)) / JOUR_MS)));
  const retardMoyen = retardsJours.length ? retardsJours.reduce((s, v) => s + v, 0) / retardsJours.length : null;
  const partEnRetard = retardsJours.length ? retardsJours.filter((v) => v > 0).length / retardsJours.length : null;
  const retardMoyenSiRetard = retardsJours.filter((v) => v > 0).length
    ? retardsJours.filter((v) => v > 0).reduce((s, v) => s + v, 0) / retardsJours.filter((v) => v > 0).length
    : null;

  // --- Échéances de prestations non payées (le reste = prévu − déjà reçu).
  const echeances = DIRECTION_PAIEMENTS.filter((p) => {
    if (!p.datePaiement || STATUTS_PAIEMENT_CLOS.includes(p.statutPaiement)) return false;
    const c = contratDe(p);
    if (c && (c.typeContrat === "Abonnement" || STATUTS_CONTRAT_MORT.includes(c.statut))) return false;
    if (!passeFiltres(p)) return false;
    return num(p.montantPrevu) - num(p.montantRecu) > 0;
  }).map((p) => ({ ...p, reste: num(p.montantPrevu) - num(p.montantRecu) }));

  const enRetard = echeances.filter((p) => p.datePaiement < aujourdhui);
  // Échéances non payées dont la date tombe dans le mois en cours (y compris celles déjà dépassées ce mois-ci).
  const echeancesMois = echeances.filter((p) => p.datePaiement.slice(0, 7) === moisCourant);

  // --- Récurrent estimé : abonnements actifs × mensualité (montant total du contrat = mensualité).
  const abosActifs = DIRECTION_CONTRATS.filter(
    (c) => c.typeContrat === "Abonnement" && ["Actif", "Résiliation en cours"].includes(c.statut) && passeFiltres({ contrat: [c.id] })
  );
  const abosAttente = DIRECTION_CONTRATS.filter(
    (c) => c.typeContrat === "Abonnement" && c.statut === "En attente de démarrage" && passeFiltres({ contrat: [c.id] })
  );
  const mrr = somme(abosActifs, "montantTotal");
  const mrrAttente = somme(abosAttente, "montantTotal");
  // Mensualités déjà reçues ce mois-ci sur les abonnements : à retirer de l'attendu restant.
  const recRecuMois = recus
    .filter((p) => p.dEnc.slice(0, 7) === moisCourant && (contratDe(p) || {}).typeContrat === "Abonnement")
    .reduce((s, p) => s + num(p.montantRecu), 0);
  const recRestantMois = Math.max(0, mrr - recRecuMois);

  // --- Reste à encaisser sur les prestations vivantes (total contracté − déjà reçu).
  const resteGlobal = DIRECTION_CONTRATS.filter(
    (c) => c.typeContrat !== "Abonnement" && !STATUTS_CONTRAT_MORT.includes(c.statut) && passeFiltres({ contrat: [c.id] })
  ).reduce((s, c) => s + Math.max(0, num(c.montantTotal) - num(c.montantLtv)), 0);

  // Attendu sur le mois = déjà encaissé ce mois-ci + reste à payer ce mois-ci (échéances du mois non payées + mensualités d'abonnement pas encore reçues).
  const resteMois = somme(echeancesMois, "reste") + recRestantMois;
  const attenduMois = encaisseMois + resteMois;

  cartes.innerHTML = [
    carte("Attendu sur le mois", euros(attenduMois), `${euros(encaisseMois)} déjà encaissé + ${euros(resteMois)} reste à payer · ${libelleMoisTreso(moisCourant)}`, null),
    carte("Encaissé sur la période", euros(encaissePeriode), anterieur > 0 ? `dont ${euros(anterieur)} de contrats signés un mois antérieur` : "par date de paiement, brut", null),
    carte("En retard (mois précédents)", euros(somme(enRetard.filter((p) => p.datePaiement.slice(0, 7) < moisCourant), "reste")), `échéances non payées dont la date est antérieure à ce mois (celles de ce mois sont dans « Reste à payer »)`, null),
    carte("Récurrent estimé / mois", euros(mrr), `${nombre(abosActifs.length)} abonnement${abosActifs.length > 1 ? "s" : ""} actif${abosActifs.length > 1 ? "s" : ""}${mrrAttente > 0 ? ` · +${euros(mrrAttente)}/mois en attente de démarrage (non compté)` : ""}`, null),
  ].join("");

  const cartes2 = document.getElementById("tresorerie-cartes2");
  if (cartes2) {
    cartes2.innerHTML = [
      carte("Encaissé ce mois-ci", euros(encaisseMois), libelleMoisTreso(moisCourant), null),
      carte("Reste à payer ce mois-ci", euros(resteMois), `${euros(somme(echeancesMois, "reste"))} d'échéances + ${euros(recRestantMois)} de récurrent estimé`, null),
      carte("Reste à encaisser (prestations)", euros(resteGlobal), "total contracté − déjà reçu, contrats non clos", null),
      carte(
        "Retard moyen de paiement",
        retardMoyen === null ? "—" : `${String(Math.round(retardMoyen * 10) / 10).replace(".", ",")} j`,
        retardMoyen === null
          ? "mesuré à partir des paiements reçus depuis le 08/12/2026"
          : `${pourcent(partEnRetard)} des paiements en retard${retardMoyenSiRetard !== null ? ` · ${String(Math.round(retardMoyenSiRetard * 10) / 10).replace(".", ",")} j en moyenne quand retard` : ""} · ${nombre(retardsJours.length)} paiement${retardsJours.length > 1 ? "s" : ""} mesuré${retardsJours.length > 1 ? "s" : ""}`,
        null
      ),
    ].join("");
  }

  DERNIER_TRESO = { recus, echeances, mrr, moisCourant, aujourdhui, num };
  graphiqueTresorerie();
}

// Graphique Trésorerie : encaissé réel / échéances non payées / récurrent estimé, au jour, à la semaine, au mois ou à l'année.
let GRANULARITE_TRESO = "mois";
let DERNIER_TRESO = null;

function graphiqueTresorerie() {
  const cible = document.getElementById("tresorerie-graph");
  if (!cible || !DERNIER_TRESO) return;
  const { recus, echeances, mrr, moisCourant, aujourdhui, num } = DERNIER_TRESO;
  const g = GRANULARITE_TRESO;

  // Fenêtre affichée selon la granularité : un peu de passé, un peu de futur.
  const decaleJours = (n) => enIso(new Date(enDate(aujourdhui).getTime() + n * JOUR_MS));
  const annee = Number(aujourdhui.slice(0, 4));
  const fenetre = {
    jour: [decaleJours(-29), decaleJours(30)],
    semaine: [decaleJours(-8 * 7), decaleJours(8 * 7)],
    mois: [moisPlus(moisCourant, -5) + "-01", moisPlus(moisCourant, 3) + "-28"],
    annee: [`${annee - 1}-01-01`, `${annee}-12-31`],
  }[g];

  // Vue « jour » : decoupagePeriodesEtendu attend la liste de tous les jours ; les autres vues se contentent des bornes.
  let joursFenetre = fenetre;
  if (g === "jour") {
    joursFenetre = [];
    for (let d = enDate(fenetre[0]); enIso(d) <= fenetre[1]; d = new Date(d.getTime() + JOUR_MS)) joursFenetre.push(enIso(d));
  }

  const blocs = decoupagePeriodesEtendu(joursFenetre, g).map((b) => {
    const reel = recus.filter((p) => p.dEnc >= b.debut && p.dEnc <= b.fin).reduce((s, p) => s + num(p.montantRecu), 0);
    const prevu = echeances.filter((p) => p.datePaiement >= b.debut && p.datePaiement <= b.fin).reduce((s, p) => s + p.reste, 0);
    // Récurrent estimé : une mensualité par mois à partir du mois en cours (vues Mois et Année uniquement).
    let rec = 0;
    if (g === "mois" && b.debut.slice(0, 7) >= moisCourant) rec = mrr;
    if (g === "annee") {
      const debutM = b.debut.slice(0, 7);
      const finM = b.fin.slice(0, 7);
      const premier = debutM > moisCourant ? debutM : moisCourant;
      if (premier <= finM) {
        const [a1, m1] = premier.split("-").map(Number);
        const [a2, m2] = finM.split("-").map(Number);
        rec = mrr * ((a2 - a1) * 12 + (m2 - m1) + 1);
      }
    }
    return { ...b, reel, prevu, rec };
  });

  const toggle = `
    <div class="toggle-granularite">
      ${[["jour", "Jour"], ["semaine", "Semaine"], ["mois", "Mois"], ["annee", "Année"]]
        .map(([k, l]) => `<button type="button" class="${g === k ? "actif" : ""}" data-granularite="${k}">${l}</button>`)
        .join("")}
    </div>`;

  const max = Math.max(1, ...blocs.flatMap((b) => [b.reel, b.prevu, b.rec]));
  const h = (v) => Math.round((v / max) * 100);

  const legende = `
    <div class="legende-graph">
      <span><i class="b-dir-encaisse"></i>Encaissé réel</span>
      <span><i class="b-dir-contracte"></i>Échéances non payées</span>
      <span><i class="b-tres-rec"></i>Récurrent estimé${g === "jour" || g === "semaine" ? " (vue Mois ou Année)" : ""}</span>
    </div>`;

  const colonnes = blocs
    .map((b) => {
      const libelle = libellePeriodeEtendu(b, g);
      const etat = b.fin < aujourdhui ? "" : b.debut <= aujourdhui ? " (en cours)" : " (à venir)";
      const bulle = `<strong>${libelle}${etat}</strong>
        <span><i class="p-dir-encaisse"></i>Encaissé réel<b>${euros(b.reel)}</b></span>
        <span><i class="p-dir-contracte"></i>Échéances non payées<b>${euros(b.prevu)}</b></span>
        <span><i class="p-tres-rec"></i>Récurrent estimé<b>${euros(b.rec)}</b></span>`;
      return `<div class="barre-col"${info(bulle)}>
        <div class="zone">
          <div class="groupe-barres">
            <div class="barre b-dir-encaisse" data-hauteur="${h(b.reel)}"></div>
            <div class="barre b-dir-contracte" data-hauteur="${h(b.prevu)}"></div>
            <div class="barre b-tres-rec" data-hauteur="${h(b.rec)}"></div>
          </div>
        </div>
        <div class="jour">${libelle}</div>
      </div>`;
    })
    .join("");

  cible.innerHTML = toggle + legende + `<div class="histo-barres">${colonnes}</div>`;
  brancherInfobulles(cible);
  brancherToggleGranularite(cible, (nouvelle) => {
    GRANULARITE_TRESO = nouvelle;
    graphiqueTresorerie();
  });
  requestAnimationFrame(() =>
    setTimeout(() => {
      cible.querySelectorAll(".barre").forEach((b) => {
        b.style.height = b.dataset.hauteur + "%";
      });
    }, 120)
  );
}

/* ------------------------------------------------------------------ */
/*  Direction — Marge (coûts de production)                            */
/* ------------------------------------------------------------------ */

let MARGE_CONTRATS = [];
let MARGE_LIGNES = [];

function vueMarge() {
  const cartes = document.getElementById("marge-cartes");
  if (!cartes) return;

  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  const contrats = MARGE_CONTRATS.filter((c) => c.statut !== "Annulé");

  let netRecu = 0;
  let coutDirect = 0;
  contrats.forEach((c) => {
    netRecu += num(c.netRecu);
    coutDirect += num(c.coutDirect);
  });
  const marge = netRecu - coutDirect;
  const taux = netRecu > 0 ? marge / netRecu : null;

  const estime = MARGE_LIGNES.filter((l) => l.statut === "Estimé").reduce((s, l) => s + num(l.montantRetenu), 0);
  const du = MARGE_LIGNES.filter((l) => l.statut === "Dû").reduce((s, l) => s + num(l.montantRetenu), 0);

  cartes.innerHTML = [
    carte("Net reçu", euros(netRecu), "sur les contrats non annulés", null),
    carte("Coût direct", euros(coutDirect), `dont ${euros(estime)} estimé, ${euros(du)} dû`, null),
    carte("Marge brute", euros(marge), null, null),
    carte("Taux de marge", taux === null ? "—" : pourcent(taux), taux === null ? "aucun encaissement" : "marge brute / net reçu", null),
  ].join("");

  // Par produit
  const parProduit = {};
  contrats.forEach((c) => {
    const p = c.produit || "Non défini";
    parProduit[p] ||= { nb: 0, net: 0, cout: 0 };
    parProduit[p].nb += 1;
    parProduit[p].net += num(c.netRecu);
    parProduit[p].cout += num(c.coutDirect);
  });

  const ligneMarge = (net, cout) => {
    const m = net - cout;
    return `<td>${euros(net)}</td><td>${euros(cout)}</td><td>${euros(m)}</td><td>${net > 0 ? pourcent(m / net) : "—"}</td>`;
  };

  const blocProduits = document.getElementById("marge-produits");
  if (blocProduits) {
    const corps = Object.entries(parProduit)
      .sort((a, b) => b[1].net - a[1].net)
      .map(([p, v]) => `<tr><td>${p}</td><td>${v.nb}</td>${ligneMarge(v.net, v.cout)}</tr>`)
      .join("");
    blocProduits.innerHTML = corps
      ? `<table><thead><tr><th>Produit</th><th>Contrats</th><th>Net reçu</th><th>Coût direct</th><th>Marge brute</th><th>Taux</th></tr></thead><tbody>${corps}</tbody></table>`
      : `<div style="padding:28px;color:var(--txt3)">Aucune donnée.</div>`;
  }

  const blocContrats = document.getElementById("marge-contrats");
  if (blocContrats) {
    const corps = contrats
      .map((c) => `<tr><td>${c.idContrat ?? "—"}</td><td>${c.produit ?? "—"}</td><td>${c.statut ?? "—"}</td>${ligneMarge(num(c.netRecu), num(c.coutDirect))}</tr>`)
      .join("");
    blocContrats.innerHTML = corps
      ? `<table><thead><tr><th>Contrat</th><th>Produit</th><th>Statut</th><th>Net reçu</th><th>Coût direct</th><th>Marge brute</th><th>Taux</th></tr></thead><tbody>${corps}</tbody></table>`
      : `<div style="padding:28px;color:var(--txt3)">Aucune donnée.</div>`;
  }
}

/* ------------------------------------------------------------------ */
/*  Navigation et apparitions                                          */
/* ------------------------------------------------------------------ */

function apparitions(racine) {
  const doux = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cibles = racine.querySelectorAll(".rv");

  if (doux || !("IntersectionObserver" in window)) {
    cibles.forEach((e) => e.classList.add("on"));
    return;
  }

  racine.querySelectorAll(".cartes").forEach((g) => {
    [...g.children].forEach((c, i) => {
      if (c.classList.contains("rv")) c.style.transitionDelay = i * 110 + "ms";
    });
  });

  const obs = new IntersectionObserver(
    (lots) =>
      lots.forEach((l) => {
        if (l.isIntersecting) {
          l.target.classList.add("on");
          obs.unobserve(l.target);
        }
      }),
    { rootMargin: "0px 0px -8% 0px" }
  );
  cibles.forEach((e) => obs.observe(e));
}

function afficherVue(nom) {
  // Ancien onglet Acquisition > Outbound, devenu Sales Team > Setting (anciens favoris).
  if (nom === "outbound") nom = "sales-setting";
  // Anciens onglets Funnel et Tracking UTM, remplacés par la page Leads (anciens favoris).
  if (nom === "conversion" || nom === "tracking") nom = "leads";
  document.querySelectorAll(".vue").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll(".sous a").forEach((a) => a.classList.remove("actif"));

  const vue = document.getElementById("vue-" + nom);
  const lien = document.querySelector(`.sous a[data-vue="${nom}"]`);
  if (!vue) return;

  vue.classList.add("active");
  if (lien) lien.classList.add("actif");

  const barre = document.getElementById("filtre");
  const zoneAcq = document.getElementById("acq-mode");
  if (zoneAcq) zoneAcq.hidden = !VUES_ACQ_MODE.includes(nom);
  // Closing : le bloc .convention peut etre masque (mode Rattrapage), on ancre sous le toggle de mode.
  // Filtres d'en-tete sous le titre. Le toggle Closing / Rattrapage se place
  // juste AU-DESSUS des toggles de la vue (caller, rang R1/R2...) ; Paid Ads n'en
  // a pas : il suit la barre. Closing garde son propre toggle sous la barre.
  // Closing : #sales-mode est replace par appliquerSalesMode() sous la description du bloc visible.
  const toggleMode = VUES_ACQ_MODE.includes(nom) ? zoneAcq : null;
  const ancre = toggleMode || nom === "sales-closing" ? vue.querySelector(".titre-vue") : vue.querySelector(".convention") || vue.querySelector(".titre-vue");
  if (barre && ancre) {
    ancre.after(barre);
    if (toggleMode) {
      const premierToggle = vue.querySelector("#coldcall-rang, #paid-rang, #tracking-dimension");
      const description = vue.querySelector(".convention");
      if (toggleMode === zoneAcq && premierToggle) premierToggle.before(toggleMode);
      else if (toggleMode === zoneAcq && description) description.after(toggleMode);
      else barre.after(toggleMode);
    }
  }

  vue.querySelectorAll(".rv").forEach((e) => e.classList.remove("on"));
  requestAnimationFrame(() => apparitions(vue));
  if (document.getElementById("filtre-note")) majLegende();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function brancherNavigation() {
  document.querySelectorAll(".groupe > button").forEach((b) => {
    if (b.classList.contains("inactif")) return;
    b.addEventListener("click", () => b.parentElement.classList.toggle("ouvert"));
  });

  document.querySelectorAll(".sous a").forEach((a) => {
    a.addEventListener("click", (e) => {
      // Lien externe (ex. Arène) : pas de vue interne, on laisse le navigateur ouvrir la page.
      if (!a.dataset.vue) return;
      e.preventDefault();
      const vue = a.dataset.vue;
      history.replaceState(null, "", "#" + vue);
      afficherVue(vue);
      fermerMenuMobile();
    });
  });

  brancherMenuMobile();
}

/* ---------- Menu burger (mobile) ---------- */

function ouvrirMenuMobile() {
  // Déplie le groupe de la vue active pour que le lien courant soit visible
  // sans tap supplémentaire.
  const actif = document.querySelector(".sous a.actif");
  if (actif) actif.closest(".groupe")?.classList.add("ouvert");
  document.getElementById("rail").classList.add("ouvert-mobile");
  document.getElementById("burger").setAttribute("aria-expanded", "true");
  document.body.classList.add("menu-ouvert");
}

function fermerMenuMobile() {
  document.getElementById("rail").classList.remove("ouvert-mobile");
  document.getElementById("burger").setAttribute("aria-expanded", "false");
  document.body.classList.remove("menu-ouvert");
}

function brancherMenuMobile() {
  const burger = document.getElementById("burger");
  const fermer = document.getElementById("railFermer");
  const fond = document.getElementById("railFond");
  if (!burger) return;

  burger.addEventListener("click", () => {
    const ouvert = document.getElementById("rail").classList.contains("ouvert-mobile");
    ouvert ? fermerMenuMobile() : ouvrirMenuMobile();
  });
  fermer.addEventListener("click", fermerMenuMobile);
  fond.addEventListener("click", fermerMenuMobile);
  document.addEventListener("keydown", (e) => e.key === "Escape" && fermerMenuMobile());

  // Geste natif : glisser le tiroir vers la gauche pour le fermer, glisser
  // depuis le bord gauche de l'écran pour l'ouvrir.
  let x0 = null, y0 = null;
  document.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    x0 = t.clientX; y0 = t.clientY;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (x0 === null || window.innerWidth > 900) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - x0, dy = t.clientY - y0;
    const ouvert = document.getElementById("rail").classList.contains("ouvert-mobile");
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (ouvert && dx < 0) fermerMenuMobile();
      else if (!ouvert && dx > 0 && x0 < 24) ouvrirMenuMobile();
    }
    x0 = null;
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) fermerMenuMobile();
  });
}

/* ------------------------------------------------------------------ */
/*  Filtres                                                             */
/* ------------------------------------------------------------------ */

function majLegende() {
  const n = lignesFiltrees().length;
  const borne = (v) => (v ? jourCourt(v) : "—");
  const periode = DEBUT || FIN ? `du ${borne(DEBUT)} au ${borne(FIN)}` : "toute la période";

  const restrictions = [
    CANAL !== "tout" ? CANAL : null,
    PRODUIT !== "tout" ? PRODUIT : null,
    SOURCE !== "tout" ? SOURCE : null,
    (location.hash || "#ensemble") === "#ensemble" ? null : enRattrapage() ? "Rattrapage" : enTous() ? "Closing + Rattrapage" : null,
  ].filter(Boolean);

  document.getElementById("filtre-note").textContent = [`${n} ligne${n > 1 ? "s" : ""}`, periode, ...restrictions].join(" · ");
}

// Toggle de rang du Funnel (R1 / Tous ; pas de R2+ seul : les leads et la
// depense ne dependent pas du rang, les ratios n'auraient pas de sens). L'API renvoie les compteurs de
// calls Closing en R1 (champs sans suffixe) et en R2+ (champs suffixés "R2") ;
// on substitue ici les compteurs selon le choix. Leads, dépense et clients ne
// dépendent pas du rang. Paid Ads reste sur R1 (acquisition pure).
let FUNNEL_RANG = "r1";

// Toggle Closing / Rattrapage des onglets Acquisition (barre de filtres commune).
// "closing" = calls Closing (comportement historique) ; "rattrapage" = calls
// Diagnostic (requalification des prospects disqualifies), tous rangs confondus
// (le rang R n'a pas de sens pour eux). La remuneration Outbound reste TOUJOURS
// calculee sur les calls Closing, quel que soit le mode.
let ACQ_MODE = "closing";
const enRattrapage = () => ACQ_MODE === "rattrapage";
const enTous = () => ACQ_MODE === "tous"; // Closing + Rattrapage melanges
// Rang applique aux calls des onglets Acquisition : le Rattrapage a des rangs
// exactement comme le Closing (decision 2026-10-30).
const rangAcq = (rang, c) => rangAccepte(rang, c);
const VUES_ACQ_MODE = ["ensemble", "sales-coldcall"]; // Paid Ads, Outbound (Leads : pas de toggle, répartition Closing / Rattrapage dans les cartes)
// Substitue les compteurs de calls des lignes ACQUISITION par ceux du Diagnostic
// (champs suffixes "D" renvoyes par /api/acquisition).
function appliquerModeAcq(lignes, mode = ACQ_MODE) {
  if (!lignes || mode === "closing") return lignes;
  return lignes.map((l) => {
    const o = { ...l };
    // Le Rattrapage a les memes rangs que le Closing : R1 = champs "D", R2+ = champs "DR2".
    CHAMPS_CALLS_RANG_AVEC_REL.forEach((f) => {
      const d1 = l[f + "D"] || 0, d2 = l[f + "DR2"] || 0;
      // Paid Ads ("paid") : + les rattrapages pris apres une issue setter ("S"), leads payes par la pub.
      o[f] = mode === "rattrapage" ? d1 : (l[f] || 0) + d1 + (mode === "paid" ? l[f + "S"] || 0 : 0);
      o[f + "R2"] = mode === "rattrapage" ? d2 : (l[f + "R2"] || 0) + d2;
    });
    return o;
  });
}
function appliquerDonneesTrack() {
  const closingR1 = TRACK_CLOSING_TOUS.filter((r) => r.rangR === 1);
  TRACK_RDV_TOUS = enRattrapage() ? TRACK_RATT : enTous() ? [...TRACK_CLOSING_TOUS, ...TRACK_RATT] : TRACK_CLOSING_TOUS;
  const rattR1 = TRACK_RATT.filter((r) => r.rangR === 1);
  TRACK_RDV = enRattrapage() ? rattR1 : enTous() ? [...closingR1, ...rattR1] : closingR1;
}
function brancherAcqMode() {
  const zone = document.getElementById("acq-mode");
  if (!zone) return;
  zone.innerHTML =
    `<button type="button" class="${ACQ_MODE === "tous" ? "actif" : ""}" data-acq-mode="tous" title="Calls Closing et Diagnostic melanges">Tous</button>` +
    `<button type="button" class="${ACQ_MODE === "closing" ? "actif" : ""}" data-acq-mode="closing" title="Calls de closing">Closing</button>` +
    `<button type="button" class="${enRattrapage() ? "actif" : ""}" data-acq-mode="rattrapage" title="Calls Diagnostic (requalification des prospects disqualifies)">Rattrapage</button>`;
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      ACQ_MODE = btn.getAttribute("data-acq-mode");
      appliquerDonneesTrack();
      brancherAcqMode();
      majLegende();
      rendre();
    });
  });
}
const CHAMPS_CALLS_RANG = ["rendezVous", "rendezVousConclus", "honores", "rendezVousConclusRdv", "honoresRdv", "rendezVousRdv", "annulesRdv", "annulesCloserRdv", "annulesProspectRdv", "ventes", "ventesJC", "contracte", "encaisse", "annules", "annulesCloser", "annulesProspect"];
// + champs miroirs "rel*" (calls relances par un setter / une campagne post), qui suivent les memes toggles.
const CHAMPS_CALLS_RANG_AVEC_REL = [...CHAMPS_CALLS_RANG, ...CHAMPS_CALLS_RANG.map(nomRel)];
let PAID_RANG = "r1";
// Clients / CA du 1er achat / encaissé : l'API fournit le total (champ de base) et sa ventilation par type de call
// ("_C1" / "_C2" = Closing R1 / R2+, "_D1" / "_D2" = Rattrapage R1 / R2+). On recompose ici selon les toggles de Paid Ads.
const CHAMPS_CLIENTS = ["clients", "contracte1er", "encaisse1er", "contracteTous", "encaisseTous"];
const CHAMPS_CLIENTS_AVEC_REL = [...CHAMPS_CLIENTS, ...CHAMPS_CLIENTS.map(nomRel)];
function typesClientsSelonToggles() {
  const genres = ACQ_MODE === "rattrapage" ? ["D"] : ACQ_MODE === "tous" ? ["C", "D"] : ["C"];
  const rangs = PAID_RANG === "r1" ? ["1"] : PAID_RANG === "r2" ? ["2"] : ["1", "2"];
  return genres.flatMap((g) => rangs.map((r) => g + r));
}
function appliquerClientsToggle(lignes) {
  // Ancienne réponse d'API sans ventilation (cache en cours de renouvellement) : on garde les totaux.
  if (!lignes || !lignes.some((l) => "clients_C1" in l)) return lignes;
  const types = typesClientsSelonToggles();
  return lignes.map((l) => {
    const o = { ...l };
    CHAMPS_CLIENTS_AVEC_REL.forEach((f) => {
      o[f] = types.reduce((s, t) => s + (l[`${f}_${t}`] || 0), 0);
    });
    return o;
  });
}
function appliquerRangFunnel(lignes, rang = FUNNEL_RANG) {
  if (!lignes || rang === "r1") return lignes;
  return lignes.map((l) => {
    const o = { ...l };
    CHAMPS_CALLS_RANG_AVEC_REL.forEach((f) => {
      const r2 = l[f + "R2"] || 0;
      o[f] = rang === "r2" ? r2 : (l[f] || 0) + r2;
    });
    return o;
  });
}

function rendre() {
  const lignes = appliquerModeAcq(lignesFiltrees());
  const precedentes = appliquerModeAcq(lignesPrecedentes());
  // Funnel = cohorte du jour du call : ventes datees du call (ventesJC), comme les honores (taux de closing coherent).
  const ventesDuCall = (ls) => (ls ? ls.map((l) => ({ ...l, ventes: l.ventesJC ?? l.ventes })) : ls);
  const lignesFunnel = ventesDuCall(appliquerRangFunnel(lignes));
  const precedentesFunnel = ventesDuCall(appliquerRangFunnel(precedentes));

  // Paid Ads : filtres Tous / Closing / Rattrapage et R1 / R2+ / Tous. "Tous" = Closing + Rattrapage
  // + rattrapages apres issue setter (leads payes par la pub).
  brancherSalesRangToggle("paid-rang", () => PAID_RANG, (v) => (PAID_RANG = v), rendre, false);
  const modePaid = ACQ_MODE === "tous" ? "paid" : ACQ_MODE;
  // Decision 2026-11-11 : les cartes clients / CA du 1er achat / coût par client suivent aussi les toggles
  // (Closing / Rattrapage / Tous, R1 / R2+ / Tous), et sont datées du jour de signature du contrat.
  const lignesPaid = appliquerClientsToggle(appliquerRangFunnel(appliquerModeAcq(lignesFiltrees(), modePaid), PAID_RANG));
  const precedentesPaid = appliquerClientsToggle(appliquerRangFunnel(appliquerModeAcq(lignesPrecedentes(), modePaid), PAID_RANG));
  // Parts des ads : sans les rattrapages pris après une issue setter ("S"), qui relèvent du Setting et non de
  // l'acquisition (même périmètre que Tracking UTM).
  const lignesPartAds = appliquerClientsToggle(appliquerRangFunnel(appliquerModeAcq(lignesFiltrees(), ACQ_MODE), PAID_RANG));
  vueEnsemble(lignesPaid, precedentesPaid, lignesPartAds);
  // Page Leads (remplace Funnel et Tracking UTM) : volumes, temporalité, qualité, provenance, score.
  // Toujours Closing + Rattrapage ; la répartition des deux types est affichée dans les cartes.
  // Source unique : assets/leads.js (leads + calls du tracking), plus de lignes ACQUISITION ici.
  if (typeof vueLeads === "function") vueLeads();
  // Le simulateur vit dans Paid Ads : mêmes lignes et mêmes filtres que la page.
  simulateur(lignesPaid);
  vueJour(lignes);
  vueCanal(lignes);
  vueDepenses(lignes);
  vueDirection();
  vueTresorerie();
  vueTracking();
  vueSalesClosing();
  initSalesMode();
  vueOutbound();
  vuePrequalif();
  vueColdCall();

  const active = document.querySelector(".vue.active");
  if (active) {
    active.querySelectorAll(".rv").forEach((e) => e.classList.remove("on"));
    requestAnimationFrame(() => apparitions(active));
  }
}

function brancherCanalProduit() {
  const remplir = (id, valeurs, libelleTout) => {
    const select = document.getElementById(id);
    select.innerHTML = `<option value="tout">${libelleTout}</option>` + valeurs.map((v) => `<option value="${v}">${v}</option>`).join("");
    return select;
  };

  // "Autre" n'est pas une vraie valeur a filtrer : retiree des propositions.
  const pasAutre = (v) => v && String(v).toLowerCase() !== "autre";
  const canaux = [...new Set(TOUTES.map((l) => l.canal).filter(pasAutre))].sort();
  const produits = [...new Set(TOUTES.map((l) => l.produit).filter(pasAutre))].sort();
  const sources = [...new Set(TOUTES.map((l) => l.source).filter(pasAutre))].sort();

  const sCanal = remplir("canal", canaux, "Tous les canaux");
  const sProduit = remplir("produit", produits, "Tous les produits");
  const sSource = remplir("source", sources, "Toutes les sources");

  sCanal.addEventListener("change", () => {
    CANAL = sCanal.value;
    majLegende();
    rendre();
  });
  sProduit.addEventListener("change", () => {
    PRODUIT = sProduit.value;
    majLegende();
    rendre();
  });
  sSource.addEventListener("change", () => {
    SOURCE = sSource.value;
    majLegende();
    rendre();
  });

  const sComparaison = document.getElementById("comparaison");
  sComparaison.value = COMPARAISON;
  sComparaison.addEventListener("change", () => {
    COMPARAISON = sComparaison.value;
    majLegende();
    rendre();
  });

  document.getElementById("filtre").hidden = false;
  majLegende();
}

function brancherPeriode() {
  const select = document.getElementById("periode");
  const zoneDates = document.getElementById("dates");
  const iDebut = document.getElementById("debut");
  const iFin = document.getElementById("fin");

  const jours = TOUTES.map((l) => l.jour).filter(Boolean).sort();
  const premier = jours[0] || "";
  const dernier = jours[jours.length - 1] || "";
  [iDebut, iFin].forEach((i) => {
    i.min = premier;
    i.max = dernier;
  });

  select.addEventListener("change", () => {
    const choix = select.value;
    zoneDates.hidden = choix !== "perso";

    if (choix === "tout") {
      DEBUT = null;
      FIN = null;
      iDebut.value = "";
      iFin.value = "";
    } else if (choix === "perso") {
      // Depuis « Toute la période » (DEBUT/FIN vides), on part des 7 derniers jours jusqu'à AUJOURD'HUI (et non de la
      // 1re donnée) : les sélecteurs de date s'ouvrent ainsi sur le mois en cours, sans remonter des mois en arrière.
      const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const finAuj = new Date();
      const debAuj = new Date();
      debAuj.setDate(debAuj.getDate() - 6);
      DEBUT = DEBUT || isoLocal(debAuj);
      FIN = FIN || isoLocal(finAuj);
      if (FIN > iFin.max) iFin.max = iDebut.max = FIN;
      if (premier && DEBUT < iDebut.min) iDebut.min = iFin.min = DEBUT;
      iDebut.value = DEBUT;
      iFin.value = FIN;
    } else if (choix === "aujourdhui" || choix === "hier") {
      // Jours calendaires réels (heure locale), indépendants du dernier jour
      // présent dans les données : "Aujourd'hui" reste valable même sans ligne.
      const auj = new Date();
      if (choix === "hier") auj.setDate(auj.getDate() - 1);
      const iso = `${auj.getFullYear()}-${String(auj.getMonth() + 1).padStart(2, "0")}-${String(auj.getDate()).padStart(2, "0")}`;
      DEBUT = iso;
      FIN = iso;
      if (iso > iFin.max) iFin.max = iDebut.max = iso;
      iDebut.value = DEBUT;
      iFin.value = FIN;
    } else {
      const ref = enDate(dernier);
      FIN = dernier;

      if (choix === "trimestre") {
        const moisDebut = Math.floor(ref.getMonth() / 3) * 3;
        DEBUT = enIso(new Date(ref.getFullYear(), moisDebut, 1, 12));
      } else if (choix === "annee") {
        DEBUT = enIso(new Date(ref.getFullYear(), 0, 1, 12));
      } else {
        DEBUT = enIso(new Date(ref - (Number(choix) - 1) * JOUR_MS));
      }

      if (premier && DEBUT < premier) DEBUT = premier;
      iDebut.value = DEBUT;
      iFin.value = FIN;
    }

    majLegende();
    rendre();
  });

  [iDebut, iFin].forEach((i) =>
    i.addEventListener("change", () => {
      DEBUT = iDebut.value || null;
      FIN = iFin.value || null;
      select.value = "perso";
      zoneDates.hidden = false;
      majLegende();
      rendre();
    })
  );
}

/* ------------------------------------------------------------------ */
/*  Pilotage quotidien                                                 */
/* ------------------------------------------------------------------ */

// Camembert du jour : répartition des appels prévus aujourd'hui par issue.
// "En attente" = appels confirmés dont l'heure n'est pas encore passée (ou
// dont l'issue n'a pas encore été saisie) — jamais négatif.
function camembertQuotidien(duJour) {
  const cible = document.getElementById("quot-camembert");
  if (!cible) return;

  const total = (champ) => somme(duJour, champ);
  const honores = total("honores");
  const noShow = total("noShow");
  const annules = total("annules");
  const enAttente = Math.max(0, total("appelsPrevus") - honores - noShow - annules);

  cible.innerHTML = disque(
    "Aujourd'hui, par issue",
    [
      ["Honorés", honores, "#6FD3A3"],
      ["No-show", noShow, "#F08585"],
      ["Annulés", annules, "#8895A7"],
      ["En attente", enAttente, "#9B6BFF"],
    ],
    nombre
  );

  brancherSurvol(cible);
}

// Regroupe les jours (jour réel d'appel) en tranches de 7 jours glissantes
// ou en mois calendaires — même découpage que les autres graphiques en
// bâtonnés (cf. decoupagePeriodes), appliqué ici aux compteurs honorés /
// no-show / annulés / appels prévus plutôt qu'à des montants.
function tranchesQuotidien(joursData, granularite) {
  const joursTries = joursData.map((j) => j.jour).filter(Boolean).sort();
  if (!joursTries.length) return [];

  const blocs = decoupagePeriodes(joursTries, granularite);

  return blocs
    .map((b) => {
      const dedans = joursData.filter((j) => j.jour >= b.debut && j.jour <= b.fin);
      return {
        ...b,
        appelsPrevus: somme(dedans, "appelsPrevus"),
        honores: somme(dedans, "honores"),
        noShow: somme(dedans, "noShow"),
        annules: somme(dedans, "annules"),
      };
    })
    .filter((b) => b.appelsPrevus > 0);
}

// Histogramme day-by-day, avec le même toggle Semaine/Mois que les
// graphiques Dépense/CA et CA contracté/encaissé.
function graphiqueQuotidien(joursData) {
  DERNIERS_JOURS_QUOTIDIEN = joursData;

  const cible = document.getElementById("quot-graph");
  if (!cible) return;

  const granularite = GRANULARITE_QUOTIDIEN;
  const blocs = tranchesQuotidien(joursData, granularite);
  const toggle = toggleGranulariteHtml(granularite);

  if (!blocs.length) {
    cible.innerHTML = toggle + `<div style="color:var(--txt3)">Pas encore de données.</div>`;
    brancherToggleGranularite(cible, (g) => {
      GRANULARITE_QUOTIDIEN = g;
      graphiqueQuotidien(DERNIERS_JOURS_QUOTIDIEN);
    });
    return;
  }

  const max = Math.max(1, ...blocs.flatMap((b) => [b.honores, b.noShow, b.annules]));
  const h = (v) => Math.round((v / max) * 100);

  const legende = `
    <div class="legende-graph">
      <span><i class="p-honores"></i>Honorés</span>
      <span><i class="p-noshow"></i>No-show</span>
      <span><i class="p-annules"></i>Annulés</span>
    </div>`;

  const colonnes = blocs
    .map((b) => {
      const libelle = libellePeriode(b, granularite);
      const bulle = `<strong>${libelle}</strong>
        <span><i class="p-honores"></i>Honorés<b>${nombre(b.honores)}</b></span>
        <span><i class="p-noshow"></i>No-show<b>${nombre(b.noShow)}</b></span>
        <span><i class="p-annules"></i>Annulés<b>${nombre(b.annules)}</b></span>
        <span class="bulle-pied">Appels prévus<b>${nombre(b.appelsPrevus)}</b></span>`;
      return `<div class="barre-col"${info(bulle)}>
        <div class="zone">
          <div class="groupe-barres">
            <div class="barre b-honores" data-hauteur="${h(b.honores)}"></div>
            <div class="barre b-noshow"  data-hauteur="${h(b.noShow)}"></div>
            <div class="barre b-annules" data-hauteur="${h(b.annules)}"></div>
          </div>
        </div>
        <div class="jour">${libelle}</div>
      </div>`;
    })
    .join("");

  cible.innerHTML = toggle + legende + `<div class="histo-barres">${colonnes}</div>`;
  brancherInfobulles(cible);
  brancherToggleGranularite(cible, (g) => {
    GRANULARITE_QUOTIDIEN = g;
    graphiqueQuotidien(DERNIERS_JOURS_QUOTIDIEN);
  });

  requestAnimationFrame(() =>
    setTimeout(() => {
      cible.querySelectorAll(".barre").forEach((b) => {
        b.style.height = b.dataset.hauteur + "%";
      });
    }, 120)
  );
}

function vueQuotidien(lignes) {
  const cible = document.getElementById("quot-jour");
  const table = document.getElementById("quot-table");
  if (!cible || !table) return;

  const duJour = lignes.filter((l) => l.jour === AUJOURDHUI);
  const total = (jeu, champ) => somme(jeu, champ);

  const conclusJour = total(duJour, "honores") + total(duJour, "noShow");

  // Taux calculés uniquement à partir des compteurs du jour même (jamais
  // mélangés à la cohorte/au spend) : présence = honorés / issue connue ce
  // jour, closing = ventes / honorés ce jour. Cf. commentaire de l'API.
  const tauxPresenceJour = ratio(total(duJour, "honores"), conclusJour);
  const tauxClosingJour = ratio(total(duJour, "ventes"), total(duJour, "honores"));

  cible.innerHTML =
    carte("Appels prévus", nombre(total(duJour, "appelsPrevus")), "réservés pour aujourd'hui, tous statuts") +
    carte("Appels honorés", nombre(total(duJour, "honores")), conclusJour ? `sur ${nombre(conclusJour)} conclu${conclusJour > 1 ? "s" : ""} aujourd'hui` : "aucun appel conclu pour l'instant") +
    carte("Taux de présence", pourcent(tauxPresenceJour), conclusJour ? "honorés sur appels conclus aujourd'hui" : "aucun appel conclu pour l'instant") +
    carte("No-show", nombre(total(duJour, "noShow")), null) +
    carte("Annulés", nombre(total(duJour, "annules")), null) +
    carte("Taux de closing", pourcent(tauxClosingJour), total(duJour, "honores") ? "ventes sur honorés aujourd'hui" : "aucun appel honoré pour l'instant") +
    carte("Ventes", nombre(total(duJour, "ventes")), "≥ 1 € encaissé<br>" + sousChiffre("Signatures", nombre(total(duJour, "signatures")))) +
    carte("CA encaissé", euros(total(duJour, "encaisse")), sousChiffre("Contracté", euros(total(duJour, "contracte"))));

  camembertQuotidien(duJour);

  // Table des 14 derniers jours, tous canaux/produits confondus par jour —
  // le détail canal/produit reste dans la vue cohorte.
  const parJour = new Map();
  lignes.forEach((l) => {
    if (!parJour.has(l.jour)) {
      parJour.set(l.jour, { jour: l.jour, appelsPrevus: 0, appelsConclus: 0, honores: 0, noShow: 0, annules: 0, ventes: 0, contracte: 0, encaisse: 0 });
    }
    const j = parJour.get(l.jour);
    ["appelsPrevus", "appelsConclus", "honores", "noShow", "annules", "ventes", "contracte", "encaisse"].forEach(
      (champ) => (j[champ] += l[champ] || 0)
    );
  });

  const parJourTous = [...parJour.values()].sort((a, b) => b.jour.localeCompare(a.jour));
  const jours = parJourTous.slice(0, 14);

  // Le graphique en bâtonnés prend tout l'historique dispo (le toggle
  // Semaine/Mois a besoin de plus que 14 jours pour être utile) ; la table
  // "Détail" ci-dessous reste bornée aux 14 derniers jours.
  graphiqueQuotidien(parJourTous);

  if (!jours.length) {
    table.innerHTML = `<div style="padding:28px;color:var(--txt3)">Aucune donnée.</div>`;
    return;
  }

  const cellulePourcent = (v) => `<td${v === null ? ' class="zero"' : ""}>${pourcent(v)}</td>`;

  const corps = jours
    .map((j) => {
      const conclus = j.honores + j.noShow;
      const tauxPresence = ratio(j.honores, conclus);
      const tauxClosing = ratio(j.ventes, j.honores);
      return `<tr${j.jour === AUJOURDHUI ? ' class="total"' : ""}>
        <td>${j.jour === AUJOURDHUI ? "<strong>Aujourd'hui</strong>" : jourCourt(j.jour)}</td>
        ${cellule(j.appelsPrevus)}
        ${cellule(j.honores)}
        ${cellulePourcent(tauxPresence)}
        ${cellule(j.noShow)}
        ${cellule(j.annules)}
        ${cellule(j.ventes)}
        ${cellulePourcent(tauxClosing)}
        ${cellule(j.encaisse, euros)}
        ${cellule(j.contracte, euros)}
      </tr>`;
    })
    .join("");

  table.innerHTML = `
    <table>
      <thead><tr>
        <th>Jour</th><th>Appels prévus</th><th>Honorés</th><th>Taux présence</th><th>No-show</th><th>Annulés</th><th>Ventes</th><th>Taux closing</th><th>Encaissé</th><th>Contracté</th>
      </tr></thead>
      <tbody>${corps}</tbody>
    </table>`;
}

/* ------------------------------------------------------------------ */
/*  Tracking UTM — Source / Campagne / Content                        */
/* ------------------------------------------------------------------ */

// Données brutes de /api/tracking (une ligne par lead, une ligne par
// rendez-vous), séparées de TOUTES à dessein : la granularité UTM n'a pas
// d'équivalent agrégé côté Airtable, contrairement à ACQUISITION.
let TRACK_LEADS = [];
// TRACK_RDV = funnel principal, uniquement le 1er call Closing par lead
// (Rang R = 1) : un lead ne compte qu'une fois dans les cartes/classement/
// camemberts/courbe, quel que soit le nombre de calls qu'il a eu ensuite.
let TRACK_RDV = [];
// TRACK_RDV_TOUS = tous les calls Closing, tous rangs confondus (R1, R2, R3...)
// — uniquement pour le rapport R1/R2 plus bas, qui a justement besoin de voir
// les rangs suivants pour mesurer le taux de relance par UTM.
let TRACK_RDV_TOUS = [];
// Sources brutes : calls Closing (base de la remuneration Outbound) et calls
// Diagnostic (Rattrapage). TRACK_RDV(_TOUS) pointent vers l'un ou l'autre selon ACQ_MODE.
let TRACK_CLOSING_TOUS = [];
let TRACK_RATT = [];

let TRACK_DIMENSION = "source"; // "source" | "canal" | "campagne" | "term" | "content"
let TRACK_METRIQUE = "ca"; // "ca" | "present" | "booke"

// "Source" et "Canal" utilisent les champs de qualification (pas les UTM) :
// Source = Ads/Organique/Recommandation/Autre, Canal = Instagram/TikTok/Facebook...
// "Campagne" et "Content" restent les UTM bruts (granularité pub, pas de
// qualification équivalente ailleurs dans Airtable).
const TRACK_CHAMP = { source: "source", canal: "canal", campagne: "utmCampaign", term: "utmTerm", content: "utmContent" };
const TRACK_LIBELLE = { source: "source", canal: "canal", campagne: "campagne", term: "ad set (term)", content: "content" };
const TRACK_NON_RENSEIGNE = "Non renseigné";

// Même filtre période (DEBUT/FIN) ET même filtre Canal/Produit/Source (barre
// commune) que le reste du dashboard, pour que les trois se répercutent aussi
// ici. Ici `l.source` est le vrai champ de qualification du lead/RDV (pas une
// dérivation depuis Canal comme pour les lignes ACQUISITION).
const parCanalEtProduitTrack = (lignes) =>
  lignes.filter(
    (l) =>
      (CANAL === "tout" || l.canal === CANAL) &&
      (PRODUIT === "tout" || l.produit === PRODUIT) &&
      (SOURCE === "tout" || l.source === SOURCE)
  );

// Toggle de rang (R1 / R2+ / Tous) : ne concerne que les RDV. Les leads ne sont
// pas rattachés à un rang, ils restent comptés en entier.
let TRACK_RANG = "r1";
const trackRdvSelonRang = () => TRACK_RDV_TOUS.filter((r) => rangAcq(TRACK_RANG, r));

const trackLignesFiltrees = () => ({
  leads: parCanalEtProduitTrack(TRACK_LEADS.filter(dansPeriode)),
  rdv: parCanalEtProduitTrack(trackRdvSelonRang().filter(dansPeriode)),
});

// Même logique de période précédente que le reste du dashboard (barre de
// comparaison commune), appliquée aux lignes brutes leads/RDV du tracking.
function trackLignesPrecedentes() {
  const plage = plagePrecedente();
  if (!plage) return null;
  const [a, b] = plage;
  const dansPlage = (l) => l.jour && l.jour >= a && l.jour <= b;

  return {
    leads: parCanalEtProduitTrack(TRACK_LEADS.filter(dansPlage)),
    rdv: parCanalEtProduitTrack(trackRdvSelonRang().filter(dansPlage)),
  };
}

// Même filtre période + Canal/Produit que trackLignesFiltrees, mais sur
// TRACK_RDV_TOUS (tous les rangs R) : sert uniquement au rapport R1/R2.
const trackRelancesFiltrees = () => parCanalEtProduitTrack(TRACK_CLOSING_TOUS.filter(dansPeriode));

// Rapport R1 / R2 : par valeur de la dimension active, combien de leads ont
// eu un 1er call Closing (R1) et combien sont repartis en relance (R2, R3...).
// Un taux de relance élevé sur une valeur donnée peut signaler des leads
// moins qualifiés/moins chauds sur ce canal (ils ne closent pas au 1er call).
function trackRapportR1R2(champ, rdvTous) {
  const cible = document.getElementById("tracking-rapport-r");
  if (!cible) return;

  const parValeur = {};
  const point = (cle) => (parValeur[cle] = parValeur[cle] || { r1: 0, relances: 0 });

  rdvTous.forEach((r) => {
    const p = point(r[champ] || TRACK_NON_RENSEIGNE);
    if (r.rangR === 1) p.r1 += 1;
    else if (r.rangR > 1) p.relances += 1;
  });

  const lignes = Object.entries(parValeur)
    .map(([nom, v]) => [nom, v.r1, v.relances, ratio(v.relances, v.r1)])
    .filter(([, r1, relances]) => r1 > 0 || relances > 0)
    .sort((a, b) => (b[3] ?? -1) - (a[3] ?? -1));

  if (!lignes.length) {
    cible.innerHTML = `<div class="vide">Aucun call Closing sur cette période.</div>`;
    return;
  }

  const totalR1 = lignes.reduce((s, [, r1]) => s + r1, 0);
  const totalRelances = lignes.reduce((s, [, , relances]) => s + relances, 0);
  const tauxGlobal = ratio(totalRelances, totalR1);

  const cellulePourcent = (v) => `<td${v === null ? ' class="zero"' : ""}>${pourcent(v)}</td>`;

  const corps = lignes
    .map(([nom, r1, relances, taux]) => `<tr>
        <td>${nom}</td>
        ${cellule(r1)}
        ${cellule(relances)}
        ${cellulePourcent(taux)}
      </tr>`)
    .join("");

  cible.innerHTML = `
    <table>
      <thead><tr>
        <th>${TRACK_LIBELLE[TRACK_DIMENSION]}</th><th>R1 (1er call)</th><th>Relances (R2+)</th><th>Taux de relance</th>
      </tr></thead>
      <tbody>${corps}</tbody>
      <tfoot><tr class="total">
        <td>Total</td>${cellule(totalR1)}${cellule(totalRelances)}${cellulePourcent(tauxGlobal)}
      </tr></tfoot>
    </table>`;
}

// NOTE (2026-10-01) : le CA/Ventes ici vient encore de l'outcome rempli par
// le closer sur CALL BOOKED (R1 uniquement, décision prise plus haut). Ce
// n'est pas la vraie source de vérité — à terme, le CA/Ventes doit être lu
// sur CLIENTS/CONTRATS/PAIEMENTS, une fois le lead rattaché à son
// enregistrement de vente (chantier à part). Pas touché pour l'instant.
function trackAgreger(champ, leads, rdv, prec = false) {
  const parValeur = {};
  const point = (cle) => (parValeur[cle] = parValeur[cle] || { leads: 0, rdv: 0, present: 0, conclu: 0, ventes: 0, ca: 0, contracte: 0 });
  const rdvParValeur = {};

  leads.forEach((l) => { point(l[champ] || TRACK_NON_RENSEIGNE).leads += 1; });
  rdv.forEach((r) => {
    const p = point(r[champ] || TRACK_NON_RENSEIGNE);
    (rdvParValeur[r[champ] || TRACK_NON_RENSEIGNE] = rdvParValeur[r[champ] || TRACK_NON_RENSEIGNE] || []).push(r);
    p.rdv += r.venteSeule ? 0 : 1;
    p.present += r.present || 0;
    p.conclu += r.conclu || 0;
    p.ventes += r.vente || 0;
    p.ca += r.encaisse || 0; // "ca" = CA encaissé (avant frais, daté de la signature)
    p.contracte += r.montant || 0;
  });
  // Cycle de vente (capture du lead -> signature) par valeur du canal.
  Object.keys(parValeur).forEach((n) => Object.assign(parValeur[n], statsCycle(rdvParValeur[n] || [], "cycleLead")));
  // Qualité des leads (score) par valeur, depuis /api/leads (page Leads) : même période, mêmes filtres.
  if (typeof leadsQualiteDe === "function") Object.keys(parValeur).forEach((n) => Object.assign(parValeur[n], leadsQualiteDe(champ, n, prec)));

  return parValeur;
}

const TRACK_METRIQUES = {
  leads: {
    titre: "Classement par leads",
    valeur: (v) => v.leads,
    format: nombre,
    secondaire: () => null,
  },
  ca: {
    titre: "Classement par CA encaissé",
    valeur: (v) => v.ca,
    format: euros,
    secondaire: (v) => (v.contracte > 0 ? `contracté ${euros(v.contracte)}` : null),
  },
  present: {
    titre: "Classement par rendez-vous honorés",
    valeur: (v) => v.present,
    format: nombre,
    secondaire: (v) => (v.conclu > 0 ? `${Math.round((v.present / v.conclu) * 100)} % de présence` : null),
  },
  booke: {
    titre: "Classement par rendez-vous booké",
    valeur: (v) => v.rdv,
    format: nombre,
    secondaire: () => null,
  },
  ventes: {
    titre: "Classement par ventes",
    valeur: (v) => v.ventes,
    format: nombre,
    secondaire: (v) => (v.present > 0 ? `${Math.round((v.ventes / v.present) * 100)} % de closing` : null),
  },
  // Qualité des leads (score iClosed), à la place de l'ancien classement par cycle de vente.
  score: {
    titre: "Classement par score moyen",
    valeur: (v) => v.scoreMoyen,
    format: (v) => leadsScore1(v),
    secondaire: (v) => (v.scores > 0 ? `${nombre(v.scores)} scoré${v.scores > 1 ? "s" : ""} sur ${nombre(v.leadsQ)}` : null),
    ratio: true,
  },
  ab: {
    titre: "Classement par part de leads A + B",
    valeur: (v) => v.partAB,
    format: pourcent,
    secondaire: (v) => (v.scores > 0 ? `${nombre(v.nbAB)} A/B sur ${nombre(v.scores)} scorés` : null),
    ratio: true,
  },
  // Cycle de vente : capture du lead -> signature (1er achat). Plus court = meilleur.
  cycle: {
    titre: "Classement par cycle de vente (le plus court en tête)",
    valeur: (v) => v.cycle,
    format: jours1,
    secondaire: (v) => (v.cycleN > 0 ? `méd. ${jours1(v.cycleMed)} · ${v.cycleN} vente${v.cycleN > 1 ? "s" : ""}` : null),
    ordre: "asc",
  },
};

// vide-type pour une valeur UTM qui n'existait pas encore sur la période
// précédente (pas de ligne du tout pour ce nom-là) : traité comme 0, pas
// comme "pas de donnée" — "cette source est apparue" est une info en soi.
const TRACK_VIDE = { leads: 0, rdv: 0, present: 0, conclu: 0, ventes: 0, ca: 0, contracte: 0, cycle: null, cycleN: 0, cycleMed: null, scoreMoyen: null, partAB: null, scores: 0, leadsQ: 0, nbAB: 0 };

function trackClassement(valeurs, parValeurPrec) {
  const cible = document.getElementById("tracking-classement");
  if (!cible) return;

  const def = TRACK_METRIQUES[TRACK_METRIQUE];
  const classe = valeurs
    .map(([nom, v]) => [nom, def.valeur(v), def.secondaire(v), v])
    .filter(([, val]) => (def.ordre === "asc" ? val != null : val > 0))
    .sort((a, b) => (def.ordre === "asc" ? a[1] - b[1] : b[1] - a[1]));

  if (!classe.length) {
    cible.innerHTML = `<div class="vide">Rien à classer sur cette période.</div>`;
    return;
  }

  const max = def.ordre === "asc" ? Math.max(...classe.map((x) => x[1]), 1) : classe[0][1];

  // Part de chaque valeur dans le total de la metrique (calculee sur TOUTES les valeurs, pas seulement le top 8).
  // Pour le classement par CA : « x % du CA » = ce que vaut le canal / la source / la campagne / le content.
  const totalMetrique = valeurs.reduce((s, [, v]) => s + (def.valeur(v) || 0), 0);
  // Meme logique pour toutes les metriques : part de la source / canal / campagne / content dans le total.
  const LIBELLE_PART = { leads: "des leads", ca: "du CA", present: "des présents", booke: "des calls bookés", ventes: "des ventes" };
  // Le cycle n'est pas un volume : pas de « part du total », on affiche médiane et nombre de ventes.
  const partDuCa = (val, v) => (def.ordre === "asc" || def.ratio ? def.secondaire(v) : totalMetrique > 0 ? `${pourcent(val / totalMetrique)} ${LIBELLE_PART[TRACK_METRIQUE] || ""}`.trim() : null);

  const bulle = (nom, v) => `
    <strong>${nom}</strong>
    <span>Leads<b>${nombre(v.leads)}</b></span>
    <span>Call booké<b>${nombre(v.rdv)}</b></span>
    <span>Call présent<b>${nombre(v.present)}</b></span>
    <span>CA encaissé<b>${euros(v.ca)}</b></span>
    <span>CA contracté<b>${euros(v.contracte)}</b></span>
    ${v.scores > 0 ? `<span>Score moyen<b>${leadsScore1(v.scoreMoyen)}</b></span><span>Part A + B<b>${pourcent(v.partAB)} (${nombre(v.scores)} scorés)</b></span>` : ""}
    ${v.cycleN > 0 ? `<span>Cycle de vente<b>${jours1(v.cycle)} (${v.cycleN} vente${v.cycleN > 1 ? "s" : ""})</b></span>` : ""}
    ${v.conclu > 0 ? `<span class="bulle-pied">${Math.round((v.ventes / v.conclu) * 100)} % de closing · ${Math.round((v.present / v.conclu) * 100)} % de présence</span>` : ""}`;

  cible.innerHTML = classe
    .map(([nom, val, secondaire, v], i) => {
      // Écart vs la même valeur UTM sur la période précédente — c'est ici,
      // pas sur les cartes globales, que la comparaison a un sens : elle
      // porte bien sur la dimension active (ex: "Instagram ↑ 18 %").
      const ecart = parValeurPrec
        ? ecartDe(val, def.valeur(parValeurPrec[nom] || TRACK_VIDE), def.ordre === "asc" ? "trackCycle" : "track")
        : null;

      return `
      <div class="classement-ligne"${info(bulle(nom, v))}>
        <span class="classement-rang">${i + 1}</span>
        <span class="classement-nom">${nom}</span>
        <div class="classement-piste"><div class="classement-barre" style="width:${Math.max(4, Math.round((val / max) * 100))}%"></div></div>
        <div class="classement-chiffres">
          <span class="classement-valeur">${def.format(val)}${ecart ? `<span class="ecart-inline ${ecart.classe}">${ecart.texte}</span>` : ""}</span>
          ${partDuCa(val, v) ? `<span class="classement-secondaire">${partDuCa(val, v)}</span>` : ""}
        </div>
      </div>`;
    })
    .join("");

  brancherInfobulles(cible);
}

function trackCamemberts(valeurs, parValeurPrec) {
  const cible = document.getElementById("tracking-camemberts");
  if (!cible) return;

  // Couleur stable par valeur UTM (ordre alphabétique) pour que les deux
  // disques (CA / Leads) utilisent la même teinte pour une même valeur.
  const noms = valeurs.map(([nom]) => nom).sort();
  const couleur = Object.fromEntries(noms.map((n, i) => [n, PALETTE[i % PALETTE.length]]));

  // Même principe que le classement : l'écart affiché sur chaque part vise
  // la valeur UTM de cette part-là, vs la période précédente — pas un total
  // global qui ne dit rien sur la répartition.
  const partsPour = (champVal) =>
    valeurs
      .map(([nom, v]) => {
        const ecart = parValeurPrec ? ecartDe(v[champVal], (parValeurPrec[nom] || TRACK_VIDE)[champVal], "track") : null;
        const badge = ecart ? `<span class="ecart-inline ${ecart.classe}">${ecart.texte}</span>` : null;
        return [nom, v[champVal], couleur[nom], badge];
      })
      .filter(([, val]) => val > 0)
      .sort((a, b) => b[1] - a[1]);

  const libelle = TRACK_LIBELLE[TRACK_DIMENSION];

  cible.innerHTML = [
    disque(`Leads par ${libelle}`, partsPour("leads"), nombre),
    disque(`Call booké par ${libelle}`, partsPour("rdv"), nombre),
    disque(`Call présent par ${libelle}`, partsPour("present"), nombre),
    disque(`Ventes par ${libelle}`, partsPour("ventes"), nombre),
    disque(`CA encaissé par ${libelle}`, partsPour("ca"), euros),
  ].join("");

  brancherSurvol(cible);
}

// Carte de stat avec infobulle au survol (même gabarit que carte(), avec
// un attribut data-info en plus — carte() elle-même n'en a pas besoin
// ailleurs, donc on ne la modifie pas globalement).
const carteInfo = (libelle, chiffre, infoHtml, ecart, sousLigne, refDate) => `
  <div class="glass carte rv"${info(infoHtml)}>
    <div class="libelle">${libelle}</div>
    <div class="chiffre">${chiffre}</div>
    ${ecart ? `<div class="ecart ${ecart.classe}">${ecart.texte}</div>` : `<div class="ecart vide"></div>`}
    ${sousLigne ? `<div style="opacity:.65;font-size:.85em;margin-top:4px">${sousLigne}</div>` : `<div class="note vide"></div>`}
    ${refDate ? `<div class="ref-date">${refDate}</div>` : `<div class="ref-date vide"></div>`}
  </div>`;

// Répartition d'une carte de synthèse par la dimension active : top 6
// valeurs qui composent ce total, pour répondre à "combien de X, mais réparti
// comment ?" directement au survol — pas juste le total brut de la carte.
function trackBulleRepartition(titre, valeurs, champVal, format) {
  const libelle = TRACK_LIBELLE[TRACK_DIMENSION];
  const lignes = valeurs
    .map(([nom, v]) => [nom, v[champVal] || 0])
    .filter(([, val]) => val > 0)
    .sort((a, b) => b[1] - a[1]);

  if (!lignes.length) return `<strong>${titre}</strong><span class="bulle-pied">Rien à répartir sur cette période</span>`;

  const total = lignes.reduce((s, [, v]) => s + v, 0);
  const haut = lignes.slice(0, 6);
  const reste = lignes.length - haut.length;

  return `<strong>${titre} par ${libelle}</strong>` +
    haut.map(([nom, val]) => `<span>${nom}<b>${format(val)}</b></span>`).join("") +
    `<span class="bulle-pied">${reste > 0 ? `+ ${reste} autre${reste > 1 ? "s" : ""} · ` : ""}Total<b>${format(total)}</b></span>`;
}

// Boutons Jour/Semaine/Mois/Année pour la courbe — même mécanique que
// brancherToggleGranularite (générique sur data-granularite), gabarit à 4
// options au lieu de 2.
function toggleGranulariteCourbeHtml(actuelle, autorisees) {
  const toutes = [["jour", "Jour"], ["semaine", "Semaine"], ["mois", "Mois"], ["annee", "Année"]];
  const options = autorisees ? toutes.filter(([v]) => autorisees.includes(v)) : toutes;
  return `<div class="toggle-granularite">${options
    .map(([v, libelle]) => `<button type="button" class="${actuelle === v ? "actif" : ""}" data-granularite="${v}">${libelle}</button>`)
    .join("")}</div>`;
}

// Valeur de la métrique active pour une valeur UTM donnée, sur un seul bloc
// de la courbe (recalcule l'agrégat à partir des lignes brutes filtrées par
// nom+bloc — trackAgreger() agrège sur toute la période d'un coup, ici il
// faut un agrégat par tranche de temps).
function trackValeurBloc(nom, champ, leads, rdv, bloc) {
  const dansBloc = (l) => (l[champ] || TRACK_NON_RENSEIGNE) === nom && l.jour >= bloc.debut && l.jour <= bloc.fin;
  const lJ = leads.filter(dansBloc);
  const rJ = rdv.filter(dansBloc);

  const v = {
    leads: lJ.length,
    rdv: nbRdvClosing(rJ),
    present: somme(rJ, "present"),
    conclu: somme(rJ, "conclu"),
    ventes: somme(rJ, "vente"),
    ca: somme(rJ, "encaisse"),
    contracte: somme(rJ, "montant"),
    ...statsCycle(rJ, "cycleLead"),
  };

  return TRACK_METRIQUES[TRACK_METRIQUE].valeur(v);
}

function trackCourbe(champ, leads, rdv, valeurs) {
  const cible = document.getElementById("tracking-courbe");
  if (!cible) return;

  const def = TRACK_METRIQUES[TRACK_METRIQUE];

  // Le cycle de vente est trop clairsemé pour une courbe par canal : son evolution est dans Funnel.
  if (def.ordre === "asc") {
    cible.innerHTML = `<div class="vide">Le cycle de vente est trop clairsemé pour une courbe par canal. Son évolution se suit dans Funnel, « Évolution des KPI » (filtre canal/source possible).</div>`;
    return;
  }

  // Top 5 valeurs UTM sur la métrique active — au-delà, la courbe devient
  // illisible (même logique que le plafond à 10 des camemberts, en plus
  // strict ici car chaque valeur est une ligne entière, pas juste une part).
  const top5 = valeurs
    .map(([nom, v]) => [nom, def.valeur(v)])
    .filter(([, val]) => (def.ordre === "asc" ? val != null : val > 0))
    .sort((a, b) => (def.ordre === "asc" ? a[1] - b[1] : b[1] - a[1]))
    .slice(0, 5)
    .map(([nom]) => nom);

  if (!top5.length) {
    cible.innerHTML = `${toggleGranulariteCourbeHtml(GRANULARITE_TRACKING)}<div class="vide">Rien à tracer sur cette période.</div>`;
    brancherToggleGranularite(cible, (g) => {
      GRANULARITE_TRACKING = g;
      trackCourbe(champ, leads, rdv, valeurs);
    });
    return;
  }

  // Même couleur que les camemberts pour une même valeur UTM : ordre
  // alphabétique sur TOUTES les valeurs (pas seulement le top 5), pour que
  // l'attribution d'index dans la palette reste stable d'un graphique à
  // l'autre.
  const nomsTries = valeurs.map(([nom]) => nom).sort();
  const couleur = Object.fromEntries(nomsTries.map((n, i) => [n, PALETTE[i % PALETTE.length]]));

  const jours = [...new Set([...leads, ...rdv].map((l) => l.jour).filter(Boolean))].sort();
  const blocs = decoupagePeriodesEtendu(jours, GRANULARITE_TRACKING);

  const series = top5.map((nom) => {
    const brut = blocs.map((b) => trackValeurBloc(nom, champ, leads, rdv, b));
    return { nom, couleur: couleur[nom], points: def.ordre === "asc" ? completerPoints(brut) : brut };
  }).filter((s) => s.points !== null);

  const max = Math.max(1, ...series.flatMap((s) => s.points));

  // Marge de droite plus large que les autres : c'est là que vient s'écrire
  // le nom de fin de ligne. Marge de gauche élargie pour loger les valeurs
  // de l'axe Y (sans elles, la grille ne donne aucune échelle concrète).
  const L = 1000, H = 300, M_HAUT = 16, M_BAS = 34, M_GAUCHE = 46, M_DROITE = 108;
  const largeurUtile = L - M_GAUCHE - M_DROITE;
  const hauteurUtile = H - M_HAUT - M_BAS;
  const x = (i) => (blocs.length > 1 ? M_GAUCHE + (i * largeurUtile) / (blocs.length - 1) : M_GAUCHE + largeurUtile / 2);
  const y = (v) => M_HAUT + hauteurUtile - (v / max) * hauteurUtile;

  // Grille + échelle : sans les valeurs à gauche, une courbe ne dit rien de
  // la tendance réelle (de combien à combien ?) — chaque ligne de grille
  // porte maintenant sa valeur, formatée comme la métrique active.
  const grille = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const yy = (M_HAUT + hauteurUtile * (1 - t)).toFixed(1);
      const valeurAxe = def.format(Math.round(max * t));
      return `<line x1="${M_GAUCHE}" x2="${L - M_DROITE}" y1="${yy}" y2="${yy}" class="courbe-grille" />
        <text x="${M_GAUCHE - 10}" y="${yy}" class="courbe-axe-y" text-anchor="end" dominant-baseline="middle">${valeurAxe}</text>`;
    })
    .join("");

  // Pas tous les libellés d'axe si trop de blocs (ex: vue "Jour" sur 60 jours)
  // — un sur N pour rester lisible, toujours en gardant le premier/dernier.
  const PAS_AXE = Math.max(1, Math.ceil(blocs.length / 8));
  const axeX = blocs
    .map((b, i) => (i % PAS_AXE === 0 || i === blocs.length - 1 ? `<text x="${x(i).toFixed(1)}" y="${H - 10}" class="courbe-axe" text-anchor="middle">${libellePeriodeEtendu(b, GRANULARITE_TRACKING)}</text>` : ""))
    .join("");

  // Courbe lissée par interpolation monotone (Hermite cubique, méthode
  // Fritsch-Carlson) plutôt que Catmull-Rom : Catmull-Rom dépasse les valeurs
  // réelles entre deux points (il "fait des collines" même entre deux zéros
  // dès qu'un pic est à proximité), ce qui rendait le graphique trompeur et
  // illisible sur des séries à beaucoup de zéros. La version monotone ne
  // dépasse jamais le min/max des deux points qu'elle relie.
  const cheminLisse = (pts) => {
    const n = pts.length;
    if (n < 2) return "";
    if (n === 2) return `M${pts[0][0]},${pts[0][1]} L${pts[1][0]},${pts[1][1]}`;

    const dx = [];
    const d = []; // pente de chaque segment
    for (let i = 0; i < n - 1; i++) {
      dx.push(pts[i + 1][0] - pts[i][0]);
      d.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
    }

    const m = [d[0]];
    for (let i = 1; i < n - 1; i++) m.push((d[i - 1] + d[i]) / 2);
    m.push(d[n - 2]);

    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = 0;
        m[i + 1] = 0;
        continue;
      }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      if (a < 0) m[i] = 0;
      if (b < 0) m[i + 1] = 0;
      const s2 = a * a + b * b;
      if (s2 > 9) {
        const tau = 3 / Math.sqrt(s2);
        m[i] = tau * a * d[i];
        m[i + 1] = tau * b * d[i];
      }
    }

    let chemin = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
      const c1x = (pts[i][0] + dx[i] / 3).toFixed(1);
      const c1y = (pts[i][1] + (m[i] * dx[i]) / 3).toFixed(1);
      const c2x = (pts[i + 1][0] - dx[i] / 3).toFixed(1);
      const c2y = (pts[i + 1][1] - (m[i + 1] * dx[i]) / 3).toFixed(1);
      chemin += ` C${c1x},${c1y} ${c2x},${c2y} ${pts[i + 1][0]},${pts[i + 1][1]}`;
    }
    return chemin;
  };

  // ID de dégradé unique par série (couleur -> transparent), pour remplir
  // l'aire sous chaque courbe et donner tout de suite une masse visuelle à la
  // tendance, pas juste un trait fin perdu dans la carte.
  const pointsParSerie = series.map((s) => s.points.map((v, i) => [Number(x(i).toFixed(1)), Number(y(v).toFixed(1))]));
  const tracesParSerie = pointsParSerie.map(cheminLisse);

  const degrades = series
    .map(
      (s, i) => `<linearGradient id="courbe-degrade-${i}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${s.couleur}" stop-opacity="0.32" />
        <stop offset="100%" stop-color="${s.couleur}" stop-opacity="0" />
      </linearGradient>`
    )
    .join("");

  const baseY = (M_HAUT + hauteurUtile).toFixed(1);
  const aires = series
    .map((s, i) => {
      const pts = pointsParSerie[i];
      const aireD = `${tracesParSerie[i]} L${pts[pts.length - 1][0]},${baseY} L${pts[0][0]},${baseY} Z`;
      return `<path d="${aireD}" fill="url(#courbe-degrade-${i})" class="courbe-aire"></path>`;
    })
    .join("");

  const lignesSvg = series
    .map((s, i) => `<path d="${tracesParSerie[i]}" fill="none" stroke="${s.couleur}" stroke-width="2.75" class="courbe-ligne" />`)
    .join("");

  // Libellés de fin de ligne : juste le nom (la valeur exacte vient du
  // curseur au survol, voir plus bas) — avec un écart minimal entre eux pour
  // ne pas se chevaucher quand plusieurs courbes finissent proches. Les noms
  // UTM réels peuvent être très longs (campagnes Meta, IDs bruts) : tronqués
  // ici pour tenir dans la marge de droite, le nom complet reste visible dans
  // la légende au-dessus du graphique et dans l'infobulle au survol.
  const MAX_CAR_LABEL = 20;
  const tronqueLabel = (texte) => (texte.length > MAX_CAR_LABEL ? `${texte.slice(0, MAX_CAR_LABEL - 1)}…` : texte);
  const MIN_ECART_LABEL = 15;
  const labelsFin = series
    .map((s, i) => ({ s, yBrut: y(s.points[s.points.length - 1]) }))
    .sort((a, b) => a.yBrut - b.yBrut)
    .reduce((acc, cur, i) => {
      const yPlace = i === 0 ? cur.yBrut : Math.max(cur.yBrut, acc[i - 1].yPlace + MIN_ECART_LABEL);
      acc.push({ ...cur, yPlace });
      return acc;
    }, [])
    .map(({ s, yPlace }) => `<text x="${(x(blocs.length - 1) + 10).toFixed(1)}" y="${yPlace.toFixed(1)}" class="courbe-label" fill="${s.couleur}" dominant-baseline="middle"><title>${s.nom}</title>${tronqueLabel(s.nom)}</text>`)
    .join("");

  // Curseur de survol synchronisé : une ligne verticale + un point par série
  // à l'index survolé, une seule bulle qui regroupe toutes les valeurs de ce
  // jour-là — bien plus lisible que deviner quelle courbe on frôle au pixel
  // près. Les éléments existent dès le rendu (opacity 0), le JS ci-dessous
  // se contente de les repositionner/afficher au survol.
  const pointsCurseur = series
    .map((s, i) => `<circle class="courbe-curseur-point" data-i="${i}" r="4.5" fill="${s.couleur}" cx="${x(0)}" cy="${y(s.points[0])}" opacity="0"></circle>`)
    .join("");

  const legende = `<div class="legende-graph">${series.map((s) => `<span><i style="background:${s.couleur}"></i>${s.nom}</span>`).join("")}</div>`;

  cible.innerHTML = `
    ${toggleGranulariteCourbeHtml(GRANULARITE_TRACKING)}
    ${legende}
    <svg class="courbe-svg" viewBox="0 0 ${L} ${H}">
      <defs>${degrades}</defs>
      ${grille}
      ${aires}
      ${lignesSvg}
      <line class="courbe-curseur-ligne" x1="${x(0)}" x2="${x(0)}" y1="${M_HAUT}" y2="${M_HAUT + hauteurUtile}" opacity="0"></line>
      ${pointsCurseur}
      <rect class="courbe-survol" x="${M_GAUCHE}" y="${M_HAUT}" width="${largeurUtile}" height="${hauteurUtile}" fill="transparent"></rect>
      ${axeX}
      ${labelsFin}
    </svg>`;

  brancherToggleGranularite(cible, (g) => {
    GRANULARITE_TRACKING = g;
    trackCourbe(champ, leads, rdv, valeurs);
  });

  // Survol synchronisé : on retrouve l'index de bloc le plus proche du
  // curseur, on déplace la ligne verticale + les points dessus, et on affiche
  // une bulle unique (réutilise le composant infobulle partagé) avec toutes
  // les valeurs de ce jour-là, triées de la plus grande à la plus petite.
  const svg = cible.querySelector(".courbe-svg");
  const zoneSurvol = cible.querySelector(".courbe-survol");
  const ligneCurseur = cible.querySelector(".courbe-curseur-ligne");
  const pointsCurseurEls = [...cible.querySelectorAll(".courbe-curseur-point")];

  if (!INFOBULLE) {
    INFOBULLE = document.createElement("div");
    INFOBULLE.className = "infobulle";
    document.body.appendChild(INFOBULLE);
  }

  const placerBulle = (evt) => {
    const marge = 16;
    const r = INFOBULLE.getBoundingClientRect();
    let gauche = evt.clientX + marge;
    let haut = evt.clientY - r.height - marge;
    if (gauche + r.width > window.innerWidth - 8) gauche = evt.clientX - r.width - marge;
    if (haut < 8) haut = evt.clientY + marge;
    INFOBULLE.style.left = gauche + "px";
    INFOBULLE.style.top = haut + "px";
  };

  const survol = (evt) => {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const loc = pt.matrixTransform(svg.getScreenCTM().inverse());
    const ratio = blocs.length > 1 ? (loc.x - M_GAUCHE) / largeurUtile : 0;
    const index = Math.min(blocs.length - 1, Math.max(0, Math.round(ratio * (blocs.length - 1))));

    const xi = x(index).toFixed(1);
    ligneCurseur.setAttribute("x1", xi);
    ligneCurseur.setAttribute("x2", xi);
    ligneCurseur.setAttribute("opacity", "1");

    const lignesBulle = series
      .map((s, i) => ({ s, v: s.points[index] }))
      .sort((a, b) => b.v - a.v)
      .map(({ s, v }) => `<span><i style="background:${s.couleur}"></i>${s.nom}<b>${def.format(v)}</b></span>`)
      .join("");

    series.forEach((s, i) => {
      pointsCurseurEls[i].setAttribute("cx", xi);
      pointsCurseurEls[i].setAttribute("cy", y(s.points[index]).toFixed(1));
      pointsCurseurEls[i].setAttribute("opacity", "1");
    });

    INFOBULLE.innerHTML = `<strong>${libellePeriodeEtendu(blocs[index], GRANULARITE_TRACKING)}</strong>${lignesBulle}`;
    INFOBULLE.classList.add("on");
    placerBulle(evt);
  };

  const quitter = () => {
    ligneCurseur.setAttribute("opacity", "0");
    pointsCurseurEls.forEach((p) => p.setAttribute("opacity", "0"));
    INFOBULLE.classList.remove("on");
  };

  zoneSurvol.addEventListener("mousemove", survol);
  zoneSurvol.addEventListener("mouseleave", quitter);
}

function vueTracking() {
  const cible = document.getElementById("vue-leads"); // le classement de provenance vit dans la page Leads
  if (!cible) return;

  // La page Leads compte toujours Closing + Rattrapage, quel que soit le réglage des autres pages et quel que soit
  // l'appelant (rendre, toggles, rang) : on force le mode ici, puis on le restaure pour le reste du dashboard.
  if (ACQ_MODE !== "tous") {
    const modePrec = ACQ_MODE;
    ACQ_MODE = "tous";
    appliquerDonneesTrack();
    try {
      vueTracking();
    } finally {
      ACQ_MODE = modePrec;
      appliquerDonneesTrack();
    }
    return;
  }

  brancherSalesRangToggle("tracking-rang", () => TRACK_RANG, (v) => (TRACK_RANG = v), vueTracking);

  const champ = TRACK_CHAMP[TRACK_DIMENSION];
  const { leads, rdv } = trackLignesFiltrees();
  const parValeur = trackAgreger(champ, leads, rdv);
  const valeurs = Object.entries(parValeur);

  const totalCa = somme(rdv, "encaisse");
  const totalContracte = somme(rdv, "montant");
  const totalPresent = somme(rdv, "present");
  const totalConclus = somme(rdv, "conclu");
  const totalVentes = somme(rdv, "vente");
  const totalSignatures = rdv.filter((r) => r.venteSeule && r.signature).length;

  // Comparaison à la période précédente, même principe que les autres onglets.
  const precedentes = trackLignesPrecedentes();
  const ecartLeads = precedentes ? ecartDe(leads.length, precedentes.leads.length, "leads") : null;
  const ecartRdv = precedentes ? ecartDe(nbRdvClosing(rdv), nbRdvClosing(precedentes.rdv), "rendezVous") : null;
  const ecartConclus = precedentes ? ecartDe(totalConclus, somme(precedentes.rdv, "conclu"), "rendezVousConclus") : null;
  const ecartPresent = precedentes ? ecartDe(totalPresent, somme(precedentes.rdv, "present"), "honores") : null;
  const ecartVentes = precedentes ? ecartDe(totalVentes, somme(precedentes.rdv, "vente"), "ventes") : null;
  const ecartCa = precedentes ? ecartDe(totalCa, somme(precedentes.rdv, "encaisse"), "contracte") : null;

  const cartesCible = document.getElementById("tracking-cartes");
  // Bandeau de contexte (les totaux et taux de reference sont sur la page Funnel) ; libelles alignes sur le Funnel.
  if (cartesCible) cartesCible.innerHTML = [
    carteInfo("Leads", nombre(leads.length), trackBulleRepartition("Leads", valeurs, "leads", nombre), ecartLeads, null, REF.lead),
    carteInfo("Rendez-vous pris", nombre(nbRdvClosing(rdv)), trackBulleRepartition("Rendez-vous pris", valeurs, "rdv", nombre), ecartRdv, null, REF.prise),
    carteInfo("RDV conclus", nombre(totalConclus), trackBulleRepartition("RDV conclus", valeurs, "conclu", nombre), ecartConclus, null, REF.prise),
    carteInfo("Rendez-vous honorés", nombre(totalPresent), trackBulleRepartition("Rendez-vous honorés", valeurs, "present", nombre), ecartPresent, null, REF.prise),
    carteInfo("Ventes", nombre(totalVentes), trackBulleRepartition("Ventes", valeurs, "ventes", nombre), ecartVentes, sousChiffre("Signatures", nombre(totalSignatures)), REF.signature),
    carteInfo("CA encaissé", euros(totalCa), trackBulleRepartition("CA encaissé", valeurs, "ca", euros), ecartCa, sousChiffre("Contracté", euros(totalContracte)), REF.signature),
  ].join("");
  if (cartesCible) brancherInfobulles(cartesCible);

  // Calls relancés : par une campagne post (champ « Relancé par ») ou par un setter (contact suivi par un setter).
  // Même périmètre que les cartes du dessus (période, filtres, rang), source d'origine inchangée.
  const zoneRelance = document.getElementById("tracking-relance");
  if (zoneRelance) {
    // Suit le même toggle que le classement (TRACK_METRIQUE) : même métrique, même part du total.
    const defRel = TRACK_METRIQUES[TRACK_METRIQUE];
    const LIBELLE_REL = { leads: "Leads", booke: "Call booké", present: "Call honoré", ventes: "Ventes", ca: "CA encaissé", cycle: "Cycle de vente", score: "Score moyen", ab: "Part A + B" };
    const LIBELLE_PART_REL = { leads: "des leads", ca: "du CA", present: "des présents", booke: "des calls bookés", ventes: "des ventes" };
    const aggRel = (lignesRdv, lignesLeads) => ({
      ...statsCycle(lignesRdv, "cycleLead"),
      leads: lignesLeads.length,
      rdv: nbRdvClosing(lignesRdv),
      present: somme(lignesRdv, "present"),
      conclu: somme(lignesRdv, "conclu"),
      ventes: somme(lignesRdv, "vente"),
      ca: somme(lignesRdv, "encaisse"),
    });
    const totalRel = defRel.valeur(aggRel(rdv, leads)) || 0;
    // Détail par campagne / par setter, sur la même métrique (valeurs triées décroissant).
    const detailRel = (lignesRdv, lignesLeads, cle) => {
      const noms = new Set([...lignesRdv, ...lignesLeads].map((x) => x[cle] || "Non renseigné"));
      return [...noms]
        .map((nom) => {
          const a = aggRel(lignesRdv.filter((x) => (x[cle] || "Non renseigné") === nom), lignesLeads.filter((x) => (x[cle] || "Non renseigné") === nom));
          return { nom, val: defRel.valeur(a), txt: defRel.format(defRel.valeur(a)) };
        })
        .filter((d) => (defRel.ordre === "asc" ? d.val != null : d.val > 0))
        .sort((x, y) => (defRel.ordre === "asc" ? x.val - y.val : y.val - x.val))
        .map((d) => `${String(d.nom).replace(/[<>&]/g, "")} : ${d.txt}`)
        .join("<br>");
    };
    const carteRelance = (titre, v, applicable, detail) => {
      const val = defRel.valeur(v);
      if (!applicable) return carte(`${titre} · ${LIBELLE_REL[TRACK_METRIQUE]}`, "—", "non applicable : une relance concerne un call, pas un lead", null);
      const estCycle = defRel.ordre === "asc";
      const part = estCycle ? "" : totalRel > 0 ? `${pourcent(val / totalRel)} ${LIBELLE_PART_REL[TRACK_METRIQUE]}` : "—";
      const sec = defRel.secondaire(v);
      const note = [[part, sec].filter(Boolean).join(" · "), detail].filter(Boolean).join("<br>");
      return carte(`${titre} · ${LIBELLE_REL[TRACK_METRIQUE]}`, val == null ? "—" : defRel.format(val), note, null);
    };
    const rdvPost = rdv.filter((r) => r.relance);
    const rdvSetter = rdv.filter((r) => r.viaSetter === true);
    const leadsSetter = leads.filter((l) => l.viaSetter === true);
    zoneRelance.innerHTML = [
      carteRelance("Relancés par une campagne post (acquisition)", aggRel(rdvPost, []), TRACK_METRIQUE !== "leads" && !defRel.ratio, detailRel(rdvPost, [], "relance")),
      carteRelance("Relancés par le setter (acquisition)", aggRel(rdvSetter, leadsSetter), !defRel.ratio,detailRel(rdvSetter, TRACK_METRIQUE === "leads" ? leadsSetter : [], "setterNom")),
    ].join("");
  }

  // Même agrégation que parValeur, mais sur la période précédente, pour
  // comparer chaque valeur UTM à elle-même d'une période à l'autre dans le
  // classement et les camemberts (pas juste un total global comme sur les
  // cartes ci-dessus).
  const parValeurPrec = precedentes ? trackAgreger(champ, precedentes.leads, precedentes.rdv, true) : null;

  trackClassement(valeurs, parValeurPrec);
  trackCourbe(champ, leads, rdv, valeurs);
  trackCamemberts(valeurs, parValeurPrec);

  // Les cartes/classement/courbe/camemberts ci-dessus viennent d'être reconstruits
  // (innerHTML) : ce sont de nouveaux éléments ".rv", jamais observés par
  // l'IntersectionObserver d'apparitions() (qui n'observe qu'une fois, au
  // premier rendu de la vue). Sans ce ré-armement, ils resteraient invisibles
  // pour toujours après un clic sur un toggle Source/Canal/.../métrique.
  requestAnimationFrame(() => apparitions(cible));
}

function brancherTracking() {
  const brancherToggle = (id, attribut, onChoix) => {
    const zone = document.getElementById(id);
    if (!zone) return;
    zone.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.classList.contains("actif")) return;
        zone.querySelectorAll("button").forEach((b) => b.classList.remove("actif"));
        btn.classList.add("actif");
        onChoix(btn.dataset[attribut]);
        vueTracking();
      });
    });
  };

  brancherToggle("tracking-dimension", "dimension", (v) => (TRACK_DIMENSION = v));
  brancherToggle("tracking-metrique", "metrique", (v) => (TRACK_METRIQUE = v));
}

/* ------------------------------------------------------------------ */
/*  Sales Team — Closing & Setting                                     */
/* ------------------------------------------------------------------ */

let SALES_LEADS = [];
let SALES_FOLLOWUPS = []; // leads au stage Follow-Up Scheduled (stock courant, setter ou non)
let CLIENTS_DETAIL = [];
let SALES_CALLS = [];
// Lignes de la vue Closing : les calls (RDV, presence, annulations) SANS leurs ventes, plus des lignes « venteSeule »
// datees a la signature du contrat (decision 2026-11-24). Ventes, CA contracte et CA encaisse suivent la signature ;
// les RDV restent au jour du call. Les autres vues (Setting...) continuent de lire SALES_CALLS.
let SALES_CLOSING_ROWS = [];
// Traitement du setter : opt-ins et no-shows/annulés à traiter (API sales-team), avec leur état « traité ».
let SALES_OPTINS = [];
let SALES_NOSHOWS = [];
const nbRdvClosing = (l) => l.filter((c) => !c.venteSeule).length;
function construireLignesClosing(calls, ventes) {
  const activite = calls.map((c) => ({ ...c, venteCall: c.vente, vente: 0, montant: 0, encaisse: 0, cycleRdv: null, cycleLead: null }));
  return activite.concat(ventes);
}
let SALES_SOLDES_DETAIL = []; // un contrat par ligne : qui doit encaisser combien (liste nominative)
let SALES_SOLDES = {}; // reste à encaisser par closer (stock, indépendant de la période)
let SALES_CLOSER = "tout";
// Périmètre de rang R pour les métriques de PERFORMANCE de Closing (taux,
// classement, courbe) — "r1" (par défaut) isole le 1er call sur chaque lead,
// comme Tracking le fait déjà pour ses KPI d'acquisition (rangR === 1) ; un
// lead relancé plusieurs fois ne doit pas gonfler le volume de performance.
// Les cartes de volume (RDV/ventes/CA) et les camemberts restent sur TOUS
// les rangs quel que soit ce réglage : c'est le business réel, relances
// comprises — décision du 2026-10-04 (demande utilisateur).
let SALES_CLOSING_RANG = "r1";

// Filtres Canal / Produit / Source de la barre commune : ils doivent s'appliquer
// à TOUTES les vues Sales Team (calls et leads portent ces champs).
const parFiltresBarre = (c) =>
  (CANAL === "tout" || c.canal === CANAL) &&
  (PRODUIT === "tout" || c.produit === PRODUIT) &&
  (SOURCE === "tout" || c.source === SOURCE);

// Page Closing : le toggle Closing / Rattrapage choisit le type de call. Le Rattrapage est un
// call de vente avec des rangs, traite exactement comme un Closing (memes vues).
// "tous" = Closing + Rattrapage + calls via setter (le total de calls passes devant les closers).
// ORIGINE d'un call de vente, UNE SEULE definition pour les pages Closing et Setting (les trois parts font 100 %) :
//  - "setter"     : call (Closing, Rattrapage ou Setting) d'un contact dont le Setter Owner iClosed est un setter
//                   (= lead de SALES_LEADS avec setter), quel que soit le statut du call, annules inclus ;
//  - "closing"    : call Closing d'un contact sans setter ;
//  - "rattrapage" : call Rattrapage d'un contact sans setter (les lignes « Diagnostic » = issues du setter, jamais comptees).
let _contactsSetterSrc = null;
let _contactsSetter = new Set();
const contactsDuSetter = () => {
  if (_contactsSetterSrc !== SALES_LEADS) {
    _contactsSetterSrc = SALES_LEADS;
    _contactsSetter = new Set(SALES_LEADS.filter((l) => l.contactId != null && l.setter).map((l) => l.contactId));
  }
  return _contactsSetter;
};
const origineCall = (c) => {
  if (c.typeAppel === "Diagnostic") return null;
  if (c.contactId != null && contactsDuSetter().has(c.contactId)) return "setter";
  if (c.typeAppel === "Closing") return "closing";
  if (c.rattrapage === true || c.viaSetting === true) return "rattrapage";
  return null;
};
// NATURE d'un call de vente (pour la page Closing) : independante de l'origine. Un call d'un lead du setter reste
// un Closing ou un Rattrapage, de sorte que les taux de la page Closing portent sur TOUS les calls ; la part « via setter »
// n'est qu'une information supplementaire (voir origineCall).
const natureCall = (c) => {
  if (c.typeAppel === "Diagnostic") return null;
  if (c.typeAppel === "Closing") return "closing";
  if (c.rattrapage === true || c.viaSetting === true) return "rattrapage";
  return null;
};
const callDuMode = (c) => {
  const n = natureCall(c);
  return SALES_MODE === "rattrapage" ? n === "rattrapage" : SALES_MODE === "tous" ? n !== null : n === "closing";
};
// Closing : calls du mode choisi de CALL BOOKED, filtrés période + closer actif + barre.
// Closers actifs : seuls eux ont un bouton dans le toggle. Les anciens closers restent dans TOUS les chiffres
// (KPI, camemberts, tableaux, "Tous"), ils n'ont simplement plus de bouton.
const CLOSERS_ACTIFS = ["peline yilmaz", "fabrice wamba", "hugo jaillard", "hugo roussel"];
const closerActif = (c) => !c.closer || CLOSERS_ACTIFS.includes(String(c.closer).trim().toLowerCase());
const salesCallsClosing = () =>
  SALES_CLOSING_ROWS.filter(
    (c) => callDuMode(c) && dansPeriode(c) && parFiltresBarre(c) && (SALES_CLOSER === "tout" || c.closer === SALES_CLOSER)
  );

function salesToggleHtml(noms, actif, attribut) {
  return (
    `<button type="button" class="${actif === "tout" ? "actif" : ""}" data-${attribut}="tout">Tous</button>` +
    noms.map((n) => `<button type="button" class="${actif === n ? "actif" : ""}" data-${attribut}="${n}">${n}</button>`).join("")
  );
}

// Personnes actives affichees dans les toggles (prenoms) : les anciens closers/setters restent dans les chiffres
// ("Tous") mais n'ont plus de bouton. Ajouter un prenom ici pour afficher un nouvel arrivant (ex. "simon" pour le setter prequalif).
const TOGGLES_ACTIFS = {
  "sales-closing-filtre": ["peline", "fabrice", "hugo"],
  "outbound-filtre": ["yacine", "simon"],
};
function brancherSalesToggle(id, noms, getActif, onChoix, rerender) {
  const zone = document.getElementById(id);
  if (!zone) return;
  const actifs = TOGGLES_ACTIFS[id];
  if (actifs) {
    const premier = (n) => String(n).normalize("NFD").replace(/[̀-ͯ]/g, "").trim().split(/\s+/)[0].toLowerCase();
    noms = noms.filter((n) => actifs.includes(premier(n)));
    // Un filtre resté sur une personne devenue inactive retombe sur « Tous ».
    if (getActif() !== "tout" && !noms.includes(getActif())) onChoix("tout");
  }
  zone.innerHTML = salesToggleHtml(noms, getActif(), id);
  // `id` contient des tirets (ex: "sales-closing-filtre") : btn.dataset[id] ne
  // marche pas (dataset expose la version camelCase, pas la clé kebab-case
  // brute) et renvoyait toujours undefined — c'était le même bug qu'au
  // premier jet du toggle Tracking. On relit l'attribut directement.
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      onChoix(btn.getAttribute("data-" + id));
      rerender();
    });
  });
}

// Toggle R1 uniquement / Tous les rangs — restreint les métriques de
// PERFORMANCE de Closing (taux, classement, courbe) au 1er call sur chaque
// lead par défaut. Même correctif d'attribut brut que brancherSalesToggle.
// Périmètre de rang partagé (Closing, Rattrapage, Funnel, Tracking) :
// "r1" = 1er call de chaque lead, "r2" = relances (R2, R3...), "tous" = tout.
const rangAccepte = (rang, c) => rang === "tous" || (rang === "r1" ? c.rangR === 1 : c.rangR > 1);
const suffixeDeRang = (rang) => (rang === "r1" ? " · R1 uniquement" : rang === "r2" ? " · R2+ uniquement" : " · tous rangs");

function salesRangToggleHtml(id, actif, sansR2) {
  return (
    `<button type="button" class="${actif === "r1" ? "actif" : ""}" data-${id}="r1">R1 uniquement</button>` +
    (sansR2 ? "" : `<button type="button" class="${actif === "r2" ? "actif" : ""}" data-${id}="r2">R2+ uniquement</button>`) +
    `<button type="button" class="${actif === "tous" ? "actif" : ""}" data-${id}="tous">Tous les rangs</button>`
  );
}

function brancherSalesRangToggle(id, getActif, onChoix, rerender, sansR2) {
  const zone = document.getElementById(id);
  if (!zone) return;
  zone.innerHTML = salesRangToggleHtml(id, getActif(), sansR2);
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      onChoix(btn.getAttribute("data-" + id));
      rerender();
    });
  });
}

// Courbe multi-séries générique (aires dégradées + curseur interactif),
// adaptée de trackCourbe() pour être réutilisable hors Tracking UTM : même
// rendu visuel, mais cibleId/blocs/series/format/granularité passés en
// paramètres au lieu de dépendre des globales TRACK_*.
// options.points : graphique "a points" (un point par periode, trait fin, sans
// aire). options.granularites : liste restreinte de boutons (ex jour/semaine/mois).
function courbeMultiSeries(cibleId, blocs, series, format, granulariteActuelle, onGranularite, options = {}) {
  const cible = document.getElementById(cibleId);
  if (!cible) return;
  const modePoints = !!options.points;

  if (!series.length || !blocs.length || series.every((x) => !x.points.length)) {
    cible.innerHTML = `${toggleGranulariteCourbeHtml(granulariteActuelle, options.granularites)}<div class="vide">Rien à tracer sur cette période.</div>`;
    brancherToggleGranularite(cible, onGranularite);
    return;
  }

  let max = Math.max(options.plancherMax ?? 1, ...series.flatMap((s) => s.points));
  // Petites valeurs entieres : l'axe arrondi donnait "1 1 1 0 0". On remonte
  // l'echelle a 4 pour avoir des graduations distinctes (0 1 2 3 4).
  if (!options.axeExact && new Set([0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(max * t))).size < 5 && max < 4) max = 4;

  const L = 1000, H = 300, M_HAUT = 16, M_BAS = 34, M_GAUCHE = 46, M_DROITE = 108;
  const largeurUtile = L - M_GAUCHE - M_DROITE;
  const hauteurUtile = H - M_HAUT - M_BAS;
  const x = (i) => (blocs.length > 1 ? M_GAUCHE + (i * largeurUtile) / (blocs.length - 1) : M_GAUCHE + largeurUtile / 2);
  const y = (v) => M_HAUT + hauteurUtile - (v / max) * hauteurUtile;

  const grille = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const yy = (M_HAUT + hauteurUtile * (1 - t)).toFixed(1);
      const valeurAxe = format(options.axeExact ? max * t : Math.round(max * t));
      return `<line x1="${M_GAUCHE}" x2="${L - M_DROITE}" y1="${yy}" y2="${yy}" class="courbe-grille" />
        <text x="${M_GAUCHE - 10}" y="${yy}" class="courbe-axe-y" text-anchor="end" dominant-baseline="middle">${valeurAxe}</text>`;
    })
    .join("");

  const PAS_AXE = Math.max(1, Math.ceil(blocs.length / 8));
  const axeX = blocs
    .map((b, i) => (i % PAS_AXE === 0 || i === blocs.length - 1 ? `<text x="${x(i).toFixed(1)}" y="${H - 10}" class="courbe-axe" text-anchor="middle">${libellePeriodeEtendu(b, granulariteActuelle)}</text>` : ""))
    .join("");

  const cheminLisse = (pts) => {
    const n = pts.length;
    if (n < 2) return "";
    if (n === 2) return `M${pts[0][0]},${pts[0][1]} L${pts[1][0]},${pts[1][1]}`;

    const dx = [];
    const d = [];
    for (let i = 0; i < n - 1; i++) {
      dx.push(pts[i + 1][0] - pts[i][0]);
      d.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
    }

    const m = [d[0]];
    for (let i = 1; i < n - 1; i++) m.push((d[i - 1] + d[i]) / 2);
    m.push(d[n - 2]);

    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = 0;
        m[i + 1] = 0;
        continue;
      }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      if (a < 0) m[i] = 0;
      if (b < 0) m[i + 1] = 0;
      const s2 = a * a + b * b;
      if (s2 > 9) {
        const tau = 3 / Math.sqrt(s2);
        m[i] = tau * a * d[i];
        m[i + 1] = tau * b * d[i];
      }
    }

    let chemin = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
      const c1x = (pts[i][0] + dx[i] / 3).toFixed(1);
      const c1y = (pts[i][1] + (m[i] * dx[i]) / 3).toFixed(1);
      const c2x = (pts[i + 1][0] - dx[i] / 3).toFixed(1);
      const c2y = (pts[i + 1][1] - (m[i + 1] * dx[i]) / 3).toFixed(1);
      chemin += ` C${c1x},${c1y} ${c2x},${c2y} ${pts[i + 1][0]},${pts[i + 1][1]}`;
    }
    return chemin;
  };

  const pointsParSerie = series.map((s) => s.points.map((v, i) => [Number(x(i).toFixed(1)), Number(y(v).toFixed(1))]));
  const tracesParSerie = pointsParSerie.map(cheminLisse);

  const degrades = series
    .map(
      (s, i) => `<linearGradient id="courbe-degrade-${cibleId}-${i}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${s.couleur}" stop-opacity="0.32" />
        <stop offset="100%" stop-color="${s.couleur}" stop-opacity="0" />
      </linearGradient>`
    )
    .join("");

  const baseY = (M_HAUT + hauteurUtile).toFixed(1);
  const aires = modePoints
    ? ""
    : series
        .map((s, i) => {
          const pts = pointsParSerie[i];
          const aireD = `${tracesParSerie[i]} L${pts[pts.length - 1][0]},${baseY} L${pts[0][0]},${baseY} Z`;
          return `<path d="${aireD}" fill="url(#courbe-degrade-${cibleId}-${i})" class="courbe-aire"></path>`;
        })
        .join("");

  const lignesSvg =
    series
      .map((s, i) => `<path d="${tracesParSerie[i]}" fill="none" stroke="${s.couleur}" stroke-width="${modePoints ? 1.5 : 2.75}" stroke-opacity="${modePoints ? 0.4 : 1}" class="courbe-ligne" />`)
      .join("") +
    (modePoints
      ? series.map((s, i) => pointsParSerie[i].map(([px, py]) => `<circle cx="${px}" cy="${py}" r="4" fill="${s.couleur}" stroke="#fff" stroke-width="1.5" class="courbe-point"></circle>`).join("")).join("")
      : "");

  // `secondaires` (optionnel, par série) : un taux complémentaire déjà
  // formaté en texte (ex: "62 % présence") pour chaque point — affiché à
  // côté du nom en fin de ligne (dernier point), et pour le point survolé
  // dans la bulle (voir plus bas).
  const MAX_CAR_LABEL = 20;
  const tronqueLabel = (texte) => (texte.length > MAX_CAR_LABEL ? `${texte.slice(0, MAX_CAR_LABEL - 1)}…` : texte);
  const MIN_ECART_LABEL = 15;
  const labelsFin = series
    .map((s, i) => ({ s, yBrut: y(s.points[s.points.length - 1]) }))
    .sort((a, b) => a.yBrut - b.yBrut)
    .reduce((acc, cur, i) => {
      const yPlace = i === 0 ? cur.yBrut : Math.max(cur.yBrut, acc[i - 1].yPlace + MIN_ECART_LABEL);
      acc.push({ ...cur, yPlace });
      return acc;
    }, [])
    // Les libelles empiles ne doivent jamais deborder sous le graphique :
    // on les remonte depuis le bas si la pile depasse la zone utile.
    .reduceRight((acc, cur, i, tout) => {
      const limite = i === tout.length - 1 ? M_HAUT + hauteurUtile : acc[0].yPlace - MIN_ECART_LABEL;
      acc.unshift({ ...cur, yPlace: Math.min(cur.yPlace, limite) });
      return acc;
    }, [])
    .map(({ s, yPlace }) => {
      const dernierSecondaire = s.secondaires && !options.bulleSecondaire ? s.secondaires[s.secondaires.length - 1] : null;
      return `<text x="${(x(blocs.length - 1) + 10).toFixed(1)}" y="${yPlace.toFixed(1)}" class="courbe-label" fill="${s.couleur}" dominant-baseline="middle"><title>${s.nom}</title>${tronqueLabel(s.nom)}${dernierSecondaire ? ` (${dernierSecondaire})` : ""}</text>`;
    })
    .join("");

  const pointsCurseur = series
    .map((s, i) => `<circle class="courbe-curseur-point" data-i="${i}" r="4.5" fill="${s.couleur}" cx="${x(0)}" cy="${y(s.points[0])}" opacity="0"></circle>`)
    .join("");

  // Moyenne de la periode affichee : ligne verte en pointille sur toutes les
  // courbes KPI (moyenne de tous les points de toutes les series).
  const COULEUR_MOYENNE = "#16a34a";
  const tousPoints = series.flatMap((s) => s.points).filter((v) => Number.isFinite(v));
  const moyenne = tousPoints.length ? tousPoints.reduce((a, b) => a + b, 0) / tousPoints.length : 0;
  const yMoy = y(moyenne);
  const ligneMoyenne = `<line x1="${M_GAUCHE}" x2="${L - M_DROITE}" y1="${yMoy.toFixed(1)}" y2="${yMoy.toFixed(1)}" stroke="${COULEUR_MOYENNE}" stroke-width="1.75" stroke-dasharray="6 5" class="courbe-moyenne" />
      <text x="${M_GAUCHE + 6}" y="${(yMoy - 6).toFixed(1)}" class="courbe-label" fill="${COULEUR_MOYENNE}">Moy. ${format(moyenne)}</text>`;

  const legende = `<div class="legende-graph">${series.map((s) => `<span><i style="background:${s.couleur}"></i>${s.nom}</span>`).join("")}${options.sansMoyenne ? "" : '<span><i class="legende-moyenne"></i>Moyenne</span>'}</div>`;

  cible.innerHTML = `
    ${toggleGranulariteCourbeHtml(granulariteActuelle, options.granularites)}
    ${legende}
    <svg class="courbe-svg" viewBox="0 0 ${L} ${H}">
      <defs>${degrades}</defs>
      ${grille}
      ${aires}
      ${lignesSvg}
      ${options.sansMoyenne ? "" : ligneMoyenne}
      <line class="courbe-curseur-ligne" x1="${x(0)}" x2="${x(0)}" y1="${M_HAUT}" y2="${M_HAUT + hauteurUtile}" opacity="0"></line>
      ${pointsCurseur}
      <rect class="courbe-survol" x="${M_GAUCHE}" y="${M_HAUT}" width="${largeurUtile}" height="${hauteurUtile}" fill="transparent"></rect>
      ${axeX}
      ${labelsFin}
    </svg>`;

  brancherToggleGranularite(cible, onGranularite);

  const svg = cible.querySelector(".courbe-svg");
  const zoneSurvol = cible.querySelector(".courbe-survol");
  const ligneCurseur = cible.querySelector(".courbe-curseur-ligne");
  const pointsCurseurEls = [...cible.querySelectorAll(".courbe-curseur-point")];

  if (!INFOBULLE) {
    INFOBULLE = document.createElement("div");
    INFOBULLE.className = "infobulle";
    document.body.appendChild(INFOBULLE);
  }

  const placerBulle = (evt) => {
    const marge = 16;
    const r = INFOBULLE.getBoundingClientRect();
    let gauche = evt.clientX + marge;
    let haut = evt.clientY - r.height - marge;
    if (gauche + r.width > window.innerWidth - 8) gauche = evt.clientX - r.width - marge;
    if (haut < 8) haut = evt.clientY + marge;
    INFOBULLE.style.left = gauche + "px";
    INFOBULLE.style.top = haut + "px";
  };

  const survol = (evt) => {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const loc = pt.matrixTransform(svg.getScreenCTM().inverse());
    const ratioX = blocs.length > 1 ? (loc.x - M_GAUCHE) / largeurUtile : 0;
    const index = Math.min(blocs.length - 1, Math.max(0, Math.round(ratioX * (blocs.length - 1))));

    const xi = x(index).toFixed(1);
    ligneCurseur.setAttribute("x1", xi);
    ligneCurseur.setAttribute("x2", xi);
    ligneCurseur.setAttribute("opacity", "1");

    const lignesBulle = series
      .map((s, i) => ({ s, v: s.points[index], secondaire: s.secondaires ? s.secondaires[index] : null }))
      .sort((a, b) => b.v - a.v)
      .map(({ s, v, secondaire }) => `<span><i style="background:${s.couleur}"></i>${s.nom}<b>${options.bulleSecondaire && secondaire ? secondaire : `${format(v)}${secondaire ? ` · ${secondaire}` : ""}`}</b></span>`)
      .join("");

    series.forEach((s, i) => {
      pointsCurseurEls[i].setAttribute("cx", xi);
      pointsCurseurEls[i].setAttribute("cy", y(s.points[index]).toFixed(1));
      pointsCurseurEls[i].setAttribute("opacity", "1");
    });

    INFOBULLE.innerHTML = `<strong>${libellePeriodeEtendu(blocs[index], granulariteActuelle)}</strong>${lignesBulle}`;
    INFOBULLE.classList.add("on");
    placerBulle(evt);
  };

  const quitter = () => {
    ligneCurseur.setAttribute("opacity", "0");
    pointsCurseurEls.forEach((p) => p.setAttribute("opacity", "0"));
    INFOBULLE.classList.remove("on");
  };

  zoneSurvol.addEventListener("mousemove", survol);
  zoneSurvol.addEventListener("mouseleave", quitter);
}

let GRANULARITE_SALES_CLOSING = "semaine";
let SALES_CLOSING_METRIQUE = "ca"; // "ca" = CA encaissé ; "booke" | "present" | "ventes" | "ca"
// Metrique propre au graphique Evolution (independante du toggle du Classement).
let SALES_CLOSING_COURBE_METRIQUE = "ca";

// Métriques sélectionnables sur le graphique d'évolution Closing — même
// structure que TRACK_METRIQUES (titre court pour le toggle, valeur extraite
// d'un agrégat {rdv,conclus,honores,ventes,ca}, format d'affichage, taux
// secondaire optionnel affiché à côté du nom et dans la bulle de survol).
const SALES_METRIQUES = {
  booke: {
    libelleCourt: "RDV prévus",
    valeur: (v) => v.rdv,
    format: nombre,
    secondaire: () => null,
  },
  present: {
    libelleCourt: "Call présent",
    valeur: (v) => v.honores,
    format: nombre,
    secondaire: (v) => (v.conclus > 0 ? `${Math.round((v.honores / v.conclus) * 100)} % présence` : null),
  },
  ventes: {
    libelleCourt: "Ventes",
    valeur: (v) => v.ventes,
    format: nombre,
    secondaire: (v) => (v.honores > 0 ? `${Math.round((v.ventes / v.honores) * 100)} % closing` : null),
  },
  ca: {
    libelleCourt: "CA encaissé",
    valeur: (v) => v.encaisse || 0,
    format: euros,
    secondaire: (v) => (v.ca > 0 ? `contracté ${euros(v.ca)}` : null),
  },
  collecte: {
    libelleCourt: "Taux de collecte",
    valeur: (v) => (v.ca > 0 ? (v.encaisse || 0) / v.ca : null),
    format: pourcent,
    secondaire: (v) => (v.ca > 0 ? `${euros(v.encaisse || 0)} sur ${euros(v.ca)}` : null),
    ordre: "desc0",
  },
  // Cycle de vente : 1er RDV pris -> signature. Plus court = meilleur (classement croissant).
  cycle: {
    libelleCourt: "Cycle de vente",
    valeur: (v) => v.cycle,
    format: jours1,
    secondaire: (v) => (v.cycleN > 0 ? `méd. ${jours1(v.cycleMed)} · ${v.cycleN} vente${v.cycleN > 1 ? "s" : ""}` : null),
    ordre: "asc",
  },
};

// Agrégat {rdv,conclus,honores,ventes,ca} d'un closer sur un seul bloc de
// temps — base commune pour toutes les métriques du toggle ci-dessus (avant,
// ne renvoyait que le CA, ce qui ne permettait pas de changer de métrique).
// Cycle de vente (jours) d'un jeu de calls : moyenne, mediane et nombre de ventes mesurables.
// Cote closer on part du 1er RDV pris (cycleRdv) ; cote canal (Tracking) de la capture du lead (cycleLead).
function statsCycle(liste, cle = "cycleRdv") {
  const v = liste.map((c) => c[cle]).filter((x) => typeof x === "number" && x >= 0).sort((a, b) => a - b);
  const n = v.length;
  if (!n) return { cycleN: 0, cycle: null, cycleMed: null };
  const moy = v.reduce((t, x) => t + x, 0) / n;
  const med = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  return { cycleN: n, cycle: moy, cycleMed: med };
}
// Courbes multi-lignes : un cycle de vente n'existe que les periodes ou il y a eu une vente. On reporte la
// derniere valeur connue (et la 1re valeur sur le debut de serie) plutot que de tracer un faux zero.
function completerPoints(points) {
  const premier = points.find((v) => typeof v === "number");
  if (premier === undefined) return null;
  let dernier = premier;
  return points.map((v) => (typeof v === "number" ? (dernier = v) : dernier));
}
// Declaration de fonction (hissee) : utilisee par TRACK_METRIQUES / SALES_METRIQUES, definies plus haut dans le fichier.
function jours1(x) {
  return `${(Math.round(x * 10) / 10).toString().replace(".", ",")} j`;
}

function salesStatsBlocCloser(nom, calls, bloc) {
  const dansBloc = calls.filter((c) => (c.closer || "Non renseigné") === nom && c.jour >= bloc.debut && c.jour <= bloc.fin);
  return {
    ...statsCycle(dansBloc),
    rdv: nbRdvClosing(dansBloc),
    conclus: somme(dansBloc, "conclu"),
    honores: somme(dansBloc, "present"),
    ventes: somme(dansBloc, "vente"),
    ca: somme(dansBloc, "montant"),
    encaisse: somme(dansBloc, "encaisse"),
  };
}

// `metriquesObj` générique (pas figé sur SALES_METRIQUES) pour pouvoir
// réutiliser le même toggle sur Closing (SALES_METRIQUES) et sur chaque
// famille Setting (jeu de métriques propre au vocabulaire transfo/rattrapage).
function salesMetriqueToggleHtml(id, metriquesObj, actif) {
  return Object.entries(metriquesObj)
    .map(([cle, def]) => `<button type="button" class="${actif === cle ? "actif" : ""}" data-${id}="${cle}">${def.libelleCourt}</button>`)
    .join("");
}

// Même correctif que brancherSalesToggle : `id` contient des tirets, donc on
// lit l'attribut brut plutôt que btn.dataset[id].
function brancherSalesMetrique(id, metriquesObj, getActif, onChoix, rerender) {
  const zone = document.getElementById(id);
  if (!zone) return;
  zone.innerHTML = salesMetriqueToggleHtml(id, metriquesObj, getActif());
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      onChoix(btn.getAttribute("data-" + id));
      rerender();
    });
  });
}

// Classement générique (closer ou setter) — même principe que
// trackClassement (Tracking UTM) : barre proportionnelle au max, valeur +
// taux secondaire de la métrique active, bulle de détail au survol. `entries`
// est un tableau [nom, statsObj] (déjà agrégé par nom, pas encore trié).
function salesRenduClassement(cibleId, entries, metriquesObj, metriqueActive, bulleFn) {
  const cible = document.getElementById(cibleId);
  if (!cible) return;

  const def = metriquesObj[metriqueActive];
  const classe = entries
    .map(([nom, v]) => [nom, def.valeur(v), def.secondaire(v), v])
    .filter(([, val]) => (def.ordre === "asc" ? val != null : val > 0))
    .sort((a, b) => (def.ordre === "asc" ? a[1] - b[1] : b[1] - a[1]));

  if (!classe.length) {
    cible.innerHTML = `<div class="vide">Rien à classer sur cette période.</div>`;
    return;
  }

  const max = def.ordre === "asc" ? Math.max(...classe.map((x) => x[1]), 1) : classe[0][1];

  cible.innerHTML = classe
    .map(
      ([nom, val, secondaire, v], i) => `
      <div class="classement-ligne"${info(bulleFn(nom, v))}>
        <span class="classement-rang">${i + 1}</span>
        <span class="classement-nom">${nom}</span>
        <div class="classement-piste"><div class="classement-barre" style="width:${Math.max(4, Math.round((val / max) * 100))}%"></div></div>
        <div class="classement-chiffres">
          <span class="classement-valeur">${def.format(val)}</span>
          ${secondaire ? `<span class="classement-secondaire">${secondaire}</span>` : ""}
        </div>
      </div>`
    )
    .join("");

  brancherInfobulles(cible);
}

// Agrégat complet (volumes + taux) d'un jeu de calls Closing — factorisé pour
// être calculé identiquement sur la période actuelle et la période
// précédente (comparaison ↑/↓ sur les cartes).
function salesStatsCallsClosing(calls) {
  const rdv = nbRdvClosing(calls);
  const conclus = somme(calls, "conclu");
  const honores = somme(calls, "present");
  const ventes = somme(calls, "vente");
  const ca = somme(calls, "montant");
  const encaisse = somme(calls, "encaisse");
  // Signatures = contrat créé (ventes + signés non encaissés), lignes datées à la signature.
  const signatures = calls.filter((c) => c.venteSeule && c.signature).length;
  const annules = calls.filter((c) => c.statut === "Annulé").length;
  // Qui a annule : motif iClosed ADMIN_CANCELLED = le closer, CONTACT_CANCELLED = le prospect.
  const annulesCloser = calls.filter(estAnnuleCloser).length;
  const annulesProspect = calls.filter(estAnnuleProspect).length;
  return {
    ...statsCycle(calls),
    rdv,
    conclus,
    honores,
    ventes,
    signatures,
    ca,
    encaisse,
    collecte: ratio(encaisse, ca),
    annules,
    annulesCloser,
    annulesProspect,
    presence: ratio(honores, conclus),
    closing: ratio(ventes, honores),
    annulation: ratio(annules, rdv),
    panier: ventes > 0 ? ca / ventes : null,
  };
}

// Calls Closing de la période précédente (même filtre closer), pour les
// badges ↑/↓ sur les cartes — `null` si la comparaison est désactivée
// (COMPARAISON === "aucune").
function salesCallsClosingPrecedentes() {
  const plage = plagePrecedente();
  if (!plage) return null;
  const [a, b] = plage;
  return SALES_CLOSING_ROWS.filter(
    (c) => callDuMode(c) && c.jour && c.jour >= a && c.jour <= b && parFiltresBarre(c) && (SALES_CLOSER === "tout" || c.closer === SALES_CLOSER)
  );
}

// Agrégat R1 vs R2+ pour la section "Relation R1 / R2" — même population de
// calls Closing que le reste de l'onglet (`calls` dans vueSalesClosing : tous
// rangs confondus, période + closer actif déjà appliqués), juste éclatée par
// rang pour comparer le 1er call à la relance.
//
// Le chiffre principal (le donut) répond à UNE question précise : parmi les
// R1 qui ont effectivement eu lieu (présents), combien repartent en relance
// R2+ ? Un R1 non honoré n'a pas eu de conversation, il ne peut pas "repartir"
// en R2 au sens d'un 2e entretien — donc la base n'est PAS tous les R1
// bookés, seulement les R1 présents. On rapproche par contact (un même lead
// peut avoir plusieurs lignes de call), pas par simple comptage de lignes.
function salesStatsR1R2(calls) {
  const ventesR1 = somme(calls.filter((c) => c.rangR === 1), "vente");
  const ventesR2 = somme(calls.filter((c) => c.rangR > 1), "vente");
  calls = calls.filter((c) => !c.venteSeule);
  const r1 = calls.filter((c) => c.rangR === 1);
  const r2 = calls.filter((c) => c.rangR > 1);
  const r1Presents = r1.filter((c) => c.present);

  const conclusR1 = somme(r1, "conclu");
  const conclusR2 = somme(r2, "conclu");
  const honoresR1 = r1Presents.length;
  const honoresR2 = somme(r2, "present");

  const contactsR1Presents = new Set(r1Presents.map((c) => c.contactId).filter((id) => id != null));
  const contactsR2 = new Set(r2.map((c) => c.contactId).filter((id) => id != null));
  const nbR1PresentsQuiRepartent = [...contactsR1Presents].filter((id) => contactsR2.has(id)).length;

  return {
    nbR1: r1.length,
    nbR2: r2.length,
    nbR1Presents: contactsR1Presents.size,
    nbR1PresentsQuiRepartent,
    tauxRelance: ratio(nbR1PresentsQuiRepartent, contactsR1Presents.size),
    conclusR1,
    conclusR2,
    honoresR1,
    honoresR2,
    presenceR1: ratio(honoresR1, conclusR1),
    presenceR2: ratio(honoresR2, conclusR2),
    closingR1: ratio(ventesR1, honoresR1),
    closingR2: ratio(ventesR2, honoresR2),
    // Annulation : part des calls bookés qui ont été annulés (avant d'avoir lieu).
    annulesR1: r1.filter((c) => c.statut === "Annulé").length,
    annulesR2: r2.filter((c) => c.statut === "Annulé").length,
    annulationR1: ratio(r1.filter((c) => c.statut === "Annulé").length, r1.length),
    annulationR2: ratio(r2.filter((c) => c.statut === "Annulé").length, r2.length),
  };
}

// Rendu "Relation R1/R2" : un donut pour le chiffre qui frappe (la part de R1
// PRÉSENTS qui repart en relance) + deux paires de barres pour comparer
// présence et closing entre le 1er call et la relance — même vocabulaire de
// couleur que le reste du dashboard (bleu = R1, magenta = relance). Chaque
// chiffre est sourcé (base précisée en note + bulle au survol) pour ne pas
// laisser place à l'interprétation.
const SEUIL_FIABILITE_R1R2 = 10;

function salesGraphR1R2(cibleId, s) {
  const cible = document.getElementById(cibleId);
  if (!cible) return;

  if (s.nbR1 === 0 && s.nbR2 === 0) {
    cible.innerHTML = `<div class="vide">Pas encore de call Closing sur cette période.</div>`;
    return;
  }

  const fragile = (base) => (base > 0 && base < SEUIL_FIABILITE_R1R2 ? " · trop peu pour conclure" : "");

  const RAYON = 64;
  const CIRCONFERENCE = 2 * Math.PI * RAYON;
  const taux = s.tauxRelance || 0;
  const arc = (taux * CIRCONFERENCE).toFixed(1);
  const reste = (CIRCONFERENCE - taux * CIRCONFERENCE).toFixed(1);
  const idDegrade = `degrade-r1r2-${cibleId}`;

  const bulleDonut = `
    <strong>Taux de relance</strong>
    <span>R1 présents (honorés)<b>${nombre(s.nbR1Presents)}</b></span>
    <span>Dont repartis en R2+<b>${nombre(s.nbR1PresentsQuiRepartent)}</b></span>
    <span class="bulle-pied">Base : R1 honorés uniquement — un R1 non honoré n'a pas eu lieu${fragile(s.nbR1Presents)}</span>`;

  // `note` : phrase courte sous chaque barre qui précise la base du %, pour
  // qu'un chiffre isolé (ex: "100 %") ne soit jamais lu hors contexte.
  const barre = (val, classe, base, libelleBase) => {
    const pct = val === null ? 0 : Math.max(2, Math.round(val * 100));
    const bulle = `
      <strong>${classe === "r1" ? "R1 — 1er call" : "R2+ — relance"}</strong>
      <span>Taux<b>${val === null ? "—" : pourcent(val)}</b></span>
      <span>Base (${libelleBase})<b>${nombre(base)}</b></span>`;
    return `
      <div class="r1r2-barre-bloc">
        <div class="r1r2-barre-ligne"${info(bulle)}>
          <div class="r1r2-piste-barre"><div class="r1r2-barre ${classe}" style="width:${pct}%"></div></div>
          <span class="r1r2-valeur">${val === null ? "—" : pourcent(val)}</span>
        </div>
        <div class="r1r2-note">${base === 0 ? `aucun${classe === "r1" ? " R1" : "e relance"} ${libelleBase}` : `sur ${nombre(base)} ${libelleBase}${fragile(base)}`}</div>
      </div>`;
  };

  cible.innerHTML = `
    <div class="r1r2-wrap">
      <div class="r1r2-donut-bloc">
        <div class="r1r2-donut"${info(bulleDonut)}>
          <svg viewBox="0 0 160 160">
            <defs>
              <linearGradient id="${idDegrade}" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#4FC3F7" />
                <stop offset="100%" stop-color="#E619B0" />
              </linearGradient>
            </defs>
            <circle class="r1r2-piste" cx="80" cy="80" r="${RAYON}"></circle>
            <circle class="r1r2-arc" cx="80" cy="80" r="${RAYON}" stroke="url(#${idDegrade})" stroke-dasharray="${arc} ${reste}"></circle>
          </svg>
          <div class="r1r2-donut-centre">
            <span class="r1r2-donut-chiffre">${s.tauxRelance === null ? "—" : pourcent(s.tauxRelance)}</span>
          </div>
        </div>
        <div class="r1r2-donut-legende"${info(bulleDonut)}>
          <span class="r1r2-donut-label">des R1 présents repartent en R2</span>
          <span class="r1r2-donut-fraction">${nombre(s.nbR1PresentsQuiRepartent)} sur ${nombre(s.nbR1Presents)}</span>
        </div>
      </div>
      <div class="r1r2-compare">
        <div class="r1r2-legende">
          <span><i class="r1"></i>R1 — 1er call (${nombre(s.nbR1)} prévus, ${nombre(s.honoresR1)} présents)</span>
          <span><i class="r2"></i>R2+ — relance (${nombre(s.nbR2)})</span>
        </div>
        <div class="r1r2-metrique">
          <div class="r1r2-metrique-titre">Taux d'annulation</div>
          ${barre(s.annulationR1, "r1", s.nbR1, "R1 prévus")}
          ${barre(s.annulationR2, "r2", s.nbR2, "relances prévues")}
        </div>
        <div class="r1r2-metrique">
          <div class="r1r2-metrique-titre">Taux de présence</div>
          ${barre(s.presenceR1, "r1", s.conclusR1, "R1 conclus (honoré ou no-show)")}
          ${barre(s.presenceR2, "r2", s.conclusR2, "relances conclues")}
        </div>
        <div class="r1r2-metrique">
          <div class="r1r2-metrique-titre">Taux de closing</div>
          ${barre(s.closingR1, "r1", s.honoresR1, "R1 honorés")}
          ${barre(s.closingR2, "r2", s.honoresR2, "relances honorées")}
        </div>
      </div>
    </div>`;
  // Pas de brancherInfobulles() ici : vueSalesClosing() le fait déjà une fois
  // sur toute la vue après ce rendu (double-binding sinon, cf. commentaire
  // d'origine sur apparitions()).
}

// ---------- Page Closing : seuils de remplissage des closers (regles maison, rien de manuel) ----------
// Agenda a 100 % = 8 calls PREVUS par jour et par closer (annules inclus) ; reel a 100 % = 6 calls HONORES par jour et par closer.
// 6 honores / 8 prevus = 75 % : c'est l'objectif de taux de presence global.
const CLOSING_AGENDA_PAR_JOUR = 8;
const CLOSING_REEL_PAR_JOUR = 6;
const CLOSING_PRESENCE_CIBLE = 0.75;

// Stats Closing + indicateurs « passes » : l'annulation et la presence globale se calculent sur les calls dont le jour est
// passe (un RDV a venir ne peut pas encore etre annule ni honore). `show` = ancien « taux de presence » (honores / conclus).
function statsClosingPlus(liste) {
  const s = salesStatsCallsClosing(liste);
  const passes = liste.filter((c) => !c.venteSeule && c.jour && c.jour < AUJOURDHUI);
  const annulesPasses = passes.filter((c) => c.statut === "Annulé");
  const honoresPasses = somme(passes, "present");
  return {
    ...s,
    show: s.presence,
    prevusPasses: passes.length,
    annulesPasses: annulesPasses.length,
    annulesCloserPasses: annulesPasses.filter(estAnnuleCloser).length,
    annulesProspectPasses: annulesPasses.filter(estAnnuleProspect).length,
    honoresPasses,
    annulation: ratio(annulesPasses.length, passes.length),
    presenceGlobale: ratio(honoresPasses, passes.length),
    // Performance du funnel : ventes sur tous les RDV prevus passes (annules, absents et sans suite inclus).
    perfFunnel: ratio(s.ventes, passes.length),
    // Cash encaissé rapporté à chaque unité de travail.
    cashParBooke: ratio(s.encaisse, s.rdv),
    cashParPresent: ratio(s.encaisse, s.honores),
    cashParVente: ratio(s.encaisse, s.ventes),
  };
}

// Remplissage : « jours travailles » = jours ou le closer a au moins un call prevu. Agenda = prevus / (jours x 8) ;
// reel = honores / (jours passes x 6) ; presence globale = honores / prevus passes.
function remplissageClosing(liste) {
  const prevus = liste.filter((c) => !c.venteSeule && c.closer && c.jour);
  const passes = prevus.filter((c) => c.jour < AUJOURDHUI);
  const jours = new Set(prevus.map((c) => `${c.closer}|${c.jour}`)).size;
  const joursPasses = new Set(passes.map((c) => `${c.closer}|${c.jour}`)).size;
  const honores = somme(passes, "present");
  return {
    prevus: prevus.length,
    annules: prevus.filter((c) => c.statut === "Annulé").length,
    jours,
    joursPasses,
    passes: passes.length,
    honores,
    agenda: jours ? prevus.length / (jours * CLOSING_AGENDA_PAR_JOUR) : null,
    reel: joursPasses ? honores / (joursPasses * CLOSING_REEL_PAR_JOUR) : null,
    presenceGlobale: passes.length ? honores / passes.length : null,
  };
}

function vueSalesClosing() {
  const cible = document.getElementById("vue-sales-closing");
  if (!cible) return;

  const closers = [...new Set(SALES_CLOSING_ROWS.filter((c) => closerActif(c) && callDuMode(c) && c.closer).map((c) => c.closer))].sort();
  brancherSalesToggle(
    "sales-closing-filtre",
    closers,
    () => SALES_CLOSER,
    (v) => (SALES_CLOSER = v),
    vueSalesClosing
  );
  brancherSalesRangToggle(
    "sales-closing-rang",
    () => SALES_CLOSING_RANG,
    (v) => (SALES_CLOSING_RANG = v),
    vueSalesClosing
  );

  // `callsTousRangs` : tous rangs confondus, sert UNIQUEMENT a la section Relation R1/R2. `calls` : perimetre choisi
  // (type de call, closer, R1/Tous) — sert aux cartes, taux, entonnoir, graphiques, classement.
  const callsTousRangs = salesCallsClosing();
  const calls = callsTousRangs.filter((c) => rangAccepte(SALES_CLOSING_RANG, c));
  const callsPrecTousRangs = salesCallsClosingPrecedentes();
  const callsPrec = callsPrecTousRangs ? callsPrecTousRangs.filter((c) => rangAccepte(SALES_CLOSING_RANG, c)) : null;
  const s = statsClosingPlus(calls);
  const sPrec = callsPrec ? statsClosingPlus(callsPrec) : null;
  const suffixeRang = suffixeDeRang(SALES_CLOSING_RANG);
  const { rdv, conclus, honores, ventes, ca, panier } = s;
  const plagePrec = plagePrecedente();
  const ecartPart = (actuel, precedent, baisseEstBonne) =>
    actuel !== null && precedent !== null ? ecartPoints(actuel, precedent, baisseEstBonne) : null;
  const pts = (cle, baisseEstBonne) => (s[cle] !== null && sPrec && sPrec[cle] !== null ? ecartPoints(s[cle], sPrec[cle], baisseEstBonne) : null);

  // ---------- Outils communs ----------
  const modeTous = SALES_MODE === "tous";
  const parNature = [calls.filter((c) => natureCall(c) === "closing"), calls.filter((c) => natureCall(c) === "rattrapage")].map((l) => salesStatsCallsClosing(l));
  const NOMS_NATURE = ["Closing", "Rattrapage"];
  // Volume ET part de chaque type de call dans le total de la carte.
  const repart = (cle, format = nombre) => {
    const tot = parNature.reduce((t, p) => t + (p[cle] || 0), 0);
    return parNature.map((p, i) => `<b>${format(p[cle])}</b> ${NOMS_NATURE[i]} · ${tot > 0 ? pourcent((p[cle] || 0) / tot) : "—"}`).join("<br>");
  };
  const typeCall = SALES_MODE === "rattrapage" ? "Rattrapage" : "Closing";
  // Detail Closing / Rattrapage sous chaque taux (mode « Tous » uniquement), en une ligne.
  const parNatureP = [calls.filter((c) => natureCall(c) === "closing"), calls.filter((c) => natureCall(c) === "rattrapage")].map((l) => statsClosingPlus(l));
  const repartTaux = (cle, format) =>
    modeTous ? `<br><span style="opacity:.8;font-size:.85em">${parNatureP.map((p, i) => `<b>${p[cle] === null || p[cle] === undefined ? "—" : format(p[cle])}</b> ${NOMS_NATURE[i]}`).join(" · ")}</span>` : "";
  const nomActif = (n) => CLOSERS_ACTIFS.includes(String(n || "").trim().toLowerCase());
  const duCloser = (nom) => SALES_CLOSER === "tout" || nom === SALES_CLOSER;
  const escHtml = (t) => String(t ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const clientDe = (id) => escHtml(String(id || "").replace(/^[A-Z]+-\d{4}-\d{3,4}-/, "").replace(/-C\d+$/, "").replace(/-/g, " ").trim() || "Client");
  const joursDepuis = (j) => Math.max(0, Math.round((Date.parse(AUJOURDHUI) - Date.parse(j)) / 86400000));
  // Une ligne de liste (meme habillage que les lignes « poids » de la page Setting) : libelle, barre, valeur.
  const ligneListe = (lib, sous, part, val, sousVal) =>
    `<div class="st-poids-ligne"><div class="st-poids-lib">${lib}<small>${sous}</small></div><div class="st-barre"><i style="width:${part > 0 ? Math.max(2, Math.min(100, part * 100)) : 0}%"></i></div><div class="st-poids-val">${val}<small>${sousVal}</small></div></div>`;
  const listeOuVide = (lignes, vide, max = 12) =>
    lignes.length ? lignes.slice(0, max).join("") + (lignes.length > max ? `<div class="st-note">+ ${nombre(lignes.length - max)} autre${lignes.length - max > 1 ? "s" : ""}</div>` : "") : `<div class="st-note">${vide}</div>`;

  // ---------- 1 · Ce que l'équipe a rapporté ----------
  // Part de la sales team : encaissé des ventes closées (tous types, tous rangs) sur l'encaissé net de TOUS les contrats
  // signés sur la même période (ventes directes, renouvellements, abonnements compris, chiffre de la page Direction).
  const partSales = (() => {
    const duPerimetre = (c) => (c.typeAppel === "Closing" || c.rattrapage === true || c.viaSetting === true) && parFiltresBarre(c) && duCloser(c.closer);
    const num = somme(SALES_CLOSING_ROWS.filter((c) => duPerimetre(c) && dansPeriode(c)), "encaisse");
    const den = somme(contratsDirectionFiltres(), "caNet");
    let partPrec = null;
    if (plagePrec) {
      const [pa, pb] = plagePrec;
      const numP = somme(SALES_CLOSING_ROWS.filter((c) => duPerimetre(c) && c.jour && c.jour >= pa && c.jour <= pb), "encaisse");
      const denP = somme(contratsDirectionDansPlage(pa, pb), "caNet");
      partPrec = denP > 0 ? numP / denP : null;
    }
    return { num, den, part: den > 0 ? num / den : null, partPrec };
  })();
  const lignesSolde = Object.entries(SALES_SOLDES).filter(([nom]) => duCloser(nom));
  const resteTotal = lignesSolde.reduce((t, [, v]) => t + v.reste, 0);
  const resteNb = lignesSolde.reduce((t, [, v]) => t + v.nb, 0);
  document.getElementById("closing-argent").innerHTML = [
    carte(
      "Ventes",
      nombre(ventes),
      repart("ventes") + `<br>${sousChiffre("Signatures", nombre(s.signatures))}`,
      sPrec ? ecartDe(ventes, sPrec.ventes, "salesVentes") : null,
      REF.signature
    ),
    carte(
      "CA encaissé",
      euros(s.encaisse),
      [sousChiffre("Contracté", euros(ca)), repart("encaisse", euros)].join("<br>"),
      sPrec ? ecartDe(s.encaisse, sPrec.encaisse, "salesCa") : null,
      REF.signature
    ),
    carte(
      "Part de la sales team",
      partSales.part === null ? "—" : pourcent(partSales.part),
      partSales.den > 0
        ? `${euros(partSales.num)} encaissés par la sales team (tous rangs) sur ${euros(partSales.den)} encaissés, tous contrats signés sur la période`
        : "chiffre global indisponible",
      partSales.part !== null && partSales.partPrec !== null ? ecartPart(partSales.part, partSales.partPrec) : null
    ),
  ].join("");
  const zoneCash = document.getElementById("closing-cash");
  if (zoneCash) {
    const cashCarte = (lib, cle, note) =>
      carte(lib, s[cle] === null ? "—" : euros(Math.round(s[cle])), note + suffixeRang + repartTaux(cle, (v) => euros(Math.round(v))), sPrec && s[cle] !== null && sPrec[cle] !== null ? ecartDe(s[cle], sPrec[cle], "salesCash") : null, REF.signature);
    zoneCash.innerHTML = [
      cashCarte("Cash par call booké", "cashParBooke", `${euros(s.encaisse)} encaissés sur ${nombre(rdv)} RDV prévus`),
      cashCarte("Cash par call présent", "cashParPresent", `${euros(s.encaisse)} encaissés sur ${nombre(honores)} RDV honorés`),
      cashCarte("Cash par vente", "cashParVente", `${euros(s.encaisse)} encaissés sur ${nombre(ventes)} vente${ventes > 1 ? "s" : ""}`),
    ].join("");
  }
  document.getElementById("closing-rapporte").innerHTML = [
    carte(
      "Taux de collecte",
      s.collecte === null ? "—" : pourcent(s.collecte),
      (ca ? `${euros(s.encaisse)} encaissés sur ${euros(ca)} contractés${suffixeRang}` : "aucune vente sur la période" + suffixeRang) + repartTaux("collecte", pourcent),
      pts("collecte")
    ),
    carte(
      "Reste à encaisser",
      euros(resteTotal),
      (resteNb ? `${nombre(resteNb)} contrat${resteNb > 1 ? "s" : ""} pas encore soldé${resteNb > 1 ? "s" : ""} · toutes périodes · détail en bas de page` : "tout est encaissé"),
      null
    ),
    carte("Panier moyen", panier === null ? "—" : euros(panier), `par vente${suffixeRang}` + repartTaux("panier", euros), panier !== null && sPrec && sPrec.panier !== null ? ecartDe(panier, sPrec.panier, "salesPanier") : null),
    carte(
      "Cycle de vente moyen",
      s.cycle === null ? "—" : jours1(s.cycle),
      s.cycleN === 0
        ? "aucune vente mesurable sur la période" + suffixeRang
        : `médiane ${jours1(s.cycleMed)} · ${nombre(s.cycleN)} vente${s.cycleN > 1 ? "s" : ""} · du 1er RDV pris à la signature${suffixeRang}` + repartTaux("cycle", jours1),
      s.cycle !== null && sPrec && sPrec.cycle !== null ? ecartDe(s.cycle, sPrec.cycle, "salesCycle") : null
    ),
  ].join("");

  // ---------- 2 · Ce que les closers avaient à traiter ----------
  document.getElementById("closing-volume").innerHTML = [
    carte("RDV prévus", nombre(rdv), repart("rdv"), sPrec ? ecartDe(rdv, sPrec.rdv, "salesRdv") : null, REF.rdv),
    carte("RDV conclus", nombre(conclus), repart("conclus"), sPrec ? ecartDe(conclus, sPrec.conclus, "salesConclus") : null, REF.rdv),
    carte("RDV honorés", nombre(honores), repart("honores"), sPrec ? ecartDe(honores, sPrec.honores, "salesHonores") : null, REF.rdv),
  ].join("");

  // ---------- 3 · Ce qu'ils en ont fait ----------
  document.getElementById("closing-perte").innerHTML = [
    carte(
      "Taux d'annulation",
      s.annulation === null ? "—" : pourcent(s.annulation),
      (s.prevusPasses === 0 ? "aucun rendez-vous passé sur la période" : `sur ${nombre(s.prevusPasses)} rendez-vous passés`) + suffixeRang + detailAnnulation(s.annulesPasses, s.annulesCloserPasses, s.annulesProspectPasses),
      pts("annulation", true)
    ),
    carte(
      "Taux de show",
      s.show === null ? "—" : pourcent(s.show),
      (conclus === 0 ? "aucun call conclu sur la période" : `${nombre(honores)} honoré${honores > 1 ? "s" : ""} sur ${nombre(conclus)} conclu${conclus > 1 ? "s" : ""}`) + suffixeRang + repartTaux("show", pourcent),
      pts("show")
    ),
    carte(
      "Taux de closing",
      s.closing === null ? "—" : pourcent(s.closing),
      (honores === 0 ? "aucun call honoré sur la période" : `${nombre(ventes)} vente${ventes > 1 ? "s" : ""} sur ${nombre(honores)} honoré${honores > 1 ? "s" : ""}`) + suffixeRang + repartTaux("closing", pourcent),
      pts("closing")
    ),
  ].join("");
  const pg = s.presenceGlobale;
  document.getElementById("closing-perte-macro").innerHTML = [
    carte(
      "Taux de présence global",
      pg === null ? "—" : pourcent(pg),
      (s.prevusPasses === 0 ? "aucun rendez-vous passé sur la période" : `${nombre(s.honoresPasses)} honorés sur ${nombre(s.prevusPasses)} prévus passés`) + ` · objectif ${pourcent(CLOSING_PRESENCE_CIBLE)}` + suffixeRang + repartTaux("presenceGlobale", pourcent),
      pts("presenceGlobale")
    ),
    carte(
      "Performance funnel",
      s.perfFunnel === null ? "—" : pourcent(s.perfFunnel),
      (s.prevusPasses === 0 ? "aucun rendez-vous passé sur la période" : `${nombre(ventes)} vente${ventes > 1 ? "s" : ""} sur ${nombre(s.prevusPasses)} prévus passés`) + suffixeRang + repartTaux("perfFunnel", pourcent),
      pts("perfFunnel")
    ),
  ].join("");
  entonnoir(
    "sales-closing-entonnoir",
    [
      { nom: "RDV prévus", cle: "rdv" },
      { nom: "RDV conclus", cle: "conclus" },
      { nom: "RDV honorés", cle: "honores" },
      { nom: "Ventes", cle: "ventes" },
    ],
    [rdv, conclus, honores, ventes],
    null,
    [null, rdv, conclus, honores],
    null
  );

  // ---------- 4 · Faut-il plus de closers ? ----------
  // Tous types de call, tous produits, tous rangs ; ni la barre de filtres ni les toggles type / rang ne s'appliquent.
  // Seul le toggle closer restreint les cartes et le graphique ; les lignes montrent toujours chaque closer.
  const listeRemplissage = SALES_CLOSING_ROWS.filter((c) => natureCall(c) !== null && c.closer);
  const remplPeriode = listeRemplissage.filter((c) => dansPeriode(c));
  const remplGlobal = remplissageClosing(remplPeriode.filter((c) => duCloser(c.closer)));
  const remplPrec = plagePrec
    ? remplissageClosing(listeRemplissage.filter((c) => c.jour && c.jour >= plagePrec[0] && c.jour <= plagePrec[1] && duCloser(c.closer)))
    : null;
  const ptsR = (cle) => (remplGlobal[cle] !== null && remplPrec && remplPrec[cle] !== null ? ecartPoints(remplGlobal[cle], remplPrec[cle]) : null);
  document.getElementById("closing-remplissage").innerHTML = [
    carte(
      "Remplissage de l'agenda",
      remplGlobal.agenda === null ? "—" : pourcent(remplGlobal.agenda),
      remplGlobal.jours
        ? `<b>${nombre(remplGlobal.prevus)}</b> calls prévus sur <b>${nombre(remplGlobal.jours * CLOSING_AGENDA_PAR_JOUR)}</b> possibles (annulés inclus) · ${nombre(remplGlobal.jours)} jour${remplGlobal.jours > 1 ? "s" : ""} de closer × ${CLOSING_AGENDA_PAR_JOUR}`
        : "aucun call prévu sur la période",
      ptsR("agenda")
    ),
    carte(
      "Remplissage réel",
      remplGlobal.reel === null ? "—" : pourcent(remplGlobal.reel),
      remplGlobal.joursPasses
        ? `<b>${nombre(remplGlobal.honores)}</b> calls honorés sur <b>${nombre(remplGlobal.joursPasses * CLOSING_REEL_PAR_JOUR)}</b> possibles · ${nombre(remplGlobal.joursPasses)} jour${remplGlobal.joursPasses > 1 ? "s" : ""} de closer passés × ${CLOSING_REEL_PAR_JOUR}`
        : "aucun jour passé sur la période",
      ptsR("reel")
    ),
  ].join("");
  // Lecture pour le recrutement : agenda sature = il manque de la capacite ; agenda tres vide = trop de closers pour le volume.
  const etatRempl =
    remplGlobal.agenda === null
      ? null
      : remplGlobal.agenda >= 0.9
        ? ["sature", "Agenda saturé", "le volume demande plus de capacité : c'est le signal pour recruter un closer."]
        : remplGlobal.agenda <= 0.6
          ? ["vide", "Agenda sous-rempli", "l'équipe a de la marge : un closer de plus ne serait pas utilisé."]
          : ["equilibre", "Agenda équilibré", "la capacité colle au volume."];
  const noteRempl = document.getElementById("closing-remplissage-verdict");
  if (noteRempl) {
    noteRempl.className = etatRempl ? `closing-verdict ${etatRempl[0]} rv` : "closing-verdict rv";
    noteRempl.innerHTML = etatRempl
      ? `<b>${etatRempl[1]} · ${pourcent(remplGlobal.agenda)}</b><span>${etatRempl[2]}</span><small>Repères : en dessous de 60 % = sous-rempli · de 60 à 90 % = équilibré · au-dessus de 90 % = saturé</small>`
      : "";
  }
  const parCloserRempl = {};
  remplPeriode.forEach((c) => (parCloserRempl[c.closer] = parCloserRempl[c.closer] || []).push(c));
  const lignesRempl = Object.entries(parCloserRempl)
    .filter(([nom]) => nomActif(nom))
    .map(([nom, liste]) => [nom, remplissageClosing(liste)])
    .sort((a, b) => b[1].prevus - a[1].prevus);
  const barreRempl = (lib, cls, v, volume, seuil) =>
    `<div class="rempl-barre ${cls}"><span>${lib}</span><div class="st-barre"><i style="width:${v === null ? 0 : Math.min(100, v * 100)}%"></i></div><b>${nombre(volume)} / ${nombre(seuil)}<small>${v === null ? "—" : pourcent(v)}</small></b></div>`;
  document.getElementById("closing-remplissage-closers").innerHTML = lignesRempl.length
    ? `<div class="rempl-legende"><span><i class="agenda"></i>Agenda : calls prévus / seuil de ${CLOSING_AGENDA_PAR_JOUR} par jour travaillé</span><span><i class="reel"></i>Réel : calls honorés / seuil de ${CLOSING_REEL_PAR_JOUR} par jour passé</span><span>Barre pleine = seuil atteint</span></div>` +
      lignesRempl
        .map(
          ([nom, r]) =>
            `<div class="rempl-ligne"><div class="st-poids-lib">${escHtml(nom)}<small>${nombre(r.jours)} jour${r.jours > 1 ? "s" : ""} · ${nombre(r.prevus)} prévus · ${nombre(r.honores)} honorés</small></div><div class="rempl-barres">${barreRempl("Agenda", "agenda", r.agenda, r.prevus, r.jours * CLOSING_AGENDA_PAR_JOUR)}${barreRempl("Réel", "reel", r.reel, r.honores, r.joursPasses * CLOSING_REEL_PAR_JOUR)}</div></div>`
        )
        .join("")
    : `<div class="st-note">Aucun call sur la période.</div>`;

  // ---------- Graphiques d'évolution (un par section, uniquement les KPI de la section) ----------
  const MET = {
    rdv: { libelleCourt: "RDV prévus", format: nombre },
    conclus: { libelleCourt: "RDV conclus", format: nombre },
    honores: { libelleCourt: "RDV honorés", format: nombre },
    ventes: { libelleCourt: "Ventes", format: nombre },
    signatures: { libelleCourt: "Signatures", format: nombre },
    ca: { libelleCourt: "CA contracté", format: euros },
    encaisse: { libelleCourt: "CA encaissé", format: euros },
    collecte: { libelleCourt: "Taux de collecte", format: pourcent, decimal: true },
    annulation: { libelleCourt: "Taux d'annulation", format: pourcent, decimal: true },
    show: { libelleCourt: "Taux de show", format: pourcent, decimal: true },
    presenceGlobale: { libelleCourt: "Taux de présence global", format: pourcent, decimal: true },
    perfFunnel: { libelleCourt: "Performance funnel (ventes / prévus)", format: pourcent, decimal: true },
    closing: { libelleCourt: "Taux de closing", format: pourcent, decimal: true },
    panier: { libelleCourt: "Panier moyen", format: euros },
    cashParBooke: { libelleCourt: "Cash par call booké", format: euros },
    cashParPresent: { libelleCourt: "Cash par call présent", format: euros },
    cashParVente: { libelleCourt: "Cash par vente", format: euros },
    cycle: { libelleCourt: "Cycle de vente (jours)", format: jours1, decimal: true },
    agenda: { libelleCourt: "Remplissage de l'agenda", format: pourcent, decimal: true },
    reel: { libelleCourt: "Remplissage réel", format: pourcent, decimal: true },
  };
  const remplFiltre = remplPeriode.filter((c) => duCloser(c.closer));
  const graphe = (id, defaut, groupes, jours, calcul, comparables) =>
    courbeKpiPage(id, { defaut, groupes, metriques: Object.fromEntries(groupes.flatMap(([, k]) => k).map((k) => [k, MET[k]])), jours, calcul, comparer: true, comparables });
  const calculCalls = (cle, bl) => statsClosingPlus(calls.filter((c) => dansBloc(c.jour, bl)))[cle];
  const joursCalls = calls.map((c) => c.jour);
  graphe("kpi-closing-resultat", "encaisse", [["Ventes et CA", ["ventes", "signatures", "encaisse", "ca"]], ["Collecte, panier, cycle", ["collecte", "panier", "cycle"]]], joursCalls, calculCalls, {
    ventes: ["panier"],
    signatures: ["collecte"],
    encaisse: ["collecte", "cycle"],
    ca: ["panier"],
    collecte: ["cycle", "panier"],
    panier: ["collecte", "ventes"],
    cycle: ["collecte", "encaisse"],
  });
  graphe("kpi-closing-cash", "cashParPresent", [["Cash par unité", ["cashParBooke", "cashParPresent", "cashParVente"]]], joursCalls, calculCalls);
  graphe("kpi-closing-volume", "rdv", [["Volumes", ["rdv", "conclus", "honores"]]], joursCalls, calculCalls);
  graphe("kpi-closing-perte", "closing", [["Taux", ["annulation", "show", "closing", "presenceGlobale", "perfFunnel"]]], joursCalls, calculCalls, {
    annulation: ["show"],
    show: ["annulation", "closing"],
    closing: ["show"],
    presenceGlobale: ["closing"],
    perfFunnel: [],
  });
  graphe("kpi-closing-remplissage", "agenda", [["Remplissage", ["agenda", "reel"]]], remplFiltre.map((c) => c.jour), (cle, bl) => remplissageClosing(remplFiltre.filter((c) => dansBloc(c.jour, bl)))[cle]);

  // ---------- 6 · Détail par closer ----------
  const parCloser = {};
  const callsParCloser = {};
  calls.forEach((c) => {
    const n = c.closer || "Non renseigné";
    (callsParCloser[n] = callsParCloser[n] || []).push(c);
    if (!parCloser[n]) parCloser[n] = { rdv: 0, conclus: 0, honores: 0, ventes: 0, ca: 0, encaisse: 0 };
    const p = parCloser[n];
    p.rdv += c.venteSeule ? 0 : 1;
    p.conclus += c.conclu;
    p.honores += c.present;
    p.ventes += c.vente;
    p.ca += c.montant;
    p.encaisse += c.encaisse || 0;
  });
  Object.keys(parCloser).forEach((n) => Object.assign(parCloser[n], statsCycle(callsParCloser[n])));
  const lignesCloser = Object.entries(parCloser).filter(([nom]) => nomActif(nom) || nom === "Non renseigné").sort((a, b) => b[1].encaisse - a[1].encaisse || b[1].ca - a[1].ca);

  const couleurCloser = Object.fromEntries(lignesCloser.map(([nom], i) => [nom, PALETTE[i % PALETTE.length]]));
  const partsCa = lignesCloser.filter(([, p]) => p.encaisse > 0).map(([nom, p]) => [nom, p.encaisse, couleurCloser[nom]]);
  const partsRdv = lignesCloser.filter(([, p]) => p.rdv > 0).map(([nom, p]) => [nom, p.rdv, couleurCloser[nom]]);
  const partsVentes = lignesCloser.filter(([, p]) => p.ventes > 0).map(([nom, p]) => [nom, p.ventes, couleurCloser[nom]]);
  const partsContracte = lignesCloser.filter(([, p]) => p.ca > 0).map(([nom, p]) => [nom, p.ca, couleurCloser[nom]]);
  const partsHonores = lignesCloser.filter(([, p]) => p.honores > 0).map(([nom, p]) => [nom, p.honores, couleurCloser[nom]]);
  document.getElementById("sales-closing-camemberts").innerHTML = [
    disque(`RDV prévus par closer${suffixeRang}`, partsRdv, nombre),
    disque(`RDV honorés par closer${suffixeRang}`, partsHonores, nombre),
    disque(`Ventes par closer${suffixeRang}`, partsVentes, nombre),
    disque(`CA contracté par closer${suffixeRang}`, partsContracte, euros),
    disque(`CA encaissé par closer${suffixeRang}`, partsCa, euros),
  ].join("");
  brancherSurvol(document.getElementById("sales-closing-camemberts"));

  // ---------- 6 · Ce qu'il reste à traiter ----------
  // Ce que les closers peuvent encore agir dessus (les no-shows relèvent des setters, pas d'ici). Toutes dates confondues,
  // seul le toggle closer s'applique ; closers actifs uniquement.
  const FENETRE_RELANCE = 30; // jours : au-delà, un lead honoré sans suite n'est plus « à relancer » mais perdu
  const lignesEq = SALES_CLOSING_ROWS.filter((c) => natureCall(c) !== null);
  const vrais = lignesEq.filter((c) => !c.venteSeule && c.jour);
  // Calls à venir et outcomes à renseigner (call passé resté « Confirmé »).
  const aVenirClosing = vrais.filter((c) => c.statut === "Confirmé" && c.jour >= AUJOURDHUI && duCloser(c.closer));
  const sansOutcome = vrais
    .filter((c) => c.statut === "Confirmé" && c.jour < AUJOURDHUI && duCloser(c.closer))
    .sort((a, b) => a.jour.localeCompare(b.jour));
  const prochainClosing = aVenirClosing.map((c) => c.jour).sort()[0];
  // Leads à relancer : dernier call honoré du contact, sans contrat signé, sans nouveau call prévu, dans la fenêtre.
  const contactsSignes = new Set(lignesEq.filter((c) => (c.vente > 0 || c.signature > 0) && c.contactId != null).map((c) => c.contactId));
  const contactsAVenir = new Set(vrais.filter((c) => c.statut === "Confirmé" && c.jour >= AUJOURDHUI && c.contactId != null).map((c) => c.contactId));
  const dernierHonore = new Map();
  vrais
    .filter((c) => c.present && c.jour <= AUJOURDHUI && c.contactId != null && duCloser(c.closer))
    .forEach((c) => {
      const p = dernierHonore.get(c.contactId);
      if (!p || c.jour > p.jour) dernierHonore.set(c.contactId, c);
    });
  const aRelancer = [...dernierHonore.values()]
    .filter((c) => !contactsSignes.has(c.contactId) && !contactsAVenir.has(c.contactId) && joursDepuis(c.jour) <= FENETRE_RELANCE)
    .sort((a, b) => a.jour.localeCompare(b.jour));
  const ageRel = aRelancer.map((c) => joursDepuis(c.jour));
  const nbRel = [ageRel.filter((a) => a < 7).length, ageRel.filter((a) => a >= 7 && a <= 14).length, ageRel.filter((a) => a > 14).length];
  // Contrats à encaisser : détail nominatif (le total est dans la section 1).
  const aEncaisser = (SALES_SOLDES_DETAIL || []).filter((k) => duCloser(k.closer)).sort((a, b) => b.reste - a.reste);
  const resteMax = aEncaisser.length ? aEncaisser[0].reste : 0;

  document.getElementById("sales-closing-traiter").innerHTML = [
    carte("Calls à venir", nombre(aVenirClosing.length), prochainClosing ? `prochain le ${jourCourt(prochainClosing)}` : "aucun à venir"),
    carte("Outcomes à renseigner", nombre(sansOutcome.length), "calls passés restés « Confirmé » : le closer doit saisir l'outcome"),
    carte(
      "Leads à relancer",
      nombre(aRelancer.length),
      aRelancer.length
        ? `honorés sans vente ni nouveau call, ${FENETRE_RELANCE} derniers jours<br><b>${nbRel[0]}</b> de moins de 7 j · <b>${nbRel[1]}</b> de 7 à 14 j · <b>${nbRel[2]}</b> de plus de 14 j`
        : `aucun lead honoré en attente sur ${FENETRE_RELANCE} jours`
    ),
    carte(
      "Contrats à encaisser",
      nombre(aEncaisser.length),
      aEncaisser.length ? `${euros(aEncaisser.reduce((t, k) => t + k.reste, 0))} restant à récolter, toutes périodes` : "tout est encaissé"
    ),
  ].join("");

  const elListe = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  elListe(
    "closing-liste-outcomes",
    listeOuVide(
      sansOutcome.map((c) => {
        const age = joursDepuis(c.jour);
        return ligneListe(escHtml(c.prospect || "Prospect"), `${escHtml(c.closer || "Sans closer")} · RDV du ${jourCourt(c.jour)}`, Math.min(1, age / 30), `${nombre(age)} j`, "de retard");
      }),
      "Tous les outcomes sont renseignés."
    )
  );
  elListe(
    "closing-liste-encaisser",
    listeOuVide(
      aEncaisser.map((k) => ligneListe(clientDe(k.contrat), `${escHtml(k.closer)}${k.signature ? ` · signé le ${jourCourt(k.signature)}` : ""}`, resteMax ? k.reste / resteMax : 0, euros(k.reste), `sur ${euros(k.montant)} contractés`)),
      "Rien à encaisser."
    )
  );


  brancherInfobulles(cible);

  // Les elements reconstruits sont de nouveaux ".rv" : on re-arme l'IntersectionObserver (meme bug que Tracking).
  requestAnimationFrame(() => apparitions(cible));
}

// Setting = Famille 2, rattrapage : un lead disqualifie par le funnel a reserve
// lui-meme un vrai call Diagnostic traite par le setter. Cohorte = les calls
// Diagnostic (hors "SETTER-") dont le jour de RDV est dans la periode.
//   Reserve -> Honore -> Closing booke -> Closing honore -> Vente. Le Closing
//   est cherche sans limite de date : un contact honore au Diagnostic qui a un
//   call Closing. L'issue (APPROVED/REJECTED, saisie par le setter) n'entre pas
//   dans les chiffres : le Closing booke dit deja si le lead a ete rattrape.
// "Part du CA" : CA des Closing DE LA PERIODE (jour du Closing) issus d'un
// contact passe par le rattrapage, sur le CA de tous les Closing de la periode.
// Origine du CA d'un call Closing : UNE regle partagee par les trois cartes
// "Part du CA" (Closing, Rattrapage, Setting), pour que les trois parts fassent
// 100 % du meme CA. Priorite : "rattrapage" (Closing a partir du 1er Diagnostic
// de famille 2 du contact), puis "setting" (Closing a partir de la 1re issue
// setter de famille 1), sinon "direct". Ignore les filtres setter / rang.
function origineCaFn() {
  const premierRatt = new Map();
  const premierSetting = new Map();
  const maj = (m, c) => {
    if (!m.has(c.contactId) || c.jour < m.get(c.contactId)) m.set(c.contactId, c.jour);
  };
  SALES_CALLS.forEach((c) => {
    if (c.contactId == null) return;
    // Les issues setter (SETTER-...) n'ont pas de jour de RDV : on les garde quand meme (jour "").
    if (c.typeAppel === "Diagnostic" && c.issue) {
      if (!premierSetting.has(c.contactId) || (c.jour || "") < premierSetting.get(c.contactId)) premierSetting.set(c.contactId, c.jour || "");
    } else if (c.rattrapage === true && c.jour) maj(premierRatt, c);
  });
  return (c) => {
    if (c.contactId == null || !c.jour) return "direct";
    // Un contact approuve/rejete par un setter : son call de vente (Closing ou Rattrapage) vient du Setting.
    if (premierSetting.has(c.contactId) && c.jour >= premierSetting.get(c.contactId)) return "setting";
    if (premierRatt.has(c.contactId) && c.jour >= premierRatt.get(c.contactId)) return "rattrapage";
    return "direct";
  };
}

let OUTBOUND_METRIQUE = "transformes";

// Acquisition > Outbound (ex Famille 1 de l'onglet Setting) (canal Setting call / source Outbound) : entonnoir par COHORTE de
// leads, pas par appel. Il n'y a pas de rendez-vous en Famille 1, seulement
// une issue saisie par le setter (ligne CALL BOOKED "SETTER-...").
//   Setter assigne (jour d'assignation dans la periode)
//   -> Issue renseignee (APPROVED ou REJECTED, a n'importe quelle date)
//   -> Closing booke (le contact a un call Closing, a n'importe quelle date)
//   -> Closing honore -> Vente (CONTRATS, meme lien que l'ecran Closing).
// Un lead assigne qui a aussi un vrai call Diagnostic reserve via iClosed
// releve de la Famille 2 et n'est pas compte ici.
// Rang des calls Closing du Setting (R1 / R2+ / Tous), "tous" par defaut comme
// Rattrapage. Ne touche que les etapes Closing (booke, honore, vente, CA, part du CA).
let OUTBOUND_RANG = "tous"; // le toggle de rang n'existe plus sur la page Setting : toujours « tous rangs »
// Filtre par setter de la page Setting ("tout" = tous les setters).
let OUTBOUND_SETTER = "tout";

// Onglet de la page Setting : "cohorte" (performance du setter, leads assignes dans la periode)
// ou "cycle" (activite du cycle de vente, calls via setter par jour de rendez-vous).
let OUTBOUND_VUE = "cohorte";

function appliquerOutboundVue() {
  const zone = document.getElementById("outbound-mode");
  const blocCohorte = document.getElementById("outbound-bloc-cohorte");
  const blocCycle = document.getElementById("outbound-bloc-cycle");
  if (!zone || !blocCohorte || !blocCycle) return;
  blocCohorte.style.display = OUTBOUND_VUE === "cohorte" ? "" : "none";
  blocCycle.style.display = OUTBOUND_VUE === "cycle" ? "" : "none";
  zone.innerHTML =
    `<button type="button" class="${OUTBOUND_VUE === "cohorte" ? "actif" : ""}" data-outbound-vue="cohorte">Performance du setter</button>` +
    `<button type="button" class="${OUTBOUND_VUE === "cycle" ? "actif" : ""}" data-outbound-vue="cycle">Cycle de vente</button>`;
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      OUTBOUND_VUE = btn.getAttribute("data-outbound-vue");
      appliquerOutboundVue();
      // Le bloc qui vient d'apparaitre est rendu a nouveau (largeurs des graphiques) et ses ".rv" re-armes.
      vueOutbound();
    });
  });
}

function vueOutbound() {
  const prefixeId = "outbound";
  if (!document.getElementById(`${prefixeId}-cartes`)) return;
  appliquerOutboundVue();

  // Perimetre du Setting = les leads dont le Setter Owner iClosed est un setter (meme base que l'export iClosed).
  // Les contacts qui n'ont qu'une ligne d'issue saisie par le setter, sans lead assigne, n'en font pas partie.
  const leadsPerimetre = SALES_LEADS;

  // Definition UNIQUE d'un « call booke via le setter » (partagee par les deux onglets et les cartes Poids) : tout call de
  // vente (Closing, Rattrapage ou Setting) d'un contact dont le setter est Thibault ou Ryan, quel que soit son statut
  // (annule inclus). Les lignes « Diagnostic » sont les issues saisies par le setter, pas des prises de RDV : jamais comptees.
  // Meme definition que la page Closing (colonne « via setter ») : voir origineCall().
  const estCallSetting = (c) => origineCall(c) === "setter";

  const settersOutbound = [...new Set(leadsPerimetre.filter((l) => l.setter).map((l) => l.setter))].sort();
  brancherSalesToggle("outbound-filtre", settersOutbound, () => OUTBOUND_SETTER, (v) => (OUTBOUND_SETTER = v), vueOutbound);
  const duRang = (c) => rangAccepte(OUTBOUND_RANG, c);

  const issuesParContact = new Map();
  SALES_CALLS.filter((c) => c.typeAppel === "Diagnostic" && c.contactId != null).forEach((c) => {
    if (!issuesParContact.has(c.contactId)) issuesParContact.set(c.contactId, []);
    issuesParContact.get(c.contactId).push(c.issue);
  });
  const closingsParContact = new Map();
  // Le call de vente qui suit une approbation : Closing, ou Rattrapage (call de vente traite par les closers).
  SALES_CLOSING_ROWS.filter((c) => (c.typeAppel === "Closing" || c.rattrapage === true || c.viaSetting === true) && c.contactId != null).forEach((c) => {
    if (!closingsParContact.has(c.contactId)) closingsParContact.set(c.contactId, []);
    closingsParContact.get(c.contactId).push(c);
  });

  // Leads du périmètre (hors Famille 2) filtrés par la barre commune
  // (Canal / Produit / Source) ; la période est appliquée ensuite, et la période
  // précédente (flèches ↑/↓) réutilise exactement la même base.
  const leadsBase = leadsPerimetre.filter(
    (l) => parFiltresBarre(l) && (OUTBOUND_SETTER === "tout" || l.setter === OUTBOUND_SETTER)
  );
  // `plage` : fenetre de SIGNATURE des ventes (regle unique 2026-11-24) ; les calls restent ceux du lead, a toute date.
  const enrichir = (l, plage) => {
    // Etapes valides du setter (decision 2026-11-04) : assigne (New Lead) -> Contacted -> Approved / Rejected.
    // Les autres etapes iClosed (Follow-Up, Not a Fit, Budget Issue...) ne sont pas du travail du setter. Le stage iClosed
    // ACTUEL fait foi ; sans stage (contact sans fiche LEADS), on retombe sur la ligne d'issue saisie par le setter.
    const lignesIssue = l.contactId != null ? issuesParContact.get(l.contactId) : null;
    const stage = String(l.stage || "").trim().toLowerCase();
    const issueStage = stage === "approved" || stage === "rejected";
    const issue = stage ? issueStage : !!(lignesIssue && lignesIssue.length);
    const issues = stage ? [stage === "approved" ? "APPROVED" : "REJECTED"] : lignesIssue;
    // Memes calls que l'onglet « Cycle de vente » et que la page Closing (colonne « via setter ») :
    // uniquement les calls viaSetting. Un Closing direct d'un contact qui a eu une issue n'est pas compte ici.
    const tousCalls = (l.contactId != null ? closingsParContact.get(l.contactId) || [] : []).filter((c) => estCallSetting(c) && duRang(c));
    const calls = tousCalls.filter((c) => !c.venteSeule);
    const ventesSignees = tousCalls.filter((c) => c.venteSeule && plage(c));
    // Reactivite : delai entre la capture du lead et son 1er passage a « Contacted » (Date contacte, ecrite une seule fois
    // par le scenario Make 8068615). Un lead encore a « New Lead » est exclu : sa Date contacte est un ancien backfill = date de capture.
    const t0 = Date.parse(l.capteIso);
    const t1 = Date.parse(l.contacteIso);
    const delaiMin = stage !== "new lead" && isFinite(t0) && isFinite(t1) && t1 >= t0 ? (t1 - t0) / 60000 : null;
    return {
      delaiMin,
      // Process setter : un lead ne recoit une issue (Approved / Rejected / Follow-Up) qu'apres avoir ete appele et passe en « Contacted ».
      // Date contacte = trace du passage par « Contacted » (webhook Make 8068615) ; vide = issue donnee directement depuis New Lead.
      aIssueProcess: issue || /follow[\s-]*up/i.test(l.stage || ""),
      aPasseContacted: isFinite(t1),
      rejetDirect: stage === "rejected" && !isFinite(t1),
      capteMs: isFinite(t0) ? t0 : null,
      jourContacte: l.jourContacte || null,
      nbCalls: calls.length,
      nbAnnules: calls.filter((c) => c.statut === "Annulé").length,
      nbAnnulesCloser: calls.filter(estAnnuleCloser).length,
      nbAnnulesProspect: calls.filter(estAnnuleProspect).length,
      nbVentes: somme(ventesSignees, "vente"),
      setter: l.setter,
      jour: l.jourAssignation,
      contacte: stage ? stage === "contacted" || /^follow[\s-]*up/.test(stage) || /^ghost/.test(stage) || issueStage : issue,
      // Stage iClosed ACTUEL = "Follow-Up Scheduled" (relance planifiee par le setter).
      followUp: /follow[\s-]*up/i.test(l.stage || ""),
      // Stage « Ghosting » : le prospect ne répond plus après un contact, à rappeler puis à conclure par une issue.
      ghosting: /^ghost/i.test(l.stage || ""),
      issue,
      approuve: issue && issues.includes("APPROVED"),
      closing: calls.length > 0,
      honore: calls.some((c) => c.present),
      vendu: ventesSignees.length > 0,
      present: somme(calls, "present"),
      conclu: somme(calls, "conclu"),
      ca: somme(ventesSignees, "montant"),
      encaisse: somme(ventesSignees, "encaisse"),
    };
  };
  const leads = leadsBase.filter((l) => dansPeriode({ jour: l.jourAssignation })).map((l) => enrichir(l, dansPeriode));
  const plagePrec = plagePrecedente();
  const leadsPrec = plagePrec
    ? leadsBase.filter((l) => l.jourAssignation && l.jourAssignation >= plagePrec[0] && l.jourAssignation <= plagePrec[1]).map((l) => enrichir(l, (c) => c.jour && c.jour >= plagePrec[0] && c.jour <= plagePrec[1]))
    : null;

  const agreger = (liste) => {
    const issues = liste.filter((l) => l.issue).length;
    const approuves = liste.filter((l) => l.approuve).length;
    const closing = liste.filter((l) => l.closing).length;
    // Le setter n'est remunere que s'il a travaille le lead : call Closing/Rattrapage attribue au setter ET lead contacte
    // (contacte = Contacted, Follow-Up, Approved ou Rejected, donc Approved inclus).
    const closingContacte = liste.filter((l) => l.closing && (l.contacte || l.approuve)).length;
    return {
      closingContacte,
      closingLeads: liste.filter((l) => l.closing).length,
      // En CALLS (pas en leads), comme l'onglet Cycle de vente : un lead peut avoir plusieurs calls (R2+, annules).
      callsBookes: somme(liste, "nbCalls"),
      annules: somme(liste, "nbAnnules"),
      annulesCloser: somme(liste, "nbAnnulesCloser"),
      annulesProspect: somme(liste, "nbAnnulesProspect"),
      callsVentes: somme(liste, "nbVentes"),
      assignes: liste.length,
      contactes: liste.filter((l) => l.contacte).length,
      followUps: liste.filter((l) => l.followUp).length,
      ghostings: liste.filter((l) => l.ghosting).length,
      sansIssue: liste.filter((l) => l.contacte && !l.issue).length,
      issues,
      approuves,
      rejetes: issues - approuves,
      closing,
      honores: liste.filter((l) => l.honore).length,
      ventes: liste.filter((l) => l.vendu).length,
      present: somme(liste, "present"),
      conclu: somme(liste, "conclu"),
      // Taux de show en LEADS (meme unite que « Closing honores ») : leads dont un call Closing est passe.
      concluLeads: liste.filter((l) => l.conclu > 0).length,
      ca: somme(liste, "ca"),
      encaisse: somme(liste, "encaisse"),
    };
  };

  const g = agreger(leads);
  const gPrec = leadsPrec ? agreger(leadsPrec) : null;

  // Part du CA : meme base que Closing et Rattrapage (CA des Closing dont le
  // JOUR est dans la periode, filtres de la barre appliques, tous rangs). Origine
  // "setting" selon origineCaFn : les trois parts (Closing direct, Rattrapage,
  // Setting) se partagent le meme CA et font 100 %.
  const closingsPerimetre = SALES_CLOSING_ROWS.filter((c) => (c.typeAppel === "Closing" || c.rattrapage === true || c.viaSetting === true) && parFiltresBarre(c) && duRang(c));
  // Setter d'un contact : celui de la ligne LEADS, a defaut celui qui a saisi l'issue (ligne CALL BOOKED « SETTER- »).
  // Les calls de vente eux-memes n'ont pas de setter : on remonte au contact.
  const setterParContact = new Map();
  SALES_CALLS.forEach((c) => {
    if (c.contactId != null && c.setter && c.typeAppel === "Diagnostic") setterParContact.set(c.contactId, c.setter);
  });
  SALES_LEADS.forEach((l) => {
    if (l.contactId != null && l.setter) setterParContact.set(l.contactId, l.setter);
  });
  // Le filtre setter de la page s'applique a TOUTES les cartes « du Setting » (numerateur) ; les totaux restent ceux de l'acquisition.
  const duSetter = (c) => OUTBOUND_SETTER === "tout" || setterParContact.get(c.contactId) === OUTBOUND_SETTER;
  const partCaSetting = (dansLaPlage) => {
    const dansPlage = closingsPerimetre.filter(dansLaPlage);
    return {
      total: somme(dansPlage, "montant"),
      setting: somme(dansPlage.filter((c) => estCallSetting(c) && duSetter(c)), "montant"),
      encTotal: somme(dansPlage, "encaisse"),
      encSetting: somme(dansPlage.filter((c) => estCallSetting(c) && duSetter(c)), "encaisse"),
    };
  };
  const caP = partCaSetting(dansPeriode);
  const caPPrec = plagePrec ? partCaSetting((c) => c.jour && c.jour >= plagePrec[0] && c.jour <= plagePrec[1]) : null;
  // Part du Setting dans les calls bookes / presents : meme perimetre que la part du CA
  // (Closing + Rattrapage + calls via setter, filtres barre + rang), compte par JOUR DU RDV.
  // Un call est "du Setting" quand il est pris via setter (viaSetting). Annules inclus dans les bookes.
  const partCalls = (dansLaPlage) => {
    const dansPlage = closingsPerimetre.filter(dansLaPlage);
    const setting = dansPlage.filter((c) => estCallSetting(c) && duSetter(c));
    return {
      bookes: nbRdvClosing(dansPlage),
      bookesSetting: nbRdvClosing(setting),
      presents: somme(dansPlage, "present"),
      presentsSetting: somme(setting, "present"),
    };
  };
  const cP = partCalls(dansPeriode);
  const cPPrec = plagePrec ? partCalls((c) => c.jour && c.jour >= plagePrec[0] && c.jour <= plagePrec[1]) : null;
  // Etapes Closing du Setting : comptees PAR JOUR DU CALL (meme axe que la part du Setting, meme perimetre
  // closingsPerimetre), pas par cohorte de leads assignes. Un call via setter pris hier sur un lead assigne
  // la semaine derniere compte donc hier, comme dans « Part des calls bookes ».
  const appelsSetter = (dansLaPlage) => {
    const liste = closingsPerimetre.filter(
      (c) =>
        estCallSetting(c) &&
        dansLaPlage(c) &&
        duSetter(c)
    );
    return {
      closing: nbRdvClosing(liste),
      leadsCall: new Set(liste.filter((c) => !c.venteSeule).map((c) => c.contactId)).size,
      annules: liste.filter((c) => c.statut === "Annulé").length,
      annulesCloser: liste.filter(estAnnuleCloser).length,
      annulesProspect: liste.filter(estAnnuleProspect).length,
      conclus: liste.filter((c) => c.conclu).length,
      honores: liste.filter((c) => c.present).length,
      ventes: liste.filter((c) => c.vente).length,
      signatures: liste.filter((c) => c.venteSeule && c.signature).length,
      ca: somme(liste, "montant"),
      encaisse: somme(liste, "encaisse"),
    };
  };
  const cj = appelsSetter(dansPeriode);
  const ventesAcq = closingsPerimetre.filter(dansPeriode).filter((c) => c.vente).length;
  const ventesAcqPrec = plagePrec ? closingsPerimetre.filter((c) => c.jour && c.jour >= plagePrec[0] && c.jour <= plagePrec[1]).filter((c) => c.vente).length : null;
  const cjPrec = plagePrec ? appelsSetter((c) => c.jour && c.jour >= plagePrec[0] && c.jour <= plagePrec[1]) : null;
  const evj = (cle) => (cjPrec ? ecartDe(cj[cle], cjPrec[cle], "salesOutboundJour" + cle) : null);
  const ev = (cle) => (gPrec ? ecartDe(g[cle], gPrec[cle], "salesOutbound" + cle) : null);
  const ep = (actuel, precedent) => (gPrec && actuel !== null && precedent !== null ? ecartPoints(actuel, precedent) : null);

  // TRAITEMENT : opt-ins et no-shows / annulés à traiter sur la période vs vraiment traités (assigné + contacté).
  const traitement = (rows, dansLaPlage) => {
    const parContact = new Map();
    rows.forEach((r, i) => {
      if (!r.jour || !parFiltresBarre(r) || !dansLaPlage(r.jour)) return;
      const cle = r.contactId != null ? "c" + r.contactId : "l" + i;
      const traite = !!r.traite && (OUTBOUND_SETTER === "tout" || r.setter === OUTBOUND_SETTER);
      parContact.set(cle, parContact.get(cle) || traite);
    });
    const aTraiter = parContact.size;
    const traites = [...parContact.values()].filter(Boolean).length;
    return { aTraiter, traites, taux: ratio(traites, aTraiter) };
  };
  const enPlage = (j) => dansPeriode({ jour: j });
  const enPlagePrec = (j) => !!(plagePrec && j >= plagePrec[0] && j <= plagePrec[1]);
  const noShowsSeuls = SALES_NOSHOWS.filter((r) => r.type !== "annule");
  const annulesSeuls = SALES_NOSHOWS.filter((r) => r.type === "annule");
  const tOpt = traitement(SALES_OPTINS, enPlage);
  const tNs = traitement(SALES_NOSHOWS, enPlage);
  const tTot = { aTraiter: tOpt.aTraiter + tNs.aTraiter, traites: tOpt.traites + tNs.traites };
  tTot.taux = ratio(tTot.traites, tTot.aTraiter);
  const tOptPrec = plagePrec ? traitement(SALES_OPTINS, enPlagePrec) : null;
  const tNsPrec = plagePrec ? traitement(SALES_NOSHOWS, enPlagePrec) : null;
  const tTotPrec = tOptPrec ? { aTraiter: tOptPrec.aTraiter + tNsPrec.aTraiter, traites: tOptPrec.traites + tNsPrec.traites } : null;
  if (tTotPrec) tTotPrec.taux = ratio(tTotPrec.traites, tTotPrec.aTraiter);
  const nbNs = traitement(noShowsSeuls, enPlage).aTraiter;
  const nbAn = traitement(annulesSeuls, enPlage).aTraiter;
  // Lot a traiter (opt-ins + no-shows/annules), une ligne par contact ; chaque marche se lit en % du lot.
  const lot = (dansLaPlage, sources = [...SALES_OPTINS, ...SALES_NOSHOWS]) => {
    const parContact = new Map();
    sources.forEach((r, i) => {
      if (!r.jour || !parFiltresBarre(r) || !dansLaPlage(r.jour)) return;
      const cle = r.contactId != null ? "c" + r.contactId : "l" + i;
      const duSet = OUTBOUND_SETTER === "tout" || r.setter === OUTBOUND_SETTER;
      const cur = parContact.get(cle) || { assigne: false, traite: false, etat: "nouveau" };
      if (r.assigne && duSet) cur.assigne = true;
      if (r.traite && duSet) {
        cur.traite = true;
        if (r.etat === "issue" || (r.etat === "attente" && cur.etat !== "issue") || cur.etat === "nouveau") cur.etat = r.etat || "contacte";
      }
      parContact.set(cle, cur);
    });
    const v = [...parContact.values()];
    return {
      aTraiter: v.length,
      assignes: v.filter((x) => x.assigne || x.traite).length,
      traites: v.filter((x) => x.traite).length,
      issues: v.filter((x) => x.traite && x.etat === "issue").length,
      attente: v.filter((x) => x.traite && x.etat === "attente").length,
    };
  };
  const cibleTrait = document.getElementById("outbound-traitement");
  const ecartHtml = (e) => (e ? `<span class="st-ecart ${e.classe}">${e.texte}</span>` : "");
  const pct0 = (v) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)} %`);
  if (cibleTrait) {
    const L = lot(enPlage);
    const LPrec = plagePrec ? lot(enPlagePrec) : null;
    const etape = (cls, lib, sous, n, extra = "") =>
      `<div class="st-etape ${cls}"><div class="st-etape-lib">${lib}<small>${sous}</small></div><div class="st-barre"><i style="width:${L.aTraiter ? Math.max(n ? 2 : 0, (n / L.aTraiter) * 100) : 0}%"></i></div><div class="st-etape-val">${nombre(n)}<small>${cls === "base" ? "100 %" : pct0(ratio(n, L.aTraiter))}</small>${extra}</div></div>`;
    cibleTrait.innerHTML =
      `<div class="st-tags">
        <span class="st-tag fort">Taux de traitement <b>${pct0(L.aTraiter ? L.traites / L.aTraiter : null)}</b>${ecartHtml(LPrec && LPrec.aTraiter && L.aTraiter ? ecartPoints(L.traites / L.aTraiter, LPrec.traites / LPrec.aTraiter) : null)}</span>
        <span class="st-tag">Opt-ins <b>${nombre(tOpt.aTraiter)}</b></span>
        <span class="st-tag">No-shows <b>${nombre(nbNs)}</b></span>
        <span class="st-tag">Annulés <b>${nombre(nbAn)}</b></span>
      </div>` +
      etape("base", "À traiter", "opt-ins + no-shows + annulés", L.aTraiter, ecartHtml(LPrec ? ecartDe(L.aTraiter, LPrec.aTraiter, "traitTotA") : null)) +
      etape("", "Assignés à un setter", "pris en charge", L.assignes) +
      etape("", "Contactés", "assigné ET contacté = traité", L.traites) +
      etape("fin", "Issue renseignée", "Approved ou Rejected", L.issues) +
      etape("attente", "En attente", "Follow-Up ou Ghosting : à rappeler", L.attente) +
      `<div class="st-note">Les contactés restants (Contacted) sont en cours de qualification, sans issue ni attente. Reste à traiter : ${nombre(L.aTraiter - L.traites)}.</div>`;
  }

  // Trois blocs sans trou (3 / 4 / 6 cartes, chacun remplit sa ligne) :
  // etapes Setting, etapes Closing, puis taux de conversion + part du CA.
  document.getElementById(`${prefixeId}-cartes`).innerHTML = [
    carte("Leads assignés", nombre(g.assignes), "à un setter sur la période", ev("assignes")),
    carte("Leads contactés", nombre(g.contactes), "passés au moins par « Contacted »", ev("contactes")),
    carte("Contactés sans issue", nombre(g.sansIssue), `${nombre(g.followUps)} Follow-Up · ${nombre(g.ghostings)} Ghosting`, ev("sansIssue")),
    carte("Issues renseignées", nombre(g.issues), `${nombre(g.approuves)} approuvées · ${nombre(g.rejetes)} rejetées`, ev("issues")),
  ].join("");
  document.getElementById(`${prefixeId}-cartes-closing`).innerHTML = [
    carte("Calls bookés via setter", nombre(cj.closing), `sur ${nombre(cj.leadsCall)} leads · RDV dans la période`, evj("closing")),
    carte("Appels conclus", nombre(cj.conclus), "Honoré ou No-show (hors RDV encore à venir)", evj("conclus")),
    carte("Closing honorés", nombre(cj.honores), "calls via setter honorés sur la période", evj("honores")),
    carte("Ventes", nombre(cj.ventes), ["≥ 1 € encaissé sur ces calls", sousChiffre("Signatures", nombre(cj.signatures))].join("<br>"), evj("ventes")),
    carte("CA encaissé", euros(cj.encaisse), [sousChiffre("Contracté", euros(cj.ca)), "encaissé sur les contrats de ces calls"].join("<br>"), evj("encaisse")),
  ].join("");
  // Taux du Setting : cohorte des leads assignes sur la periode. La transfo ne compte que les leads
  // contactes qui ont un call (closingContacte), donc elle ne depasse jamais 100 %.
  document.getElementById(`${prefixeId}-taux-setting`).innerHTML = [
    carte("Taux de contact", pourcent(ratio(g.contactes, g.assignes)), g.assignes ? `${nombre(g.contactes)} contactés sur ${nombre(g.assignes)} assignés` : "—", ep(ratio(g.contactes, g.assignes), gPrec && ratio(gPrec.contactes, gPrec.assignes))),
    carte("Taux d'issue", pourcent(ratio(g.issues, g.contactes)), g.contactes ? `${nombre(g.issues)} issues sur ${nombre(g.contactes)} contactés` : "—", ep(ratio(g.issues, g.contactes), gPrec && ratio(gPrec.issues, gPrec.contactes))),
    carte("Taux de transfo", pourcent(ratio(g.closingContacte, g.contactes)), g.contactes ? `${nombre(g.closingContacte)} avec un call booké sur ${nombre(g.contactes)} contactés` : "—", ep(ratio(g.closingContacte, g.contactes), gPrec && ratio(gPrec.closingContacte, gPrec.contactes))),
  ].join("");
  // Meilleur jour (utilise par la courbe d'evolution) : jour d'assignation ayant donne le plus de leads contactes.
  const meilleurJourSetting = (liste) => {
    const parJourContact = {};
    liste.forEach((l) => {
      if (l.contacte && l.jour) parJourContact[l.jour] = (parJourContact[l.jour] || 0) + 1;
    });
    let m = null;
    Object.entries(parJourContact).forEach(([jour, n]) => {
      if (!m || n > m.n) m = { jour, n };
    });
    return m;
  };
  // Rythme du setter : un « jour travaille » = un jour ou le setter a fait passer au moins un lead a « Contacted » (date de contact).
  const joursTravaillesSetting = (liste) => new Set(liste.filter((l) => l.contacte && l.jourContacte).map((l) => `${l.setter}|${l.jourContacte}`));
  const parJourTravaille = (n, jours) => (jours ? (n / jours).toFixed(1).replace(".", ",") : "—");
  const jtSet = joursTravaillesSetting(leads);
  const jt = jtSet.size;
  const nbJoursCal = new Set([...jtSet].map((k) => k.split("|")[1])).size;
  const nbSetters = new Set([...jtSet].map((k) => k.split("|")[0])).size;
  const cibleRythmeSetting = document.getElementById(`${prefixeId}-rythme`);
  if (cibleRythmeSetting)
    cibleRythmeSetting.innerHTML = jt
      ? `<strong>Rythme</strong> : ${nombre(jt)} jour${jt > 1 ? "s" : ""} travaillé${jt > 1 ? "s" : ""} (cumul setters) · ${parJourTravaille(g.contactes, jt)} contactés / jour · ${parJourTravaille(g.issues, jt)} issues / jour · ${parJourTravaille(g.callsBookes, jt)} calls bookés / jour`
      : "<strong>Rythme</strong> : aucun lead contacté sur la période";

  // Reactivite : delai capture du lead -> 1er contact. Mediane (robuste aux leads oublies un week-end) + part des leads contactes sous un seuil.
  const mediane = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const dureeCourte = (min) => {
    if (min === null || min === undefined) return "—";
    const r = Math.round(min);
    if (r < 1) return "< 1 min";
    if (r < 60) return `${r} min`;
    if (r < 1440) return `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, "0")}`;
    return `${Math.floor(r / 1440)} j ${Math.round((r % 1440) / 60)} h`;
  };
  const reactivite = (liste) => {
    const d = liste.filter((l) => l.delaiMin !== null).map((l) => l.delaiMin);
    return {
      n: d.length,
      mediane: mediane(d),
      p1h: d.length ? d.filter((x) => x <= 60).length / d.length : null,
      p24h: d.length ? d.filter((x) => x <= 1440).length / d.length : null,
    };
  };
  const rea = reactivite(leads);
  const maintenant = Date.now();
  const nonContactes = leads.filter((l) => !l.contacte);
  const nonContactes24h = nonContactes.filter((l) => l.capteMs !== null && maintenant - l.capteMs > 86400000).length;
  // Process respecte : part des leads avec une issue qui sont passes par « Contacted » avant (regle : appeler d'abord, issue ensuite).
  // Mesure uniquement a partir de decembre 2026 (date de mise en place de la regle) : avant, « Date contacte » n'est pas fiable.
  const DEBUT_PROCESS = "2026-12-01";
  const leadsProc = leads.filter((l) => l.jour && l.jour >= DEBUT_PROCESS);
  const avecIssueProc = leadsProc.filter((l) => l.aIssueProcess);
  const sautes = avecIssueProc.filter((l) => !l.aPasseContacted);
  const rejetsDirects = leadsProc.filter((l) => l.rejetDirect).length;
  const parSetterProc = new Map();
  sautes.forEach((l) => {
    const nom = l.setter || "Non attribué";
    parSetterProc.set(nom, (parSetterProc.get(nom) || 0) + 1);
  });
  const pireSetter = [...parSetterProc.entries()].sort((a, b) => b[1] - a[1])[0];
  const procCarte = carte("Process respecté", avecIssueProc.length ? pourcent((avecIssueProc.length - sautes.length) / avecIssueProc.length) : "—", avecIssueProc.length ? `${nombre(sautes.length)} issue${sautes.length > 1 ? "s" : ""} sans « Contacted »${rejetsDirects ? ` (dont ${nombre(rejetsDirects)} rejet${rejetsDirects > 1 ? "s" : ""} direct${rejetsDirects > 1 ? "s" : ""})` : ""}${pireSetter && parSetterProc.size > 0 ? ` · à recadrer : ${pireSetter[0]}` : ""}` : "aucune issue depuis le 1er déc.", null);
  const cibleReaSetting = document.getElementById(`${prefixeId}-reactivite`);
  if (cibleReaSetting)
    cibleReaSetting.innerHTML = [
      carte("Délai médian capture → contact", dureeCourte(rea.mediane), rea.n ? `${nombre(rea.n)} leads mesurés` : "aucun lead mesurable", null),
      carte("Contactés en moins d'1 h", rea.n ? pourcent(rea.p1h) : "—", rea.n ? `${pourcent(rea.p24h)} en moins de 24 h` : "—", null),
      procCarte,
    ].join("");

  // Taux du cycle de vente : calls via setter dont le rendez-vous tombe sur la periode (meme axe que les cartes au-dessus).
  document.getElementById(`${prefixeId}-taux`).innerHTML = [
    carte("Taux d'annulation", pourcent(ratio(cj.annules, cj.closing)), cj.closing ? `${nombre(cj.annules)} annulés sur ${nombre(cj.closing)} calls bookés` + detailAnnulation(cj.annules, cj.annulesCloser, cj.annulesProspect) : "aucun call booké sur la période", cjPrec && ratio(cj.annules, cj.closing) !== null && ratio(cjPrec.annules, cjPrec.closing) !== null ? ecartPoints(ratio(cj.annules, cj.closing), ratio(cjPrec.annules, cjPrec.closing), true) : null),
    carte("Taux de show", pourcent(ratio(cj.honores, cj.conclus)), cj.conclus ? `${nombre(cj.honores)} honorés sur ${nombre(cj.conclus)} calls passés (calls de la période)` : "aucun call passé sur la période", ep(ratio(cj.honores, cj.conclus), cjPrec && ratio(cjPrec.honores, cjPrec.conclus))),
    carte("Taux de vente", pourcent(ratio(cj.ventes, cj.honores)), cj.honores ? `${nombre(cj.ventes)} vente${cj.ventes > 1 ? "s" : ""} sur ${nombre(cj.honores)} honoré${cj.honores > 1 ? "s" : ""} (calls de la période)` : "—", ep(ratio(cj.ventes, cj.honores), cjPrec && ratio(cjPrec.ventes, cjPrec.honores))),
  ].join("");
  const cartePoids = document.getElementById(`${prefixeId}-poids`);
  if (cartePoids) {
    const ligne = (lib, sous, set, tot, setPrec, totPrec, fmt, detail = "") => {
      const part = tot ? set / tot : null;
      const prec = totPrec ? setPrec / totPrec : null;
      return `<div class="st-poids-ligne"><div class="st-poids-lib">${lib}<small>${sous}</small></div><div class="st-barre"><i style="width:${part === null ? 0 : Math.max(set ? 1.5 : 0, part * 100)}%"></i></div><div class="st-poids-val">${pct0(part)}${ecartHtml(part !== null && prec !== null && plagePrec ? ecartPoints(part, prec) : null)}<small>${fmt(set)} sur ${fmt(tot)}${detail}</small></div></div>`;
    };
    cartePoids.innerHTML =
      ligne("Calls bookés", "dont via setter", cP.bookesSetting, cP.bookes, cPPrec && cPPrec.bookesSetting, cPPrec && cPPrec.bookes, nombre) +
      ligne("Calls honorés", "présents au rendez-vous", cP.presentsSetting, cP.presents, cPPrec && cPPrec.presentsSetting, cPPrec && cPPrec.presents, nombre) +
      ligne("Ventes", "contrats avec ≥ 1 € encaissé", cj.ventes, ventesAcq, cjPrec && cjPrec.ventes, ventesAcqPrec, nombre) +
      ligne("CA encaissé", "Closing + Rattrapage", caP.encSetting, caP.encTotal, caPPrec && caPPrec.encSetting, caPPrec && caPPrec.encTotal, euros, `<br>contracté : ${euros(caP.setting)} sur ${euros(caP.total)} (${pct0(caP.total ? caP.setting / caP.total : null)})`);
  }

  // Les sections « Devenir de la cohorte » et « Taux de conversion de la cohorte » ont été retirées de la vue
  // Performance : ces chiffres sont dans l'onglet Cycle de vente.

  const metriquesCourbe = {
      assignes: { libelleCourt: "Leads assignés", format: nombre },
      contactes: { libelleCourt: "Leads contactés", format: nombre },
      issues: { libelleCourt: "Issues renseignées", format: nombre },
      closing: { libelleCourt: "Calls bookés via setter", format: nombre },
      conclus: { libelleCourt: "Appels conclus", format: nombre },
      tAnnul: { libelleCourt: "Taux d'annulation", format: pourcent, decimal: true },
      honores: { libelleCourt: "Closing honorés", format: nombre },
      ventes: { libelleCourt: "Ventes", format: nombre },
      ca: { libelleCourt: "CA contracté", format: euros },
      encaisse: { libelleCourt: "CA encaissé", format: euros },
      tContact: { libelleCourt: "Taux de contact", format: pourcent, decimal: true },
      tIssue: { libelleCourt: "Taux d'issue", format: pourcent, decimal: true },
      tTransfo: { libelleCourt: "Taux de transfo", format: pourcent, decimal: true },
      tShow: { libelleCourt: "Taux de show", format: pourcent, decimal: true },
      tVente: { libelleCourt: "Taux de vente", format: pourcent, decimal: true },
      pBookes: { libelleCourt: "Part des calls bookés", format: pourcent, decimal: true },
      pPresents: { libelleCourt: "Part des présents", format: pourcent, decimal: true },
      pCa: { libelleCourt: "Part du CA encaissé", format: pourcent, decimal: true },
      pCaC: { libelleCourt: "Part du CA contracté", format: pourcent, decimal: true },
      leadsParCall: { libelleCourt: "Leads pour 1 call booké", format: nombre },
      leadsParVente: { libelleCourt: "Leads pour 1 vente", format: nombre },
      meilleurJour: { libelleCourt: "Meilleur jour (leads contactés)", format: nombre },
      tLeadCall: { libelleCourt: "Lead → call booké", format: pourcent, decimal: true },
      joursTravailles: { libelleCourt: "Jours travaillés", format: nombre },
      contactesJour: { libelleCourt: "Leads contactés / jour travaillé", format: (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",")), decimal: true },
      issuesJour: { libelleCourt: "Issues / jour travaillé", format: (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",")), decimal: true },
      callsJour: { libelleCourt: "Calls bookés / jour travaillé", format: (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ",")), decimal: true },
      delaiMedian: { libelleCourt: "Délai médian capture → contact", format: dureeCourte, decimal: true },
      pct1h: { libelleCourt: "Contactés en moins d'1 h", format: pourcent, decimal: true },
      pct24h: { libelleCourt: "Contactés en moins de 24 h", format: pourcent, decimal: true },
  };

  // Courbe de la vue Performance : tout en cohorte (jour d'assignation du lead).
  courbeKpiPage("kpi-setting", {
    defaut: "assignes",
    comparer: true,
    comparables: {
      assignes: ["tContact"],
      contactes: ["tIssue"],
      issues: ["tTransfo"],
      tContact: ["assignes", "pct1h", "delaiMedian"],
      tIssue: ["contactes", "contactesJour"],
      tTransfo: ["issues", "issuesJour", "delaiMedian"],
      joursTravailles: ["tContact", "tIssue"],
      contactesJour: ["tContact", "tIssue"],
      issuesJour: ["tTransfo", "leadsParCall"],
      callsJour: ["tLeadCall", "leadsParVente"],
      leadsParCall: ["issuesJour", "delaiMedian"],
      leadsParVente: ["pct1h", "tTransfo"],
      meilleurJour: ["tContact"],
      tLeadCall: ["callsJour", "pct1h", "delaiMedian"],
      delaiMedian: ["tContact", "tLeadCall", "tTransfo"],
      pct1h: ["tContact", "tLeadCall"],
      pct24h: ["tContact"],
    },
    groupes: [
      ["Travail du setter", ["assignes", "contactes", "issues"]],
      ["Taux du Setting", ["tContact", "tIssue", "tTransfo"]],
      ["Rythme du setter", ["joursTravailles", "contactesJour", "issuesJour", "callsJour"]],
      ["Efficacité", ["leadsParCall", "leadsParVente", "meilleurJour", "tLeadCall"]],
      ["Réactivité", ["delaiMedian", "pct1h", "pct24h"]],
    ],
    metriques: metriquesCourbe,
    jours: leads.map((l) => l.jour),
    calcul: (cle, b) => {
      const bloc = leads.filter((l) => dansBloc(l.jour, b));
      const a = agreger(bloc);
      const jtBloc = joursTravaillesSetting(bloc).size;
      switch (cle) {
        case "joursTravailles": return jtBloc || null;
        case "contactesJour": return jtBloc ? a.contactes / jtBloc : null;
        case "issuesJour": return jtBloc ? a.issues / jtBloc : null;
        case "callsJour": return jtBloc ? a.callsBookes / jtBloc : null;
        case "delaiMedian": return reactivite(bloc).mediane;
        case "pct1h": return reactivite(bloc).p1h;
        case "pct24h": return reactivite(bloc).p24h;
        case "leadsParCall": return a.callsBookes > 0 ? Math.round(a.assignes / a.callsBookes) : null;
        case "leadsParVente": return a.ventes > 0 ? Math.round(a.assignes / a.ventes) : null;
        case "meilleurJour": { const m = meilleurJourSetting(bloc); return m ? m.n : null; }
        case "tLeadCall": return ratio(a.closingLeads, a.assignes);
        case "tContact": return ratio(a.contactes, a.assignes);
        case "tIssue": return ratio(a.issues, a.contactes);
        case "tTransfo": return ratio(a.closingContacte, a.contactes);
        case "closing": return a.callsBookes;
        case "conclus": return a.conclu;
        case "honores": return a.present;
        case "ventes": return a.callsVentes;
        case "tAnnul": return ratio(a.annules, a.callsBookes);
        case "tShow": return ratio(a.present, a.conclu);
        case "tVente": return ratio(a.callsVentes, a.present);
        default: return a[cle];
      }
    },
  });

  // Courbe du bloc 1 : poids du Setting (par jour du RDV).
  courbeKpiPage("kpi-setting-poids", {
    defaut: "pBookes",
    comparer: true,
    compagnons: { pCa: "pCaC" },
    groupes: [["Poids du Setting", ["pBookes", "pPresents", "pCa", "pCaC"]]],
    metriques: metriquesCourbe,
    jours: closingsPerimetre.filter(dansPeriode).map((c) => c.jour),
    calcul: (cle, b) => {
      const dansCall = (c) => dansBloc(c.jour, b);
      if (cle === "pCa") { const c = partCaSetting(dansCall); return ratio(c.encSetting, c.encTotal); }
      if (cle === "pCaC") { const c = partCaSetting(dansCall); return ratio(c.setting, c.total); }
      const c = partCalls(dansCall);
      return cle === "pBookes" ? ratio(c.bookesSetting, c.bookes) : ratio(c.presentsSetting, c.presents);
    },
  });

  // Courbe du bloc 2 : ce qu'il y avait a traiter et ce qui l'a ete (par jour de capture / de RDV manque).
  const metriquesTrait = {
    tTraitement: { libelleCourt: "Taux de traitement", format: pourcent, decimal: true },
    aTraiter: { libelleCourt: "À traiter (opt-ins + no-shows + annulés)", format: nombre },
    traites: { libelleCourt: "Traités", format: nombre },
    optA: { libelleCourt: "Opt-ins à traiter", format: nombre },
    optT: { libelleCourt: "Opt-ins traités", format: nombre },
    tOpt: { libelleCourt: "Taux de traitement des opt-ins", format: pourcent, decimal: true },
    nsA: { libelleCourt: "No-shows / annulés à traiter", format: nombre },
    nsT: { libelleCourt: "No-shows / annulés traités", format: nombre },
    tNs: { libelleCourt: "Taux de traitement des no-shows / annulés", format: pourcent, decimal: true },
  };
  courbeKpiPage("kpi-setting-traitement", {
    defaut: "tTraitement",
    comparer: true,
    comparables: {
      tTraitement: ["aTraiter"],
      aTraiter: ["tTraitement"],
      traites: [],
      tOpt: ["optA"],
      optA: ["tOpt"],
      optT: [],
      tNs: ["nsA"],
      nsA: ["tNs"],
      nsT: [],
    },
    groupes: [
      ["Global", ["tTraitement", "aTraiter", "traites"]],
      ["Opt-ins", ["tOpt", "optA", "optT"]],
      ["No-shows / annulés", ["tNs", "nsA", "nsT"]],
    ],
    metriques: metriquesTrait,
    jours: [...SALES_OPTINS, ...SALES_NOSHOWS].filter((r) => r.jour && parFiltresBarre(r) && enPlage(r.jour)).map((r) => r.jour),
    calcul: (cle, b) => {
      const dansB = (j) => dansBloc(j, b);
      const o = lot(dansB, SALES_OPTINS);
      const n = lot(dansB, SALES_NOSHOWS);
      const t = { aTraiter: o.aTraiter + n.aTraiter, traites: o.traites + n.traites };
      switch (cle) {
        case "tTraitement": return ratio(t.traites, t.aTraiter);
        case "aTraiter": return t.aTraiter;
        case "traites": return t.traites;
        case "optA": return o.aTraiter;
        case "optT": return o.traites;
        case "tOpt": return ratio(o.traites, o.aTraiter);
        case "nsA": return n.aTraiter;
        case "nsT": return n.traites;
        case "tNs": return ratio(n.traites, n.aTraiter);
        default: return null;
      }
    },
  });

  // Courbe de la vue Cycle de vente : calls via setter par JOUR DU CALL.
  courbeKpiPage("kpi-setting-cycle", {
    defaut: "closing",
    comparer: true,
    comparables: {
      closing: ["tShow", "tVente"],
      conclus: [],
      honores: ["encaisse"],
      ventes: [],
      encaisse: ["honores", "pCa"],
      ca: ["honores"],
      tAnnul: ["tShow"],
      tShow: ["tAnnul", "tVente"],
      tVente: ["tShow", "encaisse"],
      pBookes: ["pPresents"],
      pPresents: ["pBookes", "pCa"],
      pCa: ["pPresents", "encaisse"],
      pCaC: [],
    },
    compagnons: { encaisse: "ca", pCa: "pCaC" },
    groupes: [
      ["Calls via setter", ["closing", "conclus", "honores", "ventes", "encaisse", "ca"]],
      ["Taux du cycle de vente", ["tAnnul", "tShow", "tVente"]],
      ["Poids du Setting", ["pBookes", "pPresents", "pCa", "pCaC"]],
    ],
    metriques: metriquesCourbe,
    jours: closingsPerimetre.filter(dansPeriode).map((c) => c.jour),
    calcul: (cle, b) => {
      const dansCall = (c) => dansBloc(c.jour, b);
      switch (cle) {
        case "tShow": { const j = appelsSetter(dansCall); return ratio(j.honores, j.conclus); }
        case "tVente": { const j = appelsSetter(dansCall); return ratio(j.ventes, j.honores); }
        case "tAnnul": { const j = appelsSetter(dansCall); return ratio(j.annules, j.closing); }
        case "closing": case "conclus": case "honores": case "ventes": case "ca": case "encaisse": return appelsSetter(dansCall)[cle];
        case "pBookes": { const c = partCalls(dansCall); return ratio(c.bookesSetting, c.bookes); }
        case "pPresents": { const c = partCalls(dansCall); return ratio(c.presentsSetting, c.presents); }
        case "pCa": { const c = partCaSetting(dansCall); return ratio(c.encSetting, c.encTotal); }
        case "pCaC": { const c = partCaSetting(dansCall); return ratio(c.setting, c.total); }
        default: return null;
      }
    },
  });

  entonnoir(
    `${prefixeId}-entonnoir`,
    [
      { nom: "Setter assigné", cle: "assignes" },
      { nom: "Lead contacté", cle: "contactes" },
      { nom: "Issue renseignée", cle: "issues" },
      { nom: "Call booké via setter", cle: "closing" },
      { nom: "Closing honoré", cle: "honores" },
      { nom: "Vente", cle: "ventes" },
    ],
    // Étapes Closing comptées PAR JOUR DU CALL (cj), comme les cartes et la page Closing ;
    // les 3 premières restent la cohorte des leads assignés sur la période.
    [g.assignes, g.contactes, g.issues, cj.leadsCall, cj.honores, cj.ventes],
    null,
    [null, g.assignes, g.contactes, g.issues, cj.leadsCall, cj.honores],
    null
  );

  const parSetter = {};
  leads.forEach((l) => {
    const n = l.setter || "Non renseigné";
    (parSetter[n] = parSetter[n] || []).push(l);
  });
  const lignesSetter = Object.entries(parSetter)
    .map(([nom, liste]) => [nom, agreger(liste)])
    .sort((a, b) => b[1].assignes - a[1].assignes);

  const couleurSetter = Object.fromEntries(lignesSetter.map(([nom], i) => [nom, PALETTE[i % PALETTE.length]]));
  // Camemberts : utiles seulement a partir de 2 setters actifs (avec un seul, ce serait un disque plein).
  const cibleCam = document.getElementById(`${prefixeId}-camemberts`);
  if (cibleCam) {
    const actifs = lignesSetter.filter(([, p]) => p.assignes > 0).length;
    cibleCam.style.display = actifs > 1 ? "" : "none";
    if (actifs > 1) {
      cibleCam.innerHTML = [
        disque("Leads assignés par setter", lignesSetter.filter(([, p]) => p.assignes > 0).map(([nom, p]) => [nom, p.assignes, couleurSetter[nom]]), nombre),
        disque("Contactés par setter", lignesSetter.filter(([, p]) => p.contactes > 0).map(([nom, p]) => [nom, p.contactes, couleurSetter[nom]]), nombre),
        disque("Calls bookés via setter, par setter", lignesSetter.filter(([, p]) => p.closing > 0).map(([nom, p]) => [nom, p.closing, couleurSetter[nom]]), nombre),
        disque("Ventes par setter", lignesSetter.filter(([, p]) => p.ventes > 0).map(([nom, p]) => [nom, p.ventes, couleurSetter[nom]]), nombre),
        disque("CA encaissé par setter", lignesSetter.filter(([, p]) => (p.encaisse || 0) > 0).map(([nom, p]) => [nom, p.encaisse, couleurSetter[nom]]), euros),
      ].join("");
      brancherSurvol(cibleCam);
    }
  }

  // Meme re-armement de l'animation d'entree que vueSalesClosing, sinon les sections disparaissent apres un clic sur le toggle du classement.
  const cibleVue = document.getElementById("vue-sales-setting");
  if (cibleVue) {
    brancherInfobulles(cibleVue);
    cibleVue.querySelectorAll(".rv").forEach((e) => e.classList.remove("on"));
    requestAnimationFrame(() => apparitions(cibleVue));
  }
}


/* ------------------------------------------------------------------ */
/*  Sales Team — Préqualif                                             */
/* ------------------------------------------------------------------ */

// Setter préqualif (Simon) : appelle chaque call booké dans les 10 min pour le confirmer. Sa préqualif est horodatée par son
// assignation iClosed (Make 7687396 -> « Date préqualif » sur la ligne CALL BOOKED). Tout est une cohorte par jour de PRISE du call,
// sur les vrais bookings (hors lignes SETTER-), depuis la 1re préqualif enregistrée (avant, personne ne préqualifiait : « jamais appelé » serait faux).
const PREQUALIF_TARIF = 10; // € par call présent
const PREQUALIF_OBJECTIF = 100; // calls présents dans le mois : on revalorise la commission ou on ajoute un bonus
const PREQUALIF_DELAI_MIN = 10;
let PREQUALIF_SETTER = "tout"; // toggle setter préqualif (« tout » = tous)

function vuePrequalif() {
  if (!document.getElementById("prequalif-cartes")) return;

  const mediane = (a) => {
    if (!a.length) return null;
    const t = [...a].sort((x, y) => x - y);
    const m = Math.floor(t.length / 2);
    return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
  };
  const duree = (min) => {
    if (min === null || min === undefined) return "—";
    const r = Math.round(min);
    if (r < 1) return "< 1 min";
    if (r < 60) return `${r} min`;
    if (r < 1440) return `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, "0")}`;
    return `${Math.floor(r / 1440)} j ${Math.round((r % 1440) / 60)} h`;
  };

  // Périmètre du setter préqualif : hors calls venus du cold call (utm_medium cold_call) et hors calls de leads
  // travaillés par un setter du Setting (Yacine) : il ne peut pas les préqualifier, ils fausseraient volumes et taux de traitement.
  const reels = SALES_CALLS.filter(
    (c) =>
      c.bookingReel && c.prisLeIso && c.contactId != null && natureCall(c) !== null && c.rangR === 1 && parFiltresBarre(c) &&
      !c.coldCall && origineCall(c) !== "setter"
  );
  const debut =reels.filter((c) => c.datePrequalif).map((c) => c.jourPris).sort()[0] || null;
  // Toggle setter : un setter choisi => ses calls préqualifiés + les calls jamais préqualifiés. Les calls préqualifiés par un autre setter sortent du périmètre.
  const settersPreq = [...new Set(reels.filter((c) => c.prequalifiePar).map((c) => c.prequalifiePar))].sort();
  brancherSalesToggle("prequalif-filtre", settersPreq, () => PREQUALIF_SETTER, (v) => (PREQUALIF_SETTER = v), vuePrequalif);
  const base = reels.filter(
    (c) => debut && c.jourPris >= debut && (PREQUALIF_SETTER === "tout" || !c.datePrequalif || c.prequalifiePar === PREQUALIF_SETTER)
  );
  const periode = base.filter((c) => dansPeriode({ jour: c.jourPris }));
  const plagePrec = plagePrecedente();
  const precedente = plagePrec ? base.filter((c) => c.jourPris && c.jourPris >= plagePrec[0] && c.jourPris <= plagePrec[1]) : null;

  // VENTES : meme regle que les pages Closing et Setting. Une vente = un contrat avec au moins 1 € encaisse, datee a la signature
  // (lignes « venteSeule » de SALES_CLOSING_ROWS). Ici : les ventes des contacts qui ont ete préqualifiés, toutes dates de prise confondues.
  const contactsPreq = new Set(base.filter((c) => c.datePrequalif).map((c) => c.contactId));
  const ventesDe = (test) => {
    const l = SALES_CLOSING_ROWS.filter((r) => r.venteSeule && r.contactId != null && contactsPreq.has(r.contactId) && test(r.jour));
    return { n: somme(l, "vente"), signatures: l.filter((r) => r.signature).length, ca: somme(l, "montant"), encaisse: somme(l, "encaisse") };
  };
  const vPeriode = ventesDe((j) => dansPeriode({ jour: j }));
  const vPrec = plagePrec ? ventesDe((j) => j && j >= plagePrec[0] && j <= plagePrec[1]) : null;

  const maintenant = Date.now();
  const agreger = (liste) => {
    const annules = liste.filter((c) => c.statut === "Annulé");
    const actifs = liste.filter((c) => c.statut !== "Annulé");
    const preq = liste.filter((c) => c.datePrequalif);
    const preqActifs = actifs.filter((c) => c.datePrequalif);
    // Un call pris il y a moins de 10 min n'est pas encore « en retard » : on ne le compte pas parmi les calls à traiter.
    // Règle simple : un call assigné au setter préqualif compte comme préqualifié, même s'il a été annulé ensuite.
    // Seuls les annulés jamais préqualifiés sortent des calls à traiter.
    const mesurables = liste.filter((c) => c.datePrequalif || (c.statut !== "Annulé" && maintenant - Date.parse(c.prisLeIso) > PREQUALIF_DELAI_MIN * 60000));
    const jamais = mesurables.filter((c) => !c.datePrequalif);
    const delais = preq.map((c) => (Date.parse(c.datePrequalif) - Date.parse(c.prisLeIso)) / 60000).filter((x) => isFinite(x)).map((x) => Math.max(0, x));
    const sous10 = delais.filter((x) => x <= PREQUALIF_DELAI_MIN).length;
    const nonPreq = liste.filter((c) => !c.datePrequalif);
    const stats = (l) => {
      const conclus = somme(l, "conclu");
      const presents = somme(l, "present");
      return { n: l.length, annules: l.filter((c) => c.statut === "Annulé").length, conclus, presents };
    };
    return {
      bookes: liste.length,
      annules: annules.length,
      annulesSansPreq: annules.filter((c) => !c.datePrequalif).length,
      preq: preq.length,
      delais,
      sous10,
      mesurables: mesurables.length,
      traites: mesurables.filter((c) => c.datePrequalif).length,
      jamais: jamais.length,
      presents: somme(preq, "present"),
      conclus: somme(preq, "conclu"),
      sp: stats(preq),
      sn: stats(nonPreq),
    };
  };
  const a = agreger(periode);
  const aPrec = precedente ? agreger(precedente) : null;
  const ep = (x, y, baisseBonne) => (x !== null && y !== null ? ecartPoints(x, y, baisseBonne) : null);
  const tTrait = (g) => ratio(g.traites, g.mesurables);
  const pctSous10 = (g) => ratio(g.sous10, g.delais.length);
  const pctApres1h = (g) => ratio(g.delais.filter((x) => x > 60).length, g.delais.length);

  const cibleCartes = document.getElementById("prequalif-cartes");
  const cibleRea = document.getElementById("prequalif-reactivite");
  const cibleImpact = document.getElementById("prequalif-impact");
  const cibleCycle = document.getElementById("prequalif-cycle");
  const vide = "aucune préqualif enregistrée pour l'instant (le setter préqualif s'assigne le contact dans iClosed)";

  if (!debut) {
    cibleCartes.innerHTML = carte("Préqualif", "—", vide, null);
    [cibleRea, cibleImpact, cibleCycle, document.getElementById("prequalif-remu")].forEach((e) => e && (e.innerHTML = ""));
    return;
  }

  cibleCartes.innerHTML = [
    carte("Calls bookés", nombre(a.bookes), `calls pris sur la période depuis le ${jourCourt(debut)} : ${nombre(a.preq)} préqualifié${a.preq > 1 ? "s" : ""} + ${nombre(a.annulesSansPreq)} annulé${a.annulesSansPreq > 1 ? "s" : ""} sans préqualif${a.bookes - a.preq - a.annulesSansPreq > 0 ? ` + ${nombre(a.bookes - a.preq - a.annulesSansPreq)} pas encore traité${a.bookes - a.preq - a.annulesSansPreq > 1 ? "s" : ""}` : ""}`, aPrec && aPrec.bookes ? { classe: "stable", texte: `${nombre(aPrec.bookes)} sur la période précédente` } : null),
    carte("Calls préqualifiés", nombre(a.preq), a.bookes ? `${pourcent(ratio(a.preq, a.bookes))} des calls bookés` : "—", null),
    carte("% de traitement", a.mesurables ? pourcent(tTrait(a)) : "—", a.mesurables ? `${nombre(a.traites)} préqualifiés sur ${nombre(a.mesurables)} calls à traiter (annulés jamais préqualifiés exclus)` : "aucun call à traiter sur la période", aPrec && aPrec.mesurables ? ep(tTrait(a), tTrait(aPrec)) : null),
    carte("Calls jamais appelés", nombre(a.jamais), a.mesurables ? `${pourcent(ratio(a.jamais, a.mesurables))} des calls à traiter (non annulés, plus de ${PREQUALIF_DELAI_MIN} min après la prise)` : "—", aPrec && aPrec.mesurables ? ep(ratio(a.jamais, a.mesurables), ratio(aPrec.jamais, aPrec.mesurables), true) : null),
  ].join("");

  cibleRea.innerHTML = [
    carte("Délai médian de préqualif", duree(mediane(a.delais)), a.delais.length ? `${nombre(a.delais.length)} calls préqualifiés (prise du call → assignation iClosed)` : "aucun call préqualifié sur la période", null),
    carte(`Préqualifiés en moins de ${PREQUALIF_DELAI_MIN} min`, a.delais.length ? pourcent(pctSous10(a)) : "—", a.delais.length ? `${nombre(a.sous10)} sur ${nombre(a.delais.length)} appelés dans les ${PREQUALIF_DELAI_MIN} min qui suivent la prise` : "—", aPrec && aPrec.delais.length ? ep(pctSous10(a), pctSous10(aPrec)) : null),
    carte("Délai le plus long", a.delais.length ? duree(Math.max(...a.delais)) : "—", a.delais.length ? "le call préqualifié le plus tardivement sur la période" : "—", null),
    carte("Préqualifiés après 1 h", a.delais.length ? pourcent(pctApres1h(a)) : "—", a.delais.length ? `${nombre(a.delais.filter((x) => x > 60).length)} sur ${nombre(a.delais.length)} préqualifiés plus d'1 h après la prise` : "—", aPrec && aPrec.delais.length ? ep(pctApres1h(a), pctApres1h(aPrec), true) : null),
  ].join("");

  // Impact : barres preqalifies vs non preqalifies + phrase de verdict (ecart en points).
  // Les calls préqualifiés de la période face à une référence figée : tous les calls tenus AVANT la mise en place de la préqualif
  // (premier call préqualifié = `debut`). Quand tous les calls sont préqualifiés, il n'y a plus de « non préqualifiés » à comparer.
  // 3 KPI, mêmes définitions que la page Closing : show-up global = présents / prévus passés (annulés inclus),
  // taux de closing = ventes / présents, performance funnel = ventes / prévus passés.
  // Ventes = contrats (≥ 1 € encaissé) des contacts de la cohorte, toutes dates de signature confondues.
  // Périmètre : mêmes calls que la page Closing en mode « Tous » (Closing + Rattrapage, quel que soit le moyen de booking : « Setting » n'est qu'un moyen).
  // Fenêtre : si une période est choisie, même durée que celle-ci, juste avant le premier call préqualifié ; sinon tout l'historique.
  const debutRef = (() => {
    if (!DEBUT || !FIN) return null;
    const duree = Math.round((enDate(FIN) - enDate(DEBUT)) / JOUR_MS) + 1;
    return enIso(new Date(enDate(debut) - duree * JOUR_MS));
  })();
  const historique = SALES_CALLS.filter(
    (c) =>
      c.bookingReel &&
      c.contactId != null &&
      natureCall(c) !== null &&
      c.rangR === 1 &&
      c.jour &&
      c.jour < debut &&
      (!debutRef || c.jour >= debutRef) &&
      !c.datePrequalif &&
      parFiltresBarre(c)
  );
  const statsImp = (l) => {
    const passes = l.filter((c) => c.jour && c.jour < AUJOURDHUI);
    const ids = new Set(l.map((c) => c.contactId));
    const ventes = somme(SALES_CLOSING_ROWS.filter((r) => r.venteSeule && r.contactId != null && ids.has(r.contactId)), "vente");
    const presents = somme(passes, "present");
    const conclus = somme(passes, "conclu");
    // Annulation : un call peut être annulé bien avant sa date, donc on compte tous les calls bookés de la cohorte (passés ou à venir).
    const annulesTous = l.filter((c) => c.statut === "Annulé").length;
    return {
      tous: l.length,
      annulesTous,
      prevus: passes.length,
      presents,
      conclus,
      ventes,
      annulation: ratio(annulesTous, l.length),
      show: ratio(presents, conclus),
      closing: ratio(ventes, presents),
      presence: ratio(presents, passes.length),
      perf: ratio(ventes, passes.length),
    };
  };
  // Cohorte de la section Impact : par jour du CALL (c.jour), comme la page Closing, pour que les taux soient comparables.
  // (Le reste de la page reste en cohorte par jour de PRISE : c'est le travail du setter.) Par jour de prise, les calls pas encore
  // passés manquaient à la cohorte et gonflaient le taux de show des préqualifiés.
  const impPreq = reels.filter((c) => c.datePrequalif && c.jour && (PREQUALIF_SETTER === "tout" || c.prequalifiePar === PREQUALIF_SETTER));
  const periodeImp = impPreq.filter((c) => dansPeriode({ jour: c.jour }));
  const iP = statsImp(periodeImp);
  const iH = statsImp(historique);
  const pts = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x * 100))} point${Math.abs(Math.round(x * 100)) > 1 ? "s" : ""}`;
  const SEUIL_IMP = 30; // calls minimum dans la base d'un taux avant de le juger
  const detailImp = (st, cle) => {
    if (cle === "annulation") return st.tous ? `${nombre(st.annulesTous)} annulés sur ${nombre(st.tous)} calls bookés` : "aucun call";
    if (cle === "show") return st.conclus ? `${nombre(st.presents)} présents sur ${nombre(st.conclus)} conclus` : "aucun call conclu pour l'instant";
    if (cle === "closing") return st.presents ? `${nombre(st.ventes)} ventes sur ${nombre(st.presents)} présents` : "aucun présent pour l'instant";
    if (cle === "presence") return st.prevus ? `${nombre(st.presents)} présents sur ${nombre(st.prevus)} prévus passés` : "aucun call passé pour l'instant";
    return st.prevus ? `${nombre(st.ventes)} ventes sur ${nombre(st.prevus)} prévus passés` : "aucun call passé pour l'instant";
  };
  // [clé, nom, formulation du verdict, true si une baisse est une bonne chose]
  const kpisImpEtapes = [
    ["annulation", "Taux d'annulation", "d'annulation", true],
    ["show", "Taux de show", "de show", false],
    ["closing", "Taux de conversion", "de conversion", false],
  ];
  const kpisImpGlobal = [
    ["presence", "Taux de présence global", "de présence globale", false],
    ["perf", "Performance funnel", "de performance funnel", false],
  ];
  const phrases = [];
  const ecarts = [];
  const largeurImp = (v) => (v === null ? 0 : Math.max(2, Math.round(v * 100)));
  const carteImp = ([cle, nom, suite, baisseBonne]) => {
    const p = iP[cle];
    const h = iH[cle];
    const d = p !== null && h !== null ? p - h : null;
    let chip = `<span class="pq-chip neutre">pas encore de recul</span>`;
    // Fiabilité : en dessous de SEUIL_IMP calls dans la base du taux, l'écart est du bruit : on l'affiche en neutre et on le laisse hors du verdict.
    const nBase = { annulation: iP.tous, show: iP.conclus, closing: iP.presents, presence: iP.prevus, perf: iP.prevus }[cle] || 0;
    if (d !== null) {
      const nul = Math.round(Math.abs(d) * 100) === 0;
      const mieux = baisseBonne ? d <= 0 : d >= 0;
      if (nBase < SEUIL_IMP) {
        chip = `<span class="pq-chip neutre">${nul ? "identique" : pts(d)} · trop peu de données (${nombre(nBase)}/${SEUIL_IMP})</span>`;
      } else {
        chip = `<span class="pq-chip ${nul ? "neutre" : mieux ? "bon" : "mauvais"}">${nul ? "identique" : pts(d)} · ${nombre(nBase)} calls</span>`;
        ecarts.push(baisseBonne ? -d : d);
        phrases.push(nul ? `ne change pas le taux ${suite}` : `${mieux ? "améliore" : "dégrade"} le taux ${suite} de ${pts(Math.abs(d)).replace(/^[+−]/, "")}`);
      }
    }
    return `<div class="pq-kpi">
      <div class="pq-kpi-nom">${nom}</div>
      <div class="pq-kpi-val"><b>${p === null ? "—" : pourcent(p)}</b>${chip}</div>
      <div class="pq-kpi-ligne preq"><div class="st-barre"><i style="width:${largeurImp(p)}%"></i></div><small>Préqualifiés · ${detailImp(iP, cle)}</small></div>
      <div class="pq-kpi-ligne non"><div class="st-barre"><i style="width:${largeurImp(h)}%"></i></div><small>Avant préqualif · ${h === null ? "—" : pourcent(h)} · ${detailImp(iH, cle)}</small></div>
    </div>`;
  };
  const grilleEtapes = kpisImpEtapes.map(carteImp).join("");
  const grilleGlobal = kpisImpGlobal.map(carteImp).join("");
  const bonne = ecarts.length ? ecarts.filter((x) => x >= 0).length >= ecarts.length / 2 : true;
  const premierCall = base.filter((c) => c.datePrequalif && c.jour).map((c) => c.jour).sort()[0];
  const verdictImp = phrases.length
    ? `<div class="pq-verdict ${bonne ? "bon" : "mauvais"}">La préqualif ${phrases.join(", ")}.</div>`
    : `<div class="pq-verdict neutre">Pas encore de verdict : ${premierCall && premierCall >= AUJOURDHUI ? `le premier call préqualifié a lieu le ${jourCourt(premierCall)}` : "trop peu de calls préqualifiés tenus"}. Un taux n'entre dans le verdict qu'à partir de ${SEUIL_IMP} calls dans sa base (la référence est calculée sur les R1 tenus avant le ${jourCourt(debut)}, mise en place de la préqualif).</div>`;
  cibleImpact.innerHTML =
    `<div class="pq-groupe-titre">Étape par étape</div><div class="pq-grille c3">${grilleEtapes}</div>` +
    `<div class="pq-groupe-titre">Résultat global</div><div class="pq-grille c2">${grilleGlobal}</div>` +
    verdictImp;

  cibleCycle.innerHTML = [
    carte("Calls conclus préqualifiés", nombre(a.conclus), a.preq ? `${nombre(a.presents)} présents + ${nombre(a.conclus - a.presents)} no-show, sur ${nombre(a.preq)} préqualifiés` : "—", aPrec ? { classe: "stable", texte: `${nombre(aPrec.conclus)} sur la période précédente` } : null),
    carte("Calls présents préqualifiés", nombre(a.presents), a.conclus ? `${pourcent(ratio(a.presents, a.conclus))} de show-up sur ${nombre(a.conclus)} conclus` : "—", aPrec ? { classe: "stable", texte: `${nombre(aPrec.presents)} sur la période précédente` } : null),
    carte("Ventes", nombre(vPeriode.n), (a.presents ? `${pourcent(ratio(vPeriode.n, a.presents))} de closing sur les présents préqualifiés · contrat avec au moins 1 € encaissé, daté à la signature` : "contrat avec au moins 1 € encaissé, daté à la signature") + `<br>${sousChiffre("Signatures", nombre(vPeriode.signatures))}`, vPrec && aPrec && aPrec.presents && a.presents ? ep(ratio(vPeriode.n, a.presents), ratio(vPrec.n, aPrec.presents)) : null),
    carte("CA encaissé", euros(vPeriode.encaisse), vPeriode.ca ? `${pourcent(ratio(vPeriode.encaisse, vPeriode.ca))} du CA contracté` : "—", null),
  ].join("");

  // Rémunération : mois en cours, par jour du call. Estimation (voir la note de la page).
  const cibleRemu = document.getElementById("prequalif-remu");
  if (cibleRemu) {
    const mois = new Date().toISOString().slice(0, 7);
    const duMois = SALES_CALLS.filter((c) => c.prequalifiePar && c.jour && c.jour.slice(0, 7) === mois && c.present && ["Closing", "Rattrapage", "Setting"].includes(c.typeAppel));
    const nbMois = somme(duMois, "present");
    const reste = Math.max(0, PREQUALIF_OBJECTIF - nbMois);
    cibleRemu.innerHTML = [
      carte("Calls présents ce mois", `${nombre(nbMois)} / ${PREQUALIF_OBJECTIF}`, reste ? `encore ${nombre(reste)} calls présents pour revaloriser la commission` : "objectif atteint : on revalorise ou on ajoute un bonus", null),
      carte("Gain du mois", euros(nbMois * PREQUALIF_TARIF), `${euros(PREQUALIF_TARIF)} par call présent, sans bonus pour l'instant`, null),
      carte("Progression vers l'objectif", pourcent(Math.min(1, nbMois / PREQUALIF_OBJECTIF)), `${nombre(nbMois)} calls présents sur ${PREQUALIF_OBJECTIF}`, null),
      carte("Rythme nécessaire", reste ? `${nombre(Math.ceil(reste / Math.max(1, joursOuvresRestantsMois())))} / jour ouvré` : "—", reste ? `pour atteindre ${PREQUALIF_OBJECTIF} d'ici la fin du mois (${nombre(joursOuvresRestantsMois())} jours ouvrés restants)` : "objectif atteint", null),
    ].join("");
  }

  // Courbes des KPI, par jour de prise du call : une par section, avec « Comparer avec » pour reperer des correlations.
  const metriquesCourbe = {
    bookes: { libelleCourt: "Calls bookés", format: nombre },
    mesurables: { libelleCourt: "Calls à traiter", format: nombre },
    preq: { libelleCourt: "Calls préqualifiés", format: nombre },
    tTrait: { libelleCourt: "% de traitement", format: pourcent, decimal: true },
    jamais: { libelleCourt: "Calls jamais appelés", format: nombre },
    delaiMedian: { libelleCourt: "Délai médian de préqualif", format: duree, decimal: true },
    pct10: { libelleCourt: `Préqualifiés en moins de ${PREQUALIF_DELAI_MIN} min`, format: pourcent, decimal: true },
    apres1h: { libelleCourt: "Préqualifiés après 1 h", format: pourcent, decimal: true },
    impAnnul: { libelleCourt: "Taux d'annulation des préqualifiés", format: pourcent, decimal: true },
    impShow: { libelleCourt: "Taux de show des préqualifiés", format: pourcent, decimal: true },
    impClosing: { libelleCourt: "Taux de conversion des préqualifiés", format: pourcent, decimal: true },
    impPresence: { libelleCourt: "Taux de présence global des préqualifiés", format: pourcent, decimal: true },
    impPerf: { libelleCourt: "Performance funnel des préqualifiés", format: pourcent, decimal: true },
    presents: { libelleCourt: "Calls présents préqualifiés", format: nombre },
    ventes: { libelleCourt: "Ventes", format: nombre },
    tVente: { libelleCourt: "Taux de closing (préqualifiés)", format: pourcent, decimal: true },
    ca: { libelleCourt: "CA contracté", format: euros },
    encaisse: { libelleCourt: "CA encaissé", format: euros },
  };
  const calculCourbe = (cle, b) => {
    const g = agreger(periode.filter((c) => dansBloc(c.jourPris, b)));
    const v = ventesDe((j) => dansBloc(j, b)); // ventes datées à la signature, comme la page Closing
    switch (cle) {
      case "bookes": return g.bookes;
      case "mesurables": return g.mesurables;
      case "preq": return g.preq;
      case "tTrait": return g.mesurables ? ratio(g.traites, g.mesurables) : null;
      case "jamais": return g.jamais;
      case "delaiMedian": return g.delais.length ? mediane(g.delais) : null;
      case "pct10": return g.delais.length ? ratio(g.sous10, g.delais.length) : null;
      case "apres1h": return g.delais.length ? ratio(g.delais.filter((x) => x > 60).length, g.delais.length) : null;
      case "impAnnul": return statsImp(periodeImp.filter((c) => dansBloc(c.jour, b))).annulation;
      case "impShow": return statsImp(periodeImp.filter((c) => dansBloc(c.jour, b))).show;
      case "impClosing": return statsImp(periodeImp.filter((c) => dansBloc(c.jour, b))).closing;
      case "impPresence": return statsImp(periodeImp.filter((c) => dansBloc(c.jour, b))).presence;
      case "impPerf": return statsImp(periodeImp.filter((c) => dansBloc(c.jour, b))).perf;
      case "presents": return g.presents;
      case "ventes": return v.n;
      case "tVente": return g.presents ? ratio(v.n, g.presents) : null;
      case "ca": return v.ca;
      case "encaisse": return v.encaisse;
      default: return null;
    }
  };
  const comparablesPreq = {
    bookes: ["tTrait", "jamais"],
    mesurables: [],
    preq: [],
    tTrait: ["bookes"],
    jamais: ["bookes"],
    delaiMedian: [],
    pct10: [],
    apres1h: [],
    impAnnul: [],
    impShow: ["impClosing"],
    impClosing: ["impShow"],
    impPresence: [],
    impPerf: [],
    presents: ["encaisse"],
    ventes: [],
    tVente: ["presents"],
    ca: [],
    encaisse: ["presents"],
  };
  const graphePreq = (k, defaut, groupes, joursCourbe = periode.map((c) => c.jourPris)) =>
    courbeKpiPage(`kpi-prequalif-${k}`, {
      defaut,
      groupes,
      comparer: true,
      comparables: comparablesPreq,
      metriques: Object.fromEntries(groupes.flatMap(([, ks]) => ks).map((c) => [c, metriquesCourbe[c]])),
      jours: joursCourbe,
      calcul: calculCourbe,
    });
  graphePreq("travail", "tTrait", [["Travail du préqualif", ["bookes", "mesurables", "preq", "tTrait", "jamais"]]]);
  graphePreq("rea", "delaiMedian", [["Réactivité", ["delaiMedian", "pct10", "apres1h"]]]);
  graphePreq("impact", "impPresence", [["Étape par étape", ["impAnnul", "impShow", "impClosing"]], ["Résultat global", ["impPresence", "impPerf"]]], periodeImp.map((c) => c.jour));
  graphePreq("cycle", "encaisse", [["Résultats", ["presents", "ventes", "tVente", "ca", "encaisse"]]]);

  entonnoir(
    "prequalif-entonnoir",
    [
      { nom: "Calls bookés", cle: "bookes" },
      { nom: "Préqualifiés", cle: "preq" },
      { nom: "Conclus", cle: "conclus" },
      { nom: "Présents", cle: "presents" },
      { nom: "Ventes", cle: "ventes" },
    ],
    // Conclus / Présents : calls préqualifiés dont le RDV tombe dans la période (jour du call, comme Impact et la page Closing).
    // Ventes : signatures de la période (même règle que la page Closing). Bookés / Préqualifiés : cohorte par jour de prise.
    [a.bookes, a.preq, somme(periodeImp, "conclu"), somme(periodeImp, "present"), vPeriode.n],
    null,
    [null, a.bookes, a.preq, somme(periodeImp, "conclu"), somme(periodeImp, "present")],
    null
  );

  const cibleVue = document.getElementById("vue-sales-prequalif");
  if (cibleVue) {
    brancherInfobulles(cibleVue);
    cibleVue.querySelectorAll(".rv").forEach((e) => e.classList.remove("on"));
    requestAnimationFrame(() => apparitions(cibleVue));
  }
}

// Jours ouvrés (lundi-vendredi) restants dans le mois, aujourd'hui compris.
function joursOuvresRestantsMois() {
  const j = new Date();
  const fin = new Date(j.getFullYear(), j.getMonth() + 1, 0).getDate();
  let n = 0;
  for (let d = j.getDate(); d <= fin; d++) {
    const w = new Date(j.getFullYear(), j.getMonth(), d).getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

// Toggle de l'onglet Closing : "closing" (R1 / tous les rangs) ou "rattrapage"
// (ex onglet Setting : calls Diagnostic de 15 min des prospects disqualifies,
// traites par le setter, dont l'objectif est de booker un Closing R1).
// Les deux blocs sont rendus a chaque rendre() ; ce toggle n'affiche que l'un.
let SALES_MODE = "tous";

function appliquerSalesMode() {
  const cible = document.getElementById("vue-sales-closing");
  const zone = document.getElementById("sales-mode");
  if (!cible || !zone) return;
  const blocClosing = document.getElementById("sales-bloc-closing");
  // Les deux modes (Closing / Rattrapage) utilisent les memes vues : le bloc Closing.
  if (blocClosing) blocClosing.style.display = "";
  // Ordre voulu : titre, filtres, description, toggle de mode. La description
  // vit dans chaque bloc : on pose le toggle sous celle du bloc visible.
  const blocVisible = blocClosing;
  const descr = blocVisible && blocVisible.querySelector(".convention");
  if (descr) descr.after(zone);
  const sousTitre = document.getElementById("sales-mode-soustitre");
  if (sousTitre) {
    const base =
      SALES_MODE === "tous"
        ? "Qui décroche tous les calls (Closing, Rattrapage et calls via setter), et ce que chacun rapporte."
        : SALES_MODE === "closing"
          ? "Qui décroche les calls Closing, et ce que chacun rapporte."
          : "Qui décroche les calls de Rattrapage (prospects disqualifiés), et ce que chacun rapporte.";
    sousTitre.textContent = base;
  }
  // Le toggle de type de call est supprime : la page est toujours calculee sur « Tous » (Closing + Rattrapage),
  // le detail Closing / Rattrapage est affiche sous chaque carte et la section « D'où viennent les calls ? ».
  SALES_MODE = "tous";
  zone.innerHTML = "";
  zone.style.display = "none";
}

// Initialise le toggle Closing / Rattrapage de la page Closing (appele au chargement et a chaque rendu).
function initSalesMode() {
  const cible = document.getElementById("vue-sales-closing");
  if (!cible) return;
  appliquerSalesMode();
  brancherInfobulles(cible);
  requestAnimationFrame(() => apparitions(cible));
}

/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Sales Team — podium (Closing et Setting)                           */
/* ------------------------------------------------------------------ */

// Podium animé (Classement) : coupe au-dessus du n°1, marches qui montent,
// confettis, valeurs qui comptent. Rang 4+ en lignes classiques dessous.
const PODIUM_COULEURS = ["#F5C451", "#D5DBE6", "#D89A6A"]; // or, argent, bronze

function salesRenduPodium(cibleId, entries, metriquesObj, metriqueActive, bulleFn) {
  const cible = document.getElementById(cibleId);
  if (!cible) return;

  const def = metriquesObj[metriqueActive];
  const classe = entries
    .map(([nom, v]) => ({ nom, val: def.valeur(v), sec: def.secondaire(v), v }))
    .filter((e) => (def.ordre === "asc" ? e.val != null : e.val > 0))
    .sort((x, y) => (def.ordre === "asc" ? x.val - y.val : y.val - x.val));

  if (!classe.length) {
    cible.innerHTML = `<div class="vide">Rien à classer sur cette période.</div>`;
    return;
  }

  const initiales = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0].toUpperCase()).join("");
  const hauteurs = [100, 72, 54];
  const delais = [0.95, 0.35, 0.65]; // le n°1 monte en dernier
  const ordre = [1, 0, 2].filter((i) => classe[i]); // visuel : 2e, 1er, 3e

  const coupe = `
    <div class="podium-coupe">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="or-${cibleId}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#FFF3B0"/><stop offset=".45" stop-color="#F5C451"/><stop offset="1" stop-color="#B9791A"/>
          </linearGradient>
        </defs>
        <path d="M18 6h28v14c0 9-6 16-14 17-8-1-14-8-14-17z" fill="url(#or-${cibleId})"/>
        <path d="M18 10H8c0 9 4 15 11 16M46 10h10c0 9-4 15-11 16" fill="none" stroke="url(#or-${cibleId})" stroke-width="3.2" stroke-linecap="round"/>
        <rect x="28" y="37" width="8" height="10" fill="url(#or-${cibleId})"/>
        <path d="M20 56c0-5 5-9 12-9s12 4 12 9z" fill="url(#or-${cibleId})"/>
        <path d="M24 10v10c0 5 2 9 5 11" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M32 14l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="#fff" fill-opacity=".85"/>
      </svg>
      <i class="etoile e1"></i><i class="etoile e2"></i><i class="etoile e3"></i>
    </div>`;

  const confettis = Array.from({ length: 22 }, (_, i) => {
    const c = ["#F5C451", "#E619B0", "#C9A6FF", "#6FD3A3", "#7FE3E3", "#fff"][i % 6];
    const x = 10 + ((i * 37) % 80);
    const d = (1.5 + (i % 7) * 0.12).toFixed(2);
    const t = (2.2 + (i % 5) * 0.35).toFixed(2);
    const r = (i % 2 ? 1 : -1) * (180 + i * 23);
    return `<s style="left:${x}%;background:${c};animation-delay:${d}s;animation-duration:${t}s;--r:${r}deg"></s>`;
  }).join("");

  const colonnes = ordre
    .map((i) => {
      const e = classe[i];
      const col = PODIUM_COULEURS[i];
      return `
      <div class="podium-col p${i + 1}" style="--c:${col};--d:${delais[i]}s;--h:${hauteurs[i]}%"${info(bulleFn(e.nom, e.v))}>
        <div class="podium-perso">
          ${i === 0 ? coupe : ""}
          <div class="podium-avatar"><span>${initiales(e.nom)}</span></div>
          <div class="podium-nom">${e.nom}</div>
          <div class="podium-valeur" data-val="${e.val}">${def.format(e.val)}</div>
          ${e.sec ? `<div class="podium-sec">${e.sec}</div>` : ""}
        </div>
        <div class="podium-marche"><b>${i + 1}</b></div>
      </div>`;
    })
    .join("");

  const reste = classe.slice(3);
  const max = classe[0].val;
  const lignes = reste
    .map(
      (e, k) => `
      <div class="classement-ligne"${info(bulleFn(e.nom, e.v))}>
        <span class="classement-rang">${k + 4}</span>
        <span class="classement-nom">${e.nom}</span>
        <div class="classement-piste"><div class="classement-barre" style="width:${Math.max(4, Math.round((e.val / max) * 100))}%"></div></div>
        <div class="classement-chiffres">
          <span class="classement-valeur">${def.format(e.val)}</span>
          ${e.sec ? `<span class="classement-secondaire">${e.sec}</span>` : ""}
        </div>
      </div>`
    )
    .join("");

  cible.innerHTML = `
    <div class="podium rv">
      <div class="podium-halo"></div>
      <div class="podium-confettis">${confettis}</div>
      <div class="podium-scene">${colonnes}</div>
      <div class="podium-sol"></div>
    </div>
    ${lignes ? `<div class="podium-reste">${lignes}</div>` : ""}`;

  // Compteur : les valeurs montent de 0 à leur total quand le n°1 arrive.
  const doux = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!doux) {
    cible.querySelectorAll(".podium-valeur").forEach((el) => {
      const cibleVal = Number(el.dataset.val);
      const debut = performance.now() + 700;
      el.textContent = def.format(0);
      const pas = (t) => {
        const p = Math.min(1, Math.max(0, (t - debut) / 1400));
        el.textContent = def.format(Math.round(cibleVal * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(pas);
      };
      requestAnimationFrame(pas);
    });
  }

  brancherInfobulles(cible);
}


async function charger() {
  try {
    const reponse = await fetch("/api/acquisition");
    const donnees = await reponse.json();
    if (!reponse.ok) throw new Error(donnees.erreur || `Erreur ${reponse.status}`);

    TOUTES = donnees.lignes.map((l) => ({ ...l, source: deriverSource(l.canal) }));
    CLIENTS_DETAIL = (donnees.clientsDetail || []).map((c) => ({ ...c, source: deriverSource(c.canal) }));
    fixerCouleurs();

    // Le pilotage quotidien reste vide si /api/pilotage-quotidien échoue —
    // même logique d'isolement que pour Direction ci-dessous : ça n'empêche
    // jamais le reste du dashboard de fonctionner.
    try {
      const reponseQuot = await fetch("/api/pilotage-quotidien");
      const donneesQuot = await reponseQuot.json();
      if (reponseQuot.ok) {
        QUOT = donneesQuot.lignes || [];
        vueQuotidien(QUOT);
      }
    } catch {
      // Ignoré volontairement : voir commentaire ci-dessus.
    }

    // La section Direction reste vide si /api/direction échoue (réseau, panne
    // de la fonction...) — un try/catch dédié l'isole pour que ça n'empêche
    // jamais le reste du dashboard (Acquisition) de fonctionner.
    try {
      const reponseDirection = await fetch("/api/direction");
      const donneesDirection = await reponseDirection.json();
      if (reponseDirection.ok) {
        DIRECTION_CONTRATS = (donneesDirection.contrats || []).map((c) => ({ ...c, source: deriverSource(c.canal) }));
        DIRECTION_PAIEMENTS = donneesDirection.paiements || [];
      }
    } catch {
      // Ignoré volontairement : voir commentaire ci-dessus.
    }

    // Marge (coûts de production) — même isolement : une panne de
    // /api/marge ne touche jamais le reste du dashboard.
    try {
      const reponseMarge = await fetch("/api/marge");
      const donneesMarge = await reponseMarge.json();
      if (reponseMarge.ok) {
        MARGE_CONTRATS = donneesMarge.contrats || [];
        MARGE_LIGNES = donneesMarge.lignesCout || [];
        vueMarge();
      }
    } catch {
      // Ignoré volontairement : voir commentaire ci-dessus.
    }

    // Tracking UTM — même isolement : ça ne bloque jamais le reste du
    // dashboard si /api/tracking échoue.
    try {
      const reponseTracking = await fetch("/api/tracking");
      const donneesTracking = await reponseTracking.json();
      if (reponseTracking.ok) {
        TRACK_LEADS = donneesTracking.leads || [];
        // Ventes et CA datés de la signature du contrat (règle unique du dashboard) : on retire vente/CA des
        // lignes de call et on ajoute les lignes « venteSeule » renvoyées par l'API (même type, rang, canal).
        const rdvBrut = (donneesTracking.rdv || [])
          .map((r) => ({ ...r, vente: 0, montant: 0, encaisse: 0, cycleLead: null }))
          .concat(donneesTracking.ventes || [])
          // Signés non encaissés (vente=0, CA=0) : comptés uniquement dans « Signatures ».
          .concat((donneesTracking.signaturesNonEncaissees || []).map((r) => ({ ...r, venteSeule: true, vente: 0, montant: 0, encaisse: 0 })));
        TRACK_CLOSING_TOUS = rdvBrut.filter((r) => r.typeAppel !== "Rattrapage");
        TRACK_RATT = rdvBrut.filter((r) => r.typeAppel === "Rattrapage");
        appliquerDonneesTrack();
      }
    } catch {
      // Ignoré volontairement : voir commentaire ci-dessus.
    }

    // Sales Team (Closing/Setting) — même isolement que les sections ci-dessus.
    try {
      const reponseSales = await fetch("/api/sales-team");
      const donneesSales = await reponseSales.json();
      if (reponseSales.ok) {
        // Source : champ réel si renseigné, sinon dérivée du canal (comme TOUTES).
        const avecSource = (x) => ({ ...x, source: x.source || deriverSource(x.canal) });
        SALES_LEADS = (donneesSales.leads || []).map(avecSource);
        SALES_FOLLOWUPS = (donneesSales.followUps || []).map(avecSource);
        SALES_CALLS = (donneesSales.calls || []).map(avecSource);
        // Ventes (>= 1 € encaissé) + signatures non encaissées : mêmes lignes « venteSeule » datées à la signature.
        // Les secondes ont vente=0, montant=0, encaisse=0 : elles ne changent ni les ventes ni le CA, seulement `signatures`.
        SALES_CLOSING_ROWS = construireLignesClosing(
          SALES_CALLS,
          (donneesSales.ventes || []).concat(donneesSales.signaturesNonEncaissees || []).map(avecSource)
        );
        SALES_OPTINS = (donneesSales.aTraiterOptins || []).map(avecSource);
        SALES_NOSHOWS = (donneesSales.aTraiterNoShows || []).map(avecSource);
        SALES_SOLDES = donneesSales.soldes || {};
        SALES_SOLDES_DETAIL = donneesSales.soldesDetail || [];
        vueSalesClosing();
        initSalesMode();
      }
    } catch {
      // Ignoré volontairement : voir commentaire ci-dessus.
    }

    // Cold call (Google Sheet des callers) — même isolement : ça ne bloque
    // jamais le reste du dashboard si /api/coldcall échoue.
    // NON bloquant (Apps Script peut etre lent) : timeout 30 s, la vue Outbound
    // se remplit a l'arrivee des donnees.
    COLDCALL_ERREUR = "chargement en cours…";
    (async () => {
      try {
        const reponseCC = await fetch("/api/coldcall", { signal: AbortSignal.timeout(30000) });
        const donneesCC = await reponseCC.json();
        COLDCALL_ERREUR = reponseCC.ok ? null : donneesCC.erreur || "Erreur inconnue";
        if (reponseCC.ok) COLDCALL = donneesCC.callers || [];
      } catch (e) {
        COLDCALL_ERREUR = e.name === "TimeoutError" ? "délai dépassé (Google Sheet trop lent, recharge la page dans un instant)" : e.message;
      }
      vueColdCall();
    })();

    brancherPeriode();
    brancherCanalProduit();
    brancherAcqMode();
    brancherTracking();
    if (typeof chargerLeads === "function") chargerLeads(); // non bloquant : la page Leads se remplit à l'arrivée des données
    rendre();

    const heure = new Date(donnees.genereLe).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    document.getElementById("etat").textContent = `${donnees.nbLignes} lignes · ${heure}`;

    brancherNavigation();
    afficherVue((location.hash || "#ensemble").slice(1));
  } catch (erreur) {
    document.getElementById("etat").textContent = "Erreur";
    document.getElementById("erreur").innerHTML = `<div class="glass message erreur"><strong>Impossible de charger les données.</strong><br>${erreur.message}</div>`;
  }
}

charger();

/* ------------------------------------------------------------------ */
/*  Couleurs des cartes : une suite continue par vue, pour qu'aucune    */
/*  carte n'ait la même couleur que sa voisine (ni à côté, ni en       */
/*  dessous) — sinon les cartes empilées forment des colonnes de       */
/*  couleur qui laissent croire à un lien entre des KPI indépendants.  */
/* ------------------------------------------------------------------ */

const COULEURS_CARTES = [
  ["#4FC3F7", "79,195,247", "#7DD3FC"],
  ["#9B6BFF", "155,107,255", "#C4A6FF"],
  ["#E619B0", "230,25,176", "#F893DA"],
  ["#6FD3A3", "111,211,163", "#9BE5C0"],
  ["#F0B95A", "240,185,90", "#F6CF8A"],
  ["#7FE3E3", "127,227,227", "#A8F0F0"],
  ["#FF8A65", "255,138,101", "#FFB59E"],
  ["#7C8CFF", "124,140,255", "#AEB8FF"],
];

function colorerCartes() {
  document.querySelectorAll(".vue").forEach((vue) => {
    vue.querySelectorAll(".carte").forEach((c, i) => {
      const [b, rgb, t] = COULEURS_CARTES[i % COULEURS_CARTES.length];
      c.dataset.acc = "1";
      c.style.setProperty("--ac", b);
      c.style.setProperty("--ac-rgb", rgb);
      c.style.setProperty("--ac-t", t);
    });
  });
}

let colorationPrevue = false;
new MutationObserver(() => {
  if (colorationPrevue) return;
  colorationPrevue = true;
  requestAnimationFrame(() => {
    colorationPrevue = false;
    colorerCartes();
  });
}).observe(document.body, { childList: true, subtree: true });
colorerCartes();


/* ------------------------------------------------------------------ */
/*  Acquisition — Outbound / Cold call (Google Sheet des callers)      */
/* ------------------------------------------------------------------ */
// Donnees agregees par caller, venant de /api/coldcall (web app Apps Script).
// Un onglet du Sheet = un caller. La periode du filtre global s'applique
// aux appels (par jour) ; les leads assignes sont toujours le total de l'onglet.

let COLDCALL = [];
let COLDCALL_ERREUR = null;

const ccPct = (a, b) => {
  if (!(b > 0)) return "—";
  const p = (a / b) * 100;
  // Sous 1 % on garde 2 decimales (1 lead travaille sur 8 673 = 0,01 %, pas « 0 % »).
  return (p > 0 && p < 1 ? p.toFixed(2).replace(".", ",") : Math.round(p)) + " %";
};

function ccCallerPeriode(c) {
  // Sans date (lignes saisies avant le script), on ne peut pas filtrer : on
  // retombe sur les totaux si aucune periode n'est choisie.
  if (!DEBUT && !FIN) {
    return { appeles: c.appeles, reponse: c.reponse, callBook: c.callBook, pasInteresse: c.pasInteresse };
  }
  const o = { appeles: 0, reponse: 0, callBook: 0, pasInteresse: null };
  Object.entries(c.jours || {}).forEach(([jour, j]) => {
    if (!dansPeriode({ jour })) return;
    o.appeles += j.appeles;
    o.reponse += j.reponse;
    o.callBook += j.callBook;
  });
  return o;
}

// Caller choisi dans le toggle ("tout" = tous les callers).
let COLDCALL_CALLER = "tout";
// Perimetre de rang des rangees 2 et 3 : "r1" par defaut (comme Closing).
let COLDCALL_RANG = "r1";

// Cle de rattachement Sheet <-> Airtable : le nom du caller en A1 (= utm_content
// du lien) si le script le renvoie (champ `utm`), sinon le nom de l'onglet
// en slug ("Cold call 1" -> "cold-call-1").
const ccSlug = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const ccCle = (c) => ccSlug(c.utm || c.caller);
// Remuneration du caller : 30 EUR par call de closing auquel le prospect se presente
// (call honore, 1er call R1 uniquement : un prospect revu en R2 n'est pas paye deux fois).
const CC_PRIME_HONORE = 30;
const ccEstOutbound = (r) => r.source === "Outbound" || /(^|, )outbound(,|$)/i.test(r.utmSource || "");

// Metriques du classement et de l'evolution (Sheet + Airtable), meme structure que
// SALES_METRIQUES : valeur extraite d'un agregat caller, format, taux secondaire.
let COLDCALL_METRIQUE = "bookes";
let COLDCALL_COURBE_METRIQUE = "bookes";
let GRANULARITE_COLDCALL = "semaine";
let GRANULARITE_COLDCALL_ACTIVITE = "jour"; // graphique a points "Activite dans le temps"
let COLDCALL_ACTIVITE_METRIQUE = "appeles"; // Sheet : appeles / reponse / callBook ; Airtable (iClosed) : bookes / honores / ventes / ca
const CC_ACTIVITE_METRIQUES = {
  appeles: { libelleCourt: "Appelés" },
  reponse: { libelleCourt: "Décrochés" },
  callBook: { libelleCourt: "Calls bookés déclarés" },
  bookes: { libelleCourt: "Calls bookés réels" },
  honores: { libelleCourt: "Honorés" },
  ventes: { libelleCourt: "Ventes" },
  ca: { libelleCourt: "CA encaissé" },
};
const ccTaux = (a, b, suffixe) => (b > 0 ? `${Math.round((a / b) * 100)} % ${suffixe}` : null);
const CC_METRIQUES = {
  appeles: { libelleCourt: "Appelés", valeur: (v) => v.appeles, format: nombre, secondaire: () => null },
  reponse: { libelleCourt: "Décrochés", valeur: (v) => v.reponse, format: nombre, secondaire: (v) => ccTaux(v.reponse, v.appeles, "de réponse") },
  bookes: { libelleCourt: "Calls bookés", valeur: (v) => v.bookes, format: nombre, secondaire: (v) => ccTaux(v.bookes, v.reponse, "des décrochés") },
  honores: { libelleCourt: "Honorés", valeur: (v) => v.honores, format: nombre, secondaire: (v) => ccTaux(v.honores, v.conclus, "présence") },
  ventes: { libelleCourt: "Ventes", valeur: (v) => v.ventes, format: nombre, secondaire: (v) => ccTaux(v.ventes, v.honores, "closing") },
  ca: { libelleCourt: "CA encaissé", valeur: (v) => v.ca, format: euros, secondaire: (v) => (v.contracte > 0 ? `contracté ${euros(v.contracte)}` : null) },
};
// Graphique "Evolution" (top 5 callers) : demarre a l'etape call booke reel.
// Appeles / Decroches sont deja traces dans "Activite dans le temps".
const CC_METRIQUES_EVO = Object.fromEntries(["bookes", "honores", "ventes", "ca"].map((k) => [k, CC_METRIQUES[k]]));
const ccNouvelAgregat = () => ({ assignes: 0, appeles: 0, reponse: 0, callBook: 0, bookes: 0, conclus: 0, honores: 0, ventes: 0, ca: 0, contracte: 0 });
const ccAjouterRdv = (o, r) => {
  if (r.venteSeule) {
    o.ventes += r.vente || 0;
    o.ca += r.encaisse || 0;
    o.contracte += r.montant || 0;
    return;
  }
  o.bookes += 1;
  o.conclus += r.conclu || 0;
  if ((r.present || 0) > 0) o.honores += 1;
  o.ventes += r.vente || 0;
  o.ca += r.encaisse || 0; // "ca" = CA encaissé
  o.contracte += r.montant || 0;
};

// Page Outbound : deux vues, comme la page Setting.
//  "perf"  = performance des callers (activité du jour / récente, rythme, simulateur, comparaison)
//  "cycle" = cycle de vente (Sheet -> call booké -> vente -> CA, poids, rémunération, entonnoir)
let COLDCALL_VUE = "perf";
function appliquerOngletColdcall() {
  const zone = document.getElementById("coldcall-mode");
  const blocPerf = document.getElementById("coldcall-bloc-perf");
  const blocCycle = document.getElementById("coldcall-bloc-cycle");
  if (!zone || !blocPerf || !blocCycle) return;
  blocPerf.style.display = COLDCALL_VUE === "perf" ? "" : "none";
  blocCycle.style.display = COLDCALL_VUE === "cycle" ? "" : "none";
  // Type d'appel (Closing / Rattrapage) et rang : uniquement dans la vue Cycle de vente.
  const ligneToggles = document.getElementById("coldcall-ligne");
  if (ligneToggles) ligneToggles.style.display = COLDCALL_VUE === "cycle" ? "flex" : "none";
  // Toggle callers : vue Cycle = sous le toggle des vues ; vue Performance = sous le graphique
  // "Activite recente" (il ne filtre que les sections suivantes : rythme, efficacite, classement).
  const filtreCallers = document.getElementById("coldcall-filtre");
  const emplacementPerf = document.getElementById("coldcall-filtre-perf");
  if (filtreCallers && emplacementPerf) {
    if (COLDCALL_VUE === "perf") emplacementPerf.appendChild(filtreCallers);
    // Vue Cycle : 1) vues, 2) type d'appel + rang (meme ligne), 3) callers.
    else (ligneToggles || zone).insertAdjacentElement("afterend", filtreCallers);
  }
  zone.innerHTML =
    `<button type="button" class="${COLDCALL_VUE === "perf" ? "actif" : ""}" data-cc-vue="perf">Performance des callers</button>` +
    `<button type="button" class="${COLDCALL_VUE === "cycle" ? "actif" : ""}" data-cc-vue="cycle">Cycle de vente</button>`;
  zone.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("actif")) return;
      COLDCALL_VUE = btn.getAttribute("data-cc-vue");
      appliquerOngletColdcall();
      // Le bloc qui vient d'apparaitre est rendu a nouveau (largeurs des graphiques) et ses ".rv" re-armes.
      vueColdCall();
    });
  });
}

function vueColdCall() {
  const cartes = document.getElementById("coldcall-cartes");
  if (!cartes) return;
  appliquerOngletColdcall();
  const ids = ["coldcall-cartes", "coldcall-taux-cc", "coldcall-book", "coldcall-taux-book", "coldcall-taux", "coldcall-cout", "coldcall-activite", "coldcall-activite-metrique", "coldcall-activite-courbe", "coldcall-entonnoir", "coldcall-courbe-metrique", "coldcall-courbe", "coldcall-camemberts", "coldcall-metrique", "coldcall-classement", "coldcall-rythme", "coldcall-efficacite", "simu-outbound"];
  const vide = (msg) => `<div style="padding:28px;color:var(--txt3)">${msg}</div>`;
  const message = COLDCALL_ERREUR
    ? `Données Cold call indisponibles : ${COLDCALL_ERREUR}`
    : !COLDCALL.length
      ? "Aucun caller détecté dans le Sheet."
      : null;
  if (message) {
    ids.forEach((id) => { const el = document.getElementById(id); if (el) el.innerHTML = ""; });
    document.getElementById("coldcall-filtre").innerHTML = "";
    document.getElementById("coldcall-cartes").innerHTML = vide(message);
    // "coldcall-cartes" est dans la vue Cycle de vente : on affiche aussi le message en haut de page.
    const avisErr = document.getElementById("coldcall-avis");
    if (avisErr) avisErr.innerHTML = `<div class="glass message" style="padding:14px 18px;margin-bottom:14px">${message}</div>`;
    return;
  }

  // Toggle par caller (un onglet du Sheet = un caller).
  const noms = COLDCALL.map((c) => c.caller);
  if (COLDCALL_CALLER !== "tout" && !noms.includes(COLDCALL_CALLER)) COLDCALL_CALLER = "tout";
  brancherSalesToggle("coldcall-filtre", noms, () => COLDCALL_CALLER, (v) => (COLDCALL_CALLER = v), vueColdCall);
  const choisis = COLDCALL.filter((c) => COLDCALL_CALLER === "tout" || c.caller === COLDCALL_CALLER);
  const cles = new Set(choisis.map(ccCle));
  const dansCallers = (r) => (r.utmContent || "").split(", ").some((x) => cles.has(ccSlug(x)));

  // Rangee 1 — Sheet : la periode du filtre s'applique aux appels (par jour).
  const t = choisis.reduce(
    (a, c) => {
      const p = ccCallerPeriode(c);
      return {
        assignes: a.assignes + c.assignes,
        traites: a.traites + c.appeles, // total de l'onglet, hors periode (comme les assignes)
        appeles: a.appeles + p.appeles,
        reponse: a.reponse + p.reponse,
        callBook: a.callBook + p.callBook,
      };
    },
    { assignes: 0, traites: 0, appeles: 0, reponse: 0, callBook: 0 }
  );

  cartes.innerHTML = [
    carte("Leads assignés", nombre(t.assignes), "lignes de la base du ou des callers", null),
    carte("Appelés", nombre(t.appeles), t.assignes ? `${ccPct(t.appeles, t.assignes)} des assignés (Status ou État renseigné)` : "Status ou État renseigné", null),
    carte("Décrochés", nombre(t.reponse), t.appeles ? `${ccPct(t.reponse, t.appeles)} des appelés (Status = Réponse)` : "Status = Réponse", null),
    carte("Calls bookés déclarés", nombre(t.callBook), t.reponse ? `${ccPct(t.callBook, t.reponse)} des décrochés (État = Call Book)` : "État de l'appel = Call Book", null),
  ].join("");

  // Taux du travail sur le Sheet, sous les cartes Cold call.
  // Opt-ins du ou des callers choisis (leads arrives par leur lien, periode et produit de l'en-tete) :
  // "sans creneau" = formulaire rempli mais aucun call booke dans iClosed (a relancer).
  const exclutOut =
    (CANAL !== "tout" && String(CANAL).toLowerCase() !== "cold call") || (SOURCE !== "tout" && String(SOURCE).toLowerCase() !== "outbound");
  const optinsChoisis = exclutOut
    ? []
    : TRACK_LEADS.filter((l) => ccEstOutbound(l) && dansPeriode(l) && (PRODUIT === "tout" || l.produit === PRODUIT) && dansCallers(l));
  const optinsSansCreneau = optinsChoisis.filter((l) => (l.nbCalls || 0) === 0).length;
  const optinsAvecCreneau = optinsChoisis.length - optinsSansCreneau;
  document.getElementById("coldcall-taux-cc").className = "cartes cols-4 cartes-taux";
  document.getElementById("coldcall-taux-cc").innerHTML = [
    carte("Taux de remplissage", ccPct(t.traites, t.assignes), t.assignes ? `${nombre(t.traites)} leads travaillés sur ${nombre(t.assignes)} assignés (total, hors période)` : "—", null),
    carte("Taux de réponse", ccPct(t.reponse, t.appeles), t.appeles ? `${nombre(t.reponse)} décrochés sur ${nombre(t.appeles)} appels passés` : "—", null),
    carte("Taux de call book", ccPct(t.callBook, t.reponse), t.reponse ? `${nombre(t.callBook)} calls bookés sur ${nombre(t.reponse)} décrochés` : "—", null),
    carte(
      "Opt-in → call booké",
      optinsChoisis.length ? pourcent(optinsAvecCreneau / optinsChoisis.length) : "—",
      optinsChoisis.length ? `${nombre(optinsAvecCreneau)} prospects ont pris un créneau sur ${nombre(optinsChoisis.length)} opt-ins (${nombre(optinsSansCreneau)} sans créneau, à relancer)` : "aucun opt-in sur la période",
      null
    ),
  ].join("");

  // Rangee 2 — Airtable : du call reellement booke jusqu'a la vente et au CA.
  // Rattache au caller par utm_content ; Outbound = source Outbound.
  // Filtres d'en-tete : la periode et le Produit s'appliquent ; Canal et Source
  // qui excluent l'Outbound (Cold call / Outbound) vident les rangees 2 et 3.
  const parProduit = (r) => PRODUIT === "tout" || r.produit === PRODUIT;
  const exclu =
    (CANAL !== "tout" && String(CANAL).toLowerCase() !== "cold call") || (SOURCE !== "tout" && String(SOURCE).toLowerCase() !== "outbound");
  const avis = document.getElementById("coldcall-avis");
  if (avis) {
    avis.innerHTML = exclu
      ? `<div class="glass message" style="padding:14px 18px;margin-bottom:14px">Les filtres Canal / Source de l'en-tête excluent l'Outbound : les rangées « Du call booké à la vente » et « Poids de l'Outbound » sont vides. Remets Canal et Source sur « Tout » pour les voir.</div>`
      : "";
  }
  // Rang des calls : R1 (1er call du prospect), R2+ (relances) ou tous. Un prospect
  // qui signe en R2 n'a son contrat que sur le call R2 : il faut "Tous les rangs"
  // pour retrouver ces ventes et ce CA.
  brancherSalesRangToggle("coldcall-rang", () => COLDCALL_RANG, (v) => (COLDCALL_RANG = v), vueColdCall);
  const duRang = (r) => rangAcq(COLDCALL_RANG, r);
  // rdvAll : tous les calls Outbound du perimetre (periode, produit, rang) ; rdvOut :
  // ceux du caller choisi. "Tous" garde aussi les calls sans caller reconnu.
  // Vue Performance : calls iClosed de tous types (Closing + Rattrapage) et de tous rangs, sans les toggles
  // Closing / Rattrapage et rang (reserves a la vue Cycle de vente).
  const enPerf = COLDCALL_VUE === "perf";
  const rdvBase = enPerf ? [...TRACK_CLOSING_TOUS, ...TRACK_RATT] : TRACK_RDV_TOUS;
  const rdvAll = exclu ? [] : rdvBase.filter((r) => ccEstOutbound(r) && dansPeriode(r) && parProduit(r) && (enPerf || duRang(r)));
  const rdvOut = COLDCALL_CALLER === "tout" ? rdvAll : rdvAll.filter(dansCallers);
  const bookes = nbRdvClosing(rdvOut);
  const honores = rdvOut.filter((r) => (r.present || 0) > 0).length;
  // Conclus = Honoré ou No-show : le call a eu lieu et son issue est connue. Les RDV encore
  // à venir (ou annulés) n'y figurent pas, donc le taux de présence ne les compte pas.
  const conclus = rdvOut.reduce((s, r) => s + (r.conclu || 0), 0);
  const ventes = rdvOut.reduce((s, r) => s + (r.vente || 0), 0);
  const signaturesCC = rdvOut.filter((r) => r.venteSeule && r.signature).length;
  const ca = rdvOut.reduce((s, r) => s + (r.encaisse || 0), 0);
  const caContracte = rdvOut.reduce((s, r) => s + (r.montant || 0), 0);

  document.getElementById("coldcall-book").className = "cartes cols-5";
  document.getElementById("coldcall-book").innerHTML = [
    carte("Calls bookés réels", nombre(bookes), t.callBook && COLDCALL_RANG === "r1" ? `${nombre(bookes)} réservés sur ${nombre(t.callBook)} déclarés dans le Sheet${optinsSansCreneau ? ` (${nombre(optinsSansCreneau)} opt-ins sans créneau)` : ""}` : `réservations iClosed (CALL BOOKED)${suffixeDeRang(COLDCALL_RANG)}`, null),
    carte("Calls conclus", nombre(conclus), "Honoré ou No-show (hors RDV à venir ou annulés)", null),
    carte("Calls honorés", nombre(honores), "le prospect s'est présenté", null),
    carte("Ventes", nombre(ventes), ["≥ 1 € encaissé", sousChiffre("Signatures", nombre(signaturesCC))].join("<br>"), null),
    carte("CA encaissé", euros(ca), [sousChiffre("Contracté", euros(caContracte)), "encaissé sur les contrats signés"].join("<br>"), null),
  ].join("");

  // Taux de conversion du call booke a la vente, sous les cartes Call book.
  const part = (a, b) => (b > 0 ? pourcent(a / b) : "—");
  document.getElementById("coldcall-taux-book").innerHTML = [
    carte("Taux de présence", part(honores, conclus), conclus ? `${nombre(honores)} honorés sur ${nombre(conclus)} calls conclus` : "aucun call conclu", null),
    carte("Taux de closing", part(ventes, honores), honores ? `${nombre(ventes)} ventes sur ${nombre(honores)} honorés` : "—", null),
    carte("Panier moyen", ventes > 0 ? euros(caContracte / ventes) : "—", ventes ? `${euros(caContracte)} contractés sur ${nombre(ventes)} ventes` : "—", null),
  ].join("");

  // Poids de l'Outbound dans les calls, les ventes et le CA tous canaux.
  const rdvTous = TRACK_RDV_TOUS.filter((r) => dansPeriode(r) && parProduit(r) && duRang(r));
  const caTotal = rdvTous.reduce((s, r) => s + (r.encaisse || 0), 0);
  const ventesTotal = rdvTous.reduce((s, r) => s + (r.vente || 0), 0);
  document.getElementById("coldcall-taux").innerHTML = [
    carte("Part des calls bookés", part(bookes, nbRdvClosing(rdvTous)), nbRdvClosing(rdvTous) ? `${nombre(bookes)} calls Outbound sur ${nombre(nbRdvClosing(rdvTous))} tous canaux` : "—", null),
    carte("Part des ventes", part(ventes, ventesTotal), ventesTotal ? `${nombre(ventes)} ventes Outbound sur ${nombre(ventesTotal)} tous canaux` : "—", null),
    carte("Part du CA Outbound", part(ca, caTotal), caTotal ? `${euros(ca)} sur ${euros(caTotal)} de CA encaissé tous canaux` : "—", null),
  ].join("");

  // ---- Entonnoir, evolution, repartition, classement (meme structure que Closing / Setting) ----
  const suffixeRang = suffixeDeRang(COLDCALL_VUE === "perf" ? "tous" : COLDCALL_RANG);

  // Entonnoir du perimetre choisi (caller, periode, rang) : Sheet puis Airtable.
  entonnoir(
    "coldcall-entonnoir",
    [
      { nom: "Lead assigné", cle: "assignes" },
      { nom: "Appelé", cle: "appeles" },
      { nom: "Décroché", cle: "reponse" },
      { nom: "Call booké", cle: "bookes" },
      { nom: "Call honoré", cle: "honores" },
      { nom: "Vente", cle: "ventes" },
    ],
    [t.assignes, t.appeles, t.reponse, bookes, honores, ventes],
    null,
    // Taux de show-up (call honore) calcule sur les calls CONCLUS (issue connue), pas sur les calls bookes.
    [null, t.assignes, t.appeles, t.reponse, conclus, honores],
    null,
    { nomsBase: [null, null, null, null, "Call conclu", null] }
  );

  // Agregat par caller (tous les callers : le classement et les graphiques servent
  // a les comparer, ils ne suivent donc pas le toggle caller).
  const cleVersNom = new Map(COLDCALL.map((c) => [ccCle(c), c.caller]));
  const nomDuRdv = (r) => {
    for (const x of (r.utmContent || "").split(", ")) {
      const n = cleVersNom.get(ccSlug(x));
      if (n) return n;
    }
    return null;
  };
  // Opt-ins Outbound : leads arrives par le lien d'un caller. "Sans call" = le prospect a rempli le
  // formulaire mais n'a choisi aucun creneau (aucun call booke dans iClosed).
  const leadsOutPeriode = exclu ? [] : TRACK_LEADS.filter((l) => ccEstOutbound(l) && dansPeriode(l) && parProduit(l));
  const optinsSansCall = leadsOutPeriode.filter((l) => (l.nbCalls || 0) === 0);
  // Remuneration : 30 EUR par call honore (R1), independante du toggle de rang.
  const rdvPayes = exclu ? [] : TRACK_CLOSING_TOUS.filter((r) => ccEstOutbound(r) && dansPeriode(r) && parProduit(r) && r.rangR === 1 && (r.present || 0) > 0);
  const payesChoisis = COLDCALL_CALLER === "tout" ? rdvPayes : rdvPayes.filter(dansCallers);
  const remun = payesChoisis.length * CC_PRIME_HONORE;
  const remunParCaller = {};
  rdvPayes.forEach((r) => {
    const n = nomDuRdv(r);
    if (n) remunParCaller[n] = (remunParCaller[n] || 0) + CC_PRIME_HONORE;
  });
  const caR = rdvOut.reduce((s, r) => s + (r.encaisse || 0), 0);
  document.getElementById("coldcall-cout").innerHTML = [
    carte("Rémunération callers", euros(remun), `${nombre(payesChoisis.length)} calls de closing honorés × ${CC_PRIME_HONORE} €`, null),
    carte("Coût par vente", ventes > 0 ? euros(remun / ventes) : "—", ventes ? `${euros(remun)} pour ${nombre(ventes)} ventes` : "aucune vente sur la période", null),
    carte("Retour sur rémunération", remun > 0 && caR > 0 ? `x${(caR / remun).toFixed(1).replace(".", ",")}` : "—", remun > 0 ? `${euros(caR)} de CA encaissé pour ${euros(remun)} versés` : "—", null),
  ].join("");

  // Activite du jour : aujourd'hui / hier / moyenne par jour travaille (30 derniers
  // jours), par caller. Ne depend pas du filtre de periode (suivi quotidien).
  const fmtJour = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const auj = new Date();
  const hier = new Date(auj.getTime() - 86400000);
  const jAuj = fmtJour(auj);
  const jHier = fmtJour(hier);
  const jDebut30 = fmtJour(new Date(auj.getTime() - 29 * 86400000));
  const ligneActivite = (c) => {
    const j = c.jours || {};
    const z = { appeles: 0, reponse: 0, callBook: 0 };
    const d = j[jAuj] || z;
    const h = j[jHier] || z;
    const actifs = Object.entries(j).filter(([k, v]) => k >= jDebut30 && k <= jAuj && v.appeles > 0);
    const moy = actifs.length ? Math.round(actifs.reduce((s, [, v]) => s + v.appeles, 0) / actifs.length) : 0;
    return { nom: c.caller, d, h, moy, joursActifs: actifs.length };
  };
  // Filtre produit de l'en-tete : le Sheet n'a un produit (colonne J) que pour les
  // prospects interesses ; on compte alors ces appels-la. Cle normalisee ads/360/brand.
  const cleProduit = (t) => {
    const s = String(t || "").toLowerCase();
    return s.includes("360") ? "360" : s.includes("brand") ? "brand" : s.includes("ads") ? "ads" : s;
  };
  const filtreProduit = PRODUIT !== "tout";
  const scriptAJour = COLDCALL.some((c) => Object.values(c.jours || {}).some((v) => v.produits));
  const sommeProduit = (obj) => {
    const cible = cleProduit(PRODUIT);
    return Object.entries(obj || {}).reduce((s, [p, n]) => (cleProduit(p) === cible ? s + n : s), 0);
  };
  const valeurJour = (v) => (!filtreProduit || !scriptAJour ? v.appeles || 0 : sommeProduit(v.produits));
  const reponseJour = (v) => (!filtreProduit || !scriptAJour ? v.reponse || 0 : sommeProduit(v.produitsReponse));
  const callBookJour = (v) => (!filtreProduit || !scriptAJour ? v.callBook || 0 : sommeProduit(v.produitsCallBook));
  // Mode "periode" : des qu'un filtre de periode ou de produit est actif, les cartes
  // montrent le cumul sur la periode au lieu d'aujourd'hui / hier.
  // Toujours en cumul sur la periode de l'en-tete (sans filtre : tout l'historique). Pour un suivi du jour,
  // choisir "Aujourd'hui" ou "Hier" dans le filtre de periode.
  const modePeriodeAct = true;
  const titreAct = document.getElementById("coldcall-activite-titre");
  const sousTitreAct = document.getElementById("coldcall-activite-soustitre");
  const periodeLibelle = !(DEBUT || FIN) ? "tout l'historique" : "la période choisie dans l'en-tête";
  if (titreAct) titreAct.textContent = "Activité sur la période";
  if (sousTitreAct)
    sousTitreAct.textContent = `Cumul par caller sur ${periodeLibelle}${filtreProduit ? " et le produit (prospects intéressés par ce produit, colonne J du Sheet)" : ""}. Choisis « Aujourd'hui » ou « Hier » dans le filtre de période pour le suivi du jour.`;
  if (modePeriodeAct) {
    // Periode precedente (meme comparaison que le reste du dash) : sert aux fleches de variation.
    const plagePrec = plagePrecedente();
    const dansPlagePrec = (j) => !!j && j >= plagePrec[0] && j <= plagePrec[1];
    const rdvPrecAll = !plagePrec || exclu ? [] : rdvBase.filter((r) => ccEstOutbound(r) && dansPlagePrec(r.jour) && parProduit(r));
    const rdvPrecPayes = !plagePrec || exclu ? [] : TRACK_CLOSING_TOUS.filter((r) => ccEstOutbound(r) && dansPlagePrec(r.jour) && parProduit(r) && r.rangR === 1 && (r.present || 0) > 0);
    const precDe = (c) => {
      if (!plagePrec) return null;
      const jr = Object.entries(c.jours || {}).filter(([k]) => dansPlagePrec(k));
      const at = ccNouvelAgregat();
      rdvPrecAll.forEach((r) => {
        if (nomDuRdv(r) === c.caller) ccAjouterRdv(at, r);
      });
      const remun = rdvPrecPayes.filter((r) => nomDuRdv(r) === c.caller).length * CC_PRIME_HONORE;
      return {
        appeles: jr.reduce((s, [, v]) => s + valeurJour(v), 0),
        reponse: jr.reduce((s, [, v]) => s + reponseJour(v), 0),
        callBook: jr.reduce((s, [, v]) => s + callBookJour(v), 0),
        at,
        remun,
      };
    };
    const lignesP = COLDCALL.map((c) => {
      const jr = Object.entries(c.jours || {}).filter(([k]) => dansPeriode({ jour: k }));
      const appeles = jr.reduce((s, [, v]) => s + valeurJour(v), 0);
      const reponse = jr.reduce((s, [, v]) => s + reponseJour(v), 0);
      const callBook = jr.reduce((s, [, v]) => s + callBookJour(v), 0);
      const actifs = jr.filter(([, v]) => valeurJour(v) > 0).length;
      // Airtable : calls bookes reels, honores, ventes, CA du caller (periode, produit et rang choisis).
      const at = ccNouvelAgregat();
      rdvAll.forEach((r) => {
        if (nomDuRdv(r) === c.caller) ccAjouterRdv(at, r);
      });
      const optins = optinsSansCall.filter((l) => nomDuRdv(l) === c.caller).length;
      return { nom: c.caller, appeles, reponse, callBook, actifs, moy: actifs ? Math.round(appeles / actifs) : 0, at, optins, remun: remunParCaller[c.caller] || 0, prec: precDe(c) };
    });
    // Fleche de variation d'une pastille (vide sans comparaison). Compteurs : % ; taux : points.
    const mq = (e) => (e ? `<span class="ecart-inline ${e.classe}">${e.texte === "rien d'équivalent avant" ? "nouveau" : e.texte}</span>` : "");
    const evNb = (a, p, cle) => (p && p[0] !== null && p[0] !== undefined ? mq(ecartDe(a, p[0], cle)) : "");
    const evTaux = (a, p, baisseBonne) => (p && a !== null && p[0] !== null ? mq(ecartPoints(a, p[0], baisseBonne)) : "");
    const maxP = Math.max(1, ...lignesP.map((l) => l.appeles));
    document.getElementById("coldcall-activite").innerHTML = `<div class="cc-act-grille">${lignesP
      .map((l) => {
        const pct = Math.round((l.appeles / maxP) * 100);
        const etat = l.appeles === 0 ? "zero" : "ok";
        const P = l.prec;
        const pr = (v) => (P ? [v(P)] : null);
        const tauxDec = ratio(l.reponse, l.appeles);
        const showUp = ratio(l.at.honores, l.at.conclus);
        const coutVente = l.at.ventes > 0 ? l.remun / l.at.ventes : null;
        // Statut du jour (independant de la periode) : appels d'aujourd'hui vs reference = objectif fixe
        // (hypothese "Appels par jour travaille" du simulateur) sinon rythme habituel du caller (30 j).
        const jourCaller = (COLDCALL.find((c) => c.caller === l.nom) || {}).jours || {};
        const appelsAuj = valeurJour(jourCaller[jAuj] || {});
        const habituel = ligneActivite(COLDCALL.find((c) => c.caller === l.nom) || { jours: {} }).moy;
        const objectifFixe = OUT_HYP.appelsJour !== null && OUT_HYP.appelsJour > 0 ? OUT_HYP.appelsJour : null;
        const refJour = objectifFixe || (habituel > 0 ? habituel : null);
        const jourSemaine = auj.getDay();
        const ouvre = jourSemaine !== 0 && jourSemaine !== 6;
        const tot = auj.getHours() < 12; // le matin, un compteur bas n'est pas encore une alerte
        const alertes = [];
        if (ouvre && refJour) {
          const pctJ = appelsAuj / refJour;
          const classeJ = pctJ >= 1 ? "hausse" : pctJ >= 0.5 || tot ? "stable" : "baisse";
          alertes.push(`<span class="cc-act-var ${classeJ}" title="${objectifFixe ? "Objectif fixé dans le simulateur Outbound" : "Rythme habituel du caller sur 30 jours"}">Aujourd'hui : ${nombre(appelsAuj)} / ${nombre(Math.round(refJour))} ${objectifFixe ? "(objectif)" : "(son rythme)"}</span>`);
        }
        // Ecart bookes declares (Sheet) / reels (iClosed) : un caller qui declare nettement plus qu'il ne book.
        const plusGrand = Math.max(l.callBook, l.at.bookes);
        if (plusGrand >= 3 && l.callBook > l.at.bookes && (l.callBook - l.at.bookes) / l.callBook > 0.3) {
          alertes.push(`<span class="cc-act-var baisse" title="Le caller déclare plus de calls bookés dans le Sheet qu'il n'y en a dans iClosed">⚠ Écart : ${nombre(l.callBook)} déclarés / ${nombre(l.at.bookes)} réels</span>`);
        }
        return `<div class="glass cc-act-carte rv">
        <div class="cc-act-tete"><span class="cc-act-nom">${l.nom}</span></div>
        ${alertes.length ? `<div class="cc-act-alertes">${alertes.join("")}</div>` : ""}
        <div class="cc-act-chiffre ${etat}">${nombre(l.appeles)}<small> ${filtreProduit && scriptAJour ? "prospects sur ce produit" : "appels sur la période"}</small></div>
        <div class="cc-act-barre"><i class="${etat}" style="width:${pct}%"></i></div>
        <div class="cc-act-rythme">${l.actifs ? `${nombre(l.moy)} / jour travaillé, ${l.actifs} jour${l.actifs > 1 ? "s" : ""} actif${l.actifs > 1 ? "s" : ""}` : "Aucune activité sur la période"}</div>
        <div class="cc-act-pastilles">
          <span>Taux décroché<b>${pourcent(tauxDec)}</b>${evTaux(tauxDec, pr((p) => ratio(p.reponse, p.appeles)))}</span>
          <span title="Calls bookés déclarés par le caller (Sheet)">Bookés décl.<b>${nombre(l.callBook)}</b>${evNb(l.callBook, pr((p) => p.callBook), "ccBook")}</span>
          <span title="Calls bookés réels (iClosed)">Bookés réels<b>${nombre(l.at.bookes)}</b>${evNb(l.at.bookes, pr((p) => p.at.bookes), "ccBook")}</span>
          <span title="Prospects arrivés par le lien du caller qui ont rempli le formulaire mais n'ont choisi aucun créneau (aucun call booké dans iClosed) : à relancer">Sans créneau<b>${nombre(l.optins)}</b></span>
          <span>Honorés<b>${nombre(l.at.honores)}</b>${evNb(l.at.honores, pr((p) => p.at.honores), "ccHonore")}</span>
          <span>Show-up<b>${pourcent(showUp)}</b>${evTaux(showUp, pr((p) => ratio(p.at.honores, p.at.conclus)))}</span>
          <span>Ventes<b>${nombre(l.at.ventes)}</b>${evNb(l.at.ventes, pr((p) => p.at.ventes), "ccVente")}</span>
          <span>CA<b>${euros(l.at.ca)}</b>${evNb(l.at.ca, pr((p) => p.at.ca), "ccCa")}</span>
          <span>Rémunération<b>${euros(l.remun)}</b></span>
          <span>Coût / vente<b>${coutVente === null ? "—" : euros(coutVente)}</b>${coutVente === null ? "" : evNb(coutVente, pr((p) => (p.at.ventes > 0 ? p.remun / p.at.ventes : null)), "coutVente")}</span>
        </div>
      </div>`;
      })
      .join("")}</div>`;
  }
  const lignesAct = COLDCALL.map(ligneActivite);
  const flecheHier = (auj, hier) => {
    if (auj === hier) return `<span class="cc-act-var stable">= hier</span>`;
    const d = auj - hier;
    return `<span class="cc-act-var ${d > 0 ? "hausse" : "baisse"}">${d > 0 ? "▲ +" : "▼ "}${nombre(d)} vs hier (${nombre(hier)})</span>`;
  };
  if (!modePeriodeAct) document.getElementById("coldcall-activite").innerHTML = `<div class="cc-act-grille">${lignesAct
    .map((l, i) => {
      const pct = l.moy > 0 ? Math.round((l.d.appeles / l.moy) * 100) : l.d.appeles > 0 ? 100 : 0;
      const etat = l.d.appeles === 0 ? "zero" : pct >= 100 ? "ok" : pct >= 60 ? "moyen" : "bas";
      return `<div class="glass cc-act-carte rv">
        <div class="cc-act-tete"><span class="cc-act-nom">${l.nom}</span>${flecheHier(l.d.appeles, l.h.appeles)}</div>
        <div class="cc-act-chiffre ${etat}">${nombre(l.d.appeles)}<small> appels aujourd'hui</small></div>
        <div class="cc-act-barre"><i class="${etat}" style="width:${Math.min(pct, 100)}%"></i></div>
        <div class="cc-act-rythme">${l.moy > 0 ? `${pct} % de son rythme habituel (${nombre(l.moy)} / jour travaillé, ${l.joursActifs} j sur 30)` : "Pas d'historique sur 30 jours"}</div>
        <div class="cc-act-pastilles"><span>Décrochés<b>${nombre(l.d.reponse)}</b></span><span>Calls bookés<b>${nombre(l.d.callBook)}</b></span></div>
      </div>`;
    })
    .join("")}</div>`;

  // Activite dans le temps : appels par caller, un point par jour / semaine / mois,
  // sur la PERIODE de l'en-tete (DEBUT/FIN ; sans filtre : de la 1re activite a aujourd'hui).
  // Jours continus (les jours sans appel comptent 0).
  // Sans filtre de periode : tout l'historique, soit le plus ancien jour du Sheet OU du premier call
  // iClosed (les indicateurs reels remontent plus loin que le Sheet, dont les jours ne sont dates que depuis peu).
  const joursAvecActivite = [...COLDCALL.flatMap((c) => Object.keys(c.jours || {})), ...rdvAll.map((r) => r.jour).filter(Boolean)].sort();
  const debutAct = enDate(DEBUT || joursAvecActivite[0] || jAuj);
  const finAct = enDate(FIN || jAuj);
  const joursAct = [];
  for (let d = new Date(debutAct), garde = 0; fmtJour(d) <= fmtJour(finAct) && garde < 800; d = new Date(d.getTime() + 86400000), garde++) joursAct.push(fmtJour(d));
  const blocsAct = decoupagePeriodesEtendu(joursAct, GRANULARITE_COLDCALL_ACTIVITE);
  const noteAct = document.getElementById("coldcall-activite-note");
  if (noteAct) {
    noteAct.textContent = !filtreProduit
      ? ""
      : scriptAJour
        ? `Filtre produit actif : seuls les prospects intéressés par ce produit (colonne J du Sheet) sont comptés, pas tous les appels passés.`
        : `Filtre produit pas encore applicable ici : le script du Sheet doit être mis à jour (colonne Produit). Le graphique montre tous les appels.`;
  }
  brancherSalesMetrique("coldcall-activite-metrique", CC_ACTIVITE_METRIQUES, () => COLDCALL_ACTIVITE_METRIQUE, (v) => (COLDCALL_ACTIVITE_METRIQUE = v), vueColdCall);
  // Metriques Sheet (appeles / decroches / bookes declares) par jour ; metriques Airtable (bookes reels,
  // honores, ventes, CA) par jour de call, rattachees au caller par utm_content (comme le classement).
  const metriqueAirtable = CC_METRIQUES[COLDCALL_ACTIVITE_METRIQUE] && ["bookes", "honores", "ventes", "ca"].includes(COLDCALL_ACTIVITE_METRIQUE) ? CC_METRIQUES[COLDCALL_ACTIVITE_METRIQUE] : null;
  const valeurAct = COLDCALL_ACTIVITE_METRIQUE === "reponse" ? reponseJour : COLDCALL_ACTIVITE_METRIQUE === "callBook" ? callBookJour : valeurJour;
  const statsActBloc = (c, b) => {
    const o = ccNouvelAgregat();
    Object.entries(c.jours || {}).forEach(([jour, v]) => {
      if (jour < b.debut || jour > b.fin || !dansPeriode({ jour })) return;
      o.appeles += v.appeles || 0;
      o.reponse += v.reponse || 0;
      o.callBook += v.callBook || 0;
    });
    rdvAll.forEach((r) => {
      if (r.jour && r.jour >= b.debut && r.jour <= b.fin && nomDuRdv(r) === c.caller) ccAjouterRdv(o, r);
    });
    return o;
  };
  const seriesAct = COLDCALL.map((c, i) => {
    if (metriqueAirtable) {
      const st = blocsAct.map((b) => statsActBloc(c, b));
      return { nom: c.caller, couleur: PALETTE[i % PALETTE.length], points: st.map((s) => metriqueAirtable.valeur(s)), secondaires: st.map((s) => metriqueAirtable.secondaire(s)) };
    }
    return {
      nom: c.caller,
      couleur: PALETTE[i % PALETTE.length],
      points: blocsAct.map((b) =>
        Object.entries(c.jours || {}).reduce((s, [jour, v]) => (jour >= b.debut && jour <= b.fin ? s + valeurAct(v) : s), 0)
      ),
    };
  });
  courbeMultiSeries(
    "coldcall-activite-courbe",
    blocsAct,
    seriesAct,
    metriqueAirtable ? metriqueAirtable.format : nombre,
    GRANULARITE_COLDCALL_ACTIVITE,
    (g) => {
      GRANULARITE_COLDCALL_ACTIVITE = g;
      vueColdCall();
    },
    { granularites: ["jour", "semaine", "mois", "annee"] }
  );

  const parCaller = {};
  COLDCALL.forEach((c) => {
    const p = ccCallerPeriode(c);
    const o = (parCaller[c.caller] = ccNouvelAgregat());
    o.assignes = c.assignes;
    o.appeles = p.appeles;
    o.reponse = p.reponse;
    o.callBook = p.callBook;
  });
  rdvAll.forEach((r) => {
    const n = nomDuRdv(r);
    if (n) ccAjouterRdv(parCaller[n], r);
  });
  const lignesCaller = Object.entries(parCaller);
  const couleurCaller = Object.fromEntries(lignesCaller.map(([nom], i) => [nom, PALETTE[i % PALETTE.length]]));

  // ---- Onglet "Simulateur" : mêmes mesures que les cartes ci-dessus (callers, période, rang choisis) ----
  let appelsTotalSimu = 0;
  let joursCallerSimu = 0;
  choisis.forEach((c) =>
    Object.entries(c.jours || {}).forEach(([jour, j]) => {
      if (!dansPeriode({ jour })) return;
      const a = valeurJour(j);
      if (a > 0) {
        appelsTotalSimu += a;
        joursCallerSimu += 1;
      }
    })
  );
  // ---- Rythme et efficacité des callers (callers, période et produit choisis) ----
  let rythmeAppels = 0, rythmeReponse = 0, rythmeBook = 0, rythmeJours = 0;
  const rythmeJoursDistincts = new Set();
  let meilleur = { appels: 0, caller: null, jour: null };
  choisis.forEach((c) =>
    Object.entries(c.jours || {}).forEach(([jour, jv]) => {
      if (!dansPeriode({ jour })) return;
      const a = valeurJour(jv);
      if (a <= 0) return;
      rythmeAppels += a;
      rythmeReponse += reponseJour(jv);
      rythmeBook += callBookJour(jv);
      rythmeJours += 1;
      rythmeJoursDistincts.add(jour);
      if (a > meilleur.appels) meilleur = { appels: a, caller: c.caller, jour };
    })
  );
  const parJour = (n) => (rythmeJours ? (n / rythmeJours).toFixed(1).replace(".", ",") : "—");
  const cibleRythme = document.getElementById("coldcall-rythme");
  if (cibleRythme)
    cibleRythme.innerHTML = [
      carte("Jours travaillés (cumul callers)", nombre(rythmeJours), rythmeJours ? `somme des jours où chaque caller a appelé au moins une fois : ${nombre(rythmeJoursDistincts.size)} jour${rythmeJoursDistincts.size > 1 ? "s" : ""} calendaire${rythmeJoursDistincts.size > 1 ? "s" : ""}, ${nombre(choisis.length)} caller${choisis.length > 1 ? "s" : ""}` : "aucune activité sur la période", null),
      carte("Appels / jour travaillé", parJour(rythmeAppels), rythmeJours ? `${nombre(rythmeAppels)} appels sur ${nombre(rythmeJours)} jours travaillés` : "—", null),
      carte("Décrochés / jour travaillé", parJour(rythmeReponse), rythmeJours ? `${nombre(rythmeReponse)} décrochés` : "—", null),
      carte("Calls bookés / jour travaillé", parJour(rythmeBook), rythmeJours ? `${nombre(rythmeBook)} calls bookés déclarés` : "—", null),
    ].join("");
  const cibleEff = document.getElementById("coldcall-efficacite");
  if (cibleEff)
    cibleEff.innerHTML = [
      carte("Appels pour 1 call booké", rythmeBook > 0 ? nombre(Math.round(rythmeAppels / rythmeBook)) : "—", rythmeBook ? `${nombre(rythmeAppels)} appels pour ${nombre(rythmeBook)} calls bookés déclarés` : "aucun call booké déclaré", null),
      carte("Appels pour 1 vente", ventes > 0 ? nombre(Math.round(rythmeAppels / ventes)) : "—", ventes ? `${nombre(rythmeAppels)} appels pour ${nombre(ventes)} ventes${suffixeDeRang(enPerf ? "tous" : COLDCALL_RANG)}` : "aucune vente sur la période", null),
      carte("Meilleur jour", meilleur.caller ? nombre(meilleur.appels) : "—", meilleur.caller ? `appels, ${meilleur.caller} le ${jourCourt(meilleur.jour)}` : "—", null),
      carte(
        "Opt-in → call booké",
        leadsOutPeriode.length ? pourcent((leadsOutPeriode.length - optinsSansCall.length) / leadsOutPeriode.length) : "—",
        leadsOutPeriode.length ? `${nombre(leadsOutPeriode.length - optinsSansCall.length)} prospects ont pris un créneau sur ${nombre(leadsOutPeriode.length)} opt-ins (${nombre(optinsSansCall.length)} sans call)` : "aucun opt-in sur la période",
        null
      ),
    ].join("");

  // Courbe standard du dash (comme "Evolution des KPI") : les KPI de "Rythme" et "Efficacite" dans le temps (callers, periode, produit et rang choisis).
  const dec1 = (v) => (v === null || v === undefined ? "—" : v.toFixed(1).replace(".", ","));
  courbeKpiPage("kpi-coldcall-rythme", {
    granulDefaut: "jour",
    defaut: "appelsJour",
    groupes: [
      ["Rythme des callers", ["joursTravailles", "appelsJour", "reponseJour", "bookJour"]],
      ["Efficacité", ["appelsParBook", "appelsParVente", "meilleurJour"]],
    ],
    metriques: {
      joursTravailles: { libelleCourt: "Jours travaillés", format: nombre },
      appelsJour: { libelleCourt: "Appels / jour travaillé", format: dec1, decimal: true },
      reponseJour: { libelleCourt: "Décrochés / jour travaillé", format: dec1, decimal: true },
      bookJour: { libelleCourt: "Calls bookés / jour travaillé", format: dec1, decimal: true },
      appelsParBook: { libelleCourt: "Appels pour 1 call booké", format: nombre },
      appelsParVente: { libelleCourt: "Appels pour 1 vente", format: nombre },
      meilleurJour: { libelleCourt: "Meilleur jour (appels)", format: nombre },
    },
    jours: choisis.flatMap((c) => Object.keys(c.jours || {})).filter((jour) => dansPeriode({ jour })),
    calcul: (cle, b) => {
      let appels = 0, rep = 0, bk = 0, jr = 0, max = 0;
      choisis.forEach((c) =>
        Object.entries(c.jours || {}).forEach(([jour, jv]) => {
          if (!dansBloc(jour, b) || !dansPeriode({ jour })) return;
          const a = valeurJour(jv);
          if (a <= 0) return;
          appels += a;
          rep += reponseJour(jv);
          bk += callBookJour(jv);
          jr += 1;
          if (a > max) max = a;
        })
      );
      const ve = rdvOut.filter((x) => dansBloc(x.jour, b)).reduce((sum, x) => sum + (x.vente || 0), 0);
      switch (cle) {
        case "joursTravailles": return jr;
        case "appelsJour": return jr ? appels / jr : null;
        case "reponseJour": return jr ? rep / jr : null;
        case "bookJour": return jr ? bk / jr : null;
        case "appelsParBook": return bk > 0 ? Math.round(appels / bk) : null;
        case "appelsParVente": return ve > 0 ? Math.round(appels / ve) : null;
        case "meilleurJour": return jr ? max : null;
        default: return null;
      }
    },
  });

  simulateurOutbound({
    tReponse: ratio(t.reponse, t.appeles),
    tBook: ratio(bookes, t.reponse),
    tConclusion: ratio(conclus, bookes),
    tPresence: ratio(honores, conclus),
    tClosing: ratio(ventes, honores),
    panier: ventes > 0 ? ca / ventes : null,
    prime: CC_PRIME_HONORE,
    appelsJour: joursCallerSimu ? appelsTotalSimu / joursCallerSimu : null,
    bases: { tReponse: t.appeles, tBook: t.reponse, tConclusion: bookes, tPresence: conclus, tClosing: honores, panier: ventes, prime: honores, appelsJour: joursCallerSimu },
    reel: { appeles: t.appeles, reponse: t.reponse, bookes, conclus, honores, ventes, ca, remun },
  });

  // Classement (podium) avec sa propre metrique.
  brancherSalesMetrique("coldcall-metrique", CC_METRIQUES, () => COLDCALL_METRIQUE, (v) => (COLDCALL_METRIQUE = v), vueColdCall);
  const bulleCaller = (nom, v) => `
    <strong>${nom}${suffixeRang}</strong>
    <span>Appelés<b>${nombre(v.appeles)}</b></span>
    <span>Décrochés<b>${nombre(v.reponse)}</b></span>
    <span>Calls bookés<b>${nombre(v.bookes)}</b></span>
    <span>Honorés<b>${nombre(v.honores)}</b></span>
    <span>Ventes<b>${nombre(v.ventes)}</b></span>
    <span>CA encaissé<b>${euros(v.ca)}</b></span>
    <span>CA contracté<b>${euros(v.contracte || 0)}</b></span>
    <span>Rémunération<b>${euros(remunParCaller[nom] || 0)}</b></span>
    ${v.appeles > 0 ? `<span class="bulle-pied">${Math.round((v.reponse / v.appeles) * 100)} % de réponse${v.reponse > 0 ? ` · ${Math.round((v.bookes / v.reponse) * 100)} % de call book` : ""}</span>` : ""}`;
  salesRenduPodium("coldcall-classement", lignesCaller, CC_METRIQUES, COLDCALL_METRIQUE, bulleCaller);

  // Evolution globale des KPI des cartes (callers choisis, filtres de la page).
  const joursSheetKpi = choisis.flatMap((c) => Object.keys(c.jours || {})).filter((jour) => dansPeriode({ jour }));
  courbeKpiPage("kpi-coldcall", {
    granulDefaut: "jour",
    defaut: "bookes",
    groupes: [
      ["Cold call (Sheet)", ["appeles", "reponse", "callBook", "tReponse", "tCallBook"]],
      ["Du call booké à la vente", ["bookes", "conclus", "honores", "ventes", "ca", "tPresence", "tClosing", "panier"]],
      ["Rémunération", ["remun", "coutVente", "retour"]],
    ],
    metriques: {
      appeles: { libelleCourt: "Appelés", format: nombre },
      reponse: { libelleCourt: "Décrochés", format: nombre },
      callBook: { libelleCourt: "Calls bookés déclarés", format: nombre },
      tReponse: { libelleCourt: "Taux de réponse", format: pourcent, decimal: true },
      tCallBook: { libelleCourt: "Taux de call book", format: pourcent, decimal: true },
      bookes: { libelleCourt: "Calls bookés réels", format: nombre },
      conclus: { libelleCourt: "Calls conclus", format: nombre },
      honores: { libelleCourt: "Calls honorés", format: nombre },
      ventes: { libelleCourt: "Ventes", format: nombre },
      ca: { libelleCourt: "CA encaissé", format: euros },
      tPresence: { libelleCourt: "Taux de présence", format: pourcent, decimal: true },
      tClosing: { libelleCourt: "Taux de closing", format: pourcent, decimal: true },
      panier: { libelleCourt: "Panier moyen", format: euros },
      remun: { libelleCourt: "Rémunération callers", format: euros },
      coutVente: { libelleCourt: "Coût par vente", format: euros },
      retour: { libelleCourt: "Retour sur rémunération", format: formatKpiRoas, decimal: true },
    },
    jours: [...joursSheetKpi, ...rdvOut.map((r) => r.jour)],
    calcul: (cle, b) => {
      let appeles = 0, reponse = 0, callBook = 0;
      choisis.forEach((c) =>
        Object.entries(c.jours || {}).forEach(([jour, j]) => {
          if (!dansBloc(jour, b) || !dansPeriode({ jour })) return;
          appeles += valeurJour(j);
          reponse += reponseJour(j);
          callBook += callBookJour(j);
        })
      );
      const r = rdvOut.filter((x) => dansBloc(x.jour, b));
      const bk = r.length;
      const ho = r.filter((x) => (x.present || 0) > 0).length;
      const co = r.reduce((sum, x) => sum + (x.conclu || 0), 0);
      const ve = r.reduce((sum, x) => sum + (x.vente || 0), 0);
      const ch = r.reduce((sum, x) => sum + (x.encaisse || 0), 0);
      const rm = payesChoisis.filter((x) => dansBloc(x.jour, b)).length * CC_PRIME_HONORE;
      switch (cle) {
        case "appeles": return appeles;
        case "reponse": return reponse;
        case "callBook": return callBook;
        case "tReponse": return ratio(reponse, appeles);
        case "tCallBook": return ratio(callBook, reponse);
        case "bookes": return bk;
        case "honores": return ho;
        case "ventes": return ve;
        case "ca": return ch;
        case "conclus": return co;
        case "tPresence": return ratio(ho, co);
        case "tClosing": return ratio(ve, ho);
        case "panier": return ve > 0 ? ch / ve : null;
        case "remun": return rm;
        case "coutVente": return ve > 0 ? rm / ve : null;
        case "retour": return rm > 0 && ch > 0 ? ch / rm : null;
        default: return null;
      }
    },
  });

  // Repartition entre callers.
  const parts = (cle) => lignesCaller.filter(([, v]) => v[cle] > 0).map(([nom, v]) => [nom, v[cle], couleurCaller[nom]]);
  // Calls Outbound sans caller reconnu (lien sans UTM content) : visibles au lieu de disparaitre de la repartition.
  const nonAttribues = rdvAll.filter((r) => !nomDuRdv(r)).length;
  const partsBookes = parts("bookes");
  if (nonAttribues > 0) partsBookes.push(["Non attribué", nonAttribues, "#9aa0a6"]);
  document.getElementById("coldcall-camemberts").innerHTML = [
    disque("Appelés par caller", parts("appeles"), nombre),
    disque(`Calls bookés par caller${suffixeRang}`, partsBookes, nombre),
    disque(`CA encaissé par caller${suffixeRang}`, parts("ca"), euros),
  ].join("");
  brancherSurvol(document.getElementById("coldcall-camemberts"));

  // Cartes recreees (innerHTML) : leurs ".rv" (opacite 0) ne sont jamais observes
  // par apparitions() (1er rendu de la vue seulement). Sans re-armement elles
  // restent invisibles, au chargement tardif des donnees comme apres un clic
  // sur le toggle caller.
  const cibleVue = document.getElementById("vue-sales-coldcall");
  if (cibleVue) {
    brancherInfobulles(cibleVue);
    requestAnimationFrame(() => apparitions(cibleVue));
  }
}
