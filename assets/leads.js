// Page « Leads » (Acquisition) — qualité des leads et pouvoir prédictif du score.
// Script classique chargé après app.js : il partage ses variables globales (DEBUT, FIN, CANAL, PRODUIT, SOURCE…)
// et ses helpers (carte, nombre, pourcent, courbeKpiPage…). Données : /api/leads (une ligne PAR LEAD, datée de la capture).
//
// Blocs : 1 volumes (lignes ACQUISITION, comme l'ancien Funnel) · 2 qualité · 3 provenance · 4 le score prédit-il les ventes ?
// Les leads sans score sont exclus des moyennes et des bases de pourcentage de score, et montrés à part (« couverture »).

let LEADS_ROWS = [];
let LEADS_ERREUR = "chargement en cours…";
let LEADS_LIGNES = [];
let LEADS_PREC = null;
let LEADS_TYPES = null; // [lignes Closing, lignes Rattrapage]

const LEADS_CLASSES = [
  ["A", "A · Lead chaud"],
  ["B", "B · Qualifié"],
  ["C", "C · Tiède"],
  ["D", "D · Froid"],
];
const LEADS_NR = "Non renseigné";

async function chargerLeads() {
  LEADS_ERREUR = "chargement en cours…";
  try {
    const reponse = await fetch("/api/leads");
    const donnees = await reponse.json();
    if (!reponse.ok) throw new Error(donnees.erreur || "Erreur inconnue");
    LEADS_ROWS = (donnees.leads || []).map((l) => ({ ...l, source: l.source || deriverSource(l.canal) }));
    LEADS_ERREUR = null;
  } catch (e) {
    LEADS_ERREUR = e.message;
  }
  vueLeads();
}

const leadsRat = (a, b) => (b > 0 ? a / b : null);

// Leads de la période (ou d'une plage donnée, pour la comparaison) avec les filtres canal / produit / source de la barre.
function leadsFiltres(plage) {
  return LEADS_ROWS.filter((r) => {
    if (!r.jour) return false;
    const dansPlage = plage ? r.jour >= plage[0] && r.jour <= plage[1] : dansPeriode(r);
    return dansPlage && (CANAL === "tout" || r.canal === CANAL) && (PRODUIT === "tout" || r.produit === PRODUIT) && (SOURCE === "tout" || r.source === SOURCE);
  });
}

function aggLeads(rows) {
  const o = { leads: rows.length, scores: 0, somme: 0, A: 0, B: 0, C: 0, D: 0, pris: 0, annules: 0, honores: 0, noShow: 0, aVenir: 0, leadsRdv: 0, signatures: 0, ventes: 0, ca: 0, cash: 0 };
  rows.forEach((r) => {
    if (r.classe) {
      o.scores += 1;
      o[r.classe] += 1;
      o.somme += r.score || 0;
    }
    o.pris += r.pris || 0;
    o.annules += r.annules || 0;
    o.honores += r.honores || 0;
    o.noShow += r.noShow || 0;
    o.aVenir += r.aVenir || 0;
    if (r.pris > 0) o.leadsRdv += 1;
    o.signatures += r.signature || 0;
    o.ventes += r.vente || 0;
    o.ca += r.ca || 0;
    o.cash += r.cash || 0;
  });
  o.scoreMoyen = o.scores ? o.somme / o.scores : null;
  o.couverture = leadsRat(o.scores, o.leads);
  o.partAB = leadsRat(o.A + o.B, o.scores);
  o.passes = o.pris - o.aVenir; // RDV prévus passés (hors RDV encore à venir)
  o.conclus = o.honores + o.noShow;
  o.booking = leadsRat(o.leadsRdv, o.leads);
  o.annulation = leadsRat(o.annules, o.passes);
  o.show = leadsRat(o.honores, o.conclus);
  o.presence = leadsRat(o.honores, o.passes);
  o.closing = leadsRat(o.ventes, o.honores);
  o.perfFunnel = leadsRat(o.ventes, o.passes);
  return o;
}

const leadsNote = (txt) => `<div class="glass message rv">${txt}</div>`;
const leadsScore1 = (v) => (v === null || v === undefined ? "—" : (Math.round(v * 10) / 10).toString().replace(".", ",") + " / 100");

