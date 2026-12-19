/*
 * KovaNano — Ghi file Excel .xlsx (không cần thư viện ngoài, chạy offline).
 * File .xlsx = gói ZIP (lưu không nén) chứa các tệp XML theo chuẩn Office Open XML.
 *
 * build(sheets, head) — head có thì mỗi sheet là một BÁO CÁO CHUẨN (cùng thể thức cho mọi nút "Xuất Excel"):
 *   logo + dòng nhận diện · phần đầu văn bản (đơn vị bên trái, Quốc hiệu – Tiêu ngữ – ngày lập bên phải) ·
 *   TÊN BÁO CÁO + dòng phụ · các dòng "nhãn: giá trị" · "I. TÊN PHẦN" · bảng có cột STT, dòng tiêu đề tô màu, kẻ khung,
 *   dòng tổng · chỗ ký (Xác nhận của quản lý, Người lập báo cáo) · in A4 ngang vừa một trang chiều ngang, lặp dòng tiêu đề
 *   bảng mỗi trang, chân trang "Báo cáo xuất từ … · ngày giờ | Trang x/y", cố định phần đầu khi cuộn.
 * build(sheets) — không có head: bảng đơn giản (dòng tiêu đề, ghi chú, bảng).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KNXlsx = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const encoder = new TextEncoder();

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** Đóng gói ZIP (phương thức STORE). files: [{ name, data: Uint8Array }] */
  function zip(files, date = new Date()) {
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const dosDate = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = encoder.encode(f.name);
      const data = f.data;
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true);
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      chunks.push(new Uint8Array(local.buffer), name, data);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true);
      cd.setUint16(12, dosTime, true);
      cd.setUint16(14, dosDate, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, data.length, true);
      cd.setUint32(24, data.length, true);
      cd.setUint16(28, name.length, true);
      cd.setUint16(30, 0, true);
      cd.setUint16(32, 0, true);
      cd.setUint16(34, 0, true);
      cd.setUint16(36, 0, true);
      cd.setUint32(38, 0, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(4, 0, true);
    end.setUint16(6, 0, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    end.setUint16(20, 0, true);
    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const total = all.reduce((s, c) => s + c.length, 0);
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  const xmlEsc = (s) =>
    String(s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  function colName(i) {
    let s = '';
    let n = i + 1;
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  /** Giờ Việt Nam = UTC+7 (không đổi giờ theo mùa) — ô ngày giờ trong Excel luôn ghi theo giờ Việt Nam. */
  const VN_OFFSET_MS = 7 * 3600e3;
  /** Thời điểm → số sê-ri của Excel (ngày giờ Việt Nam, bỏ phần nghìn giây). */
  function excelSerial(d) {
    const ms = Math.floor(d.getTime() / 1000) * 1000 + VN_OFFSET_MS;
    return (ms - Date.UTC(1899, 11, 30)) / 864e5;
  }
  /** Ngày giờ Việt Nam của một thời điểm: { y, mo, d, h, mi }. */
  function vnParts(date) {
    const v = new Date(date.getTime() + VN_OFFSET_MS);
    return { y: v.getUTCFullYear(), mo: v.getUTCMonth() + 1, d: v.getUTCDate(), h: v.getUTCHours(), mi: v.getUTCMinutes() };
  }
  const p2 = (n) => String(n).padStart(2, '0');
  const vnStamp = (date) => { const p = vnParts(date); return `${p2(p.d)}/${p2(p.mo)}/${p.y} ${p2(p.h)}:${p2(p.mi)}`; };

  /* ------------------------------------------------------------------ *
   *  Kiểu ô: sổ đăng ký phông / nền / khung / định dạng số → chỉ số cellXfs
   * ------------------------------------------------------------------ */
  const BUILTIN_FMT = { General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '@': 49 };
  function makeStyles() {
    const fonts = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'];
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    const fmts = new Map();
    const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    const byKey = new Map();
    const idx = (arr, x) => { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; };
    const fmtId = (code) => {
      if (code == null) return 0;
      if (BUILTIN_FMT[code] != null) return BUILTIN_FMT[code];
      if (!fmts.has(code)) fmts.set(code, 164 + fmts.size);
      return fmts.get(code);
    };
    const font = (f = {}) => idx(fonts, '<font>' + (f.b ? '<b/>' : '') + (f.i ? '<i/>' : '') + (f.u ? '<u/>' : '') +
      `<sz val="${f.sz || 11}"/>` + (f.color ? `<color rgb="FF${f.color}"/>` : '') +
      `<name val="${xmlEsc(f.name || 'Calibri')}"/><family val="${f.name === 'Times New Roman' ? 1 : 2}"/></font>`);
    const fill = (rgb) => (rgb ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`) : 0);
    const border = (rgb) => {
      if (!rgb) return 0;
      const side = (n) => `<${n} style="thin"><color rgb="FF${rgb}"/></${n}>`;
      return idx(borders, `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`);
    };
    /** s = { font: { name, sz, b, i, u, color }, fill: 'RRGGBB', border: 'RRGGBB', fmt: 'mã định dạng', h, v, wrap, shrink } */
    function xf(s = {}) {
      const key = JSON.stringify(s);
      if (byKey.has(key)) return byKey.get(key);
      const f = font(s.font), fi = fill(s.fill), b = border(s.border), n = fmtId(s.fmt);
      const hasAl = s.h || s.v || s.wrap || s.shrink;
      const al = hasAl
        ? '<alignment' + (s.h ? ` horizontal="${s.h}"` : '') + (s.v ? ` vertical="${s.v}"` : '') + (s.wrap ? ' wrapText="1"' : '') + (s.shrink ? ' shrinkToFit="1"' : '') + '/>'
        : '';
      xfs.push(`<xf numFmtId="${n}" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0"` +
        (n ? ' applyNumberFormat="1"' : '') + (f ? ' applyFont="1"' : '') + (fi ? ' applyFill="1"' : '') + (b ? ' applyBorder="1"' : '') +
        (al ? ` applyAlignment="1">${al}</xf>` : '/>'));
      byKey.set(key, xfs.length - 1);
      return xfs.length - 1;
    }
    function xml() {
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        (fmts.size ? `<numFmts count="${fmts.size}">${[...fmts].map(([c, i]) => `<numFmt numFmtId="${i}" formatCode="${xmlEsc(c)}"/>`).join('')}</numFmts>` : '') +
        `<fonts count="${fonts.length}">${fonts.join('')}</fonts>` +
        `<fills count="${fills.length}">${fills.join('')}</fills>` +
        `<borders count="${borders.length}">${borders.join('')}</borders>` +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>';
    }
    return { xf, xml };
  }

  /**
   * Định dạng số theo cột: decimals (0–3), signed (+/−, như cột Điều chỉnh trên web), pct (số đã là %: 59,6 → 59,6%).
   * Số 0 hiện "0" như bảng trên web (không "0,0").
   */
  function numFmt(col) {
    const d = col && col.decimals != null ? col.decimals : 2;
    const base = d > 0 ? '#,##0.' + '0'.repeat(d) : '#,##0';
    if (col && col.pct) return (d > 0 ? '0.' + '0'.repeat(d) : '0') + '"%"';
    if (col && col.signed) return `+${base};-${base};0`;
    return d > 0 ? `${base};-${base};0` : base;
  }

  /** Một ô: số, ngày giờ hoặc chữ (chuỗi nội tuyến). Ô trống mà có kiểu (khung) thì vẫn ghi để kẻ khung. */
  function cell(ref, value, type, style) {
    const s = style ? ` s="${style}"` : '';
    if (value === null || value === undefined || value === '') return style ? `<c r="${ref}"${s}/>` : '';
    if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${s}><v>${+value.toPrecision(15)}</v></c>`;
    if (type === 'datetime' || type === 'date') {
      const d = value instanceof Date ? value : new Date(value);
      if (!Number.isNaN(d.getTime())) return `<c r="${ref}"${s}><v>${excelSerial(d)}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xmlEsc(value)}</t></is></c>`;
  }

  /* ------------------------------------------------------------------ *
   *  Bảng đơn giản (không có phần đầu báo cáo)
   * ------------------------------------------------------------------ */
  function simpleSheet(sheet, styles) {
    const cols = sheet.columns || [];
    const S = {
      head: styles.xf({ font: { b: true }, fill: 'E8EEF6', v: 'center', wrap: true }),
      title: styles.xf({ font: { b: true, sz: 13 } }),
      text: styles.xf({ fmt: '@' }),
      datetime: styles.xf({ fmt: 'dd/mm/yyyy hh:mm' }),
      date: styles.xf({ fmt: 'dd/mm/yyyy' }),
    };
    const rows = [];
    let r = 0;
    if (sheet.title) { r++; rows.push(`<row r="${r}">${cell('A' + r, sheet.title, 'text', S.title)}</row>`); }
    if (sheet.note) { r++; rows.push(`<row r="${r}">${cell('A' + r, sheet.note, 'text', 0)}</row>`); }
    if (sheet.title || sheet.note) r++;
    r++;
    const headRow = r;
    rows.push(`<row r="${r}">${cols.map((c, i) => cell(colName(i) + r, c.header, 'text', S.head)).join('')}</row>`);
    for (const row of sheet.rows || []) {
      r++;
      rows.push(`<row r="${r}">${cols.map((c, i) => {
        const v = row[i];
        const type = c.type || (typeof v === 'number' ? 'number' : 'text');
        const st = type === 'number' ? styles.xf({ fmt: numFmt(c) }) : type === 'datetime' ? S.datetime : type === 'date' ? S.date : S.text;
        return cell(colName(i) + r, v, type, st);
      }).join('')}</row>`);
    }
    const colsXml = cols.length ? '<cols>' + cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14}" customWidth="1"/>`).join('') + '</cols>' : '';
    return {
      xml: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
        '<sheetFormatPr defaultRowHeight="15"/>' + colsXml + `<sheetData>${rows.join('')}</sheetData>` +
        '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
        '</worksheet>',
      headerRow: null,
      drawing: false,
    };
  }

  /* ------------------------------------------------------------------ *
   *  Báo cáo chuẩn
   * ------------------------------------------------------------------ */
  const TNR = 'Times New Roman';
  const RED = 'B8191F';      // đỏ KOVA (chữ trên nền trắng)
  const LINE = 'C9CED6';     // khung bảng
  const HEAD_FILL = 'FBEAD7';
  const TOTAL_FILL = 'F3F4F6';
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  /** Ảnh logo trong file: rộng × cao (px) */
  const LOGO_PX = { w: 280, h: 56 };
  const EMU = 9525;
  const upper = (s) => String(s || '').toLocaleUpperCase('vi-VN');

  /**
   * Một sheet báo cáo. sheet = { name, section, note?, columns: [{ header, width?, type?, decimals?, signed?, pct? }], rows, totals?, empty? }
   * head = { title, subtitle?, meta?: [[nhãn, giá trị]…], org, orgSub, identity, footer, now, logo?, sign? }
   * first: sheet đầu tiên (có chỗ ký).
   */
  function reportSheet(sheet, head, si, styles, hasLogo) {
    const cols = [{ header: 'STT', width: 6, type: 'stt' }].concat(sheet.columns || []);
    const n = cols.length;
    const widths = cols.map((c) => c.width || 14);
    const sumW = widths.reduce((a, b) => a + b, 0);
    // Bảng hẹp: nới đều các cột dữ liệu cho tổng đủ rộng (hai khối phần đầu, tên báo cáo không bị chật)
    if (sumW < 100 && n > 1) {
      const k = (100 - widths[0]) / (sumW - widths[0]);
      for (let i = 1; i < n; i++) widths[i] = Math.round(widths[i] * k * 10) / 10;
    }
    const mid = Math.max(2, Math.floor(n / 2));
    const L = (c) => colName(c - 1); // cột đánh số từ 1
    const cells = new Map(); // hàng → Map(cột → xml)
    const heights = new Map();
    const merges = [];
    const set = (r, c, xml) => { if (!cells.has(r)) cells.set(r, new Map()); cells.get(r).set(c, xml); };
    /** Ghi giá trị vào ô (r, c1); c2 > c1 thì gộp ô c1..c2 trên hàng r (boxed: kẻ khung cả các ô gộp). */
    const put = (r, c1, c2, value, style, type = 'text', boxed = false) => {
      set(r, c1, cell(L(c1) + r, value, type, style));
      if (c2 > c1) {
        merges.push(`${L(c1)}${r}:${L(c2)}${r}`);
        if (boxed) for (let c = c1 + 1; c <= c2; c++) set(r, c, cell(L(c) + r, null, 'text', style));
      }
    };
    const f = (o) => styles.xf(o);
    const center = { h: 'center', v: 'center' };

    // 1–2: logo, dòng nhận diện
    if (hasLogo) heights.set(1, 46);
    else put(1, 1, n, head.org, f({ font: { name: 'Calibri', sz: 20, b: true, color: RED }, v: 'center' }));
    put(2, 1, n, head.identity, f({ font: { name: 'Calibri', sz: 10, color: '6B7280' }, v: 'center' }));
    heights.set(3, 6);
    // 4–6: phần đầu văn bản
    put(4, 1, mid, head.org, f({ font: { name: TNR, sz: 12, b: true }, ...center }));
    put(4, mid + 1, n, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', f({ font: { name: TNR, sz: 11, b: true }, ...center, shrink: true }));
    put(5, 1, mid, head.orgSub, f({ font: { name: TNR, sz: 11, b: true, u: true }, ...center }));
    put(5, mid + 1, n, 'Độc lập - Tự do - Hạnh phúc', f({ font: { name: TNR, sz: 11, b: true, u: true }, ...center }));
    const day = vnParts(head.now);
    put(6, mid + 1, n, `Ngày ${p2(day.d)} tháng ${p2(day.mo)} năm ${day.y}`, f({ font: { name: TNR, sz: 11, i: true }, ...center }));
    heights.set(7, 8);
    // 8–9: tên báo cáo, dòng phụ
    put(8, 1, n, upper(head.title), f({ font: { name: TNR, sz: 15, b: true }, ...center, wrap: true }));
    heights.set(8, 24);
    if (head.subtitle) put(9, 1, n, head.subtitle, f({ font: { name: TNR, sz: 12, b: true }, ...center, wrap: true }));
    heights.set(10, 8);
    // các dòng "nhãn: giá trị"
    const meta = head.meta || [];
    const labTo = Math.max(2, mid - 1);
    meta.forEach(([label, value], i) => {
      const r = 11 + i;
      put(r, 1, labTo, `${label}:`, f({ font: { name: 'Calibri', sz: 11, b: true }, h: 'right', v: 'center' }));
      put(r, labTo + 1, n, value == null || value === '' ? '—' : String(value), f({ font: { name: 'Calibri', sz: 11, b: true, color: RED }, h: 'left', v: 'center' }));
    });
    let r = 11 + meta.length;
    heights.set(r, 8);
    r++;
    put(r, 1, n, `${ROMAN[si] || si + 1}. ${upper(sheet.section || sheet.name)}`, f({ font: { name: TNR, sz: 12, b: true, color: RED }, h: 'left', v: 'center' }));
    heights.set(r, 22);
    r++;
    if (sheet.note) {
      put(r, 1, n, sheet.note, f({ font: { name: 'Calibri', sz: 10, i: true, color: '92400E' }, h: 'left', v: 'center', wrap: true }));
      heights.set(r, 30);
      r++;
    }
    // bảng
    const headerRow = r;
    heights.set(r, 32);
    const hs = f({ font: { name: TNR, sz: 11, b: true }, fill: HEAD_FILL, border: LINE, ...center, wrap: true });
    cols.forEach((c, i) => put(r, i + 1, i + 1, c.header, hs));
    const dataStyle = (c, total) => {
      const base = { font: { name: TNR, sz: 11, b: !!total }, border: LINE, v: 'center', ...(total ? { fill: TOTAL_FILL } : {}) };
      if (c.type === 'stt') return f({ ...base, h: 'center' });
      if (c.type === 'number') return f({ ...base, fmt: numFmt(c), h: 'right' });
      if (c.type === 'datetime') return f({ ...base, fmt: 'dd/mm/yyyy hh:mm', h: 'center' });
      if (c.type === 'date') return f({ ...base, fmt: 'dd/mm/yyyy', h: 'center' });
      return f({ ...base, h: c.center ? 'center' : 'left', wrap: true });
    };
    const rowsIn = sheet.rows || [];
    const spanStyle = f({ font: { name: TNR, sz: 11, i: true, color: '6B7280' }, border: LINE, h: 'left', v: 'center' });
    rowsIn.forEach((row, ri) => {
      r++;
      set(r, 1, cell('A' + r, ri + 1, 'number', dataStyle(cols[0])));
      for (let ci = 1; ci < n; ci++) {
        const c = cols[ci];
        const v = row[ci - 1];
        // { span: 'chữ' }: một dòng chữ gộp từ cột này tới cột cuối (VD "Chưa có số liệu đến ngày …" như bảng trên web)
        if (v && typeof v === 'object' && !(v instanceof Date) && v.span != null) {
          put(r, ci + 1, n, String(v.span), spanStyle, 'text', true);
          break;
        }
        const type = typeof v === 'string' && c.type === 'number' ? 'text' : c.type || (typeof v === 'number' ? 'number' : 'text');
        set(r, ci + 1, cell(L(ci + 1) + r, v, type, dataStyle({ ...c, type })));
      }
    });
    if (!rowsIn.length) {
      r++;
      put(r, 1, n, sheet.empty || 'Không có dữ liệu trong khoảng thời gian này.',
        f({ font: { name: TNR, sz: 11, i: true, color: '6B7280' }, border: LINE, ...center }), 'text', true);
    }
    if (sheet.totals && rowsIn.length) {
      r++;
      // dòng tổng: ô đầu (STT) để trống, giá trị theo thứ tự cột như các dòng dữ liệu
      cols.forEach((c, ci) => {
        const v = ci === 0 ? null : sheet.totals[ci - 1];
        const type = typeof v === 'number' ? 'number' : 'text';
        set(r, ci + 1, cell(L(ci + 1) + r, v, type, dataStyle(type === 'number' ? { ...c, type } : { type: 'text' }, true)));
      });
    }
    const lastTableRow = r;
    // chỗ ký (sheet đầu tiên)
    if (si === 0 && head.sign !== false) {
      r += 2;
      const sb = f({ font: { name: TNR, sz: 12, b: true }, ...center });
      const si2 = f({ font: { name: TNR, sz: 11, i: true }, ...center });
      put(r, 1, mid, 'XÁC NHẬN CỦA QUẢN LÝ', sb);
      put(r, mid + 1, n, 'NGƯỜI LẬP BÁO CÁO', sb);
      put(r + 1, 1, mid, '(Ký và ghi rõ họ tên)', si2);
      put(r + 1, mid + 1, n, '(Ký và ghi rõ họ tên)', si2);
      heights.set(r + 2, 54);
      r += 2;
    }

    const rowNums = [...new Set([...cells.keys(), ...heights.keys()])].sort((a, b) => a - b);
    const sheetData = rowNums.map((rn) => {
      const ht = heights.get(rn);
      const cs = cells.get(rn);
      const inner = cs ? [...cs.keys()].sort((a, b) => a - b).map((c) => cs.get(c)).join('') : '';
      return `<row r="${rn}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${inner}</row>`;
    }).join('');
    const colsXml = '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
    // "&" trong chữ của chân trang phải viết "&&" (dấu & đơn là mã điều khiển của Excel)
    const footer = `&L&8${String(head.footer).replace(/&/g, '&&')} · ${vnStamp(head.now)}&R&8Trang &P/&N`;
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      `<dimension ref="A1:${L(n)}${Math.max(r, lastTableRow)}"/>` +
      `<sheetViews><sheetView workbookViewId="0"${si === 0 ? ' tabSelected="1"' : ''}><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/>` +
      `<selection pane="bottomLeft" activeCell="A${headerRow + 1}" sqref="A${headerRow + 1}"/></sheetView></sheetViews>` +
      '<sheetFormatPr defaultRowHeight="15"/>' + colsXml +
      `<sheetData>${sheetData}</sheetData>` +
      (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '') +
      '<printOptions horizontalCentered="1"/>' +
      '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
      `<headerFooter><oddFooter>${xmlEsc(footer)}</oddFooter></headerFooter>` +
      (hasLogo ? '<drawing r:id="rId1"/>' : '') +
      '</worksheet>';
    return { xml, headerRow, drawing: hasLogo };
  }

  /** Bản vẽ của một sheet: ảnh logo ở góc trên trái (giữ tỉ lệ khi kéo cột). */
  function drawingXml(name) {
    const cx = LOGO_PX.w * EMU, cy = LOGO_PX.h * EMU;
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>47625</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from>' +
      `<xdr:ext cx="${cx}" cy="${cy}"/>` +
      `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="${xmlEsc(name)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
      '<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>' +
      `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>` +
      '<xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>';
  }

  function safeSheetNames(sheets) {
    const used = new Set();
    return sheets.map((s, i) => {
      let n = String(s.name || `Sheet${i + 1}`).replace(/[\[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || `Sheet${i + 1}`;
      let k = 2;
      const base = n;
      while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${k++}`;
      used.add(n.toLowerCase());
      return n;
    });
  }

  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

  /**
   * Tạo nội dung file .xlsx (Uint8Array).
   * sheets: [{ name, section?, title?, note?, columns, rows, totals?, empty? }]
   * head (báo cáo chuẩn): { title, subtitle?, meta?, org, orgSub, identity, footer, app, now?: Date, logo?: Uint8Array (PNG), sign? }
   */
  function build(sheets, head) {
    const names = safeSheetNames(sheets);
    const styles = makeStyles();
    const rep = head ? { app: 'KovaNano', org: '', orgSub: '', identity: '', footer: 'Báo cáo xuất từ hệ thống', ...head, now: head.now || new Date() } : null;
    const hasLogo = !!(rep && rep.logo && rep.logo.length);
    const out = sheets.map((s, i) => (rep ? reportSheet(s, rep, i, styles, hasLogo) : simpleSheet(s, styles)));
    const app = rep ? rep.app : 'KovaNano';
    const files = [];
    const put = (name, text) => files.push({ name, data: encoder.encode(text) });
    put(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        (hasLogo ? '<Default Extension="png" ContentType="image/png"/>' : '') +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        (hasLogo ? sheets.map((_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('') : '') +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
        '</Types>'
    );
    put(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<Relationships xmlns="${PKG_REL}">` +
        `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>` +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/>` +
        '</Relationships>'
    );
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    put(
      'docProps/core.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        (rep && rep.title ? `<dc:title>${xmlEsc(rep.title)}</dc:title>` : '') +
        `<dc:creator>${xmlEsc(app)} – Quản lý bồn nguyên liệu</dc:creator>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>` +
        `<dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>` +
        '</cp:coreProperties>'
    );
    put(
      'docProps/app.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${xmlEsc(app)}</Application></Properties>`
    );
    // Lặp dòng tiêu đề bảng ở đầu mỗi trang in
    const titles = out.map((o, i) => (o.headerRow ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xmlEsc(names[i].replace(/'/g, "''"))}'!$${o.headerRow}:$${o.headerRow}</definedName>` : '')).join('');
    put(
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">` +
        '<bookViews><workbookView/></bookViews><sheets>' +
        names.map((nm, i) => `<sheet name="${xmlEsc(nm)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        '</sheets>' + (titles ? `<definedNames>${titles}</definedNames>` : '') + '</workbook>'
    );
    put(
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<Relationships xmlns="${PKG_REL}">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/>` +
        '</Relationships>'
    );
    out.forEach((o, i) => {
      put(`xl/worksheets/sheet${i + 1}.xml`, o.xml);
      if (o.drawing) {
        put(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing${i + 1}.xml"/></Relationships>`);
        put(`xl/drawings/drawing${i + 1}.xml`, drawingXml(app));
        put(`xl/drawings/_rels/drawing${i + 1}.xml.rels`, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/image" Target="../media/image1.png"/></Relationships>`);
      }
    });
    if (hasLogo) files.push({ name: 'xl/media/image1.png', data: rep.logo });
    // styles.xml ghi sau cùng: các sheet đã đăng ký đủ kiểu ô
    put('xl/styles.xml', styles.xml());
    return zip(files);
  }

  /** Tạo & tải file .xlsx trong trình duyệt. */
  function download(filename, sheets, head) {
    const bytes = build(sheets, head);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.xlsx') ? filename : filename + '.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return { build, download, zip, crc32, colName, excelSerial, numFmt, LOGO_PX };
});
