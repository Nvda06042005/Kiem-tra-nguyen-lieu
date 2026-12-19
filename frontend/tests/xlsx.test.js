// Kiểm thử bộ ghi Excel (báo cáo chuẩn): node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../js/xlsx.js');

/** Đọc gói ZIP kiểu STORE (không nén) do xlsx.js tạo → { tên tệp: Buffer }. */
function unzip(bytes) {
  const buf = Buffer.from(bytes);
  const out = {};
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 30, p + 30 + nameLen);
    const start = p + 30 + nameLen + extra;
    out[name] = buf.subarray(start, start + size);
    p = start + size;
  }
  return out;
}
const text = (files, name) => files[name].toString('utf8');

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const HEAD = {
  title: 'Báo cáo tồn kho theo kỳ', subtitle: 'Từ ngày 01/12/2026 đến ngày 19/12/2026',
  meta: [['Kỳ báo cáo', '01/12/2026 – 19/12/2026'], ['Ghi chú', 'A & B <c>']],
  org: 'KovaNanoPro', orgSub: 'Quản lý bồn nguyên liệu', identity: 'KovaNanoPro · Hệ thống quản lý bồn nguyên liệu',
  footer: 'Báo cáo xuất từ KovaNanoPro & bạn', app: 'KovaNanoPro', now: new Date('2026-12-19T16:30:00Z'), logo: PNG,
};
const COLS = [
  { header: 'Bồn', type: 'text', width: 10 },
  { header: 'Tồn (kg)', type: 'number', decimals: 1, width: 12 },
  { header: 'Điều chỉnh', type: 'number', decimals: 1, signed: true, width: 12 },
  { header: 'Mức', type: 'number', decimals: 1, pct: true, width: 10 },
  { header: 'Nạp gần nhất', type: 'datetime', width: 17 },
];

test('báo cáo chuẩn: logo, phần đầu văn bản, tên báo cáo, STT, dòng tổng, chỗ ký, in A4 ngang', () => {
  const files = unzip(X.build([{
    name: 'Bồn chứa', section: 'Mức bồn hiện tại', note: 'Ghi chú bảng',
    columns: COLS,
    rows: [['101', 1252.2, -20, 59.6, new Date('2026-12-18T07:09:00Z')], ['103', { span: 'Chưa có số liệu' }]],
    totals: ['Tổng 2 bồn', 1252.2, -20, null, null],
  }], HEAD));
  // ảnh logo + bản vẽ + quan hệ + kiểu nội dung
  assert.deepEqual([...files['xl/media/image1.png']], [...PNG]);
  assert.match(text(files, '[Content_Types].xml'), /<Default Extension="png" ContentType="image\/png"\/>/);
  assert.match(text(files, '[Content_Types].xml'), /PartName="\/xl\/drawings\/drawing1\.xml" ContentType="application\/vnd\.openxmlformats-officedocument\.drawing\+xml"/);
  assert.match(text(files, 'xl/worksheets/_rels/sheet1.xml.rels'), /Target="\.\.\/drawings\/drawing1\.xml"/);
  assert.match(text(files, 'xl/drawings/_rels/drawing1.xml.rels'), /Target="\.\.\/media\/image1\.png"/);
  assert.match(text(files, 'xl/drawings/drawing1.xml'), new RegExp(`<xdr:ext cx="${X.LOGO_PX.w * 9525}" cy="${X.LOGO_PX.h * 9525}"/>`));

  const sh = text(files, 'xl/worksheets/sheet1.xml');
  for (const s of ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Độc lập - Tự do - Hạnh phúc', 'Ngày 19 tháng 12 năm 2026', 'BÁO CÁO TỒN KHO THEO KỲ',
    'Kỳ báo cáo:', 'A &amp; B &lt;c&gt;', 'I. MỨC BỒN HIỆN TẠI', '>STT<', 'Chưa có số liệu', 'Tổng 2 bồn',
    'XÁC NHẬN CỦA QUẢN LÝ', 'NGƯỜI LẬP BÁO CÁO', '(Ký và ghi rõ họ tên)']) {
    assert.ok(sh.includes(s), 'thiếu: ' + s);
  }
  // giờ ký theo giờ Việt Nam: 16:30 UTC = 23:30 ngày 19/12; "&" trong chân trang viết "&&"
  assert.match(sh, /<oddFooter>&amp;L&amp;8Báo cáo xuất từ KovaNanoPro &amp;&amp; bạn · 19\/12\/2026 23:30&amp;R&amp;8Trang &amp;P\/&amp;N<\/oddFooter>/);
  assert.match(sh, /<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"\/>/);
  assert.match(sh, /<sheetPr><pageSetUpPr fitToPage="1"\/><\/sheetPr>/);
  assert.match(sh, /<drawing r:id="rId1"\/><\/worksheet>$/);
  // thứ tự phần tử theo lược đồ: sheetData → mergeCells → printOptions → pageMargins → pageSetup → headerFooter → drawing
  const order = ['<sheetData>', '<mergeCells', '<printOptions', '<pageMargins', '<pageSetup', '<headerFooter>', '<drawing'].map((t) => sh.indexOf(t));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // dòng tiêu đề bảng = hàng cố định khi cuộn = dòng lặp lại khi in
  const head = /<row r="(\d+)"[^>]*><c r="A\1" t="inlineStr" s="\d+"><is><t xml:space="preserve">STT<\/t>/.exec(sh);
  assert.ok(head, 'có dòng tiêu đề bảng');
  const hr = +head[1];
  assert.match(sh, new RegExp(`<pane ySplit="${hr}" topLeftCell="A${hr + 1}"`));
  assert.match(text(files, 'xl/workbook.xml'), new RegExp(`<definedName name="_xlnm.Print_Titles" localSheetId="0">'Bồn chứa'!\\$${hr}:\\$${hr}</definedName>`));
  // dòng dữ liệu: STT 1, số, ngày giờ Việt Nam (07:09 UTC = 14:09)
  assert.match(sh, new RegExp(`<c r="A${hr + 1}" s="\\d+"><v>1</v></c>`));
  assert.match(sh, new RegExp(`<c r="C${hr + 1}" s="\\d+"><v>1252.2</v></c>`));
  const serial = X.excelSerial(new Date('2026-12-18T07:09:00Z'));
  assert.equal(Math.round((serial % 1) * 24 * 60), 14 * 60 + 9);
  // dòng "Chưa có số liệu" gộp từ cột Tồn tới cột cuối
  assert.ok(sh.includes(`<mergeCell ref="C${hr + 2}:F${hr + 2}"/>`));

  const st = text(files, 'xl/styles.xml');
  assert.ok(st.includes('formatCode="+#,##0.0;-#,##0.0;0"'), 'định dạng có dấu +/−');
  assert.ok(st.includes('formatCode="0.0&quot;%&quot;"'), 'định dạng phần trăm');
  assert.ok(st.includes('formatCode="dd/mm/yyyy hh:mm"'));
  assert.ok(st.includes('<name val="Times New Roman"/>'));
  assert.ok(st.includes('<fgColor rgb="FFFBEAD7"/>'), 'nền dòng tiêu đề bảng');
  // số phần tử khớp thuộc tính count
  for (const tag of ['font', 'fill', 'border', 'xf', 'numFmt']) {
    const wrap = { font: 'fonts', fill: 'fills', border: 'borders', xf: 'cellXfs', numFmt: 'numFmts' }[tag];
    const m = new RegExp(`<${wrap} count="(\\d+)">([\\s\\S]*?)</${wrap}>`).exec(st);
    assert.ok(m, wrap);
    assert.equal((m[2].match(new RegExp(`<${tag}[ >/]`, 'g')) || []).length, +m[1], wrap + ' count');
  }
});

