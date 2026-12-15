// Fonction serveur — capacité d'agenda des closers (lecture seule, iClosed).
//
// Lit les plannings de disponibilité iClosed (GET /v1/userAvailabilities) et
// renvoie, par utilisateur, les plages horaires par jour de semaine.
// La clé API iClosed n'est jamais exposée : elle vient de la variable
// d'environnement ICLOSED_API_KEY (Vercel) et ne quitte pas le serveur.
//
// Étape de vérification : cette route ne renvoie que la STRUCTURE des
// plannings (jours, plages, fuseau, événements liés). Aucun secret.

const BASE = "https://public.api.iclosed.io";

export default async function handler(req, res) {
  const cle = process.env.ICLOSED_API_KEY;
  if (!cle) {
    return res.status(500).json({ ok: false, erreur: "ICLOSED_API_KEY absente (variable d'environnement Vercel non définie ou pas redéployée)" });
  }
  try {
    const reponse = await fetch(`${BASE}/v1/userAvailabilities`, {
      headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    });
    const texte = await reponse.text();
    let corps;
    try {
      corps = JSON.parse(texte);
    } catch {
      corps = { brut: texte.slice(0, 300) };
    }
    if (!reponse.ok) {
      // 401 = clé invalide, 403 = scope availabilities:read manquant, 429 = limite de débit.
      return res.status(200).json({ ok: false, statut: reponse.status, reponse: corps });
    }
    const plannings = (corps.data || []).map((p) => ({
      id: p.id,
      nom: p.name,
      userId: p.userId,
      fuseau: p.timeZone,
      parDefaut: p.isDefault,
      evenements: p.eventId,
      jours: (p.userAvailabilityDays || [])
        .filter((j) => j.active)
        .map((j) => ({ jour: j.name, plages: (j.timings || []).map((t) => `${t.startTime}-${t.endTime}`) })),
    }));
    res.setHeader("Cache-Control", "s-maxage=300");
    return res.status(200).json({ ok: true, nbPlannings: plannings.length, plannings });
  } catch (e) {
    return res.status(500).json({ ok: false, erreur: String(e && e.message ? e.message : e) });
  }
}
