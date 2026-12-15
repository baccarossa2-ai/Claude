// Lettura della carta d'identità elettronica per il modulo di iscrizione.
// 1) Fotocamera del computer o del telefono sul retro della carta: codice a barre del codice fiscale,
//    righe MRZ (<<<) con lettura ottica e indirizzo di residenza. Tutto avviene sul dispositivo.
// 2) Lettore di codici a barre USB/Bluetooth (funziona come una tastiera): legge il codice fiscale.
// Dal codice fiscale si ricavano data e luogo di nascita e sesso; dalla zona MRZ (le righe con
// i simboli <<< sul retro della carta d'identità e del passaporto) anche nome, cognome e documento.
import { decodeCF, validateCF, codeSurname, codeName } from './cf.js';
import { COMUNI } from '../data/comuni.js';
import { titleCase } from './format.js';

const CF_RE = /[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]/;

function mrzDate(s, future) {
  if (!/^\d{6}$/.test(s)) return '';
  let yy = Number(s.slice(0, 2));
  const now = new Date().getFullYear() % 100;
  yy += future ? 2000 : (yy > now ? 1900 : 2000);
  const mm = Number(s.slice(2, 4)), dd = Number(s.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  return `${yy}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
}

// cifra di controllo ICAO 9303 (pesi 7-3-1)
export function mrzCheck(s) {
  const w = [7, 3, 1];
  let t = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const v = c === '<' ? 0 : /\d/.test(c) ? Number(c) : c.charCodeAt(0) - 55;
    t += v * w[i % 3];
  }
  return String(t % 10);
}

// errori tipici del riconoscimento ottico: lettere scambiate per cifre e viceversa
const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6', A: '4' };
const TO_ALPHA = { 0: 'O', 1: 'I', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };
const digits = s => s.replace(/[A-Z<]/g, c => TO_DIGIT[c] || (c === '<' ? '<' : c));
const alpha = s => s.replace(/[0-9]/g, c => TO_ALPHA[c] || c);

function cleanNames(field) {
  // "ROSSI<<MARIA<GRAZIA<<<<L<<" -> cognome ROSSI, nome MARIA GRAZIA (gli scarti dopo il nome si ignorano)
  const parts = alpha(field).replace(/[^A-Z<]/g, '').split('<<').slice(0, 2);
  const tidy = x => titleCase((x || '').split('<').filter(Boolean).join(' ').toLowerCase());
  return { cognome: tidy(parts[0]), nome: tidy(parts[1]) };
}

function normLines(text) {
  return String(text || '').toUpperCase()
    .replace(/[«‹＜(\[{]/g, '<').replace(/[ \t]/g, '')
    .split(/[\r\n]+/).map(l => l.replace(/[^A-Z0-9<]/g, '')).filter(l => l.length >= 18);
}

// riga 2 della carta d'identità: nascita(6)+c, sesso, scadenza(6)+c, nazionalità(3)
function readLine2(l) {
  for (let off = 0; off <= Math.min(3, l.length - 18); off++) {
    const x = l.slice(off);
    const b = digits(x.slice(0, 7)), sx = x[7], e = digits(x.slice(8, 15));
    if (!/^\d{7}$/.test(b) || !/^\d{7}$/.test(e)) continue;
    if (mrzCheck(b.slice(0, 6)) !== b[6] || mrzCheck(e.slice(0, 6)) !== e[6]) continue;
    const dataNascita = mrzDate(b.slice(0, 6), false), scadenza = mrzDate(e.slice(0, 6), true);
    if (!dataNascita || !scadenza) continue;
    const sesso = sx === 'M' || sx === 'F' ? sx : (sx === 'H' || sx === 'N' ? 'M' : (sx === 'E' || sx === 'P' ? 'F' : ''));
    return { dataNascita, scadenza, sesso, nazione: alpha(x.slice(15, 18)).replace(/</g, '') };
  }
  return null;
}

// numero della carta d'identità elettronica: 2 lettere, 5 cifre, 2 lettere (es. CA12345AB)
function readDocNumber(l1) {
  const i = l1.search(/[CI1][A-Z<][I1T]?[TI1]?A?/);
  const cands = [];
  for (let off = Math.max(0, i); off <= Math.min(l1.length - 15, Math.max(0, i) + 2); off++) {
    const raw = l1.slice(off + 5, off + 14), chk = digits(l1[off + 14] || '');
    if (raw.length !== 9) continue;
    const cie = alpha(raw.slice(0, 2)) + digits(raw.slice(2, 7)) + alpha(raw.slice(7, 9));
    for (const n of [cie, raw]) if (mrzCheck(n) === chk) cands.push(n);
  }
  return cands.find(n => /^[A-Z]{2}\d{5}[A-Z]{2}$/.test(n)) || cands[0] || '';
}

// Zona MRZ sul retro della carta d'identità (3 righe da 30 caratteri).
// Le date sono accettate solo se le cifre di controllo tornano, così un errore di lettura non entra nell'anagrafica.
export function parseMRZ(text) {
  const lines = normLines(text);
  for (let i = 0; i < lines.length; i++) {
    const l2 = readLine2(lines[i]);
    if (!l2) continue;
    const l1 = lines[i - 1] || '', l3 = lines[i + 1] || '';
    const out = { dataNascita: l2.dataNascita, sesso: l2.sesso,
      documento: { tipo: "Carta d'identità", numero: l1 ? readDocNumber(l1) : '', scadenza: l2.scadenza, nazione: l2.nazione } };
    if (l3.includes('<')) {
      out.rawNames = alpha(l3).replace(/[^A-Z<]/g, '');
      const n = cleanNames(l3);
      if (n.cognome && n.nome) Object.assign(out, n);
    }
    const cf = (l1.slice(15) + lines[i].slice(18)).replace(/</g, '').match(CF_RE);
    if (cf && validateCF(cf[0]).ok) out.codiceFiscale = cf[0];
    return out;
  }
  return null;
}

// Codice fiscale stampato in chiaro sul retro della carta (lettura ottica): lettere e cifre si correggono
// per posizione e si accetta solo se il carattere di controllo torna.
const CF_ALPHA = [0, 1, 2, 3, 4, 5, 8, 11, 15];
export function findCFInText(text) {
  const rows = String(text || '').toUpperCase().split(/[\r\n]+/).map(l => l.replace(/[^A-Z0-9]/g, ''));
  for (const row of rows) {
    for (let i = 0; i + 16 <= row.length; i++) {
      const raw = row.slice(i, i + 16);
      if (validateCF(raw).ok) return raw;
      const fixed = [...raw].map((ch, j) => (CF_ALPHA.includes(j) ? alpha(ch) : (/[A-Z]/.test(ch) && !'LMNPQRSTUV'.includes(ch) ? digits(ch) : ch))).join('');
      if (validateCF(fixed).ok) return fixed;
    }
  }
  return null;
}

// nome e cognome coerenti con le prime 6 lettere del codice fiscale?
export function namesMatchCF(cognome, nome, cf) {
  if (!cognome || !nome || !cf) return false;
  return (codeSurname(cognome) + codeName(nome)) === String(cf).slice(0, 6).toUpperCase();
}

// Riga dei nomi letta con qualche errore ("<<" letto come "<", scarti in coda): si cerca la divisione
// cognome/nome che torna con il codice fiscale. Restituisce null se nessuna combinazione torna.
export function namesFromCF(rawNames, cf) {
  if (!rawNames || !cf) return null;
  const toks = String(rawNames).split('<').filter(Boolean).slice(0, 7);
  const tidy = a => titleCase(a.join(' ').toLowerCase());
  for (let i = 1; i < toks.length; i++) {
    for (let j = i + 1; j <= toks.length; j++) {
      const cognome = tidy(toks.slice(0, i)), nome = tidy(toks.slice(i, j));
      if (namesMatchCF(cognome, nome, cf)) {
        // si preferisce la divisione indicata dalla carta ("<<"), se torna anch'essa
        const std = cleanNames(rawNames);
        if (namesMatchCF(std.cognome, std.nome, cf)) return std;
        return { cognome, nome };
      }
    }
  }
  return null;
}

// Indirizzo di residenza stampato sul retro della carta d'identità (lettura ottica).
// Si accetta solo se il comune esiste davvero, così una lettura sbagliata non entra nella scheda.
const STREET = /\b(VIA|VIALE|V\.LE|PIAZZA|P\.ZZA|PIAZZALE|CORSO|C\.SO|LARGO|VICOLO|STRADA|CONTRADA|C\.DA|LOCALITA'?|LOC\.|LUNGOMARE|TRAVERSA|SALITA|BORGO|FRAZIONE|FRAZ\.)\s*/;
const letters = x => x.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z]/g, '');
let comuniIdx = null;
function findComune(line) {
  if (!comuniIdx) comuniIdx = COMUNI.map(c => [letters(c[0]), c]).sort((x, y) => y[0].length - x[0].length);
  const L = letters(line);
  for (const [n, c] of comuniIdx) {
    if (n.length < 3) continue;
    const at = L.indexOf(n);
    if (at < 0 || at > 2) continue;
    const rest = L.slice(at + n.length);
    if (rest.startsWith(c[1]) || (rest === '' && n.length >= 5)) return c;
  }
  return null;
}
export function parseResidenza(text) {
  const lines = String(text || '').toUpperCase().split(/[\r\n]+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(STREET);
    if (!m) continue;
    let street = lines[i].slice(m.index).replace(STREET, (x, w) => w + ' ').replace(/\s+/g, ' ').trim();
    let comune = null;
    // comune sulla stessa riga ("VIA ROMA 12 GIARRE (CT)") o su quella dopo
    const same = street.match(/^(.*?\d+[A-Z]?)\s+(.+)$/);
    if (same && (comune = findComune(same[2]))) street = same[1];
    if (!comune && lines[i + 1]) comune = findComune(lines[i + 1]);
    if (!comune) continue;
    const sm = street.match(/^(.*?)[\s,]*(?:N\.?\s*)?(\d+\s?[A-Z]?(?:\/\s?[A-Z0-9]+)?)$/);
    const indirizzo = (sm ? sm[1] : street).replace(/[,\s]+$/, '');
    if (letters(indirizzo).length < 4) continue;
    return { indirizzo: titleCase(indirizzo.toLowerCase()), civico: sm ? sm[2].replace(/\s/g, '') : '', comune: comune[0], provincia: comune[1], cap: comune[3] || '' };
  }
  return null;
}

// qualsiasi testo letto (codice a barre, MRZ, QR) -> campi dell'anagrafica
export function parseScan(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const out = {};
  const mrz = parseMRZ(text);
  if (mrz) Object.assign(out, mrz);
  const up = text.toUpperCase().replace(/\s+/g, ' ');
  const m = up.replace(/[^A-Z0-9]/g, ' ').split(' ').map(x => x.match(CF_RE)).find(Boolean) || up.replace(/[^A-Z0-9]/g, '').match(CF_RE);
  if (!out.codiceFiscale && m) out.codiceFiscale = m[0];
  if (out.codiceFiscale) {
    const v = validateCF(out.codiceFiscale);
    if (v.ok) {
      out.codiceFiscale = v.value;
      const d = decodeCF(v.value);
      if (d) {
        out.dataNascita = out.dataNascita || d.dataNascita;
        out.sesso = out.sesso || d.sesso;
        out.luogoNascita = d.luogoNascita;
        out.provinciaNascita = d.provinciaNascita;
      }
    } else if (!mrz) {
      delete out.codiceFiscale;
    }
  }
  // tessera sanitaria letta con lettori che restituiscono "CF;COGNOME;NOME" o simili
  const parts = text.split(/[;|\t]/).map(x => x.trim()).filter(Boolean);
  if (!out.cognome && parts.length >= 3 && parts.some(p => CF_RE.test(p.toUpperCase()))) {
    const rest = parts.filter(p => !CF_RE.test(p.toUpperCase()) && /^[A-Za-zÀ-ÿ' ]+$/.test(p));
    if (rest.length >= 2) { out.cognome = titleCase(rest[0].toLowerCase()); out.nome = titleCase(rest[1].toLowerCase()); }
  }
  return Object.keys(out).length ? out : null;
}

// ------------------------------------------------------------------ fotocamera
function loadScript(rel, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL(rel, import.meta.url).href;
    s.onload = () => (window[globalName] ? res(window[globalName]) : rej(new Error('Lettore non disponibile')));
    s.onerror = () => rej(new Error('Lettore non disponibile'));
    document.head.appendChild(s);
  });
}
let zxingReady = null;
const loadZXing = () => (zxingReady ||= loadScript('../vendor/zxing.min.js', 'ZXing').catch(e => { zxingReady = null; throw e; }));

// lettura ottica (OCR) della zona MRZ: tutto in locale, nessun dato esce dal dispositivo
// "mrz": modello addestrato sui caratteri OCR-B delle righe MRZ; "eng": testo normale (indirizzo di residenza)
const ocrWorkers = {};
function loadOCR(lang = 'mrz') {
  if (!ocrWorkers[lang]) {
    ocrWorkers[lang] = (async () => {
      const T = await loadScript('../vendor/tesseract/tesseract.min.js', 'Tesseract');
      const base = new URL('../vendor/tesseract/', import.meta.url).href;
      return T.createWorker(lang, 1, {
        workerPath: base + 'worker.min.js', corePath: base + 'tesseract-core-simd-lstm.wasm.js', langPath: base.replace(/\/$/, ''),
        gzip: false, workerBlobURL: false, cacheMethod: 'none', logger: () => {}, errorHandler: e => console.warn(e),
      });
    })().catch(e => { delete ocrWorkers[lang]; throw e; });
  }
  return ocrWorkers[lang];
}
// da chiamare all'apertura della finestra: carica il lettore mentre si prepara il documento
export function preloadScanner() { loadZXing().catch(() => {}); loadOCR('mrz').catch(() => {}); setTimeout(() => loadOCR('eng').catch(() => {}), 1500); }

function grayCanvas(src, sx, sy, sw, sh, targetW, angle = 0) {
  const k = targetW / sw;
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  if (angle) { // tessera tenuta un po' storta: si raddrizza l'immagine prima di leggere
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(angle * Math.PI / 180); g.translate(-c.width / 2, -c.height / 2);
  }
  g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
  let lo = 255, hi = 0;
  const lum = new Uint8ClampedArray(d.length / 4);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; lum[j] = v; }
  // contrasto: tra il 2° e il 98° percentile
  const hist = new Uint32Array(256); for (const v of lum) hist[v]++;
  let acc = 0; const n = lum.length;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.02) { hi = v; break; } }
  const span = Math.max(1, hi - lo);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = Math.max(0, Math.min(255, ((lum[j] - lo) * 255) / span)); d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(img, 0, 0);
  return c;
}

/*
  Lettura del retro della carta d'identità con la fotocamera.
  Nello stesso inquadramento si leggono il codice a barre del codice fiscale e le 3 righe MRZ.
  onUpdate(stato) a ogni novità: { cf, mrz, residenza, done }.
  done = true quando nome e cognome sono confermati (coerenti con il codice fiscale o letti uguali due volte).
*/
export async function startDocScan(video, onUpdate, { facing = 'environment' } = {}) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Fotocamera non disponibile su questo dispositivo');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (err) {
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) throw new Error('permesso negato. Consenti l\'uso della fotocamera nelle impostazioni e riprova.');
    if (err && err.name === 'NotFoundError') throw new Error('nessuna fotocamera trovata.');
    throw err;
  }
  const track = stream.getVideoTracks()[0];
  try { // messa a fuoco continua dove il dispositivo lo permette
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.focusMode && caps.focusMode.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
  } catch { /* non supportato */ }
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play().catch(() => {});

  // riquadro guida (a forma di tessera, 86% della larghezza visibile) in coordinate del video
  const guide = () => {
    const vw = video.videoWidth, vh = video.videoHeight, ew = video.clientWidth, eh = video.clientHeight;
    if (!ew || !eh) return { x: 0, y: 0, w: vw, h: vh };
    const sc = Math.max(ew / vw, eh / vh);
    const ox = (vw * sc - ew) / 2, oy = (vh * sc - eh) / 2;
    const gw = Math.min(ew * 0.86, eh * 0.9 * 1.585), gh = gw / 1.585;
    const gx = (ew - gw) / 2, gy = (eh - gh) / 2;
    // un po' di margine: la tessera raramente è perfettamente nel riquadro
    const m = 0.08;
    const x = Math.max(0, (gx + ox) / sc - gw / sc * m), y = Math.max(0, (gy + oy) / sc - gh / sc * m);
    return { x, y, w: Math.min(vw - x, gw / sc * (1 + 2 * m)), h: Math.min(vh - y, gh / sc * (1 + 2 * m)) };
  };

  let stop = false;
  const st = { cf: null, mrz: null, residenza: null, done: false, namesOk: false };
  const raws = [];
  const emit = () => { try { onUpdate({ ...st }); } catch (e) { console.warn(e); } };
  // si chiude da sola solo quando nome e cognome tornano con il codice fiscale: così non entrano nomi letti male
  const finishIfReady = () => {
    if (st.done || !st.mrz || !st.cf) return;
    let fixed = null;
    for (const raw of raws) if ((fixed = namesFromCF(raw, st.cf))) break;
    if (fixed) { st.mrz.cognome = fixed.cognome; st.mrz.nome = fixed.nome; st.namesOk = true; st.done = true; }
  };

  // --- codice a barre (codice fiscale): BarcodeDetector dove c'è, ZXing sempre come riserva
  let detector = null;
  if ('BarcodeDetector' in window) {
    try {
      const fmts = await window.BarcodeDetector.getSupportedFormats();
      const want = ['code_128', 'code_39'].filter(f => fmts.includes(f));
      if (want.length) detector = new window.BarcodeDetector({ formats: want });
    } catch { detector = null; }
  }
  const Z = await loadZXing().catch(() => null);
  let reader = null;
  if (Z) {
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    reader = new Z.MultiFormatReader();
    reader.setHints(hints);
  }
  const zx = (canvas, binarizer) => {
    try {
      const src = new Z.HTMLCanvasElementLuminanceSource(canvas);
      const r = reader.decode(new Z.BinaryBitmap(new binarizer(src)));
      return r && r.getText();
    } catch { return null; }
  };
  const gotCode = text => {
    const r = parseScan(text);
    if (r && r.codiceFiscale && r.codiceFiscale !== st.cf) { st.cf = r.codiceFiscale; finishIfReady(); emit(); }
  };
  let n = 0;
  const barTick = async () => {
    if (stop || st.done) return;
    try {
      if (!st.cf && video.readyState >= 2 && video.videoWidth) {
        const w = video.videoWidth, h = video.videoHeight;
        n++;
        if (detector && n % 2) {
          const found = await detector.detect(video).catch(() => []);
          for (const f of found || []) if (f.rawValue) gotCode(f.rawValue);
        } else if (reader) {
          // a turno: centro a piena risoluzione (codici piccoli), poi tutta l'immagine; due binarizzazioni
          const mode = n % 4;
          const ANG = [0, -4, 4, -8, 8, -12, 12];
          let c;
          if (mode < 2) { const g = guide(); c = grayCanvas(video, g.x, g.y, g.w, g.h, Math.max(1200, Math.min(2000, g.w * 1.6)), ANG[Math.floor(n / 4) % ANG.length]); }
          else c = grayCanvas(video, 0, 0, w, h, Math.min(1600, w));
          const txt = zx(c, mode % 2 ? Z.GlobalHistogramBinarizer : Z.HybridBinarizer);
          if (txt) gotCode(txt);
        }
      }
    } catch (err) { console.warn(err); }
    if (!stop && !st.done) setTimeout(barTick, 90);
  };

  // --- OCR della zona MRZ (e, una volta, dell'indirizzo di residenza)
  let ocr = null;
  let k = 0, resTries = 0, resBusy = false;
  // indirizzo di residenza: in parallelo, senza rallentare la lettura della MRZ
  const readResidenza = async (g, w, h) => {
    resBusy = true; resTries++;
    try {
      const txt = await loadOCR('eng');
      const img = resTries % 2 ? grayCanvas(video, g.x, g.y, g.w, g.h * 0.65, 1600) : grayCanvas(video, 0, 0, w, h, 1600);
      const full = await txt.recognize(img);
      const r = parseResidenza(full.data.text);
      if (!st.cf) { const cf = findCFInText(full.data.text); if (cf) { st.cf = cf; finishIfReady(); } }
      if (r && !stop) { st.residenza = r; emit(); }
    } catch (err) { console.warn(err); }
    resBusy = false;
  };
  const ocrTick = async () => {
    if (stop || st.done) return;
    try {
      if (!ocr) ocr = await loadOCR('mrz');
      if (video.readyState >= 2 && video.videoWidth) {
        const w = video.videoWidth, h = video.videoHeight;
        k++;
        // la MRZ sta nella parte bassa della tessera: si prova la metà bassa del riquadro e, a turno, tutta l'inquadratura
        const g = guide();
        // dimensioni e inclinazione variano a ogni giro: una lettura sbagliata non si ripete sempre uguale
        const SIZES = [1500, 1200, 1800, 1000, 1400], TILT = [0, 0, -2, 2, -4, 4];
        const c = k % 3 === 0 ? grayCanvas(video, 0, 0, w, h, 1600)
          : grayCanvas(video, g.x, g.y + g.h * 0.48, g.w, g.h * 0.52, SIZES[k % SIZES.length], TILT[Math.floor(k / 3) % TILT.length]);
        if (k === 1) await ocr.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', tessedit_pageseg_mode: '6' });
        const r = await ocr.recognize(c);
        if (stop) return;
        if (!st.cf) { const cf = findCFInText(r.data.text); if (cf) { st.cf = cf; finishIfReady(); emit(); } }
        const m = parseMRZ(r.data.text);
        if (m) {
          const prev = st.mrz;
          if (m.rawNames) raws.unshift(m.rawNames);
          if (raws.length > 40) raws.length = 40;
          if (!m.cognome && prev && prev.cognome) { m.cognome = prev.cognome; m.nome = prev.nome; }
          // si tiene la lettura più completa (numero del documento e nomi)
          st.mrz = { ...(prev || {}), ...m, documento: { ...((prev && prev.documento) || {}), ...m.documento, numero: m.documento.numero || (prev && prev.documento && prev.documento.numero) || '' } };
          if (m.codiceFiscale && !st.cf) st.cf = m.codiceFiscale;
          if (!st.residenza && !resBusy && resTries < 4) readResidenza(g, w, h);
          finishIfReady();
          emit();
        }
      }
    } catch (err) { console.warn(err); }
    if (!stop && !st.done) setTimeout(ocrTick, 120);
  };
  barTick();
  ocrTick();
  const stopAll = () => {
    stop = true;
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
  };
  // codice fiscale arrivato da un lettore USB mentre la fotocamera legge il resto
  stopAll.setCF = cf => { if (!st.cf) { st.cf = cf; finishIfReady(); emit(); } };
  // a lettura completata, un ultimo tentativo (max 3 s) per l'indirizzo di residenza
  stopAll.residenza = async () => {
    if (st.residenza || stop) return st.residenza;
    const t0 = performance.now();
    while (resBusy && performance.now() - t0 < 3000) await new Promise(r => setTimeout(r, 100));
    if (!st.residenza && !resBusy && video.videoWidth && performance.now() - t0 < 3000) {
      const g = guide();
      await Promise.race([readResidenza(g, video.videoWidth, video.videoHeight), new Promise(r => setTimeout(r, 3000 - (performance.now() - t0)))]);
    }
    return st.residenza;
  };
  return stopAll;
}

// dati della lettura -> campi del modulo
export function scanToFields(st) {
  const out = {};
  if (st.cf) Object.assign(out, parseScan(st.cf) || {});
  if (st.mrz) {
    const { codiceFiscale, rawNames, ...m } = st.mrz;
    for (const [key, v] of Object.entries(m)) if (v && !(key === 'dataNascita' && out.dataNascita)) out[key] = v;
    if (!out.codiceFiscale && codiceFiscale) Object.assign(out, parseScan(codiceFiscale) || {}, m);
  }
  if (st.residenza) out.residenza = st.residenza;
  return Object.keys(out).length ? out : null;
}
