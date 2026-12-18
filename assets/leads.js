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
  o.partSign = leadsRat(o.signatures, o.leads);
  o.sansCall = leadsRat(o.leads - o.leadsRdv, o.leads);
  o.cashLead = leadsRat(o.cash, o.leads);
  o.cashBooke = leadsRat(o.cash, o.pris);
  o.cashHonore = leadsRat(o.cash, o.honores);
  o.panier = leadsRat(o.ca, o.signatures);
  o.cashVente = leadsRat(o.cash, o.ventes);
  return o;
}

const leadsNote = (txt) => `<div class="glass message rv">${txt}</div>`;
const leadsScore1 = (v) => (v === null || v === undefined ? "—" : (Math.round(v * 10) / 10).toString().replace(".", ",") + " / 100");

// SOURCE UNIQUE de la page Leads pour les volumes : les leads (TRACK_LEADS) et les calls R1 Closing + Rattrapage
// (TRACK_CLOSING_TOUS + TRACK_RATT, venus de /api/tracking). Les cartes, la courbe, la temporalité, le classement de
// provenance, les relances et les camemberts comptent donc exactement les mêmes lignes, quel que soit le réglage
// Closing / Rattrapage des autres pages.
function leadsLignesTrack(plage) {
  const dansPlage = plage ? (l) => l.jour && l.jour >= plage[0] && l.jour <= plage[1] : dansPeriode;
  const leads = parCanalEtProduitTrack(TRACK_LEADS.filter(dansPlage));
  const rdv = parCanalEtProduitTrack([...TRACK_CLOSING_TOUS, ...TRACK_RATT].filter((r) => r.rangR === 1).filter(dansPlage));
  const parJour = {};
  const pt = (j) => (parJour[j] = parJour[j] || { jour: j, leads: 0, rendezVous: 0, rendezVousClosing: 0, rendezVousRattrapage: 0, ventes: 0 });
  leads.forEach((l) => {
    if (l.jour) pt(l.jour).leads += 1;
  });
  rdv.forEach((r) => {
    if (!r.jour) return;
    const p = pt(r.jour);
    if (!r.venteSeule) {
      p.rendezVous += 1;
      if (r.typeAppel === "Rattrapage") p.rendezVousRattrapage += 1;
      else p.rendezVousClosing += 1;
    }
    p.ventes += r.vente || 0;
  });
  return Object.values(parJour).sort((a, b) => (a.jour < b.jour ? -1 : 1));
}

function vueLeads() {
  if (!document.getElementById("vue-leads")) return;
  LEADS_LIGNES = leadsLignesTrack();
  const plage = plagePrecedente();
  LEADS_PREC = plage ? leadsLignesTrack(plage) : null;
  leadsVolume();
  leadsQualite();
  // Classement de provenance, relances, camemberts (vueTracking force lui-même le mode Closing + Rattrapage).
  vueTracking();
  leadsScore();
  // Les blocs ci-dessus viennent d'être reconstruits (innerHTML) : leurs éléments « .rv » sont neufs, jamais observés par
  // l'animation d'apparition (qui ne tourne qu'au changement de page). On la relance, sans rien masquer de ce qui est déjà visible.
  const vue = document.querySelector(".vue.active");
  if (vue && (vue.id === "vue-leads" || vue.id === "vue-score") && typeof apparitions === "function") requestAnimationFrame(() => apparitions(vue));
}

/* ---------- 1 · Combien de leads et de calls bookés ? ---------- */

