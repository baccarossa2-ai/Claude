# Lettura ottica (OCR) della carta d'identità

- `tesseract.min.js`, `worker.min.js`: Tesseract.js 7.0.0 (Apache 2.0, vedi `LICENSE`).
- `tesseract-core-simd-lstm.wasm.js`: tesseract.js-core 6.1.2 (Apache 2.0).
- `eng.traineddata`: modello inglese `4.0.0_best_int` di @tesseract.js-data/eng (Apache 2.0), usato per l'indirizzo di residenza.
- `mrz.traineddata`: modello per i caratteri OCR-B della zona MRZ, da DoubangoTelecom/tesseractMRZ (`tessdata_fast/mrz.traineddata`, BSD 3-Clause, vedi `LICENSE-mrz-model`).

Tutto viene caricato dall'app: nessuna immagine o dato del documento esce dal dispositivo.
Non compressi apposta: Android toglie l'estensione .gz dai file dell'APK.
