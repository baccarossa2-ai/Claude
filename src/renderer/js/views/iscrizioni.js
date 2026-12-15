// Elenco delle iscrizioni: corso, quote, situazione dei pagamenti e certificato di ogni iscritto,
// con filtri per sede e per stato e il pulsante per una nuova iscrizione.
import { db } from '../lib/db.js';
import { icon, on, $, $$, avatar, emptyState } from '../lib/ui.js';
import { go } from '../lib/router.js';
import { esc, euro, date, daysUntil, fullName, normalize } from '../lib/format.js';
import { courseLabel, paymentStatus } from '../lib/payments.js';
import { shareEnrollment } from './iscrizione.js';

export default {
  title: 'Iscrizioni',
  render(root, params, query) {
    const st = { q: query.q || '', sede: query.sede ?? (db.settings.currentSede || ''), filtro: query.filtro || 'tutti' };

    const draw = () => {
      const sedi = db.sedi();
      const terms = normalize(st.q).split(/\s+/).filter(Boolean);
      const all = db.clients.filter(c => c.stato !== 'sospeso' && (c.iscrizione && c.iscrizione.disciplinaId));
      const inSede = all.filter(c => !st.sede || (c.iscrizione.sedeId || c.sedeId) === st.sede || !(c.iscrizione.sedeId || c.sedeId));
      const rows = inSede.map(c => ({ c, p: paymentStatus(c), d: daysUntil(c.certificato && c.certificato.scadenza) }));
      const shown = rows.filter(({ c, p, d }) => {
        if (st.filtro === 'debito' && p.regular) return false;
        if (st.filtro === 'regolari' && !p.regular) return false;
        if (st.filtro === 'certificato' && !(d === null || d < 0)) return false;
        if (!terms.length) return true;
        const hay = normalize([c.nome, c.cognome, c.codiceFiscale, c.telefono, courseLabel(c.iscrizione)].join(' '));
        return terms.every(x => hay.includes(x));
      }).sort((a, b) => fullName(a.c).localeCompare(fullName(b.c)));
      const debt = rows.reduce((s, r) => s + r.p.debt, 0);
      const regular = rows.filter(r => r.p.regular).length;
      const certKo = rows.filter(r => r.d === null || r.d < 0).length;
      const notEnrolled = db.clients.filter(c => c.stato !== 'sospeso' && !(c.iscrizione && c.iscrizione.disciplinaId)).length;

      root.innerHTML = `
        <div class="page-head"><div><div class="eyebrow">Segreteria</div><h1>Iscrizioni</h1><p>Modulo di iscrizione con lettore di codici a barre, corsi, quote e situazione dei pagamenti.</p></div>
          <div class="actions"><button class="btn primary lg" id="nuova">${icon('scan-barcode', 18)}Nuova iscrizione</button></div></div>
        <div class="isc-stats">
          <button class="isc-stat ${st.filtro === 'tutti' ? 'on' : ''}" data-f="tutti"><span>${icon('users', 18)}</span><b>${rows.length}</b><small>Iscritti</small></button>
          <button class="isc-stat ok ${st.filtro === 'regolari' ? 'on' : ''}" data-f="regolari"><span>${icon('circle-check', 18)}</span><b>${regular}</b><small>In regola</small></button>
          <button class="isc-stat ko ${st.filtro === 'debito' ? 'on' : ''}" data-f="debito"><span>${icon('wallet', 18)}</span><b>${euro(debt)}</b><small>Da incassare · ${rows.length - regular}</small></button>
          <button class="isc-stat warn ${st.filtro === 'certificato' ? 'on' : ''}" data-f="certificato"><span>${icon('heart-pulse', 18)}</span><b>${certKo}</b><small>Certificati mancanti o scaduti</small></button>
        </div>
        <div class="toolbar">
          <div class="input-icon">${icon('search', 18)}<input id="q" placeholder="Cerca per nome, cognome, codice fiscale o corso…" value="${esc(st.q)}"></div>
          ${sedi.length > 1 ? `<select id="sede" class="input toolbar-select"><option value="">Tutte le sedi</option>${sedi.map(s => `<option value="${s.id}" ${s.id === st.sede ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select>` : ''}
        </div>
        ${notEnrolled ? `<p class="tiny muted" style="margin:-4px 0 12px">${notEnrolled} anagrafiche senza corso: aprile da Anagrafiche e scegli “Modulo di iscrizione” per assegnare corso e quote.</p>` : ''}
        <div id="list"></div>`;

      const list = $('#list', root);
      if (!shown.length) {
        list.innerHTML = emptyState({ icon: 'clipboard-pen', title: rows.length ? 'Nessun risultato' : 'Ancora nessuna iscrizione', text: rows.length ? 'Prova a cambiare ricerca o filtro.' : 'Premi “Nuova iscrizione” e leggi il documento con il lettore di codici a barre.' });
      } else {
        list.innerHTML = `<div class="isc-list">${shown.map(({ c, p, d }) => {
          const sede = sedi.find(s => s.id === (c.iscrizione.sedeId || c.sedeId));
          return `<div class="isc-row" data-open="${c.id}">
            ${avatar(c, 42)}
            <div class="isc-who"><b>${esc(fullName(c))}</b><small>${esc(courseLabel(c.iscrizione))}${sede && sedi.length > 1 ? ` · ${esc(sede.nome)}` : ''}</small></div>
            <div class="isc-q"><b>${euro(c.iscrizione.quotaMensile)}</b><small>al mese</small></div>
            <div class="isc-pay">${p.regular ? `<span class="badge ok">${icon('circle-check', 12)}In regola</span>` : `<span class="badge danger">${icon('circle-alert', 12)}Deve ${euro(p.debt)}</span>`}</div>
            <div class="isc-cert">${d === null ? '<span class="badge warn">Certificato mancante</span>' : d < 0 ? '<span class="badge danger">Certificato scaduto</span>' : `<span class="badge ${d <= 30 ? 'warn' : ''}">Cert. ${date(c.certificato.scadenza)}</span>`}</div>
            <div class="isc-act">
              <button class="btn icon sm ghost" data-wa="${c.id}" data-tip="WhatsApp" aria-label="WhatsApp">${icon('brand-whatsapp', 17)}</button>
              <button class="btn icon sm ghost" data-pay="${c.id}" data-tip="Registra un pagamento" aria-label="Pagamento">${icon('receipt-text', 17)}</button>
              <button class="btn icon sm ghost" data-edit="${c.id}" data-tip="Modifica iscrizione" aria-label="Modifica">${icon('pencil', 17)}</button>
            </div>
          </div>`;
        }).join('')}</div>`;
      }

      $('#nuova', root).onclick = () => go('/iscrizioni/nuova');
      const q = $('#q', root);
      q.oninput = () => { st.q = q.value; const pos = q.selectionStart; draw(); const n = $('#q', root); n.focus(); n.setSelectionRange(pos, pos); };
      const s = $('#sede', root);
      if (s) s.onchange = () => { st.sede = s.value; draw(); };
      $$('[data-f]', root).forEach(b => { b.onclick = () => { st.filtro = st.filtro === b.dataset.f ? 'tutti' : b.dataset.f; draw(); }; });
    };

    on(root, 'click', '[data-open]', (e, t) => {
      if (e.target.closest('button')) return;
      go(`/atleti/${t.dataset.open}`);
    });
    on(root, 'click', '[data-edit]', (e, t) => go(`/iscrizioni/${t.dataset.edit}`));
    on(root, 'click', '[data-wa]', (e, t) => shareEnrollment(db.client(t.dataset.wa), 'wa'));
    on(root, 'click', '[data-pay]', (e, t) => {
      const c = db.client(t.dataset.pay);
      const p = paymentStatus(c);
      go(`/ricevute/nuova?cliente=${c.id}&tipo=generale${p.unpaidMonths[0] ? `&mese=${p.unpaidMonths[0]}` : ''}`);
    });
    draw();
    const off1 = db.on('clients', draw);
    const off2 = db.on('receipts', draw);
    return () => { off1(); off2(); };
  },
};