function vueLeads(lignes, precedentes, parType) {
  if (lignes !== undefined) {
    LEADS_LIGNES = lignes;
    LEADS_PREC = precedentes;
    LEADS_TYPES = parType || null;
  }
  if (!document.getElementById("vue-leads")) return;
  leadsVolume();
  leadsQualite();
  // Provenance toujours en « Tous » (Closing + Rattrapage), sans toucher au réglage des autres pages.
  const modePrec = ACQ_MODE;
  ACQ_MODE = "tous";
  appliquerDonneesTrack();
  vueTracking();
  ACQ_MODE = modePrec;
  appliquerDonneesTrack();
  // classement de provenance (données de /api/tracking + qualité ci-dessous)
  leadsPredictif();
}

/* ---------- 1 · Combien de leads et de calls bookés ? ---------- */

// Répartition Closing / Rattrapage d'une carte de calls : volume et part du total.
function leadsRepartTypes(total) {
  if (!LEADS_TYPES) return "calls pris dans la période";
  const noms = ["Closing", "Rattrapage"];
  return LEADS_TYPES.map((ls, i) => {
    const v = somme(ls, "rendezVous");
    return `<b>${nombre(v)}</b> ${noms[i]} · ${total > 0 ? pourcent(v / total) : "—"}`;
  }).join("<br>");
}

function leadsVolume() {
  const lignes = LEADS_LIGNES || [];
  const prec = LEADS_PREC;
  const leads = somme(lignes, "leads");
  const rdv = somme(lignes, "rendezVous");
  const booking = leadsRat(rdv, leads);
  const leadsP = prec ? somme(prec, "leads") : null;
  const rdvP = prec ? somme(prec, "rendezVous") : null;
  const bookingP = prec ? leadsRat(rdvP, leadsP) : null;
  document.getElementById("leads-volume").innerHTML =
    carte("Leads", nombre(leads), "capturés dans la période", prec ? ecartDe(leads, leadsP, "leads") : null, REF.lead) +
    carte("Calls bookés", nombre(rdv), leadsRepartTypes(rdv), prec ? ecartDe(rdv, rdvP, "rendezVous") : null, REF.prise) +
    carte("Taux de booking", pourcent(booking), "calls bookés ÷ leads de la période", booking !== null && bookingP !== null ? ecartPoints(booking, bookingP) : null);

  courbeKpiPage("kpi-leads-volume", {
    defaut: "leads",
    groupes: [["Volumes", ["leads", "rendezVous"]], ["Taux", ["booking"]]],
    metriques: {
      leads: { libelleCourt: "Leads", format: nombre },
      rendezVous: { libelleCourt: "Calls bookés", format: nombre },
      booking: { libelleCourt: "Taux de booking", format: pourcent, decimal: true },
    },
    jours: lignes.map((l) => l.jour),
    calcul: (cle, b) => {
      const ls = lignes.filter((l) => dansBloc(l.jour, b));
      const l = somme(ls, "leads");
      const r = somme(ls, "rendezVous");
      return cle === "leads" ? l : cle === "rendezVous" ? r : leadsRat(r, l);
    },
  });

  graphiqueTemporalite(lignes);
}

/* ---------- 2 · Quelle qualité ? ---------- */

