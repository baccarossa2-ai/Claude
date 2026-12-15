// Situazione dei pagamenti di un iscritto: quota di iscrizione e quote mensili dovute
// dal mese di inizio del corso a oggi (esclusi i mesi di pausa), confrontate con le ricevute.
import { db } from './db.js';
import { todayISO } from './format.js';

// tutti i corsi selezionabili: quelli impostati nelle discipline oppure, se una disciplina
// non ne ha, la disciplina stessa con le sue quote
export function courseOptions({ sedeId } = {}) {
  const out = [];
  for (const d of db.activeDisciplines()) {
    const corsi = (d.corsi || []).filter(k => !sedeId || !k.sedeId || k.sedeId === sedeId);
    if (corsi.length) {
      for (const k of corsi) out.push({ key: `${d.id}|${k.id}`, disciplinaId: d.id, corsoId: k.id, disciplina: d.nome, corso: k.nome, orari: k.orari || '', colore: d.colore, quotaMensile: Number(k.quotaMensile) || 0, quotaIscrizione: Number(k.quotaIscrizione) || 0 });
    } else if (!(d.corsi || []).length) {
      out.push({ key: `${d.id}|`, disciplinaId: d.id, corsoId: '', disciplina: d.nome, corso: '', orari: '', colore: d.colore, quotaMensile: Number(d.quotaMensile) || 0, quotaIscrizione: Number(d.quotaIscrizione) || 0 });
    }
  }
  return out;
}

export function courseLabel(isc) {
  if (!isc) return '';
  const d = db.discipline(isc.disciplinaId);
  const k = d && (d.corsi || []).find(x => x.id === isc.corsoId);
  return [d ? d.nome : isc.disciplina, k ? k.nome : isc.corso].filter(Boolean).join(' · ');
}

const monthKey = d => d.slice(0, 7);
function addMonth(key) {
  let [y, m] = key.split('-').map(Number);
  m++; if (m > 12) { m = 1; y++; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

// mesi dovuti tra inizio e oggi (compresi), saltando i mesi di pausa
export function dueMonths(startISO, untilISO = todayISO()) {
  if (!/^\d{4}-\d{2}/.test(startISO || '')) return [];
  const pause = new Set((db.settings.pauseMonths || []).map(Number));
  const out = [];
  let k = monthKey(startISO);
  const end = monthKey(untilISO);
  for (let guard = 0; k <= end && guard < 240; guard++) {
    if (!pause.has(Number(k.slice(5, 7)))) out.push(k);
    k = addMonth(k);
  }
  return out;
}

export function paymentStatus(c) {
  const isc = c.iscrizione || null;
  const recs = db.receiptsOf(c.id).filter(r => !r.annullata);
  const paidMonths = new Set(recs.flatMap(r => r.mesi || []));
  const paidTotal = recs.reduce((s, r) => s + Number(r.totale || 0), 0);
  if (!isc || !isc.dataInizio) {
    return { enrolled: false, paidMonths: [...paidMonths].sort(), unpaidMonths: [], iscrizionePagata: true, debt: 0, paidTotal, regular: true, recs };
  }
  const start = isc.dataInizio;
  const due = dueMonths(start);
  const unpaid = due.filter(k => !paidMonths.has(k));
  const startYear = start.slice(0, 4);
  // iscrizione pagata: una riga "iscrizione" in una ricevuta dalla data di inizio in poi
  const iscrizionePagata = Number(isc.quotaIscrizione || 0) <= 0 || recs.some(r => r.data >= `${startYear}-01-01` && (r.righe || []).some(l => (l.categoria || '') === 'iscrizione' || /iscriz/i.test(l.descrizione || '')));
  const debt = unpaid.length * Number(isc.quotaMensile || 0) + (iscrizionePagata ? 0 : Number(isc.quotaIscrizione || 0));
  return { enrolled: true, due, paidMonths: [...paidMonths].sort(), unpaidMonths: unpaid, iscrizionePagata, debt, paidTotal, regular: debt <= 0.004, recs };
}

// prossima quota da pagare (per proporre la ricevuta)
export function nextDueMonth(c) {
  const st = paymentStatus(c);
  if (st.unpaidMonths && st.unpaidMonths.length) return st.unpaidMonths[0];
  const cur = todayISO().slice(0, 7);
  return st.paidMonths.includes(cur) ? addMonth(cur) : cur;
}