test('báo cáo: bảng trống ghi "Không có dữ liệu…"; sheet thứ hai không có chỗ ký; không có logo vẫn có tên', () => {
  const files = unzip(X.build([
    { name: 'A', section: 'Phần một', columns: COLS, rows: [] },
    { name: 'A', section: 'Phần hai', columns: COLS, rows: [] },
  ], { ...HEAD, logo: null }));
  assert.ok(!files['xl/media/image1.png'] && !files['xl/drawings/drawing1.xml']);
  const s1 = text(files, 'xl/worksheets/sheet1.xml');
  const s2 = text(files, 'xl/worksheets/sheet2.xml');
  assert.ok(s1.includes('Không có dữ liệu trong khoảng thời gian này.') && s1.includes('NGƯỜI LẬP BÁO CÁO') && s1.includes('>KovaNanoPro<'));
  assert.ok(s2.includes('II. PHẦN HAI') && !s2.includes('NGƯỜI LẬP BÁO CÁO') && !s2.includes('<drawing'));
  // tên sheet trùng → thêm số
  assert.match(text(files, 'xl/workbook.xml'), /<sheet name="A" sheetId="1"[^>]*\/><sheet name="A 2" sheetId="2"/);
});

test('bảng đơn giản (không có phần đầu báo cáo) vẫn dùng được', () => {
  const files = unzip(X.build([{ name: 'S', title: 'TIÊU ĐỀ', columns: COLS, rows: [['101', 1, 2, 3, new Date()]] }]));
  const sh = text(files, 'xl/worksheets/sheet1.xml');
  assert.ok(sh.includes('TIÊU ĐỀ') && sh.includes('>Bồn<') && !sh.includes('CỘNG HÒA'));
  assert.ok(!text(files, 'xl/workbook.xml').includes('Print_Titles'));
});

test('định dạng số theo cột', () => {
  assert.equal(X.numFmt({ decimals: 0 }), '#,##0');
  assert.equal(X.numFmt({ decimals: 1 }), '#,##0.0;-#,##0.0;0');
  assert.equal(X.numFmt({ decimals: 3 }), '#,##0.000;-#,##0.000;0');
  assert.equal(X.numFmt({ decimals: 1, signed: true }), '+#,##0.0;-#,##0.0;0');
  assert.equal(X.numFmt({ decimals: 1, pct: true }), '0.0"%"');
});