function leadsQualite() {
  const cible = document.getElementById("leads-qualite");
  const classes = document.getElementById("leads-classes");
  if (!cible || !classes) return;
  if (LEADS_ERREUR) {
    cible.innerHTML = leadsNote(`Score indisponible : ${LEADS_ERREUR}`);
    classes.innerHTML = "";
    return;
  }
  const rows = leadsFiltres();
  const a = aggLeads(rows);
  const plage = plagePrecedente();
  const p = plage ? aggLeads(leadsFiltres(plage)) : null;
  const faible = a.leads > 0 && a.couverture < 0.5;

  cible.innerHTML =
    carte(
      "Score moyen",
      leadsScore1(a.scoreMoyen),
      a.scores ? `sur ${nombre(a.scores)} lead${a.scores > 1 ? "s" : ""} scoré${a.scores > 1 ? "s" : ""}` : "aucun lead scoré",
      p && a.scoreMoyen !== null && p.scoreMoyen !== null ? ecartDe(a.scoreMoyen, p.scoreMoyen, "scoreMoyen") : null,
      REF.lead
    ) +
    carte(
      "Part A + B",
      pourcent(a.partAB),
      a.scores ? `${nombre(a.A + a.B)} lead${a.A + a.B > 1 ? "s" : ""} chaud${a.A + a.B > 1 ? "s" : ""} ou qualifié${a.A + a.B > 1 ? "s" : ""} sur ${nombre(a.scores)} scorés` : "aucun lead scoré",
      p && a.partAB !== null && p.partAB !== null ? ecartPoints(a.partAB, p.partAB) : null,
      REF.lead
    ) +
    carte(
      "Couverture du score",
      pourcent(a.couverture),
      `${nombre(a.scores)} scorés sur ${nombre(a.leads)} leads` + (faible ? "<br><small>Moins de la moitié des leads sont scorés : les moyennes sont fragiles.</small>" : ""),
      p && a.couverture !== null && p.couverture !== null ? ecartPoints(a.couverture, p.couverture) : null,
      REF.lead
    ) +
    carte("Non scorés", nombre(a.leads - a.scores), a.leads ? `${pourcent((a.leads - a.scores) / a.leads)} des leads · exclus des moyennes` : null, null, REF.lead);

  classes.innerHTML = LEADS_CLASSES.map(([k, nom]) => {
    const n = a[k];
    const sous = rows.filter((r) => r.classe === k);
    const bk = leadsRat(sous.filter((r) => r.pris > 0).length, sous.length);
    return carte(nom, nombre(n), a.scores ? `${pourcent(leadsRat(n, a.scores))} des scorés<br>${pourcent(bk)} en call booké` : null, p ? ecartPoints(leadsRat(n, a.scores) ?? 0, leadsRat(p[k], p.scores) ?? 0) : null, REF.lead);
  }).join("");

  const SCORES = new Set(["scoreMoyen", "partAB", "partD"]);
  courbeKpiPage("kpi-leads-qualite", {
    defaut: "scoreMoyen",
    groupes: [["Score", ["scoreMoyen", "partAB", "partD"]], ["Volumes", ["leadsScores", "couverture"]]],
    metriques: {
      scoreMoyen: { libelleCourt: "Score moyen", format: leadsScore1, decimal: true },
      partAB: { libelleCourt: "Part A + B", format: pourcent, decimal: true },
      partD: { libelleCourt: "Part D", format: pourcent, decimal: true },
      leadsScores: { libelleCourt: "Leads scorés", format: nombre },
      couverture: { libelleCourt: "Couverture du score", format: pourcent, decimal: true },
    },
    jours: rows.map((r) => r.jour),
    calcul: (cle, b) => {
      const g = aggLeads(rows.filter((r) => dansBloc(r.jour, b)));
      if (SCORES.has(cle) && (g.scores === 0 || g.couverture < 0.5)) return null; // couverture < 50 % : période non tracée
      if (cle === "scoreMoyen") return g.scoreMoyen;
      if (cle === "partAB") return g.partAB;
      if (cle === "partD") return leadsRat(g.D, g.scores);
      if (cle === "leadsScores") return g.scores;
      return g.couverture;
    },
  });
}

/* ---------- 3 · D'où viennent-ils ? ---------- */
// Le classement vit dans app.js (vueTracking / trackClassement) ; on lui fournit la qualité des leads par valeur.

function leadsQualiteDe(champ, nom, prec) {
  const plage = prec ? plagePrecedente() : undefined;
  if (prec && !plage) return {};
  const rs = leadsFiltres(plage).filter((r) => (r[champ] || LEADS_NR) === nom);
  const a = aggLeads(rs);
  return { scoreMoyen: a.scoreMoyen, partAB: a.partAB, scores: a.scores, leadsQ: a.leads, nbAB: a.A + a.B };
}

/* ---------- 4 · Le score prédit-il les ventes ? ---------- */

