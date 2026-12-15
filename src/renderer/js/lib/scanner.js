// Lettura dei documenti per il modulo di iscrizione.
// 1) Lettore di codici a barre USB/Bluetooth (funziona come una tastiera): si passa il codice
//    della tessera sanitaria / carta d'identità e il testo arriva nel campo di lettura.
// 2) Fotocamera del computer o del telefono: si inquadra il codice a barre o la zona MRZ.
// Dal codice fiscale si ricavano data e luogo di nascita e sesso; dalla zona MRZ (le righe con
// i simboli <<< sul retro della carta d'identità e del passaporto) anche nome, cognome e documento.
import { decodeCF, validateCF } from './cf.js';
import { titleCase } from './format.js';

const CF_RE = /[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]/;

function mrzDate(s, future) {
  if (!/^\d{6}$/.test(s)) return '';
  let yy = Number(s.slice(0, 2));
  const now = new Date().getFullYear() % 100;
  yy += future ? 2000 : (yy > now ? 1900 : 2000);
  return `${yy}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
}

function names(field) {
  const [sur, giv] = field.split('<<');
  const clean = x => titleCase((x || '').replace(/</g, ' ').replace(/\s+/g, ' ').trim().toLowerCase());
  return { cognome: clean(sur), nome: clean(giv) };
}

// MRZ di carta d'identità (3 righe da 30) o passaporto (2 righe da 44)
export function parseMRZ(text) {
  const lines = String(text).toUpperCase().replace(/[ \t]/g, '').split(/[\r\n]+/).map(l => l.trim()).filter(l => /^[A-Z0-9<]{28,46}$/.test(l));
  if (lines.length >= 3 && lines.slice(-3).every(l => l.length >= 28 && l.length <= 32)) {
    const [l1, l2, l3] = lines.slice(-3);
    const out = { ...names(l3), dataNascita: mrzDate(l2.slice(0, 6), false), sesso: /[MF]/.test(l2[7]) ? l2[7] : '',
      documento: { tipo: /^[ACI]/.test(l1) ? "Carta d'identità" : 'Documento', numero: l1.slice(5, 14).replace(/</g, ''), scadenza: mrzDate(l2.slice(8, 14), true), nazione: l1.slice(2, 5).replace(/</g, '') } };
    const cf = (l1.slice(15) + l2.slice(18)).replace(/</g, '').match(CF_RE);
    if (cf) out.codiceFiscale = cf[0];
    return out;
  }
  if (lines.length >= 2 && lines.slice(-2).every(l => l.length >= 42)) {
    const [l1, l2] = lines.slice(-2);
    return { ...names(l1.slice(5)), dataNascita: mrzDate(l2.slice(13, 19), false), sesso: /[MF]/.test(l2[20]) ? l2[20] : '',
      documento: { tipo: 'Passaporto', numero: l2.slice(0, 9).replace(/</g, ''), scadenza: mrzDate(l2.slice(21, 27), true), nazione: l2.slice(10, 13).replace(/</g, '') } };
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
let zxingReady = null;
function loadZXing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  if (!zxingReady) {
    zxingReady = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/zxing.min.js', import.meta.url).href;
      s.onload = () => (window.ZXing ? res(window.ZXing) : rej(new Error('Lettore non disponibile')));
      s.onerror = () => rej(new Error('Lettore non disponibile'));
      document.head.appendChild(s);
    });
  }
  return zxingReady;
}

// avvia la lettura dalla fotocamera dentro <video>; onCode(testo) a ogni codice trovato
export async function startCamera(video, onCode, { facing = 'environment' } = {}) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Fotocamera non disponibile su questo dispositivo');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play().catch(() => {});
  let stop = false;
  let detector = null;
  if ('BarcodeDetector' in window) {
    try {
      const fmts = await window.BarcodeDetector.getSupportedFormats();
      const want = ['code_39', 'code_128', 'pdf417', 'qr_code', 'data_matrix'].filter(f => fmts.includes(f));
      if (want.length) detector = new window.BarcodeDetector({ formats: want });
    } catch { detector = null; }
  }
  let reader = null;
  let Z = null;
  if (!detector) {
    Z = await loadZXing();
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.PDF_417, Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.DATA_MATRIX]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    reader = new Z.MultiFormatReader();
    reader.setHints(hints);
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const tick = async () => {
    if (stop) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        if (detector) {
          const found = await detector.detect(video);
          if (found && found[0] && found[0].rawValue) onCode(found[0].rawValue);
        } else {
          const w = video.videoWidth, h = video.videoHeight;
          const k = Math.min(1, 1280 / Math.max(w, h));
          canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          try {
            const src = new Z.HTMLCanvasElementLuminanceSource(canvas);
            const res = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src)));
            if (res && res.getText()) onCode(res.getText());
          } catch { /* nessun codice in questo fotogramma */ }
        }
      }
    } catch (err) { console.warn(err); }
    if (!stop) setTimeout(tick, detector ? 120 : 180);
  };
  tick();
  return () => {
    stop = true;
    for (const t of stream.getTracks()) t.stop();
    video.srcObject = null;
  };
}
