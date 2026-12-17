/*
 * KovaNano — Ánh xạ dữ liệu ứng dụng ↔ bảng PostgreSQL (qua API backend) và lập kế hoạch ghi.
 *
 * Mỗi đối tượng (nguyên liệu, bồn, giao dịch) ↔ một dòng: các trường đã biết thành cột,
 * trường lạ cất trong cột jsonb `extra` để không mất thông tin khi đi qua cơ sở dữ liệu.
 * plan(before, after) so sánh hai trạng thái và trả về các dòng cần thêm / sửa / xóa;
 * planRows(plan) đổi kế hoạch đó thành dạng gửi lên POST /api/data/apply.
 * Dùng được trong trình duyệt (window.KNDbMap) và Node (require) để kiểm thử.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KNDbMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** Khóa riêng từng máy của các phiên bản trước (có trong file sao lưu cũ) — không bao giờ gửi lên máy chủ. */
  const DEVICE_SETTINGS = ['operator', 'theme', 'lastBackupAt', 'legacyDismissed', 'demoActive'];
  const GEO_KEYS = ['D', 'H', 'L', 'W', 'bottom', 'coneH', 'coneD', 'dishZ', 'heads', 'headZ', 'table'];
  /** Trường do máy chủ ghi (người tạo, thời điểm lưu) — đọc về để hiển thị, không gửi lên. */
  const SERVER_TX = ['createdBy', 'insertedAt'];

  const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
  const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
  const strOrNull = (v) => (v == null || v === '' ? null : String(v));

  /** JSON với khóa sắp xếp ổn định (jsonb của Postgres không giữ thứ tự khóa). */
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (isObj(v)) return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function rest(obj, known) {
    const out = {};
    for (const k of Object.keys(obj || {})) if (!known.has(k) && obj[k] !== undefined) out[k] = obj[k];
    return out;
  }

  /* ---------------- Nguyên liệu ---------------- */
  const MAT_KNOWN = new Set(['id', 'code', 'name', 'density', 'leadTimeDays', 'safetyDays', 'note']);
  function materialToRow(m) {
    return {
      id: String(m.id),
      code: String(m.code || m.id),
      name: String(m.name || ''),
      density: +m.density > 0 ? +m.density : 1,
      lead_time_days: Math.max(0, +m.leadTimeDays || 0),
      safety_days: Math.max(0, +m.safetyDays || 0),
      note: m.note == null ? '' : String(m.note),
      extra: rest(m, MAT_KNOWN),
    };
  }
  function rowToMaterial(r) {
    return {
      ...(isObj(r.extra) ? r.extra : {}),
      id: r.id, code: r.code, name: r.name,
      density: +r.density, leadTimeDays: +r.lead_time_days || 0, safetyDays: +r.safety_days || 0,
      note: r.note || '',
    };
  }

  /* ---------------- Bồn ---------------- */
  const TANK_KNOWN = new Set(['id', 'code', 'name', 'materialId', 'location', 'note', 'shape', 'maxFillPct', 'lowPct', 'critPct', 'deadVolumeL', 'refHeightMm', ...GEO_KEYS]);
  function tankToRow(t) {
    const geometry = {};
    for (const k of GEO_KEYS) if (t[k] !== undefined && t[k] !== null) geometry[k] = t[k];
    return {
      id: String(t.id),
      code: String(t.code),
      name: String(t.name || ''),
      material_id: strOrNull(t.materialId),
      location: t.location == null ? '' : String(t.location),
      note: t.note == null ? '' : String(t.note),
      shape: t.shape,
      geometry,
      max_fill_pct: numOrNull(t.maxFillPct) ?? 95,
      low_pct: numOrNull(t.lowPct) ?? 20,
      crit_pct: numOrNull(t.critPct) ?? 10,
      dead_volume_l: Math.max(0, numOrNull(t.deadVolumeL) ?? 0),
      ref_height_mm: numOrNull(t.refHeightMm) ?? 0,
      extra: rest(t, TANK_KNOWN),
    };
  }
  function rowToTank(r) {
    return {
      ...(isObj(r.extra) ? r.extra : {}),
      ...(isObj(r.geometry) ? r.geometry : {}),
      id: r.id, code: r.code, name: r.name || '',
      materialId: r.material_id || '',
      location: r.location || '', note: r.note || '',
      shape: r.shape,
      maxFillPct: +r.max_fill_pct, lowPct: +r.low_pct, critPct: +r.crit_pct,
      deadVolumeL: +r.dead_volume_l || 0, refHeightMm: +r.ref_height_mm || 0,
    };
  }

  /* ---------------- Giao dịch ---------------- */
  // [trường JS, cột SQL, kiểu]
  const TX_COLS = [
    ['id', 'id', 's'], ['tankId', 'tank_id', 's'], ['type', 'type', 's'], ['ts', 'ts', 't'],
    ['qtyKg', 'qty_kg', 'n'], ['qtyL', 'qty_l', 'n'], ['measuredKg', 'measured_kg', 'n'], ['density', 'density', 'n'],
    ['unit', 'unit', 's'], ['heightMm', 'height_mm', 'n'], ['volumeL', 'volume_l', 'n'], ['input', 'input', 'j'],
    ['materialId', 'material_id', 's'], ['materialName', 'material_name', 's'], ['lot', 'lot', 's'],
    ['supplier', 'supplier', 's'], ['docNo', 'doc_no', 's'], ['batchNo', 'batch_no', 's'], ['product', 'product', 's'],
    ['reason', 'reason', 's'], ['operator', 'operator', 's'], ['note', 'note', 's'],
  ];
  // 'demo': cờ dữ liệu mẫu của phiên bản cũ — bỏ đi, không cất vào extra
  const TX_KNOWN = new Set([...TX_COLS.map((c) => c[0]), 'demo', 'createdAt', ...SERVER_TX]);
  const isoOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

  function txToRow(x) {
    const row = {};
    for (const [k, c, type] of TX_COLS) {
      const v = x[k];
      row[c] = type === 'n' ? numOrNull(v) : type === 't' ? isoOf(v) : type === 'j' ? (v == null ? null : v) : strOrNull(v);
    }
    row.created_ms = Math.round(+x.createdAt || 0);
    row.extra = rest(x, TX_KNOWN);
    return row;
  }
  function rowToTx(r) {
    const x = { ...(isObj(r.extra) ? r.extra : {}) };
    for (const [k, c, type] of TX_COLS) {
      const v = r[c];
      if (v == null) continue;
      x[k] = type === 'n' ? +v : type === 't' ? isoOf(v) : v;
    }
    x.createdAt = +r.created_ms || 0;
    if (r.created_by) x.createdBy = r.created_by;
    if (r.inserted_at) x.insertedAt = Date.parse(r.inserted_at);
    return x;
  }

  /* ---------------- Cài đặt ---------------- */
  function sharedSettings(s) {
    const out = {};
    for (const k of Object.keys(s || {})) if (!DEVICE_SETTINGS.includes(k) && s[k] !== undefined) out[k] = s[k];
    return out;
  }
  function deviceSettings(s) {
    const out = {};
    for (const k of DEVICE_SETTINGS) if (s && s[k] !== undefined) out[k] = s[k];
    return out;
  }

  const TO_ROW = { materials: materialToRow, tanks: tankToRow, tx: txToRow };
  const FROM_ROW = { materials: rowToMaterial, tanks: rowToTank, tx: rowToTx };

  /** Chuỗi so sánh nội dung của 1 đối tượng theo đúng những gì được lưu xuống cơ sở dữ liệu. */
  const canon = (kind, obj) => stable(TO_ROW[kind](obj));

  function diffList(kind, a, b) {
    const old = new Map((a || []).map((x) => [x.id, x]));
    const insert = [], update = [];
    for (const x of b || []) {
      const y = old.get(x.id);
      if (!y) insert.push(x);
      else if (y !== x && canon(kind, y) !== canon(kind, x)) update.push(x);
      old.delete(x.id);
    }
    return { insert, update, delete: [...old.keys()] };
  }

  /**
   * Kế hoạch ghi giữa 2 trạng thái { settings, materials, tanks, tx }.
   * → { materials|tanks|tx: { insert[], update[], delete[] (id) }, settings: object|null, size }
   */
  function plan(before, after) {
    const p = {
      materials: diffList('materials', before.materials, after.materials),
      tanks: diffList('tanks', before.tanks, after.tanks),
      tx: diffList('tx', before.tx, after.tx),
      settings: stable(sharedSettings(before.settings)) !== stable(sharedSettings(after.settings)) ? sharedSettings(after.settings) : null,
    };
    p.size = ['materials', 'tanks', 'tx'].reduce((n, k) => n + p[k].insert.length + p[k].update.length + p[k].delete.length, 0) + (p.settings ? 1 : 0);
    return p;
  }

  /** Kế hoạch → nội dung gửi POST /api/data/apply (dòng theo tên cột; mục rỗng thì bỏ). */
  function planRows(p) {
    const out = {};
    for (const kind of ['materials', 'tanks', 'tx']) {
      const k = p[kind];
      if (!k) continue;
      const part = {};
      if (k.delete && k.delete.length) part.delete = k.delete.slice();
      if (k.insert && k.insert.length) part.insert = k.insert.map(TO_ROW[kind]);
      if (k.update && k.update.length) part.update = k.update.map(TO_ROW[kind]);
      if (Object.keys(part).length) out[kind] = part;
    }
    if (p.settings) out.settings = sharedSettings(p.settings);
    return out;
  }

  /** Dòng máy chủ trả về (đọc toàn bộ, kết quả ghi, cập nhật từ máy khác) → đối tượng ứng dụng. */
  function fromRows(rows) {
    const out = {};
    for (const kind of ['materials', 'tanks', 'tx']) out[kind] = ((rows && rows[kind]) || []).map(FROM_ROW[kind]);
    return out;
  }

  return {
    DEVICE_SETTINGS, GEO_KEYS, TO_ROW, FROM_ROW,
    stable, canon, plan, planRows, fromRows, sharedSettings, deviceSettings,
    materialToRow, rowToMaterial, tankToRow, rowToTank, txToRow, rowToTx,
  };
});