function leadsPredictif() {
  const zone = document.getElementById("leads-predictif");
  if (!zone) return;
  if (LEADS_ERREUR) {
    zone.innerHTML = leadsNote(`Données indisponibles : ${LEADS_ERREUR}`);
    return;
  }
  const rows = leadsFiltres();
  const groupes = [
    ...LEADS_CLASSES.map(([k, nom]) => [nom, rows.filter((r) => r.classe === k)]),
    ["A + B", rows.filter((r) => r.classe === "A" || r.classe === "B")],
    ["C + D", rows.filter((r) => r.classe === "C" || r.classe === "D")],
    ["Non scoré", rows.filter((r) => !r.classe)],
    ["Total", rows],
  ].map(([nom, rs]) => ({ nom, rs, a: aggLeads(rs), total: nom === "Total" }));

  const table = (entetes, cellules) => `<div class="glass cadre-table rv"><table>
    <thead><tr><th>Classe</th>${entetes.map((e) => `<th>${e}</th>`).join("")}</tr></thead>
    <tbody>${groupes.map((g) => `<tr${g.total ? ' class="total"' : ""}><td>${g.nom}</td>${cellules(g.a, g.rs).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const eur = (v) => (v === null ? "—" : euros(Math.round(v)));

  zone.innerHTML =
    `<h3 class="sous-titre-fort rv">Volumes</h3>` +
    table(["Leads", "Calls bookés", "Calls prévus passés", "Calls honorés", "Ventes", "Cash encaissé"], (a) => [
      nombre(a.leads),
      nombre(a.pris),
      nombre(a.passes),
      nombre(a.honores),
      `${nombre(a.ventes)} <small>(${nombre(a.signatures)} sig.)</small>`,
      euros(Math.round(a.cash)),
    ]) +
    `<h3 class="sous-titre-fort rv">Taux de conversion</h3>` +
    table(["Booking", "Annulation", "Show", "Présence global", "Closing", "Perf. funnel"], (a) => [
      pourcent(a.booking),
      pourcent(a.annulation),
      pourcent(a.show),
      pourcent(a.presence),
      pourcent(a.closing),
      pourcent(a.perfFunnel),
    ]) +
    `<h3 class="sous-titre-fort rv">Argent</h3>` +
    table(["CA contracté", "Cash encaissé", "Panier moyen", "Panier encaissé", "Cash / lead", "Cash / call booké", "Cash / honoré"], (a) => [
      euros(Math.round(a.ca)),
      euros(Math.round(a.cash)),
      eur(leadsRat(a.ca, a.signatures)),
      eur(leadsRat(a.cash, a.ventes)),
      eur(leadsRat(a.cash, a.leads)),
      eur(leadsRat(a.cash, a.pris)),
      eur(leadsRat(a.cash, a.honores)),
    ]);

  // Produits achetés, répartis par classe de score.
  const prod = new Map();
  rows.forEach((r) =>
    (r.achats || []).forEach((x) => {
      const k = x.produit || LEADS_NR;
      if (!prod.has(k)) prod.set(k, { n: 0, montant: 0, cash: 0, A: 0, B: 0, C: 0, D: 0, NS: 0 });
      const o = prod.get(k);
      o.n += 1;
      o.montant += x.montant || 0;
      o.cash += x.cash || 0;
      o[r.classe || "NS"] += 1;
    })
  );
  const lignesProd = [...prod.entries()].sort((x, y) => y[1].n - x[1].n);
  const tot = lignesProd.reduce((t, [, o]) => ({ n: t.n + o.n, montant: t.montant + o.montant, cash: t.cash + o.cash, A: t.A + o.A, B: t.B + o.B, C: t.C + o.C, D: t.D + o.D, NS: t.NS + o.NS }), { n: 0, montant: 0, cash: 0, A: 0, B: 0, C: 0, D: 0, NS: 0 });
  const lp = (nom, o, total) => `<tr${total ? ' class="total"' : ""}><td>${nom}</td><td>${nombre(o.n)}</td><td>${euros(Math.round(o.montant / (o.n || 1)))}</td><td>${nombre(o.A)}</td><td>${nombre(o.B)}</td><td>${nombre(o.C)}</td><td>${nombre(o.D)}</td><td>${nombre(o.NS)}</td><td>${euros(Math.round(o.montant))}</td><td>${euros(Math.round(o.cash))}</td></tr>`;
  zone.innerHTML +=
    `<h3 class="sous-titre-fort rv">Produits achetés</h3>` +
    (lignesProd.length
      ? `<div class="glass cadre-table rv"><table><thead><tr><th>Produit</th><th>Achats</th><th>Prix moyen</th><th>A</th><th>B</th><th>C</th><th>D</th><th>Non scoré</th><th>CA contracté</th><th>Cash encaissé</th></tr></thead>
         <tbody>${lignesProd.map(([n, o]) => lp(n, o, false)).join("")}${lp("Total", tot, true)}</tbody></table></div>`
      : `<div class="glass message rv">Aucun achat parmi les leads de la période.</div>`);
}
