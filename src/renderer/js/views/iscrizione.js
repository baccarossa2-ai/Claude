// Modulo di iscrizione: lettura del documento con il lettore di codici a barre o la fotocamera,
// dati dell'atleta, contatti, certificato medico, corso con quote (menu a tendina), situazione
// dei pagamenti e, in fondo, Stampa / WhatsApp / Email con numero e indirizzo già compilati.
// Si riapre e si modifica quando si vuole da Iscrizioni o dalla scheda dell'atleta.
import { db } from '../lib/db.js';
import { icon, on, $, $$, toast, modal } from '../lib/ui.js';
import { go } from '../lib/router.js';
import { esc, age, todayISO, euro, date, titleCase, address, phoneIntl, fullNameNC } from '../lib/format.js';
import { computeCF, validateCF, decodeCF } from '../lib/cf.js';
import { placeAutocomplete } from '../lib/places.js';
import { isIT } from '../lib/region.js';
import { parseScan, startDocScan, scanToFields, preloadScanner } from '../lib/scanner.js';
import { courseOptions, courseLabel, paymentStatus } from '../lib/payments.js';
import { printDocument, docShell } from '../print/documents.js';
import { companyName, monthLabel } from '../print/receipt.js';
import { t } from '../lib/i18n.js';

const EMPTY = () => ({
  nome: '', cognome: '', sesso: '', dataNascita: '', luogoNascita: '', provinciaNascita: '', codiceFiscale: '',
  residenza: { indirizzo: '', civico: '', cap: '', comune: '', provincia: '' },
  telefono: '', email: '', discipline: [], sedeId: '', stato: 'attivo', dataIscrizione: todayISO(),
  certificato: { tipo: 'non agonistico', rilascio: '', scadenza: '', medico: '' },
  documento: { tipo: '', numero: '', scadenza: '' },
  genitore: null, note: '', consensoPrivacy: false, consensoFoto: false, foto: '',
  iscrizione: { disciplinaId: '', corsoId: '', quotaMensile: 0, quotaIscrizione: 0, dataInizio: todayISO(), sedeId: '' },
});

export function contactOf(c) {
  const minor = age(c.dataNascita) !== null && age(c.dataNascita) < 18;
  const g = c.genitore || {};
  return {
    phone: (minor && g.telefono) || c.telefono || g.telefono || '',
    email: (minor && g.email) || c.email || g.email || '',
    name: (minor && g.nome) || c.nome || '',
  };
}

export function enrollmentMessage(c) {
  const isc = c.iscrizione || {};
  const st = paymentStatus(c);
  const lines = [
    t('Ciao {nome}!', { nome: contactOf(c).name || c.nome }),
    t('Ti confermiamo l\'iscrizione di {atleta} a {corso}.', { atleta: fullNameNC(c), corso: courseLabel(isc) || t('la nostra società') }),
    `${t('Quota mensile')}: ${euro(isc.quotaMensile)} · ${t('Quota di iscrizione')}: ${euro(isc.quotaIscrizione)}`,
    `${t('Inizio')}: ${date(isc.dataInizio)}`,
    st.regular ? t('Pagamenti: in regola.') : `${t('Da pagare')}: ${euro(st.debt)}`,
    c.certificato && c.certificato.scadenza ? `${t('Certificato medico valido fino al')} ${date(c.certificato.scadenza)}` : t('Ricordati di portarci il certificato medico.'),
    '',
    companyName(),
  ];
  return lines.join('\n');
}

