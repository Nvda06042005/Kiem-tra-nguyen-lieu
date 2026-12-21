/*
 * KovaNano — Tiện ích giao diện: định dạng số/ngày (vi-VN), template HTML an toàn,
 * biểu tượng SVG, hộp thoại, thông báo, tooltip.
 */
(function () {
  'use strict';
  const KN = (window.KN = window.KN || {});
  const C = window.KNCalc;
  const pad = (n) => String(n).padStart(2, '0');

  /* ---------------- Định dạng ---------------- */
  const nfCache = new Map();
  const nf = (min, max) => {
    const k = min + ':' + max;
    let f = nfCache.get(k);
    if (!f) { f = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: min, maximumFractionDigits: max }); nfCache.set(k, f); }
    return f;
  };
  const autoDec = (v) => { const a = Math.abs(v); return a >= 1000 ? 0 : a >= 10 ? 1 : 2; };
  /** Ngày giờ Việt Nam của ts (ms, chuỗi ISO hoặc Date); không đọc được → null. Mọi ngày giờ trên web theo giờ VN. */
  const vnp = (ts) => { const ms = ts == null ? NaN : C.toMs(ts); return Number.isFinite(ms) ? C.vnParts(ms) : null; };
  const ok = (v) => v != null && Number.isFinite(v);
  function n(v, d) {
    if (!ok(v)) return '—';
    const x = Math.abs(v) < 1e-9 ? 0 : v;
    return nf(0, d == null ? autoDec(x) : d).format(x);
  }
  const fmt = {
    n,
    fixed: (v, d) => (ok(v) ? nf(d, d).format(v) : '—'),
    kg: (v, d) => (ok(v) ? n(v, d) + ' kg' : '—'),
    L: (v, d) => (ok(v) ? n(v, d) + ' L' : '—'),
    mm: (v) => (ok(v) ? n(v, 0) + ' mm' : '—'),
    pct: (v, d = 1) => (ok(v) ? nf(d, d).format(v) + '%' : '—'),
    signed: (v, unit, d) => (ok(v) ? (v > 1e-9 ? '+' : v < -1e-9 ? '−' : '') + n(Math.abs(v), d) + (unit ? (unit === '%' ? '%' : ' ' + unit) : '') : '—'),
    days: (v) => (v == null ? '—' : !Number.isFinite(v) ? 'Không tiêu thụ' : v >= 10 ? n(v, 0) + ' ngày' : nf(1, 1).format(Math.max(0, v)) + ' ngày'),
    dt: (ts) => { const p = vnp(ts); return p ? `${pad(p.d)}/${pad(p.mo)}/${p.y} ${pad(p.h)}:${pad(p.mi)}` : '—'; },
    dtShort: (ts) => { const p = vnp(ts); return p ? `${pad(p.d)}/${pad(p.mo)} ${pad(p.h)}:${pad(p.mi)}` : '—'; },
    date: (ts) => { const p = vnp(ts); return p ? `${pad(p.d)}/${pad(p.mo)}/${p.y}` : '—'; },
    /** Giờ:phút (thêm :giây nếu sec) theo giờ Việt Nam. */
    time: (ts, sec) => { const p = vnp(ts); return p ? `${pad(p.h)}:${pad(p.mi)}${sec ? ':' + pad(p.s) : ''}` : '—'; },
    dayKey: (k) => { const [y, m, d] = k.split('-'); return `${d}/${m}/${y}`; },
    dayShort: (k) => { const [, m, d] = k.split('-'); return `${d}/${m}`; },
    weekday: (k) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][C.keyWeekday(k)],
    /**
     * Trục biểu đồ: đầy đủ dưới 10.000, rút gọn "k" từ 10.000 trở lên (một kiểu cho cả trục).
     * step = bước giữa hai vạch: số chữ số thập phân vừa đủ để vạch hiện đúng (bước 0,25 → "0,25", không phải "0,3").
     */
    axis: (v, max, step) => {
      if (Math.abs(v) < 1e-9) return '0';
      if (Math.abs(max) >= 10000) return n(v / 1000, Math.abs(max) >= 100000 ? 0 : 1) + 'k';
      let d = 0;
      if (step > 0) while (d < 3 && Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) > 1e-6) d++;
      else d = Math.abs(max) < 10 ? 1 : 0;
      return n(v, d);
    },
  };
  KN.fmt = fmt;

  /* ---------------- Template HTML an toàn ---------------- */
  class Raw {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
  }
  const raw = (s) => new Raw(String(s == null ? '' : s));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC[c]);
  function part(v) {
    if (v == null || v === false || v === true) return '';
    if (v instanceof Raw) return v.s;
    if (Array.isArray(v)) return v.map(part).join('');
    return esc(v);
  }
  /** html`...${giá trị}` — mọi giá trị đều được escape, trừ Raw/mảng Raw. */
  function html(strings, ...vals) {
    let out = strings[0];
    for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
    return new Raw(out);
  }

  /* ---------------- Biểu tượng (Lucide, 24×24, nét 2) ---------------- */
  const ICONS = {
    dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
    tank: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
    refill: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    usage: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 21h14"/>',
    measure: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
    adjust: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    list: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
    flask: '<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/>',
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    settings: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    minus: '<path d="M5 12h14"/>',
    pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    sheet: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    octagon: '<path d="M12 16h.01"/><path d="M12 8v4"/><path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"/>',
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    xcircle: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    // Nét đậm cho núm gạt và nhãn "Không dùng" (cỡ nhỏ vẫn rõ)
    tick: '<path stroke-width="3.8" d="M20 6 9 17l-5-5"/>',
    cross: '<path stroke-width="3.8" d="M18 6 6 18M6 6l12 12"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    menu: '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>',
    arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    package: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/>',
    table: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
    droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
    rotate: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    printer: '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    logIn: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/>',
    logOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    cloudOff: '<path d="m2 2 20 20"/><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193"/><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07"/>',
    cloudUp: '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M12 12v9"/><path d="m16 16-4-4-4 4"/>',
    hardDrive: '<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    factory: '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M17 18h1"/><path d="M12 18h1"/><path d="M7 18h1"/>',
    activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    sortAsc: '<path d="m3 8 4-4 4 4"/><path d="M7 4v16"/><path d="M11 12h4"/><path d="M11 16h7"/><path d="M11 20h10"/>',
    sortDesc: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  };

  function injectIcons() {
    if (document.getElementById('kn-icons')) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('id', 'kn-icons');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.display = 'none';
    svg.innerHTML = Object.entries(ICONS)
      .map(([k, p]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</symbol>`)
      .join('');
    document.body.prepend(svg);
  }
  const icon = (name, cls = '') => raw(`<svg class="ic ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`);

  /* ---------------- Tên ứng dụng ---------------- */
  /** Tên ứng dụng trên thanh bên, trang đăng nhập, tiêu đề tab và đầu file Excel. */
  const BRAND = 'KovaNanoPro';
  /** Tên nhà máy / xưởng (Cài đặt); chưa đặt hoặc còn tên mặc định cũ "KovaNano" → tên ứng dụng. */
  function plantName() {
    const s = KN.store && KN.store.settings ? String(KN.store.settings.plantName || '').trim() : '';
    return s && s !== 'KovaNano' ? s : BRAND;
  }

  /* ---------------- Thành phần nhỏ ---------------- */
  function badge(status) {
    const s = C.STATUS[status] || C.STATUS.nodata;
    return html`<span class="badge tone-${s.tone}">${icon(s.icon)}<span>${s.label}</span></span>`;
  }
  /** Màu chất lỏng/thanh mức theo trạng thái — khớp tông của nhãn trạng thái (luôn đi kèm nhãn + biểu tượng). */
  const TONE_FILL = { ok: 'accent', low: 'serious', critical: 'critical', empty: 'critical', over: 'critical', nodata: 'none', off: 'off' };
  function meter(pct, status) {
    const w = Math.max(0, Math.min(100, pct || 0));
    return html`<span class="meter fill-${TONE_FILL[status] || 'accent'}" role="img" aria-label="${fmt.pct(pct)} dung tích"><span style="width:${w.toFixed(1)}%"></span></span>`;
  }
  /**
   * Tên loại giao dịch (nạp / xuất dùng / đo mức / điều chỉnh) và nhãn kèm biểu tượng.
   * qtyKg (không bắt buộc): phiếu Điều chỉnh ghi rõ "Điều chỉnh tăng" / "Điều chỉnh giảm" theo dấu của lượng điều chỉnh.
   */
  const txLabel = (type, qtyKg) => {
    const label = (C.TX_TYPES[type] || { label: type }).label;
    return type === 'adjust' && Number.isFinite(qtyKg) && qtyKg !== 0 ? `${label} ${qtyKg < 0 ? 'giảm' : 'tăng'}` : label;
  };
  const TX_ICON = { refill: 'refill', usage: 'usage', measure: 'measure', adjust: 'adjust' };
  function txChip(type, qtyKg) {
    return html`<span class="tx-chip tx-${type}">${icon(TX_ICON[type] || 'info')}<span>${txLabel(type, qtyKg)}</span></span>`;
  }
  function empty(title, text, action) {
    return html`<div class="empty"><div class="empty-ic">${icon('database')}</div><div class="empty-title">${title}</div>${text ? html`<p>${text}</p>` : ''}${action || ''}</div>`;
  }

  /* ---------------- Ngày giờ cho ô nhập (luôn theo giờ Việt Nam, không theo múi giờ của máy) ---------------- */
  const toInputDT = (ms) => { const p = C.vnParts(ms); return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`; };
  const toInputDate = (ms) => C.localKey(ms);
  /** Giá trị ô datetime-local ('YYYY-MM-DDTHH:MM[:SS]'), hiểu là giờ Việt Nam → ms. */
  const fromInputDT = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s || ''));
    return m ? C.vnMs(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)) : NaN;
  };

  /** Các khoảng thời gian dựng sẵn cho bộ lọc (xem lại được nhiều năm: "3 năm qua", "Toàn bộ" hoặc chọn ngày trên lịch). */
  const RANGES = [
    ['7d', '7 ngày qua'], ['14d', '14 ngày qua'], ['30d', '30 ngày qua'], ['90d', '90 ngày qua'],
    ['month', 'Tháng này'], ['prev', 'Tháng trước'], ['year', 'Năm nay'], ['1y', '12 tháng qua'], ['3y', '3 năm qua'],
    ['all', 'Toàn bộ'], ['custom', 'Tự chọn ngày'],
  ];
  /** Khoảng tự chọn dài nhất (ngày): 10 năm. */
  const MAX_RANGE_DAYS = 3660;
  /** Trả về { from, to } dạng khoá ngày 'YYYY-MM-DD'. */
  function resolveRange(r, keyOf, firstKey) {
    const today = keyOf(Date.now());
    const back = (n) => C.addDays(today, -(n - 1));
    const yearsBack = (n) => C.addDays(C.addYears(today, -n), 1);
    switch (r.preset) {
      case '7d': return { from: back(7), to: today };
      case '14d': return { from: back(14), to: today };
      case '30d': return { from: back(30), to: today };
      case '90d': return { from: back(90), to: today };
      case 'month': return { from: today.slice(0, 8) + '01', to: today };
      case 'prev': {
        const end = C.addDays(today.slice(0, 8) + '01', -1);
        return { from: end.slice(0, 8) + '01', to: end };
      }
      case 'year': return { from: today.slice(0, 5) + '01-01', to: today };
      case '1y': return { from: yearsBack(1), to: today };
      case '3y': return { from: yearsBack(3), to: today };
      case 'all': return { from: firstKey && firstKey < today ? firstKey : today, to: today };
      default: {
        let from = r.from || back(30), to = r.to || today;
        if (from > to) [from, to] = [to, from];
        if (C.daysBetweenKeys(from, to) > MAX_RANGE_DAYS) from = C.addDays(to, -MAX_RANGE_DAYS);
        return { from, to };
      }
    }
  }
  /** Khoảng đang chọn theo ngày sản xuất của kho. */
  const rangeNow = (r) => resolveRange(r, KN.store.keyOf(), KN.store.firstKey());
  /**
   * Bộ chọn thời gian: chọn nhanh một kỳ hoặc bấm vào lịch "Từ ngày" – "Đến ngày" (luôn hiện ngày của kỳ đang chọn;
   * đổi ngày thì tự chuyển sang "Tự chọn ngày").
   */
  function rangeControls(r, idp) {
    const { from, to } = rangeNow(r);
    const today = KN.store.keyOf()(Date.now());
    return html`
      <div class="field field-inline">
        <label for="${idp}-preset">Thời gian</label>
        <select id="${idp}-preset" data-range="preset">${RANGES.map(([v, l]) => html`<option value="${v}" ${r.preset === v ? 'selected' : ''}>${l}</option>`)}</select>
      </div>
      <div class="field field-inline range-dates">
        <label for="${idp}-from">Từ ngày</label><input type="date" id="${idp}-from" data-range="from" value="${from}" max="${today}" required>
        <label for="${idp}-to">Đến ngày</label><input type="date" id="${idp}-to" data-range="to" value="${to}" max="${today}" required>
      </div>`;
  }
  /** Gắn sự kiện cho bộ chọn thời gian; gọi cb() khi đổi. */
  function bindRange(root, r, cb) {
    const preset = root.querySelector('[data-range="preset"]');
    const f = root.querySelector('[data-range="from"]');
    const t = root.querySelector('[data-range="to"]');
    const show = () => {
      const res = rangeNow(r);
      if (f) f.value = res.from;
      if (t) t.value = res.to;
    };
    if (preset) {
      preset.addEventListener('change', () => {
        r.preset = preset.value;
        if (r.preset === 'custom' && (!r.from || !r.to)) {
          const res = resolveRange({ preset: 'custom', from: f && f.value, to: t && t.value }, KN.store.keyOf(), KN.store.firstKey());
          r.from = res.from;
          r.to = res.to;
        }
        show();
        cb();
      });
    }
    [f, t].forEach((el) => {
      if (!el) return;
      el.addEventListener('change', () => {
        if (!el.value) { show(); return; } // xóa trống ô ngày → giữ kỳ cũ
        r.preset = 'custom';
        r.from = f.value || r.from;
        r.to = t.value || r.to;
        if (preset) preset.value = 'custom';
        show();
        cb();
      });
    });
  }

  /* ---------------- Bảng sắp xếp được: bấm tên cột → tăng dần, bấm lần nữa → giảm dần (như Excel) ---------------- */
  /**
   * Ô tiêu đề cột. c = { k, label, num?, title? } (c.k rỗng: cột không sắp xếp); s = { k, dir } (1 tăng, −1 giảm).
   */
  function sortTh(c, s) {
    const cls = c.num ? 'num' : '';
    if (!c.k) return html`<th scope="col" class="${cls}">${c.label}</th>`;
    const on = s.k === c.k;
    return html`<th scope="col" class="${cls}" aria-sort="${on ? (s.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="sort" data-sort="${c.k}" title="${c.title || 'Bấm để sắp xếp tăng dần, bấm lần nữa để giảm dần'}">${c.label}<span class="sort-ic" aria-hidden="true">${on ? (s.dir > 0 ? '▲' : '▼') : ''}</span></button></th>`;
  }
  /** Bấm lại cột đang xếp → đảo chiều; bấm cột khác → xếp tăng dần theo cột đó. */
  function toggleSort(s, k) {
    if (s.k === k) s.dir = -s.dir;
    else { s.k = k; s.dir = 1; }
  }
  const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
  /** Sắp xếp theo s: get(o, k) → số hoặc chữ; ô trống luôn nằm cuối; tie(a, b): thứ tự phụ khi bằng nhau. */
  function sortBy(rows, s, get, tie) {
    const blank = (v) => v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v));
    return rows.slice().sort((a, b) => {
      const x = get(a, s.k), y = get(b, s.k);
      const bx = blank(x), by = blank(y);
      let c = 0;
      if (bx || by) c = bx === by ? 0 : bx ? 1 : -1;
      else c = (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y))) * s.dir;
      return c || (tie ? tie(a, b) : 0);
    });
  }
  /** Câu ngắn cho biết đang xếp theo cột nào (VD "Đang xếp: Thời gian, mới → cũ"). */
  /** Cách sắp xếp đang dùng, VD "Thời gian, mới → cũ" (ghi chú trên bảng và trong file Excel). */
  function sortText(cols, s, words) {
    const c = cols.find((x) => x.k === s.k);
    if (!c) return '';
    const w = (words && words[s.k]) || ['nhỏ → lớn', 'lớn → nhỏ'];
    return `${c.name || c.label}, ${s.dir > 0 ? w[0] : w[1]}`;
  }
  function sortNote(cols, s, words) {
    const t = sortText(cols, s, words);
    return t ? `Đang xếp: ${t} · bấm tên cột để đổi` : '';
  }

  /* ---------------- Chọn bồn trước (Tiêu thụ theo ngày, Lịch sử nạp) ---------------- */
  /** Hàng nút chọn bồn; href(t) → địa chỉ trang của bồn t (nút Quay lại của trình duyệt vẫn dùng được). */
  function tankPicker(sel, href) {
    return html`<nav class="tank-pick" aria-label="Chọn bồn">${KN.store.tanksSorted().map((t) => {
      const lb = C.tankLabel(t);
      const on = t.id === sel;
      const off = !C.tankActive(t);
      return html`<a class="tp-btn${on ? ' is-on' : ''}${off ? ' is-off' : ''}" href="${href(t)}" aria-current="${on ? 'page' : 'false'}" title="Bồn ${tankName(t)} · ${C.TANK_KINDS[C.tankKind(t)].label}${off ? ' · Không dùng' : ''}">${t.code}${lb ? html`<small>${lb}</small>` : ''}${off ? html`${icon('cross')}<span class="sr-only">(không dùng)</span>` : ''}</a>`;
    })}</nav>`;
  }
  /** Đầu trang của bồn đang xem (giống trang chi tiết bồn): Bồn 101 · trạng thái · nhóm giám sát · loại. */
  function tankHead(t, actions) {
    const m = KN.store.metrics(t.id);
    return html`<div class="page-head">
      <div class="ph-main"><h2 class="ph-title">Bồn ${tankName(t)}</h2>${badge(m.status)}<span class="muted">${C.TANK_GROUPS[C.tankGroup(t)].label} · ${C.TANK_KINDS[C.tankKind(t)].label}</span></div>
      <div class="ph-actions">${actions || ''}<a class="btn btn-ghost" href="#/tank/${encodeURIComponent(t.id)}">Chi tiết bồn${icon('chevronRight')}</a></div>
    </div>`;
  }
  const headKey = (t) => [t.code, C.tankLabel(t), KN.store.metrics(t.id).status, C.tankGroup(t), C.tankKind(t)].join('|');
  /** Khung chứa đầu trang bồn; refreshTankHead vẽ lại khi trạng thái / nhóm / loại đổi (VD vừa ghi phiếu). */
  const tankHeadSlot = (t, actions) => html`<div data-slot="tank-head" data-key="${headKey(t)}">${tankHead(t, actions)}</div>`;
  function refreshTankHead(root, t, actions) {
    const el = root.querySelector('[data-slot="tank-head"]');
    const key = headKey(t);
    if (!el || el.dataset.key === key) return;
    el.dataset.key = key;
    keepFocus(el, () => { el.innerHTML = String(tankHead(t, actions)); });
  }

  /**
   * Nút gạt bật / tắt dùng một bồn (bồn, tote, phuy): xanh ✓ = đang dùng, đỏ ✕ = không dùng — dấu nằm trong núm gạt nên
   * không phải phân biệt bằng màu. Bấm là lưu ngay (app.js: data-action="tank-use"). Tài khoản chỉ xem: không có nút,
   * nhãn "Không dùng" bên cạnh vẫn cho biết trạng thái.
   */
  const useKnob = () => html`<span class="use-knob" aria-hidden="true">${icon('tick')}${icon('cross')}</span>`;
  function useSwitch(t) {
    if (!KN.api.can.write()) return '';
    const on = C.tankActive(t);
    const name = C.tankRef(t);
    return html`<button type="button" class="use-sw" role="switch" aria-checked="${on ? 'true' : 'false'}" data-action="tank-use" data-tank="${t.id}"
      aria-label="Sử dụng bồn ${name}" title="${on ? `Bồn ${name} đang dùng — bấm để tắt` : `Bồn ${name} không dùng — bấm để dùng lại`}">${useKnob()}</button>`;
  }

  /** Tên hiện trong ô chọn bồn: mã bồn, kèm tên gọi của bồn pasti ("208 — P5") hoặc tên từng bồn của mã gồm nhiều bồn ("117 — 6m3"). */
  function tankName(t) {
    const label = C.tankLabel(t);
    return label ? `${t.code} — ${label}` : String(t.code);
  }
  /** Liệt kê trong câu: "2m3", "2m3 và Tote", "2m3, 10m3 và Tote". */
  const listText = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} và ${names[names.length - 1]}`);
  /** Tên bồn trong tên file Excel: "101", bồn của mã gồm nhiều bồn: "117-6m3". */
  const tankFile = (t) => [t.code, t.partName].filter(Boolean).join('-').replace(/\s+/g, '-');
  /**
   * Ngưỡng cảnh báo của bồn viết gọn, luôn theo kg (VD "Báo dưới 500 kg (≈ 29%) · gần hết ≤ 5%"). a: tank.alert hoặc
   * metrics.alert; m (không bắt buộc): chỉ số bồn { capL, density } → kèm số kg đó bằng bao nhiêu % thể tích bồn.
   * Nút gạt đang tắt → "Chưa bật cảnh báo".
   */
  function alertText(a, m) {
    if (!a || a.on !== true) return 'Chưa bật cảnh báo';
    const near = `gần hết ≤ ${C.NEAR_EMPTY_PCT}%`;
    if (!(+a.kg > 0)) return `Báo ${near}`;
    const capKg = m && m.capL > 0 ? m.capL * (m.density > 0 ? m.density : 1) : 0;
    const p = capKg ? (+a.kg / capKg) * 100 : null;
    const lim = fmt.kg(+a.kg, 3) + (p != null ? ` (≈ ${fmt.pct(p, p < 10 ? 1 : 0)})` : '');
    return `Báo dưới ${lim} · ${near}`;
  }
  /**
   * Quy cách nạp viết gọn (p: C.packOf của bồn): "1 pallet = 4 phuy × 200 kg = 800 kg"; một pallet chỉ một phuy / tote:
   * "1 tote = 1.000 kg". Chưa khai báo → ''.
   */
  function packText(p) {
    if (!p) return '';
    return p.per > 1 ? `1 pallet = ${p.per} ${p.type} × ${fmt.kg(p.kg)} = ${fmt.kg(p.palletKg)}` : `1 ${p.type} = ${fmt.kg(p.kg)}`;
  }
  /** Phiếu nạp nhập theo quy cách: "2 pallet = 8 phuy × 200 kg", "3 phuy × 200 kg"; phiếu khác → ''. */
  function txPackText(x) {
    const p = C.txPack(x);
    if (!p) return '';
    const each = `${p.type} × ${fmt.kg(p.kg)}`;
    return p.unit === 'pallet' ? `${fmt.n(p.n, 3)} pallet = ${fmt.n(p.items, 3)} ${each}` : `${fmt.n(p.n, 3)} ${each}`;
  }
  /** Số phuy / tote nguyên vừa khối lượng kg (f: C.packFit): "6 phuy = 1 pallet + 2 phuy", "4 phuy = 1 pallet", "3 phuy", "2 tote". */
  function packFitText(f) {
    if (!f) return '';
    const items = `${fmt.n(f.items, 0)} ${f.type}`;
    if (!f.pallets) return items;
    return `${items} = ${fmt.n(f.pallets, 0)} pallet${f.loose ? ` + ${fmt.n(f.loose, 0)} ${f.type}` : ''}`;
  }
  function tankOptions(selected, { all = false, allLabel = 'Tất cả bồn', onlyValid = false } = {}) {
    const st = KN.store;
    const list = st.tanksSorted().filter((t) => !onlyValid || st.geoOf(t).valid);
    const opts = (ts) => ts.map((t) => html`<option value="${t.id}" ${t.id === selected ? 'selected' : ''}>${tankName(t)}</option>`);
    // Có bồn đã tắt → chia 2 nhóm: bồn đang dùng ở trên, bồn không dùng ở cuối
    const on = list.filter(C.tankActive), off = list.filter((t) => !C.tankActive(t));
    return html`${all ? html`<option value="">${allLabel}</option>` : ''}${off.length
      ? html`${on.length ? html`<optgroup label="Đang dùng">${opts(on)}</optgroup>` : ''}<optgroup label="Không dùng">${opts(off)}</optgroup>`
      : opts(list)}`;
  }

  /* ---------------- Hộp thoại ---------------- */
  let modalSeq = 0;
  /**
   * Mở hộp thoại dạng form. opts: { title, body, footer, size, onSubmit(form, dlg), onMount(dlg), onClose() }
   */
  function modal(opts) {
    const id = 'mdl' + ++modalSeq;
    const dlg = document.createElement('dialog');
    dlg.className = `modal modal-${opts.size || 'md'}`;
    dlg.setAttribute('aria-labelledby', id + '-t');
    dlg.innerHTML = html`<form class="modal-form" novalidate autocomplete="off">
        <header class="modal-head">
          <h2 id="${id}-t">${opts.title}</h2>
          <button type="button" class="btn btn-ghost btn-icon" data-close aria-label="Đóng">${icon('x')}</button>
        </header>
        <div class="modal-body">${opts.body}</div>
        ${opts.footer === false ? '' : html`<footer class="modal-foot">${opts.footer || html`<button type="button" class="btn" data-close>Đóng</button>`}</footer>`}
      </form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form');
    const prevFocus = document.activeElement;
    dlg.addEventListener('close', () => {
      // Đưa vùng thông báo ra ngoài trước khi gỡ hộp thoại để thông báo vừa hiện không bị mất
      const tb = dlg.querySelector('#toasts');
      if (tb) homeToasts(tb, dlg);
      dlg.remove();
      if (opts.onClose) opts.onClose();
      if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus();
    });
    dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!opts.onSubmit) return dlg.close();
      const btn = form.querySelector('[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        await opts.onSubmit(form, dlg);
      } finally {
        if (btn && dlg.open) btn.disabled = false;
      }
    });
    dlg.showModal();
    // Thông báo đang hiện (nếu có) chuyển lên hộp thoại mới để không bị lớp phủ che — đợi hiệu ứng mở chạy xong:
    // trong lúc hiệu ứng có transform, vị trí "fixed" của vùng thông báo bị tính theo hộp thoại (đè lên nút).
    dlg.dataset.opening = '';
    const lift = () => {
      if (!('opening' in dlg.dataset)) return;
      delete dlg.dataset.opening;
      const tb = document.getElementById('toasts');
      if (tb && tb.childElementCount && dlg.open) homeToasts(tb);
    };
    dlg.addEventListener('animationend', lift, { once: true });
    setTimeout(lift, 400);
    if (opts.onMount) opts.onMount(dlg, form);
    const first = dlg.querySelector('[autofocus]') || dlg.querySelector('.modal-body input:not([type=hidden]):not([disabled]), .modal-body select, .modal-body textarea');
    if (first) first.focus();
    return dlg;
  }

  function confirmBox({ title, message, confirmText = 'Xác nhận', cancelText = 'Hủy', danger = false, tone }) {
    return new Promise((resolve) => {
      let result = false;
      const t = tone || (danger ? 'critical' : 'info');
      modal({
        title,
        size: 'sm',
        body: html`<div class="confirm tone-${t}"><span class="confirm-ic">${icon(danger ? 'alert' : t === 'warning' ? 'alert' : 'info')}</span><div class="confirm-msg">${message}</div></div>`,
        footer: html`<button type="button" class="btn" data-close>${cancelText}</button>
          <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" autofocus>${confirmText}</button>`,
        onSubmit: (form, dlg) => { result = true; dlg.close(); },
        onClose: () => resolve(result),
      });
    });
  }

  /* ---------------- Thông báo nhanh ---------------- */
  /**
   * Hộp thoại mở bằng showModal() nằm ở "top layer" và làm phần còn lại của trang bị trơ (inert):
   * thông báo đặt ngoài hộp thoại sẽ bị che và trình đọc màn hình không đọc. Vì vậy vùng thông báo
   * luôn được đặt bên trong hộp thoại đang mở trên cùng (nếu có).
   */
  function homeToasts(box, closing) {
    const open = [...document.querySelectorAll('dialog[open]')].filter((d) => d !== closing && !('opening' in d.dataset));
    const host = open.length ? open[open.length - 1] : document.body;
    if (box.parentNode !== host) host.appendChild(box);
  }
  /** key: thông báo cùng loại đang hiện thì thay bằng thông báo mới (VD gạt tắt liên tiếp nhiều bồn), không chồng lên nhau. */
  function toast(tone, message, ms = 4200, key = '') {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      box.className = 'toasts';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
    }
    homeToasts(box);
    const ic = { good: 'check', warning: 'alert', critical: 'octagon', info: 'info' }[tone] || 'info';
    if (key) [...box.children].forEach((x) => { if (x.dataset.key === key) x.remove(); });
    const el = document.createElement('div');
    el.className = `toast tone-${tone}`;
    if (key) el.dataset.key = key;
    el.innerHTML = html`${icon(ic)}<span class="toast-msg"></span><button type="button" class="toast-x" aria-label="Đóng thông báo">${icon('x')}</button>`;
    el.querySelector('.toast-msg').textContent = message;
    const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
    el.querySelector('.toast-x').addEventListener('click', remove);
    box.appendChild(el);
    setTimeout(remove, ms);
  }
  /** Xóa mọi thông báo đang hiện (khi đăng xuất: không để lộ thông báo của người dùng trước, vd. mật khẩu tạm). */
  function clearToasts() {
    const box = document.getElementById('toasts');
    if (box) box.replaceChildren();
  }

  /* ---------------- Tooltip cho biểu đồ ---------------- */
  let tipEl = null;
  /** rows: [{ value, label, key? }] — giá trị in đậm trước, nhãn sau (textContent, an toàn). */
  function showTip(title, rows, clientX, clientY) {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'viz-tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }
    tipEl.replaceChildren();
    if (title) {
      const h = document.createElement('div');
      h.className = 'viz-tip-title';
      h.textContent = title;
      tipEl.appendChild(h);
    }
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = 'viz-tip-row';
      if (r.key) {
        const k = document.createElement('span');
        k.className = 'viz-tip-key';
        k.style.background = r.key;
        row.appendChild(k);
      }
      const v = document.createElement('strong');
      v.textContent = r.value;
      const l = document.createElement('span');
      l.textContent = r.label;
      row.append(v, l);
      tipEl.appendChild(row);
    }
    tipEl.style.display = 'block';
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let x = clientX + 14, y = clientY - h - 12;
    if (x + w > window.innerWidth - 8) x = clientX - w - 14;
    if (y < 8) y = clientY + 16;
    tipEl.style.left = Math.max(8, x) + 'px';
    tipEl.style.top = Math.max(8, y) + 'px';
  }
  function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

  /* ---------------- Khác ---------------- */
  function downloadText(filename, text, mime = 'application/json') {
    const blob = new Blob([text], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  /**
   * Vẽ lại một vùng (fn) mà vẫn giữ tiêu điểm bàn phím: tìm lại phần tử tương ứng theo id,
   * data-action + data-tank/data-id, data-area hoặc href sau khi vẽ.
   */
  function keepFocus(box, fn) {
    const a = document.activeElement;
    let sel = null;
    if (a && a !== box && box.contains(a)) {
      const q = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
      if (a.id) sel = '#' + q(a.id);
      else if (a.dataset.action) sel = `[data-action="${q(a.dataset.action)}"]${a.dataset.tank ? `[data-tank="${q(a.dataset.tank)}"]` : ''}${a.dataset.id ? `[data-id="${q(a.dataset.id)}"]` : ''}`;
      else if (a.dataset.area) sel = `[data-area="${q(a.dataset.area)}"]`;
      else if (a.dataset.filter) sel = `[data-filter="${q(a.dataset.filter)}"]`;
      else if (a.dataset.sort) sel = `[data-sort="${q(a.dataset.sort)}"]`;
      else if (a.getAttribute('href')) sel = `[href="${q(a.getAttribute('href'))}"]`;
    }
    fn();
    if (sel) {
      const el = box.querySelector(sel);
      if (el && el !== document.activeElement) el.focus({ preventScroll: true });
    }
  }
  const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const stamp = () => { const p = C.vnParts(Date.now()); return `${p.y}${pad(p.mo)}${pad(p.d)}-${pad(p.h)}${pad(p.mi)}`; };
  /** Đọc số từ ô nhập (chấp nhận dấu phẩy thập phân). */
  const readNum = (el) => (el ? C.parseNumber(el.value) : NaN);

  /** Xuất Excel an toàn (bắt lỗi & báo). */
  /* ---------------- Xuất Excel dạng báo cáo chuẩn ---------------- */
  /** Ảnh logo "KOVA KovaNanoPro" cho phần đầu báo cáo (tải một lần; lỗi mạng thì lần sau thử lại, báo cáo vẫn xuất được). */
  let logoReq = null;
  function reportLogo() {
    if (!logoReq) {
      logoReq = fetch('assets/report-logo.png')
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? new Uint8Array(b) : null))
        .catch(() => null);
      logoReq.then((b) => { if (!b) logoReq = null; });
    }
    return logoReq;
  }
  /**
   * Mọi nút "Xuất Excel" dùng chung một thể thức báo cáo: logo + tên ứng dụng, phần đầu văn bản (tên xưởng, Quốc hiệu,
   * ngày lập), TÊN BÁO CÁO, các dòng thông tin, bảng có STT (cột giống bảng trên web), dòng tổng, chỗ ký, in A4 ngang.
   * head: { title, subtitle?, meta?: [[nhãn, giá trị]…] } · sheets: [{ name, section, note?, columns, rows, totals?, empty? }]
   */
  async function exportXlsx(filename, head, sheets) {
    try {
      const now = new Date();
      const logo = await reportLogo();
      const plant = plantName();
      window.KNXlsx.download(filename, sheets, {
        ...head,
        meta: [...(head.meta || []), ['Thời điểm lập', `${fmt.dt(now)} (giờ Việt Nam)`]],
        org: plant,
        orgSub: 'Quản lý bồn nguyên liệu',
        identity: `${BRAND} · Hệ thống quản lý bồn nguyên liệu${plant !== BRAND ? ` · ${plant}` : ''} · ${location.host}`,
        footer: `Báo cáo xuất từ ${BRAND}`,
        app: BRAND,
        now,
        logo,
      });
      toast('good', 'Đã tạo file Excel: ' + filename);
    } catch (e) {
      console.error(e);
      toast('critical', 'Không xuất được Excel: ' + e.message);
    }
  }

  KN.ui = {
    html, raw, esc, icon, injectIcons, badge, meter, txChip, txLabel, empty, TONE_FILL, BRAND, plantName,
    toInputDT, toInputDate, fromInputDT, RANGES, resolveRange, rangeNow, rangeControls, bindRange, alertText, packText, txPackText, packFitText,
    sortTh, toggleSort, sortBy, sortNote, sortText, tankPicker, tankHead, tankHeadSlot, refreshTankHead, useSwitch, useKnob, tankName, listText, tankFile, tankOptions, modal, confirmBox, toast, clearToasts, showTip, hideTip,
    downloadText, debounce, stamp, readNum, exportXlsx, pad, keepFocus,
  };
})();
