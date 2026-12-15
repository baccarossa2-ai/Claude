// Lettore di codici a barre del modulo di iscrizione: codice fiscale e bande MRZ dei documenti.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScan, parseMRZ } from '../src/renderer/js/lib/scanner.js';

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

test('carta d\'identità (MRZ a 3 righe): nome, cognome e documento', () => {
  const r = parseMRZ('C<ITACA00000AA0<<<<<<<<<<<<<<<\n1201059F3001019ITA<<<<<<<<<<<0\nROSSI<<MARIA<<<<<<<<<<<<<<<<<<');
  assert.equal(r.cognome, 'Rossi');
  assert.equal(r.nome, 'Maria');
  assert.equal(r.dataNascita, '2012-01-05');
  assert.equal(r.documento.tipo, "Carta d'identità");
  assert.equal(r.documento.numero, 'CA00000AA');
});