export function enrollmentHTML(c) {
  const isc = c.iscrizione || {};
  const st = paymentStatus(c);
  const g = c.genitore;
  const sede = db.sedi().find(s => s.id === (isc.sedeId || c.sedeId));
  const co = db.company;
  const row = (k, v) => `<tr><td>${esc(k)}</td><td>${esc(v || '—')}</td></tr>`;
  return docShell({
    title: 'Modulo di iscrizione',
    css: `.hd{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #7C4DFF;padding-bottom:8px}
      .hd h1{font-size:19pt;margin:0}.hd p{margin:2px 0;color:#6b6890;font-size:9.5pt}.hd .n{text-align:right}
      h2{font-size:11pt;text-transform:uppercase;letter-spacing:.08em;color:#7C4DFF;margin:14px 0 4px}
      table{width:100%;border-collapse:collapse}td{padding:5px 8px;border-bottom:1px solid #e7e4f3;vertical-align:top;font-size:10.5pt}
      td:first-child{width:36%;color:#6b6890;font-size:9pt;text-transform:uppercase;letter-spacing:.04em}
      .pay{display:flex;gap:10px;margin-top:6px}.pay div{flex:1;border:1px solid #e1ddf2;border-radius:8px;padding:8px 10px}
      .pay span{display:block;color:#6b6890;font-size:8.5pt;text-transform:uppercase}.pay b{font-size:13pt}
      .ok{color:#0f9960}.ko{color:#d33}.small{font-size:8.5pt;color:#6b6890;margin-top:10px}
      .sig{margin-top:16mm;display:flex;justify-content:space-between}.sig div{width:70mm;border-top:1px solid #888;padding-top:4px;font-size:9pt;color:#666;text-align:center}`,
    body: `<div class="hd"><div><p>${esc(companyName())}${sede ? ` · ${esc(sede.nome)}` : ''}</p><h1>Modulo di iscrizione</h1>
      <p>${esc([co.partitaIva && `P. IVA ${co.partitaIva}`, co.telefono, co.email].filter(Boolean).join(' · '))}</p></div>
      <div class="n"><p>Tessera n. <b>${esc(c.tessera || '—')}</b></p><p>Data ${esc(date(c.dataIscrizione || todayISO()))}</p></div></div>
      <h2>Atleta</h2><table>
      ${row('Nome e cognome', fullNameNC(c))}${row('Sesso', c.sesso === 'F' ? 'Femmina' : c.sesso === 'M' ? 'Maschio' : '')}
      ${row('Data e luogo di nascita', [date(c.dataNascita), c.luogoNascita && `${c.luogoNascita}${c.provinciaNascita ? ` (${c.provinciaNascita})` : ''}`].filter(Boolean).join(' · '))}
      ${row('Codice fiscale', c.codiceFiscale)}${row('Residenza', address(c.residenza))}
      ${row('Telefono', c.telefono)}${row('Email', c.email)}
      ${c.documento && c.documento.numero ? row('Documento', `${c.documento.tipo || ''} n. ${c.documento.numero}${c.documento.scadenza ? ` · scade il ${date(c.documento.scadenza)}` : ''}`) : ''}
      ${row('Certificato medico', `${c.certificato?.tipo || ''}${c.certificato?.scadenza ? ` · scadenza ${date(c.certificato.scadenza)}` : ' · da consegnare'}`)}
      </table>
      ${g && (g.nome || g.cognome) ? `<h2>Genitore o tutore</h2><table>${row('Nome e cognome', `${g.nome || ''} ${g.cognome || ''}`)}${row('Relazione', g.relazione)}${row('Codice fiscale', g.codiceFiscale)}${row('Telefono', g.telefono)}${row('Email', g.email)}</table>` : ''}
      <h2>Corso e quote</h2><table>${row('Corso', courseLabel(isc))}${row('Sede', sede ? sede.nome : '')}${row('Inizio', date(isc.dataInizio))}</table>
      <div class="pay"><div><span>Quota mensile</span><b>${euro(isc.quotaMensile)}</b></div><div><span>Quota di iscrizione</span><b>${euro(isc.quotaIscrizione)}</b></div>
        <div><span>Situazione pagamenti</span><b class="${st.regular ? 'ok' : 'ko'}">${st.regular ? 'In regola' : `Da pagare ${euro(st.debt)}`}</b></div></div>
      ${!st.regular ? `<p class="small">${st.unpaidMonths.length ? `Mesi da pagare: ${esc(st.unpaidMonths.map(monthLabel).join(', '))}. ` : ''}${st.iscrizionePagata ? '' : 'Quota di iscrizione da pagare.'}</p>` : ''}
      <p class="small">${c.consensoPrivacy ? '☑' : '☐'} Consenso al trattamento dei dati personali (GDPR) &nbsp; ${c.consensoFoto ? '☑' : '☐'} Consenso a foto e video</p>
      <div class="sig"><div>Data</div><div>Firma ${g && (g.nome || g.cognome) ? 'del genitore/tutore' : 'dell\'atleta'}</div></div>`,
  });
}

export async function shareEnrollment(c, how) {
  const { phone, email } = contactOf(c);
  const text = enrollmentMessage(c);
  if (how === 'wa') {
    if (!phone) { toast('Manca il numero di telefono: aggiungilo nel modulo', { type: 'warning' }); return; }
    await window.athlos.system.open(`https://wa.me/${phoneIntl(phone)}?text=${encodeURIComponent(text)}`);
    db.log('share', `Iscrizione di ${fullNameNC(c)} inviata su WhatsApp`, c.id);
  } else if (how === 'mail') {
    if (!email) { toast('Manca l\'indirizzo email: aggiungilo nel modulo', { type: 'warning' }); return; }
    const subject = `${t('Iscrizione')} ${fullNameNC(c)} · ${companyName()}`;
    await window.athlos.system.open(`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`);
    db.log('share', `Iscrizione di ${fullNameNC(c)} inviata per email`, c.id);
  } else if (how === 'pdf') {
    await window.athlos.print.pdf({ html: enrollmentHTML(c), defaultName: `${t('Iscrizione')} ${fullNameNC(c)}`, pageSize: 'A4' });
  } else {
    printDocument(enrollmentHTML(c), { title: `${t('Iscrizione')} ${fullNameNC(c)}`, fileName: `${t('Iscrizione')} ${fullNameNC(c)}`, pageSize: 'A4' });
  }
}

