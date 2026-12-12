'use strict';

// Søppeltømming (1.3.0): avfallstyper med en kjent hentedato og intervall (dager). Neste henting regnes fram fra
// datoen, så listen aldri må oppdateres for hånd. KI MSH viser det som sensor.neste_tomming («dager,Type1,Type2»).
const DAG = 86400000;
const midnatt = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.valueOf(); };

function neste(t, naa = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String((t && t.dato) || ''));
  if (!m) return null;
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).valueOf(), hver = Math.max(1, Math.round(Number(t.hver) || 7));
  const idag = midnatt(naa);
  let d = start;
  if (d < idag) d += Math.ceil(Math.round((idag - d) / DAG) / hver) * hver * DAG;
  // sommertid kan gi ±1 t – rund til midnatt
  d = midnatt(d + 12 * 3600000);
  return { navn: String(t.navn || 'Avfall'), dato: new Date(d).toISOString(), dager: Math.round((d - idag) / DAG), hver };
}

function oversikt(liste, naa = Date.now()) {
  const typer = (Array.isArray(liste) ? liste : []).map((t) => neste(t, naa)).filter(Boolean).sort((a, b) => a.dager - b.dager);
  const forst = typer.length ? typer[0].dager : null;
  return { typer, neste_dager: forst, neste: forst == null ? [] : typer.filter((t) => t.dager === forst).map((t) => t.navn) };
}

module.exports = { neste, oversikt };
