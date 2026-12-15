// Lettore di codici a barre del modulo di iscrizione: codice fiscale e bande MRZ dei documenti.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScan, parseMRZ, namesMatchCF, parseResidenza, scanToFields, findCFInText } from '../src/renderer/js/lib/scanner.js';

test('codice fiscale letto dalla tessera sanitaria', () => {
  const r = parseScan('RSSMRA12C45C351S\n');
  assert.equal(r.codiceFiscale, 'RSSMRA12C45C351S');
  assert.equal(r.dataNascita, '2012-03-05');
  assert.equal(r.sesso, 'F');
  assert.equal(r.provinciaNascita, 'CT');
});

test('codice fiscale con cifra di controllo sbagliata: nessun dato', () => {
  assert.equal(parseScan('RSSMRA12C45C351K'), null);
});

const MRZ = 'C<ITACA12345AB8<<<<<<<<<<<<<<<\n1203059F3204153ITA<<<<<<<<<<<6\nROSSI<<MARIA<<<<<<<<<<<<<<<<<<';

test('carta d\'identità (MRZ a 3 righe): nome, cognome e documento', () => {
  const r = parseMRZ(MRZ);
  assert.equal(r.cognome, 'Rossi');
  assert.equal(r.nome, 'Maria');
  assert.equal(r.dataNascita, '2012-03-05');
  assert.equal(r.sesso, 'F');
  assert.equal(r.documento.tipo, "Carta d'identità");
  assert.equal(r.documento.numero, 'CA12345AB');
  assert.equal(r.documento.scadenza, '2032-04-15');
});

test('MRZ letta dalla fotocamera con errori tipici di lettura', () => {
  const noisy = 'REPUBBLICA ITALIANA\nC<ITACAl2345AB8<<<<<<<<<<<<<<<\n12O3O59F32O4153ITA<<<<<<<<<<<6\nROSSI<<MARIA<GRAZIA<<<<<L<L<<\n';
  const r = parseMRZ(noisy);
  assert.equal(r.cognome, 'Rossi');
  assert.equal(r.nome, 'Maria Grazia');
  assert.equal(r.dataNascita, '2012-03-05');
  assert.equal(r.documento.numero, 'CA12345AB');
});

test('MRZ con cifra di controllo sbagliata: scartata', () => {
  assert.equal(parseMRZ(MRZ.replace('1203059', '1203058')), null);
});

test('nome e cognome confrontati con il codice fiscale', () => {
  assert.equal(namesMatchCF('Rossi', 'Maria', 'RSSMRA12C45C351S'), true);
  assert.equal(namesMatchCF('Bianchi', 'Maria', 'RSSMRA12C45C351S'), false);
});

test('scheda completa: codice a barre + MRZ + residenza', () => {
  const f = scanToFields({ cf: 'RSSMRA12C45C351S', mrz: parseMRZ(MRZ), residenza: parseResidenza('INDIRIZZO DI RESIDENZA / RESIDENCE\nVIA ROMA 12\nGIARRE (CT)\n') });
  assert.equal(f.nome, 'Maria');
  assert.equal(f.cognome, 'Rossi');
  assert.equal(f.codiceFiscale, 'RSSMRA12C45C351S');
  assert.equal(f.luogoNascita, 'Catania');
  assert.equal(f.documento.numero, 'CA12345AB');
  assert.deepEqual(f.residenza, { indirizzo: 'Via Roma', civico: '12', comune: 'Giarre', provincia: 'CT', cap: '95014' });
});

test('codice fiscale letto in chiaro dalla fotocamera (con errori tipici)', () => {
  assert.equal(findCFInText('CODICE FISCALE\nRSSMRA1 2C45C3515\n'), 'RSSMRA12C45C351S');
  assert.equal(findCFInText('VIA ROMA 12'), null);
});