// finestra "Leggi la carta d'identità": fotocamera sul retro della carta (codice a barre + righe MRZ + residenza)
// e, in alternativa, lettore di codici a barre USB (solo codice fiscale)
export function scanDialog() {
  return new Promise(resolve => {
    let stopCam = null;
    let done = false;
    let last = { cf: null, mrz: null, residenza: null };
    let finishing = false;
    const chip = (id, label) => `<span class="scan-chip" id="${id}">${icon('check', 14)}${label}</span>`;
    const m = modal({
      title: 'Leggi la carta d\'identità', icon: 'scan-barcode', size: 'md',
      subtitle: 'Inquadra il retro della carta d\'identità elettronica',
      body: `<div class="scan">
        <div class="scan-cam on" id="cam"><video id="vid" muted playsinline></video>
          <div class="scan-frame"><span class="scan-mrz"></span></div>
          <div class="scan-wait" id="camWait">${icon('camera', 26)}<span>Avvio della fotocamera…</span></div></div>
        <div class="scan-chips">${chip('chCF', 'Codice fiscale')}${chip('chNome', 'Nome e cognome')}${chip('chDoc', 'Documento')}${chip('chRes', 'Residenza')}</div>
        <p class="scan-msg" id="msg">Metti la carta dentro il riquadro, con le 3 righe di codici in basso. Tienila ferma e ben illuminata, senza riflessi.</p>
        <details class="scan-usb"><summary>${icon('scan-barcode', 16)}Hai un lettore di codici a barre USB?</summary>
          <p>Passa il codice a barre sul retro della carta: si compila il codice fiscale (con data, luogo di nascita e sesso). Nome e cognome si leggono con la fotocamera.</p>
          <textarea id="scanIn" class="scan-in" rows="2" placeholder="In attesa del lettore… (puoi anche incollare qui il codice fiscale)" spellcheck="false" autocomplete="off"></textarea></details>
      </div>`,
      actions: [{ label: 'Chiudi', kind: 'ghost' }, { label: 'Usa i dati letti', kind: 'primary', fn: () => { if (finish()) return true; msg.textContent = 'Non ho ancora letto nessun dato.'; msg.className = 'scan-msg warn'; return false; } }],
      onClose: () => { if (stopCam) stopCam(); if (!done) resolve(null); },
    });
    const msg = $('#msg', m.body);
    const useBtn = m.el.querySelector('.modal-foot .btn.primary');
    const finish = () => {
      const res = scanToFields(last);
      if (!res) return false;
      done = true;
      if (stopCam) { stopCam(); stopCam = null; }
      resolve(res);
      m.close(true);
      return true;
    };
    const refresh = () => {
      const has = { chCF: !!last.cf, chNome: !!(last.mrz && last.mrz.cognome && last.namesOk), chDoc: !!(last.mrz && last.mrz.documento && last.mrz.documento.numero), chRes: !!last.residenza };
      for (const [id, ok] of Object.entries(has)) { const el = $('#' + id, m.body); if (el) el.classList.toggle('ok', ok); }
      const any = last.cf || last.mrz;
      if (useBtn) useBtn.classList.toggle('dim', !any);
      if (last.mrz && last.mrz.cognome && !last.namesOk && last.cf) msg.textContent = 'Quasi fatto: tieni ferma la carta ancora un attimo per confermare nome e cognome.';
      else if (last.cf && !last.mrz) msg.textContent = 'Codice fiscale letto. Ora tieni nel riquadro anche le righe <<< in basso.';
      else if (last.mrz && !last.cf) msg.textContent = 'Righe <<< lette. Tieni nel riquadro anche il codice fiscale in alto.';
    };
    if (useBtn) useBtn.classList.add('dim');
    // lettore USB: scrive velocemente e chiude con Invio
    const input = $('#scanIn', m.body);
    const fromUsb = text => {
      const r = parseScan(text);
      if (!r || !r.codiceFiscale) { msg.textContent = 'Codice letto, ma non è un codice fiscale valido. Riprova.'; msg.className = 'scan-msg warn'; return; }
      last = { ...last, cf: r.codiceFiscale };
      if (stopCam && stopCam.setCF) stopCam.setCF(r.codiceFiscale);
      input.value = '';
      refresh();
      if (!stopCam) finish();
    };
    let timer = null;
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (input.value.trim()) fromUsb(input.value); } });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { if (input.value.trim().length >= 16) fromUsb(input.value); }, 450); });
    $('details', m.body).addEventListener('toggle', e => { if (e.target.open) setTimeout(() => input.focus(), 50); });
    (async () => {
      try {
        stopCam = await startDocScan($('#vid', m.body), st => {
          last = { ...st, cf: st.cf || last.cf };
          refresh();
          if (st.done && !done && !finishing) {
            finishing = true;
            (async () => {
              if (!st.residenza && stopCam && stopCam.residenza) {
                msg.textContent = 'Dati letti. Leggo anche l\'indirizzo di residenza…'; msg.className = 'scan-msg';
                const r = await stopCam.residenza();
                if (r) { last = { ...last, residenza: r }; refresh(); }
              }
              setTimeout(finish, 300);
            })();
          }
        });
        $('#camWait', m.body).remove();
      } catch (err) {
        $('#cam', m.body).classList.remove('on');
        const w = $('#camWait', m.body); if (w) w.remove();
        msg.textContent = 'Fotocamera non disponibile: ' + (err && err.message ? err.message : err) + ' Puoi usare il lettore USB qui sotto.';
        msg.className = 'scan-msg warn';
        $('details', m.body).open = true;
      }
    })();
  });
}

