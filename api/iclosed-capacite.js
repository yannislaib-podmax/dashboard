// Fonction serveur — capacité d'agenda des closers (lecture seule, iClosed).
//
// Étape de vérification : renvoie la STRUCTURE de ce que l'API iClosed expose
// (utilisateurs, plannings, créneaux réservables par événement et par closer).
// La clé API iClosed n'est jamais exposée : elle vient de la variable
// d'environnement ICLOSED_API_KEY (Vercel) et ne quitte pas le serveur.

const BASE = "https://public.api.iclosed.io";
const EVENEMENTS = {
  closing: "podmax-branding/appel-strat-gique-podmax",
  rattrapage: "podmax-branding/appel-de-diagnostic-podmax",
};
const FUSEAU = "Europe/Paris";

async function appel(cle, methode, chemin, corps) {
  const reponse = await fetch(`${BASE}${chemin}`, {
    method: methode,
    headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const texte = await reponse.text();
  let json;
  try {
    json = JSON.parse(texte);
  } catch {
    json = { brut: texte.slice(0, 300) };
  }
  return { ok: reponse.ok, statut: reponse.status, json };
}

// Résume un objet { "AAAA-MM-JJ": ["09:00", ...] } : nombre de jours et de créneaux, détail par jour.
function resumeCreneaux(dispos) {
  const jours = Object.keys(dispos || {}).sort();
  const parJour = {};
  let total = 0;
  jours.forEach((j) => {
    const n = Array.isArray(dispos[j]) ? dispos[j].length : 0;
    parJour[j] = n;
    total += n;
  });
  return { nbJours: jours.length, premierJour: jours[0] || null, dernierJour: jours[jours.length - 1] || null, totalCreneaux: total, parJour };
}

export default async function handler(req, res) {
  const cle = process.env.ICLOSED_API_KEY;
  if (!cle) {
    return res.status(500).json({ ok: false, erreur: "ICLOSED_API_KEY absente (variable Vercel non définie ou pas redéployée)" });
  }
  try {
    const sortie = { ok: true };
    const aujourdhui = new Date().toISOString().slice(0, 10);

    // 0. Événements : durée de chaque call (convertit les créneaux de départ en capacité réelle en calls).
    const ev = await appel(cle, "GET", "/v1/events?limit=100&page=0");
    const evListe = (ev.json && Array.isArray(ev.json.data) && ev.json.data) || [];
    sortie.listeEvenements = ev.ok
      ? evListe.map((e) => ({
          id: e.id,
          nom: e.name || null,
          linkPrefix: e.linkPrefix,
          type: e.eventType || null,
          duree: e.duration != null ? `${e.duration} ${String(e.durationUnit || "").toLowerCase()}` : null,
          statut: e.status || null,
          proprietaire: e.userId || null,
          fenetreJours: e.dateRangeDays != null ? e.dateRangeDays : null,
        }))
      : { statut: ev.statut, reponse: ev.json };

    // 1. Utilisateurs (identifier Peline, Hugo, Fabrice).
    const u = await appel(cle, "GET", "/v1/users");
    const listeBrute = (u.json && (u.json.data && (u.json.data.users || u.json.data))) || [];
    const liste = Array.isArray(listeBrute) ? listeBrute : [];
    sortie.utilisateurs = u.ok
      ? liste.map((x) => ({ id: x.id, nom: [x.firstName, x.lastName].filter(Boolean).join(" ") || x.name || x.fullName || null, role: x.role || null }))
      : { statut: u.statut, reponse: u.json };

    // 2. Créneaux réservables par événement, tous hôtes confondus.
    sortie.evenements = {};
    for (const [nom, linkPrefix] of Object.entries(EVENEMENTS)) {
      const r = await appel(cle, "POST", "/v1/events/eventDates", { linkPrefix, timeZone: FUSEAU, currentDate: aujourdhui });
      if (!r.ok) {
        sortie.evenements[nom] = { statut: r.statut, reponse: r.json };
        continue;
      }
      const d = r.json && r.json.data;
      sortie.evenements[nom] = { cles: d ? Object.keys(d) : null, ...resumeCreneaux(d && d.availabilities) };
    }

    // 3. Même lecture pour chaque utilisateur (événement de closing), pour voir qui porte quels créneaux.
    if (Array.isArray(sortie.utilisateurs)) {
      sortie.closingParUtilisateur = {};
      for (const user of sortie.utilisateurs.slice(0, 10)) {
        const r = await appel(cle, "POST", "/v1/events/eventDates", {
          linkPrefix: EVENEMENTS.closing,
          timeZone: FUSEAU,
          currentDate: aujourdhui,
          conditionalUsers: String(user.id),
        });
        sortie.closingParUtilisateur[`${user.id} ${user.nom || ""}`.trim()] = r.ok
          ? resumeCreneaux(r.json && r.json.data && r.json.data.availabilities)
          : { statut: r.statut, reponse: r.json };
      }
    }

    // 4. Heures exactes des 3 prochains jours pour les closers actifs (écart entre créneaux de départ).
    const ACTIFS = { "106321": "Peline YILMAZ", "108182": "Hugo Jaillard", "107337": "Fabrice wamba" };
    sortie.heures = {};
    for (const [id, nom] of Object.entries(ACTIFS)) {
      const r = await appel(cle, "POST", "/v1/events/eventDates", {
        linkPrefix: EVENEMENTS.closing,
        timeZone: FUSEAU,
        currentDate: aujourdhui,
        conditionalUsers: id,
      });
      const dispos = (r.ok && r.json && r.json.data && r.json.data.availabilities) || {};
      sortie.heures[nom] = {};
      Object.keys(dispos)
        .sort()
        .slice(0, 3)
        .forEach((j) => {
          sortie.heures[nom][j] = dispos[j];
        });
    }

    res.setHeader("Cache-Control", "s-maxage=60");
    return res.status(200).json(sortie);
  } catch (e) {
    return res.status(500).json({ ok: false, erreur: String(e && e.message ? e.message : e) });
  }
}
