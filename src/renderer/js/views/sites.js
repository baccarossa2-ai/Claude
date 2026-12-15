// Schermata iniziale delle sedi: si sceglie su quale sede lavora questo dispositivo
// (ricevute, iscrizioni e chiusura di cassa partono da lì) oppure si aggiunge una sede nuova.
// Tutte le sedi condividono lo stesso archivio: atleti, corsi e pagamenti sono gli stessi ovunque.
import { db } from '../lib/db.js';
import { icon, $, $$, toast } from '../lib/ui.js';
import { esc, uid, todayISO } from '../lib/format.js';

function sedeStats(s) {
  const atleti = db.clients.filter(c => c.sedeId === s.id && c.stato !== 'sospeso').length;
  const today = todayISO();
  const incassi = db.receipts.filter(r => !r.annullata && r.sedeId === s.id && r.data === today).reduce((t, r) => t + Number(r.totale || 0), 0);
  return { atleti, incassi };
}

// la "Sede principale" vuota creata alla prima installazione non è una sede vera
const isBlank = s => !s.indirizzo && !s.comune && /^(Sede principale|Main site|Main location)$/i.test(s.nome || '');
const realSedi = () => db.sedi().filter(s => !isBlank(s));

export function runSitePicker({ closable = false } = {}) {
  return new Promise(resolve => {
    const root = document.createElement('div');
    root.className = 'rgn sites';
    document.body.appendChild(root);
    let adding = realSedi().length === 0;
    const club = db.company.denominazione || (db.settings.cloud && db.settings.cloud.name) || 'Athlos';

    const draw = () => {
      const sedi = realSedi();
      const cur = db.settings.currentSede;
      root.innerHTML = `<div class="rgn-bg"></div><div class="rgn-drag"></div>
        <div class="rgn-top"><img src="assets/logo.svg" alt=""><b>${esc(club)}</b>${closable ? `<button class="sites-x" id="close" aria-label="Chiudi">${icon('x', 20)}</button>` : ''}</div>
        <div class="rgn-body"><div class="rgn-card sites-card">
          <h1>Sedi</h1>
          <p class="rgn-lead">Scegli la sede in cui lavori adesso. Tutte le sedi condividono gli stessi atleti, corsi e pagamenti, sempre aggiornati.</p>
          <div class="sites-grid">
            ${sedi.map((s, i) => {
              const st = sedeStats(s);
              return `<button class="site ${s.id === cur ? 'on' : ''}" data-sede="${s.id}" style="--i:${i}">
                <span class="site-pin">${icon('map-pin', 24)}</span>
                <b>${esc(s.nome)}</b>
                <small>${esc([s.indirizzo, s.civico].filter(Boolean).join(' ') || s.comune || '')}${s.comune && s.indirizzo ? ` · ${esc(s.comune)}` : ''}</small>
                <span class="site-meta"><span>${icon('users', 14)}${st.atleti} atleti</span>${s.id === cur ? `<span class="site-cur">${icon('check', 14)}Ultima usata</span>` : ''}</span>
                <span class="site-go">${icon('arrow-right', 20)}</span>
              </button>`;
            }).join('')}
            ${adding ? `<form class="site site-new-form" id="newForm">
                <span class="site-pin">${icon('plus', 24)}</span>
                <label class="acc-field"><span>Nome della sede</span><div class="acc-input">${icon('building-2', 17)}<input id="sNome" placeholder="Es. Sede di Giarre" required maxlength="80"></div></label>
                <label class="acc-field"><span>Comune</span><div class="acc-input">${icon('map-pin', 17)}<input id="sComune" placeholder="Es. Giarre" maxlength="80"></div></label>
                <label class="acc-field"><span>Indirizzo</span><div class="acc-input">${icon('house', 17)}<input id="sInd" placeholder="Via, numero civico" maxlength="120"></div></label>
                <div class="row" style="gap:8px;margin-top:6px">${sedi.length ? '<button type="button" class="btn ghost" id="cancelNew">Annulla</button>' : ''}<button class="btn primary" type="submit">${icon('check', 16)}Aggiungi sede</button></div>
              </form>`
            : `<button class="site site-add" id="addSite"><span class="site-pin">${icon('plus', 24)}</span><b>Aggiungi sede</b><small>Una nuova palestra della società</small></button>`}
          </div>
        </div></div>`;
      bind();
    };

    const choose = async id => {
      db.settings.currentSede = id;
      await db.saveLocal('settings');
      root.classList.add('out');
      setTimeout(() => root.remove(), 450);
      resolve(id);
    };

    const bind = () => {
      $$('[data-sede]', root).forEach(b => { b.onclick = () => choose(b.dataset.sede); });
      const add = $('#addSite', root);
      if (add) add.onclick = () => { adding = true; draw(); setTimeout(() => $('#sNome', root).focus(), 50); };
      const cancel = $('#cancelNew', root);
      if (cancel) cancel.onclick = () => { adding = false; draw(); };
      const close = $('#close', root);
      if (close) close.onclick = () => { root.classList.add('out'); setTimeout(() => root.remove(), 450); resolve(db.settings.currentSede || null); };
      const form = $('#newForm', root);
      if (form) {
        form.onsubmit = async e => {
          e.preventDefault();
          const nome = $('#sNome', root).value.trim();
          if (!nome) return;
          const co = db.company;
          // la "Sede principale" vuota creata alla prima installazione diventa la nuova sede
          const blank = (co.sedi || []).find(isBlank);
          const sede = { id: blank ? blank.id : uid('s-'), nome, comune: $('#sComune', root).value.trim(), indirizzo: $('#sInd', root).value.trim(), civico: '', cap: '', provincia: '', telefono: '', principale: !realSedi().length || !!(blank && blank.principale) };
          if (blank) Object.assign(blank, sede);
          else co.sedi = [...(co.sedi || []), sede];
          await db.save('company');
          toast(`Sede “${nome}” aggiunta`);
          adding = false;
          draw();
        };
        setTimeout(() => { const i = $('#sNome', root); if (i) i.focus(); }, 50);
      }
    };

    draw();
  });
}
