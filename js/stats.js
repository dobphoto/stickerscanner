// Builds the "Statistics" page of the spreadsheet. Everything on it is a formula over the first page's rows,
// so the figures and charts follow the sheet, including edits made by hand. The app only adds the page; it never rewrites it.
const Stats = (() => {
  const ID = 77014411, TITLE = 'Statistics', TOP = 12;
  const rgb = hex => ({ rgbColor: Object.fromEntries(['red', 'green', 'blue'].map((k, i) => [k, parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255])) });
  const INK = rgb('#23170c'), SOFT = rgb('#6b5d4a'), LEAF = rgb('#14693a'), PALE = rgb('#d9cfba'), HEAD = rgb('#fff3c4');
  const letter = n => (n > 25 ? letter(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);

  // `from` is the title of the page to count. `col` gives the position of each column on it, by heading.
  // Formulas use semicolons, which Google Sheets accepts in every country's settings.
  function requests(from, col) {
    const page = `'${from.replace(/'/g, "''")}'!`, C = h => `${page}${letter(col[h])}2:${letter(col[h])}`;
    const here = `(${C('Number')}&${C('File name')}<>"")`, trim = h => `TRIM(${C(h)})`, design = `TRIM(${C('Design')})`;
    const list = x => `ARRAYFORMULA(IF(${x}="";;${x}))`, kinds = h => `=COUNTUNIQUE(${list(`UPPER(${trim(h)})`)})`;
    const count = 'select Col1, count(Col1) where Col1 is not null group by Col1 order by count(Col1) desc, Col1';
    const blank = "label Col1 '', count(Col1) ''";
    // The most common entries in a column with how many stickers have each; empty boxes are counted as "Not filled in".
    const top = (h, tidy = x => x) => `=IFERROR(QUERY(ARRAYFORMULA(IF(${here};IF(${trim(h)}="";"Not filled in";${tidy(trim(h))});));"${count} limit ${TOP} ${blank}";0);"")`;
    const sentence = x => `UPPER(LEFT(${x};1))&LOWER(MID(${x};2;99))`;

    const cells = new Map(), put = (row, c, v, format) => cells.set(`${row},${c}`, { row, c, v, format });
    const text = (size, bold, color = INK, more) => ({ textFormat: { fontSize: size, bold, foregroundColorStyle: color }, ...more });
    const note = text(10, false, SOFT), head = text(10, true, INK, { backgroundColorStyle: HEAD }), number = p => ({ numberFormat: { type: p ? 'PERCENT' : 'NUMBER', pattern: p ? '0%' : '#,##0' } });
    put(0, 0, 'Sticker statistics', text(20, true)); put(1, 0, 'These figures count the rows on the first page and update when they change.', note);

    // Headline numbers
    [['Stickers', `=SUMPRODUCT(--${here})`], ['Different designs', `=COUNTUNIQUE(${list(design)})`], ['Extra copies', `=SUMPRODUCT(--(${design}<>""))-B4`],
      ['Fruits and vegetables', kinds('Fruit or vegetable')], ['Brands', kinds('Brand')], ['Countries', kinds('Grown in')],
      ['Organic', `=IF(A4=0;0;SUMPRODUCT(--(UPPER(${trim('Organic')})="YES"))/A4)`, true], ['Found this month', '=F87']]
      .forEach(([name, f, part], c) => { put(3, c, f, { ...text(22, true, LEAF, { horizontalAlignment: 'LEFT' }), ...number(part) }); put(4, c, name, note); });

    // Tables behind the charts. Rows here are counted from 0; formulas count from 1.
    put(55, 0, 'The numbers behind the charts', text(14, true));
    const table = (row, c, heads) => heads.forEach((h, i) => put(row, c + i, h, head));
    const ranked = (row, c, name, formula) => {
      const n = letter(c + 1), a = row + 2, z = row + 1 + TOP; table(row, c, [name, 'Stickers', 'Share']); put(row + 1, c, formula);
      put(row + 1, c + 2, `=ARRAYFORMULA(IF(${n}${a}:${n}${z}="";;${n}${a}:${n}${z}/$A$4))`);
      for (let i = 1; i <= TOP; i++) { const q = cells.get(`${row + i},${c + 2}`); put(row + i, c + 2, q?.v, number(true)); }
    };
    ranked(57, 0, 'Fruit or vegetable', top('Fruit or vegetable', sentence)); ranked(57, 4, 'Brand', top('Brand')); ranked(73, 0, 'Grown in', top('Grown in'));
    table(73, 4, ['Month found', 'Stickers']); const day = C('Date found');
    for (let i = 0; i < 12; i++) { put(74 + i, 4, `=TEXT(EDATE(TODAY();${i - 11});"yyyy-mm")`); put(74 + i, 5, `=SUMPRODUCT(--(ARRAYFORMULA(IF(ISNUMBER(${day});TEXT(${day};"yyyy-mm");LEFT(${day};7)))=E${75 + i}))`); }
    put(86, 4, 'This month', note); put(86, 5, '=F86', note);
    table(89, 0, ['Design', 'Copies', 'Name']);
    put(90, 0, `=IFERROR(QUERY(QUERY(${list(design)};"${count} ${blank}";0);"select Col1, Col2 where Col2 > 1 limit 10";0);"")`);
    const first = (h, r) => `INDEX(${C(h)};MATCH(A${r};${C('Design')};0))`;
    for (let i = 0; i < 10; i++) put(90 + i, 2, `=IF(A${91 + i}="";;IFERROR(TRIM(A${91 + i}&" "&${first('Brand', 91 + i)}&" "&${first('Fruit or vegetable', 91 + i)});A${91 + i}))`);
    table(89, 4, ['Organic', 'Stickers']); put(90, 4, 'Organic'); put(90, 5, '=ROUND(G4*A4;0)'); put(91, 4, 'Not marked organic'); put(91, 5, '=A4-F91');

    // Charts, two across
    const range = (row, c, n) => ({ sourceRange: { sources: [{ sheetId: ID, startRowIndex: row, endRowIndex: row + n, startColumnIndex: c, endColumnIndex: c + 1 }] } });
    const place = i => ({ overlayPosition: { anchorCell: { sheetId: ID, rowIndex: 6 + 16 * Math.floor(i / 2), columnIndex: i % 2 * 4 }, widthPixels: 540, heightPixels: 325 } });
    const look = { fontName: 'Arial', titleTextFormat: { fontSize: 13, bold: true, foregroundColorStyle: INK } }, label = { type: 'DATA', placement: 'OUTSIDE_END', textFormat: { fontSize: 10, foregroundColorStyle: INK } };
    const bars = (title, kind, row, names, values, n) => ({ ...look, title, basicChart: { chartType: kind, legendPosition: 'NO_LEGEND', headerCount: 0,
      axis: [{ position: 'BOTTOM_AXIS' }, { position: 'LEFT_AXIS' }], domains: [{ domain: range(row, names, n) }],
      series: [{ series: range(row, values, n), targetAxis: kind === 'BAR' ? 'BOTTOM_AXIS' : 'LEFT_AXIS', colorStyle: LEAF, dataLabel: label }] } });
    const charts = [
      bars(`Share of stickers by fruit or vegetable (top ${TOP})`, 'BAR', 58, 0, 2, TOP), bars(`Stickers by brand (top ${TOP})`, 'BAR', 58, 4, 5, TOP),
      bars(`Stickers by country (top ${TOP})`, 'BAR', 74, 0, 1, TOP), bars('Stickers found in the last 12 months', 'COLUMN', 74, 4, 5, 12),
      bars('Designs with the most copies', 'BAR', 90, 2, 1, 10),
      { ...look, title: 'Organic or not', pieChart: { legendPosition: 'LABELED_LEGEND', domain: range(90, 4, 2), series: range(90, 5, 2), pieHole: .5 } },
    ];

    const value = v => (v == null ? undefined : String(v).startsWith('=') ? { formulaValue: v } : { stringValue: String(v) });
    return [
      { addSheet: { properties: { sheetId: ID, title: TITLE, tabColorStyle: LEAF, gridProperties: { rowCount: 104, columnCount: 8, hideGridlines: true } } } },
      { updateDimensionProperties: { range: { sheetId: ID, dimension: 'COLUMNS', startIndex: 0, endIndex: 8 }, properties: { pixelSize: 140 }, fields: 'pixelSize' } },
      ...[...cells.values()].map(({ row, c, v, format }) => ({ updateCells: { start: { sheetId: ID, rowIndex: row, columnIndex: c }, rows: [{ values: [{ userEnteredValue: value(v), userEnteredFormat: format }] }], fields: 'userEnteredValue,userEnteredFormat' } })),
      ...charts.map((spec, i) => ({ addChart: { chart: { spec, position: place(i) } } })),
    ];
  }
  return { TITLE, requests };
})();