export default {
  title: 'Modulo di iscrizione',
  render(root, params, query) {
    const editing = params.id && params.id !== 'nuova' ? db.client(params.id) : null;
    if (params.id && params.id !== 'nuova' && !editing) { go('/iscrizioni'); return; }
    const c = editing ? JSON.parse(JSON.stringify({ ...EMPTY(), ...editing })) : EMPTY();
    c.residenza = { ...EMPTY().residenza, ...(c.residenza || {}) };
    c.certificato = { ...EMPTY().certificato, ...(c.certificato || {}) };
    c.documento = { ...EMPTY().documento, ...(c.documento || {}) };
    c.iscrizione = { ...EMPTY().iscrizione, ...(c.iscrizione || {}) };
    if (!c.iscrizione.sedeId) c.iscrizione.sedeId = c.sedeId || db.settings.currentSede || '';
    if (editing && !c.iscrizione.disciplinaId && (c.discipline || [])[0]) {
      const d = db.discipline(c.discipline[0]);
      if (d) Object.assign(c.iscrizione, { disciplinaId: d.id, corsoId: '', quotaMensile: Number(d.quotaMensile) || 0, quotaIscrizione: Number(d.quotaIscrizione) || 0, dataInizio: c.dataIscrizione || todayISO() });
    }
    let dirty = false;
    const sedi = db.sedi();
    const g = () => (c.genitore = c.genitore || { relazione: 'Madre', nome: '', cognome: '', codiceFiscale: '', telefono: '', email: '' });

    const courseSelect = () => {
      const opts = courseOptions({ sedeId: c.iscrizione.sedeId });
      const key = `${c.iscrizione.disciplinaId}|${c.iscrizione.corsoId || ''}`;
      const groups = new Map();
      for (const o of opts) { if (!groups.has(o.disciplina)) groups.set(o.disciplina, []); groups.get(o.disciplina).push(o); }
      const known = opts.some(o => o.key === key);
      return `<option value="">— Scegli il corso —</option>` + (c.iscrizione.disciplinaId && !known ? `<option value="${esc(key)}" selected>${esc(courseLabel(c.iscrizione))}</option>` : '')
        + [...groups].map(([dn, list]) => `<optgroup label="${esc(dn)}">${list.map(o => `<option value="${esc(o.key)}" ${o.key === key ? 'selected' : ''}>${esc(o.corso || o.disciplina)}${o.orari ? ` · ${esc(o.orari)}` : ''} · ${euro(o.quotaMensile)}/mese</option>`).join('')}</optgroup>`).join('');
    };

    root.innerHTML = `
      <div class="crumbs"><a data-go="/iscrizioni">Iscrizioni</a>${icon('chevron-right', 14)}<span>${editing ? esc(fullNameNC(c)) : 'Nuova iscrizione'}</span></div>
      <div class="page-head"><div><h1>${editing ? 'Modifica iscrizione' : 'Nuova iscrizione'}</h1><p>Leggi la carta d'identità: i dati si compilano da soli, scegli il corso e salva.</p></div>
        <div class="actions"><button class="btn ghost" data-cancel>Annulla</button><button class="btn primary" data-save>${icon('save', 16)}Salva iscrizione</button></div></div>

      <button class="scan-hero" id="scanBtn" type="button"><span class="scan-hero-ico">${icon('scan-barcode', 30)}</span>
        <span><b>Leggi la carta d'identità</b><small>Inquadra il retro con la fotocamera: nome, cognome, nascita, codice fiscale, documento e residenza si compilano da soli</small></span>${icon('arrow-right', 20)}</button>

      <div class="isc-grid">
        <div class="col" style="gap:18px;min-width:0">
          <div class="card pad"><div class="form-section" style="margin:0"><h3><span class="ico-box">${icon('user', 17)}</span>Atleta</h3>
            <div class="grid g2">
              <label class="field"><span>Nome <em>*</em></span><input name="nome" value="${esc(c.nome)}" autocomplete="off"></label>
              <label class="field"><span>Cognome <em>*</em></span><input name="cognome" value="${esc(c.cognome)}" autocomplete="off"></label>
              <div class="field"><span>Sesso</span><div class="seg" id="sesso"><button type="button" data-v="F" class="${c.sesso === 'F' ? 'active' : ''}">Femmina</button><button type="button" data-v="M" class="${c.sesso === 'M' ? 'active' : ''}">Maschio</button></div></div>
              <label class="field"><span>Data di nascita</span><input type="date" name="dataNascita" value="${esc(c.dataNascita)}" max="${todayISO()}"><small class="hint" id="ageHint"></small></label>
              <label class="field"><span>Luogo di nascita</span><div><input name="luogoNascita" value="${esc(c.luogoNascita)}" placeholder="Comune o stato estero"></div></label>
              <label class="field"><span>Provincia di nascita</span><input name="provinciaNascita" class="upper" maxlength="${isIT() ? 2 : 40}" value="${esc(c.provinciaNascita)}"></label>
              <label class="field span-all"><span>Codice fiscale</span><div class="input-group"><input name="codiceFiscale" class="mono upper" maxlength="${isIT() ? 16 : 30}" value="${esc(c.codiceFiscale)}">
                <button class="btn it-only" id="calcCF" type="button">${icon('wand-sparkles', 16)}Calcola</button></div><small class="hint" id="cfHint"></small></label>
            </div>
            <div class="grid mt" style="grid-template-columns:3fr 1fr">
              <label class="field"><span>Indirizzo di residenza</span><input name="res.indirizzo" value="${esc(c.residenza.indirizzo)}" placeholder="Via / Piazza"></label>
              <label class="field"><span>Civico</span><input name="res.civico" value="${esc(c.residenza.civico)}"></label>
            </div>
            <div class="grid mt" style="grid-template-columns:2fr 1fr 1fr">
              <label class="field"><span>Comune</span><div><input name="res.comune" value="${esc(c.residenza.comune)}"></div></label>
              <label class="field"><span>CAP</span><input name="res.cap" maxlength="${isIT() ? 5 : 12}" value="${esc(c.residenza.cap)}"></label>
              <label class="field"><span>Provincia</span><input name="res.provincia" class="upper" maxlength="${isIT() ? 2 : 40}" value="${esc(c.residenza.provincia)}"></label>
            </div>
            <div class="grid g3 mt">
              <label class="field"><span>Documento</span><input name="doc.tipo" value="${esc(c.documento.tipo)}" placeholder="Carta d'identità"></label>
              <label class="field"><span>Numero documento</span><input name="doc.numero" class="mono upper" value="${esc(c.documento.numero)}"></label>
              <label class="field"><span>Scadenza documento</span><input type="date" name="doc.scadenza" value="${esc(c.documento.scadenza)}"></label>
            </div>
          </div></div>

          <div class="card pad"><div class="form-section" style="margin:0"><h3><span class="ico-box">${icon('phone', 17)}</span>Contatti</h3>
            <div class="grid g2">
              <label class="field"><span>Telefono / WhatsApp <em>*</em></span><div class="input-icon">${icon('phone', 16)}<input name="telefono" type="tel" inputmode="tel" value="${esc(c.telefono)}" placeholder="Es. 333 123 4567"></div></label>
              <label class="field"><span>Email</span><div class="input-icon">${icon('mail', 16)}<input name="email" type="email" inputmode="email" value="${esc(c.email)}" placeholder="nome@esempio.it"></div></label>
            </div>
            <div class="parent-box mt" id="parentBox"></div>
          </div></div>

          <div class="card pad"><div class="form-section" style="margin:0"><h3><span class="ico-box">${icon('heart-pulse', 17)}</span>Certificato medico</h3>
            <div class="grid g3">
              <label class="field"><span>Tipo</span><select name="cert.tipo">${['non agonistico', 'agonistico', 'ludico-motorio'].map(x => `<option value="${x}" ${c.certificato.tipo === x ? 'selected' : ''}>${titleCase(x)}</option>`).join('')}</select></label>
              <label class="field"><span>Data di scadenza</span><input type="date" name="cert.scadenza" value="${esc(c.certificato.scadenza || '')}"><small class="hint" id="certHint"></small></label>
              <div class="field"><span>Scorciatoie</span><div class="row" style="gap:6px"><button class="btn sm" type="button" data-cert="1y">+1 anno da oggi</button></div></div>
            </div>
          </div></div>
        </div>

        <div class="col isc-side" style="gap:18px;min-width:0">
          <div class="card pad"><div class="form-section" style="margin:0"><h3><span class="ico-box">${icon('trophy', 17)}</span>Corso e quote</h3>
            <label class="field"><span>Sede</span><select name="isc.sedeId"><option value="">—</option>${sedi.map(s => `<option value="${s.id}" ${s.id === c.iscrizione.sedeId ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></label>
            <label class="field mt"><span>Tipo di corso <em>*</em></span><select id="course" class="course-select">${courseSelect()}</select><small class="hint">I corsi e i prezzi si impostano in Discipline.</small></label>
            <div class="grid g2 mt">
              <label class="field"><span>Quota mensile</span><input name="isc.quotaMensile" type="number" min="0" step="0.5" inputmode="decimal" value="${c.iscrizione.quotaMensile}"></label>
              <label class="field"><span>Quota d'iscrizione</span><input name="isc.quotaIscrizione" type="number" min="0" step="0.5" inputmode="decimal" value="${c.iscrizione.quotaIscrizione}"></label>
            </div>
            <label class="field mt"><span>Inizio del corso</span><input type="date" name="isc.dataInizio" value="${esc(c.iscrizione.dataInizio)}"></label>
          </div></div>

          <div class="card pad pay-card" id="payCard"></div>

          <div class="card pad"><div class="col" style="gap:10px">
            <label class="switch"><input type="checkbox" name="consensoPrivacy" ${c.consensoPrivacy ? 'checked' : ''}><i></i>Consenso privacy (GDPR)</label>
            <label class="switch"><input type="checkbox" name="consensoFoto" ${c.consensoFoto ? 'checked' : ''}><i></i>Consenso foto e video</label>
            <label class="field"><span>Note</span><textarea name="note" rows="2" placeholder="Allergie, livello, taglia del body…">${esc(c.note || '')}</textarea></label>
          </div></div>

          <div class="card pad share-card"><h3 class="share-title">Stampa e condividi</h3>
            <div class="share-grid">
              <button class="share-btn" data-share="print" type="button">${icon('printer', 22)}<span>Stampa</span></button>
              <button class="share-btn wa" data-share="wa" type="button">${icon('brand-whatsapp', 22)}<span>WhatsApp</span></button>
              <button class="share-btn mail" data-share="mail" type="button">${icon('mail', 22)}<span>Email</span></button>
              <button class="share-btn" data-share="pdf" type="button">${icon('file-down', 22)}<span>PDF</span></button>
            </div>
            <p class="tiny muted" id="shareHint"></p>
          </div>
        </div>
      </div>
      <div class="isc-savebar"><button class="btn ghost" data-cancel>Annulla</button><button class="btn primary lg" data-save>${icon('save', 17)}Salva iscrizione</button></div>`;

    const val = name => { const i = $(`[name="${name}"]`, root); return i ? (i.type === 'checkbox' ? i.checked : i.value.trim()) : undefined; };
    const setVal = (name, v) => { const i = $(`[name="${name}"]`, root); if (i && v !== undefined && v !== null) i.value = v; };

    const collect = () => {
      for (const k of ['nome', 'cognome', 'dataNascita', 'luogoNascita', 'telefono', 'email', 'note']) c[k] = val(k);
      c.nome = titleCase(c.nome); c.cognome = titleCase(c.cognome);
      c.provinciaNascita = val('provinciaNascita').toUpperCase();
      c.codiceFiscale = val('codiceFiscale').toUpperCase().replace(/\s/g, '');
      c.residenza = { indirizzo: val('res.indirizzo'), civico: val('res.civico'), cap: val('res.cap'), comune: val('res.comune'), provincia: val('res.provincia').toUpperCase() };
      c.documento = { tipo: val('doc.tipo'), numero: val('doc.numero').toUpperCase(), scadenza: val('doc.scadenza') };
      c.certificato = { ...c.certificato, tipo: val('cert.tipo'), scadenza: val('cert.scadenza') };
      c.iscrizione.sedeId = val('isc.sedeId');
      c.iscrizione.quotaMensile = Number(val('isc.quotaMensile')) || 0;
      c.iscrizione.quotaIscrizione = Number(val('isc.quotaIscrizione')) || 0;
      c.iscrizione.dataInizio = val('isc.dataInizio') || todayISO();
      c.consensoPrivacy = val('consensoPrivacy');
      c.consensoFoto = val('consensoFoto');
      if (c.genitore) for (const k of ['relazione', 'nome', 'cognome', 'codiceFiscale', 'telefono', 'email']) { const v = val('g.' + k); if (v !== undefined) c.genitore[k] = k === 'codiceFiscale' ? v.toUpperCase() : (k === 'nome' || k === 'cognome' ? titleCase(v) : v); }
    };

    const drawParent = () => {
      const a = age(val('dataNascita'));
      const minor = a !== null && a < 18;
      if (minor) g();
      const p = c.genitore;
      $('#ageHint', root).textContent = a !== null ? `${a} anni${minor ? ' · minorenne' : ''}` : '';
      $('#parentBox', root).innerHTML = minor || (p && (p.nome || p.cognome)) ? `<div class="parent-head">${icon('users', 16)}<b>Genitore o tutore</b><span class="tiny muted">${minor ? 'Atleta minorenne: WhatsApp ed email vanno al genitore' : ''}</span></div>
        <div class="grid g3 mt">
          <label class="field"><span>Relazione</span><select name="g.relazione">${['Madre', 'Padre', 'Tutore', 'Altro'].map(r => `<option ${p.relazione === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
          <label class="field"><span>Nome</span><input name="g.nome" value="${esc(p.nome || '')}"></label>
          <label class="field"><span>Cognome</span><input name="g.cognome" value="${esc(p.cognome || '')}"></label>
          <label class="field"><span>Codice fiscale</span><input name="g.codiceFiscale" class="mono upper" maxlength="16" value="${esc(p.codiceFiscale || '')}"></label>
          <label class="field"><span>Telefono</span><input name="g.telefono" type="tel" inputmode="tel" value="${esc(p.telefono || '')}"></label>
          <label class="field"><span>Email</span><input name="g.email" type="email" inputmode="email" value="${esc(p.email || '')}"></label>
        </div>` : `<button class="btn sm ghost" type="button" id="addParent">${icon('user-plus', 15)}Aggiungi genitore o tutore</button>`;
      const ap = $('#addParent', root);
      if (ap) ap.onclick = () => { g(); drawParent(); };
    };

    const drawPay = () => {
      collect();
      const fake = { ...c, id: editing ? editing.id : '__new__' };
      const st = paymentStatus(fake);
      const box = $('#payCard', root);
      if (!c.iscrizione.disciplinaId) {
        box.innerHTML = `<h3 class="pay-title">${icon('wallet', 18)}Pagamenti</h3><p class="muted small">Scegli il corso per vedere le quote da pagare.</p>`;
        return;
      }
      box.innerHTML = `<h3 class="pay-title">${icon('wallet', 18)}Pagamenti</h3>
        <div class="pay-state ${st.regular ? 'ok' : 'ko'}">${icon(st.regular ? 'circle-check' : 'circle-alert', 22)}<div><b>${st.regular ? 'Pagamenti regolari' : `Deve ancora ${euro(st.debt)}`}</b>
          <small>${st.regular ? 'Nessuna quota in sospeso' : [st.unpaidMonths.length ? `${st.unpaidMonths.length} ${st.unpaidMonths.length === 1 ? 'mese' : 'mesi'}: ${st.unpaidMonths.slice(0, 6).map(monthLabel).join(', ')}${st.unpaidMonths.length > 6 ? '…' : ''}` : '', st.iscrizionePagata ? '' : 'quota di iscrizione'].filter(Boolean).join(' + ')}</small></div></div>
        ${editing ? `<button class="btn block mt" type="button" id="payNow">${icon('receipt-text', 16)}Registra un pagamento</button>` : '<p class="tiny muted mt">Dopo il salvataggio puoi emettere subito la ricevuta.</p>'}
        <p class="tiny muted mt">Il dettaglio di tutti i pagamenti è nella scheda dell'atleta.</p>`;
      const pn = $('#payNow', box);
      if (pn) pn.onclick = async () => { if (dirty) await save(false); go(`/ricevute/nuova?cliente=${editing.id}&tipo=generale${st.unpaidMonths[0] ? `&mese=${st.unpaidMonths[0]}` : ''}`); };
    };

    const updateShareHint = () => {
      collect();
      const { phone, email } = contactOf(c);
      $('#shareHint', root).textContent = [phone ? `WhatsApp: ${phone}` : 'WhatsApp: manca il numero', email ? `Email: ${email}` : 'Email: manca l\'indirizzo'].join(' · ');
    };

    const cfHint = () => {
      const v = val('codiceFiscale');
      const h = $('#cfHint', root);
      if (!v || !isIT()) { h.textContent = ''; return; }
      const r = validateCF(v);
      h.textContent = r.ok ? '✓ Codice fiscale valido' : r.error;
      h.className = 'hint ' + (r.ok ? 'ok' : 'err');
    };

    const certHint = () => {
      const v = val('cert.scadenza');
      const h = $('#certHint', root);
      if (!v) { h.textContent = 'Da consegnare'; h.className = 'hint warn'; return; }
      const d = Math.round((new Date(v) - new Date(todayISO())) / 864e5);
      h.textContent = d < 0 ? 'Scaduto' : d <= (db.settings.reminderDays || 30) ? `Scade tra ${d} giorni` : `Valido fino al ${date(v)}`;
      h.className = 'hint ' + (d < 0 ? 'err' : d <= 30 ? 'warn' : 'ok');
    };

    const applyScan = res => {
      if (!res) return;
      const set = (k, v) => { if (v) setVal(k, v); };
      set('nome', res.nome); set('cognome', res.cognome); set('dataNascita', res.dataNascita);
      set('luogoNascita', res.luogoNascita); set('provinciaNascita', res.provinciaNascita); set('codiceFiscale', res.codiceFiscale);
      if (res.sesso) { c.sesso = res.sesso; $$('#sesso button', root).forEach(b => b.classList.toggle('active', b.dataset.v === res.sesso)); }
      if (res.documento) { set('doc.tipo', res.documento.tipo); set('doc.numero', res.documento.numero); set('doc.scadenza', res.documento.scadenza); }
      if (res.residenza) {
        const r = res.residenza;
        set('res.indirizzo', r.indirizzo); set('res.civico', r.civico); set('res.comune', r.comune); set('res.provincia', r.provincia); set('res.cap', r.cap);
      }
      dirty = true;
      drawParent(); cfHint();
      const got = [res.cognome && 'nome e cognome', res.codiceFiscale && 'codice fiscale', res.dataNascita && 'nascita', res.documento && res.documento.numero && 'documento', res.residenza && 'residenza'].filter(Boolean);
      toast(`Carta d'identità letta: ${got.join(', ') || 'dati'}. Controlla, scegli il corso e salva.`);
      const next = ['nome', 'cognome', 'luogoNascita', 'res.indirizzo', 'telefono'].find(k => !val(k)) || 'telefono';
      setTimeout(() => { const f = $(`[name="${next}"]`, root); if (f) { f.focus(); f.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }, 60);
    };

    // lettore USB usato direttamente sul modulo, senza aprire la finestra di lettura:
    // i caratteri arrivano molto più veloci di chi scrive a mano e finiscono con Invio
    let burst = '', burstT = 0, burstStart = null, burstEl = null;
    const wedge = e => {
      if (document.querySelector('.modal-back')) return;
      const now = performance.now();
      if (e.key === 'Enter') {
        if (burst.length >= 16 && now - burstT < 80) {
          const r = parseScan(burst);
          if (r && r.codiceFiscale) {
            e.preventDefault(); e.stopPropagation();
            if (burstEl && burstStart != null && 'value' in burstEl) burstEl.value = burstStart;
            applyScan(r);
          }
        }
        burst = ''; burstStart = null;
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (now - burstT > 60) { burst = ''; burstEl = e.target; burstStart = 'value' in e.target ? e.target.value : null; }
      burst += e.key; burstT = now;
    };
    document.addEventListener('keydown', wedge, true);

    const save = async (leave = true) => {
      collect();
      if (!c.nome || !c.cognome) { toast('Inserisci nome e cognome', { type: 'warning' }); $('[name="nome"]', root).focus(); return null; }
      if (!c.iscrizione.disciplinaId) { toast('Scegli il tipo di corso', { type: 'warning' }); $('#course', root).focus(); return null; }
      if (c.codiceFiscale && isIT() && !validateCF(c.codiceFiscale).ok) toast('Attenzione: il codice fiscale non sembra valido', { type: 'warning' });
      c.sedeId = c.iscrizione.sedeId || c.sedeId;
      c.discipline = [...new Set([c.iscrizione.disciplinaId, ...(c.discipline || [])])].filter(id => db.discipline(id));
      c.iscrizione.data = c.iscrizione.data || todayISO();
      if (c.genitore && !c.genitore.nome && !c.genitore.cognome && !c.genitore.telefono) c.genitore = null;
      const saved = await db.upsertClient(editing ? { ...c, id: editing.id } : c);
      db.log('client', `${editing ? 'Aggiornata' : 'Nuova'} iscrizione: ${fullNameNC(saved)} · ${courseLabel(saved.iscrizione)}`, saved.id);
      dirty = false;
      if (leave) {
        toast(editing ? 'Iscrizione aggiornata' : `Iscrizione salvata · tessera n. ${saved.tessera}`);
        go(`/iscrizioni/${saved.id}?salvata=1`);
      }
      return saved;
    };

    // ---------- eventi
    drawParent(); drawPay(); updateShareHint(); cfHint(); certHint();
    if (query && query.salvata) setTimeout(() => toast('Ora puoi stamparla o inviarla su WhatsApp ed email', { type: 'info' }), 300);
    placeAutocomplete($('[name="luogoNascita"]', root), { esteri: true, onPick: p => { setVal('provinciaNascita', p.prov || ''); } });
    placeAutocomplete($('[name="res.comune"]', root), { onPick: p => { setVal('res.provincia', p.prov || ''); if (p.cap) setVal('res.cap', p.cap); } });

    $('#scanBtn', root).onclick = async () => applyScan(await scanDialog());
    on(root, 'click', '#sesso button', (e, b) => { c.sesso = b.dataset.v; $$('#sesso button', root).forEach(x => x.classList.toggle('active', x === b)); dirty = true; });
    $('#calcCF', root).onclick = () => {
      collect();
      const r = computeCF(c);
      if (r.ok) { setVal('codiceFiscale', r.value); cfHint(); toast('Codice fiscale calcolato'); } else toast(r.error, { type: 'warning' });
    };
    $('[name="codiceFiscale"]', root).addEventListener('change', () => {
      const d = decodeCF(val('codiceFiscale'));
      if (d) {
        if (!val('dataNascita')) setVal('dataNascita', d.dataNascita);
        if (!val('luogoNascita')) { setVal('luogoNascita', d.luogoNascita); setVal('provinciaNascita', d.provinciaNascita); }
        if (!c.sesso) { c.sesso = d.sesso; $$('#sesso button', root).forEach(x => x.classList.toggle('active', x.dataset.v === d.sesso)); }
        drawParent();
      }
      cfHint();
    });
    $('#course', root).addEventListener('change', e => {
      const [dId, kId] = e.target.value.split('|');
      const o = courseOptions({}).find(x => x.key === e.target.value);
      c.iscrizione.disciplinaId = dId || '';
      c.iscrizione.corsoId = kId || '';
      if (o) { setVal('isc.quotaMensile', o.quotaMensile); setVal('isc.quotaIscrizione', o.quotaIscrizione); }
      dirty = true;
      drawPay();
    });
    $('[name="isc.sedeId"]', root).addEventListener('change', () => { collect(); $('#course', root).innerHTML = courseSelect(); });
    on(root, 'click', '[data-cert]', () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); setVal('cert.scadenza', d.toISOString().slice(0, 10)); certHint(); dirty = true; });
    root.addEventListener('input', e => {
      dirty = true;
      if (e.target.name === 'dataNascita') drawParent();
      if (/^isc\./.test(e.target.name)) drawPay();
      if (e.target.name === 'cert.scadenza') certHint();
      if (/telefono|email/.test(e.target.name || '')) updateShareHint();
    });
    root.addEventListener('change', e => { if (e.target.name === 'dataNascita') { drawParent(); updateShareHint(); } });
    on(root, 'click', '[data-save]', () => save(true));
    on(root, 'click', '[data-cancel]', () => go(editing ? `/atleti/${editing.id}` : '/iscrizioni'));
    on(root, 'click', '[data-go]', (e, t2) => go(t2.dataset.go));
    on(root, 'click', '[data-share]', async (e, b) => {
      const saved = dirty || !editing ? await save(false) : db.client(editing.id);
      if (!saved) return;
      await shareEnrollment(db.client(saved.id) || saved, b.dataset.share);
      if (!editing) go(`/iscrizioni/${saved.id}`);
    });
    const key = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(true); } };
    document.addEventListener('keydown', key);
    if (!editing) setTimeout(() => $('#scanBtn', root).focus(), 100);
    if (!editing) setTimeout(preloadScanner, 1500);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('keydown', wedge, true);
    };
  },
};