// Répartition Closing / Rattrapage d'une carte de calls : volume et part du total.
function leadsRepartTypes(total) {
  const lignes = LEADS_LIGNES || [];
  return [["Closing", "rendezVousClosing"], ["Rattrapage", "rendezVousRattrapage"]]
    .map(([nom, cle]) => {
      const v = somme(lignes, cle);
      return `<b>${nombre(v)}</b> ${nom} · ${total > 0 ? pourcent(v / total) : "—"}`;
    })
    .join("<br>");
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

/* ---------- Page Score : sections 2 à 8 ---------- */

const LEADS_COULEURS = { A: "#C84FE8", B: "#8E4BD8", C: "#5E4390", D: "#4A3A70", NS: "#3A3550" };
const leadsEur = (v) => (v === null || v === undefined ? "—" : euros(Math.round(v)));

// Indicateurs suivis dans les courbes « Évolution des KPI » des sections 2 à 5.
const LEADS_MET = {
  booking: { libelleCourt: "Taux de booking", format: pourcent, decimal: true },
  sansCall: { libelleCourt: "Leads sans call booké", format: pourcent, decimal: true },
  annulation: { libelleCourt: "Taux d'annulation", format: pourcent, decimal: true },
  show: { libelleCourt: "Taux de show", format: pourcent, decimal: true },
  presence: { libelleCourt: "Présence global", format: pourcent, decimal: true },
  closing: { libelleCourt: "Taux de closing", format: pourcent, decimal: true },
  perfFunnel: { libelleCourt: "Performance funnel", format: pourcent, decimal: true },
  partSign: { libelleCourt: "Leads qui signent", format: pourcent, decimal: true },
  cashLead: { libelleCourt: "Cash par lead", format: leadsEur },
  cashBooke: { libelleCourt: "Cash par call booké", format: leadsEur },
  cashHonore: { libelleCourt: "Cash par call présent", format: leadsEur },
  cashVente: { libelleCourt: "Cash par vente", format: leadsEur },
  panier: { libelleCourt: "Panier moyen", format: leadsEur },
};

// Carte « une barre par classe » (modèle du rapport) : titre, sous-titre, A/B/C/D, volumes en petit, A+B contre C+D en pied.
function leadsCarteBarres(titre, sous, g, cle, format, detail) {
  const valeurs = g.classes.map((c) => c.a[cle]);
  const max = Math.max(...valeurs.map((v) => v || 0), 0);
  const lignes = g.classes
    .map((c, i) => {
      const v = valeurs[i];
      const w = v === null || !max ? 0 : Math.max(3, Math.round((v / max) * 100));
      return `<div class="lb-ligne"><span class="lb-lib">${c.k}</span><div class="lb-piste"><i class="lb-barre" style="width:${w}%;background:${LEADS_COULEURS[c.k]}"></i></div><span class="lb-val">${v === null ? "—" : format(v)}<small>${detail(c.a)}</small></span></div>`;
    })
    .join("");
  return `<div class="glass lb-carte rv"><div class="lb-titre">${titre}</div><div class="lb-sous">${sous}</div>${lignes}<div class="lb-pied">A + B : <b>${g.ab[cle] === null ? "—" : format(g.ab[cle])}</b> · C + D : <b>${g.cd[cle] === null ? "—" : format(g.cd[cle])}</b></div></div>`;
}

// Courbe « Évolution des KPI » d'une section : mêmes leads, au jour de capture.
function leadsCourbeSection(id, rows, defaut, cles) {
  courbeKpiPage(id, {
    defaut,
    groupes: [["Indicateurs", cles]],
    metriques: Object.fromEntries(cles.map((k) => [k, LEADS_MET[k]])),
    jours: rows.map((r) => r.jour),
    calcul: (cle, b) => aggLeads(rows.filter((r) => dansBloc(r.jour, b)))[cle],
  });
}

function leadsScore() {
  const zones = ["score-reserve", "score-venue", "score-achat", "score-argent", "score-produits", "score-utile", "score-traiter"];
  if (!document.getElementById("score-reserve")) return;
  if (LEADS_ERREUR) {
    zones.forEach((id) => {
      const z = document.getElementById(id);
      if (z) z.innerHTML = leadsNote(`Données indisponibles : ${LEADS_ERREUR}`);
    });
    return;
  }
  const rows = leadsFiltres();
  const g = {
    classes: LEADS_CLASSES.map(([k]) => ({ k, a: aggLeads(rows.filter((r) => r.classe === k)) })),
    ab: aggLeads(rows.filter((r) => r.classe === "A" || r.classe === "B")),
    cd: aggLeads(rows.filter((r) => r.classe === "C" || r.classe === "D")),
  };
  const set = (id, html) => {
    const z = document.getElementById(id);
    if (z) z.innerHTML = html;
  };
  const sur = (n, d, mot = "") => `${nombre(n)} sur ${nombre(d)}${mot}`;

  // 2 · Réservent-ils un call ?
  set(
    "score-reserve",
    leadsCarteBarres("Taux de booking", "% des leads qui réservent un call", g, "booking", pourcent, (a) => sur(a.leadsRdv, a.leads)) +
      leadsCarteBarres("Leads sans call booké", "% des leads qui n'ont réservé aucun call", g, "sansCall", pourcent, (a) => sur(a.leads - a.leadsRdv, a.leads))
  );
  leadsCourbeSection("kpi-score-reserve", rows, "booking", ["booking", "sansCall"]);

  // 3 · Viennent-ils au call ?
  set(
    "score-venue",
    leadsCarteBarres("Taux d'annulation", "annulés sur RDV prévus passés", g, "annulation", pourcent, (a) => sur(a.annules, a.passes)) +
      leadsCarteBarres("Taux de show", "honorés sur conclus (honorés + no-show)", g, "show", pourcent, (a) => sur(a.honores, a.conclus)) +
      leadsCarteBarres("Présence global", "honorés sur RDV prévus passés", g, "presence", pourcent, (a) => sur(a.honores, a.passes))
  );
  leadsCourbeSection("kpi-score-venue", rows, "show", ["annulation", "show", "presence"]);

  // 4 · Achètent-ils ?
  set(
    "score-achat",
    leadsCarteBarres("Taux de closing", "ventes sur calls honorés", g, "closing", pourcent, (a) => `${sur(a.ventes, a.honores)} · ${nombre(a.signatures)} sig.`) +
      leadsCarteBarres("Performance funnel", "ventes sur RDV prévus passés", g, "perfFunnel", pourcent, (a) => sur(a.ventes, a.passes)) +
      leadsCarteBarres("Leads qui signent", "signatures sur leads", g, "partSign", pourcent, (a) => sur(a.signatures, a.leads))
  );
  leadsCourbeSection("kpi-score-achat", rows, "closing", ["closing", "perfFunnel", "partSign"]);

  // 5 · Combien rapportent-ils ?
  set(
    "score-argent",
    leadsCarteBarres("Cash par lead", "cash encaissé ÷ leads", g, "cashLead", leadsEur, (a) => `${leadsEur(a.cash)} · ${nombre(a.leads)} leads`) +
      leadsCarteBarres("Cash par call booké", "cash encaissé ÷ calls bookés", g, "cashBooke", leadsEur, (a) => `${leadsEur(a.cash)} · ${nombre(a.pris)} calls`) +
      leadsCarteBarres("Cash par call présent", "cash encaissé ÷ calls honorés", g, "cashHonore", leadsEur, (a) => `${leadsEur(a.cash)} · ${nombre(a.honores)} honorés`) +
      leadsCarteBarres("Cash par vente", "cash encaissé ÷ ventes", g, "cashVente", leadsEur, (a) => `${leadsEur(a.cash)} · ${nombre(a.ventes)} vente${a.ventes > 1 ? "s" : ""}`) +
      leadsCarteBarres("Panier moyen", "CA contracté ÷ signatures", g, "panier", leadsEur, (a) => `${leadsEur(a.ca)} · ${nombre(a.signatures)} sig.`)
  );
  leadsCourbeSection("kpi-score-argent", rows, "cashLead", ["cashLead", "cashBooke", "cashHonore", "cashVente", "panier"]);

  // 6 · Qu'achètent-ils ? (barres empilées par classe)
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
  const lp = [...prod.entries()].sort((x, y) => y[1].n - x[1].n);
  const maxN = Math.max(...lp.map(([, o]) => o.n), 1);
  set(
    "score-produits",
    lp.length
      ? `<div class="glass lb-carte lb-large rv"><div class="lb-legende">${["A", "B", "C", "D", "NS"].map((k) => `<span><i style="background:${LEADS_COULEURS[k]}"></i>${k === "NS" ? "Non scoré" : k}</span>`).join("")}</div>${lp
          .map(
            ([nom, o]) => `<div class="lb-prod"><div class="lb-prod-tete"><b>${nom}</b><span>${nombre(o.n)} achat${o.n > 1 ? "s" : ""} · prix moyen ${leadsEur(o.montant / o.n)} · cash ${leadsEur(o.cash)}</span></div><div class="lb-piste lb-pile" style="width:${Math.max(12, Math.round((o.n / maxN) * 100))}%">${["A", "B", "C", "D", "NS"].filter((k) => o[k] > 0).map((k) => `<i style="flex:${o[k]};background:${LEADS_COULEURS[k]}" title="${k === "NS" ? "Non scoré" : "Classe " + k} : ${o[k]}">${k === "NS" ? "NS" : k} · ${o[k]}</i>`).join("")}</div></div>`
          )
          .join("")}</div>`
      : `<div class="glass message rv">Aucun achat parmi les leads de la période.</div>`
  );

  // 7 · Le score est-il utile ? A + B contre C + D
  const vs = (titre, sous, cle, format) => {
    const x = g.ab[cle];
    const y = g.cd[cle];
    const rapport = x !== null && y !== null && y > 0 ? x / y : null;
    const max = Math.max(x || 0, y || 0);
    const ligne = (lib, v, couleur) => `<div class="lb-ligne lb-ligne-large"><span class="lb-lib lb-lib-large">${lib}</span><div class="lb-piste"><i class="lb-barre" style="width:${v === null || !max ? 0 : Math.max(3, Math.round((v / max) * 100))}%;background:${couleur}"></i></div><span class="lb-val">${v === null ? "—" : format(v)}</span></div>`;
    return `<div class="glass lb-carte rv"><div class="lb-titre">${titre}</div><div class="lb-sous">${sous}</div>${ligne("A + B", x, LEADS_COULEURS.A)}${ligne("C + D", y, LEADS_COULEURS.C)}<div class="lb-pied">${rapport === null ? "écart non calculable" : `A + B = <b>×${(Math.round(rapport * 10) / 10).toString().replace(".", ",")}</b> les C + D`}</div></div>`;
  };
  const petit = g.ab.leads < 30 || g.cd.leads < 30 || g.ab.ventes + g.cd.ventes < 5;
  let verdict;
  if (g.ab.cashLead === null || g.cd.cashLead === null) verdict = "Pas assez de leads scorés sur la période pour comparer.";
  else if (g.cd.cashLead === 0 && g.ab.cashLead > 0) verdict = "Les leads A + B ont déjà rapporté du cash, les C + D rien pour l'instant : le score semble bien séparer les leads.";
  else if (g.cd.cashLead === 0) verdict = "Aucun cash encaissé encore, ni sur les A + B ni sur les C + D : impossible de conclure.";
  else {
    const r = g.ab.cashLead / g.cd.cashLead;
    verdict =
      r >= 1.3
        ? `Oui, le score sépare bien : un lead A + B rapporte ${(Math.round(r * 10) / 10).toString().replace(".", ",")} fois plus de cash qu'un lead C + D.`
        : r <= 0.77
          ? `Non, pas pour l'instant : un lead C + D rapporte plus de cash qu'un lead A + B (A + B = ×${(Math.round(r * 10) / 10).toString().replace(".", ",")}).`
          : "Écart faible entre A + B et C + D : le score ne sépare pas nettement les leads sur cette période.";
  }
  set(
    "score-utile",
    `<div class="lb-grille">${vs("Taux de booking", "leads qui réservent", "booking", pourcent)}${vs("Taux de closing", "ventes sur calls honorés", "closing", pourcent)}${vs("Cash par lead", "cash encaissé ÷ leads", "cashLead", leadsEur)}</div>` +
      `<div class="convention lb-verdict rv"><strong>${verdict}</strong>${petit ? " Échantillon encore petit (moins de 30 leads par groupe ou moins de 5 ventes) : à confirmer avec plus de recul." : ""}</div>`
  );

  // 8 · Que reste-t-il à traiter ? Volumes seulement, toutes périodes confondues (filtres canal / produit / source appliqués).
  const stock = LEADS_ROWS.filter((r) => (CANAL === "tout" || r.canal === CANAL) && (PRODUIT === "tout" || r.produit === PRODUIT) && (SOURCE === "tout" || r.source === SOURCE) && (r.classe === "A" || r.classe === "B") && !(r.pris > 0));
  const age = (r) => (r.jour ? Math.max(0, Math.round((Date.parse(AUJOURDHUI) - Date.parse(r.jour)) / 86400000)) : 9999);
  const nA = stock.filter((r) => r.classe === "A").length;
  const nB = stock.length - nA;
  const n7 = stock.filter((r) => age(r) <= 7).length;
  const n30 = stock.filter((r) => age(r) > 7 && age(r) <= 30).length;
  const nPlus = stock.length - n7 - n30;
  set(
    "score-traiter",
    carte("Leads A sans call booké", nombre(nA), "leads chauds (85-100) qui n'ont encore réservé aucun call") +
      carte("Leads B sans call booké", nombre(nB), "leads qualifiés (65-84) qui n'ont encore réservé aucun call") +
      carte("Total à traiter en priorité", nombre(stock.length), `${nombre(n7)} arrivés il y a 7 jours ou moins<br>${nombre(n30)} de 8 à 30 jours<br>${nombre(nPlus)} de plus de 30 jours`)
  );
}
