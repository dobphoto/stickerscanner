# Sticker Scanner
A web app for iPhone: photograph fruit stickers, crop and label each one, save them to Google Drive.
No server and no build step. Host this folder on any free static host (https is required).

- `js/config.js` – the Google client ID goes here. Empty means Drive saving is off.
- `js/outline.js` finds stickers using MobileSAM (Apache-2.0) in `model/`, run on the phone by ONNX Runtime Web (MIT) inside `js/worker.js`. Outlines are checked again close up (`Outline.fit`), and a drawn loop is only a hint for that. A coin is always confirmed by the person before sizes are used. `js/detect.js` has the geometry, coin finder and a simple fallback. `js/read.js` reads print with PaddleOCR models (Apache-2.0); `js/plu.js` is the produce code list; `js/render.js` makes the finished PNG (square, white border, at most 1600 pixels a side); `js/drive.js` handles sign-in and saving; `js/zip.js` bundles pictures when a browser has no share sheet; `js/store.js` keeps the queue on the phone; `js/app.js` runs the screens.
- Google setup: enable the Drive API and Sheets API; OAuth client type "Web application"; authorised redirect URI = the app's exact address, ending in `/`; the only permission used is `drive.file`.
- `js/collection.js` keeps the record of what has been scanned. Each distinct sticker is a design (`D-0001`) and each scan is one copy. The pictures in Drive are the master record: their hidden `appProperties` hold the design and a fingerprint from `js/print.js`. Counts are worked out from them, so deleting a picture in Drive lowers the count. The "Designs" page of the spreadsheet is rewritten from this after each save, so edits there are not read back.
- `js/stats.js` adds a "Statistics" page of formulas and charts to the spreadsheet. It is added once and then left alone; delete that page and the app adds a fresh one at the next save.
- Saves into a folder called "Fruit Sticker Collection", with a "Sticker index" spreadsheet beside the pictures.
