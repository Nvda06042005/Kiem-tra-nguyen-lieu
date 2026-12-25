/*
 * KovaNano — Trạng thái dữ liệu trên trang.
 *
 * Dữ liệu nằm trong PostgreSQL (qua API, KN.api.adapter); trang giữ một bản trong bộ nhớ để tính toán và vẽ.
 * Mỗi thao tác ghi: chạy thử trên bộ nhớ → lập kế hoạch thêm/sửa/xóa từng dòng → gửi máy chủ →
 * chỉ hiện kết quả khi máy chủ xác nhận. Thay đổi từ máy khác đến qua kênh cập nhật tức thì.
 * Không lưu dữ liệu trên trình duyệt: chưa kết nối máy chủ thì không xem và không ghi được.
 *
 * Mã gồm nhiều bồn (VD 117: 6m3 và 20m3) là một dòng trong cơ sở dữ liệu nhưng trên trang mỗi bồn là một bồn riêng:
 * tanksSorted() trả về từng bồn (id "t117~1", "t117~2", …), mỗi bồn một sổ kho; giao dịch của bồn nào thì có part = số của bồn
 * đó (xem C.tankUnits, C.txSplitter). Thêm / xóa một bồn trong mã: addTank, deleteTank.
 * tanks() là danh sách mã đúng như trong cơ sở dữ liệu — chỉ dùng cho cấu hình và sao lưu.
 *
 * adapter: { load() → {version, settings, materials, tanks, tx},
 *            apply(plan) → {version, rows, deleted, settings},
 *            watch(onChange, onResync, currentVersion) → unwatch }
 */
(function () {
  'use strict';
  const C = window.KNCalc;
  const KN = (window.KN = window.KN || {});
  const M = window.KNDbMap;

  /** Định dạng file sao lưu (giữ nguyên để khôi phục được file của các phiên bản trước). */
  const SCHEMA = 3;
  const DEFAULT_SETTINGS = {
    plantName: 'KovaNanoPro',
    avgWindowDays: 14,
    dayStartHour: 0,
    varianceTolPct: 1,
    forecastWarnDays: 3,
  };
  const TANK_DEFAULTS = {
    name: '', materialId: '', location: '', note: '',
    shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0,
    L: 2000, W: 1000, heads: 'flat', headZ: 0, table: [],
    maxFillPct: 95, lowPct: 20, critPct: 10, deadVolumeL: 0, refHeightMm: 0,
  };
  const NOT_CONNECTED = 'Chưa kết nối máy chủ dữ liệu nên chưa ghi được. Kiểm tra mạng rồi thử lại.';

  /* ------------------------------------------------------------------ *
   *  Trạng thái trong bộ nhớ
   * ------------------------------------------------------------------ */
  const S = { settings: { ...DEFAULT_SETTINGS }, materials: [], tanks: [], tx: [] };
  let session = null;      // { adapter, unwatch } khi đã kết nối máy chủ
  let serverVersion = 0;   // phiên bản dữ liệu máy chủ đã có trên trang (ảnh chụp + các thay đổi đã nhận)
  let deferredChanges = null;
  let recalcN = 0;          // số phiếu Đo mức được tính lại trong lần ghi đang chạy (sửa đường kính / chiều cao bồn)
  let lastRecalc = 0;       // … của lần ghi gần nhất đã lưu xong
  let writes = Promise.resolve();
  let version = 0;         // tăng mỗi lần dữ liệu trên trang đổi (dùng cho cache)
  const byTank = new Map(); // id bồn → giao dịch của bồn đó, theo thứ tự thời gian
  let slips = [];           // mọi giao dịch, đã chia cho từng bồn
  const replayCache = new Map();
  const metricCache = new Map();
  const densCache = new Map();
  const geoCache = new WeakMap();
  const unitCache = new WeakMap();
  const listeners = new Set();
  let keyFnCache = { hour: null, fn: null };

  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const withTankDefaults = (t) => ({ ...TANK_DEFAULTS, ...t });
  const settingsOf = (data) => ({ ...DEFAULT_SETTINGS, ...M.sharedSettings(data || {}) });

  function queueWrite(run) {
    const result = writes.then(run);
    writes = result.catch(() => {});
    return result;
  }

  function useData(data) {
    S.settings = data.settings;
    S.materials = data.materials;
    S.tanks = data.tanks;
    S.tx = data.tx;
    keyFnCache = { hour: null, fn: null };
    reindex();
  }

  /** Ảnh chụp nông của trạng thái: các thao tác luôn tạo đối tượng mới thay vì sửa tại chỗ. */
  const refs = () => ({ settings: S.settings, materials: S.materials.slice(), tanks: S.tanks.slice(), tx: S.tx.slice() });

  function useServer(data) {
    useData({
      settings: settingsOf(data.settings),
      materials: data.materials || [],
      tanks: (data.tanks || []).map(withTankDefaults),
      tx: data.tx || [],
    });
    serverVersion = Number(data.version) || 0;
  }

  /* ------------------------------------------------------------------ *
   *  Kết nối máy chủ
   * ------------------------------------------------------------------ */
  function stop() {
    const ws = session;
    session = null;
    if (ws && ws.unwatch) { try { ws.unwatch(); } catch (e) { console.error(e); } }
  }

  /** Tải toàn bộ dữ liệu rồi mở kênh cập nhật tức thì. */
  function open(adapter) {
    return queueWrite(async () => {
      stop();
      const data = await adapter.load();
      const ws = { adapter, unwatch: null };
      session = ws;
      useServer(data);
      emit({ type: 'reset' });
      ws.unwatch = adapter.watch((evt) => onRemote(ws, evt), () => resync(ws), () => serverVersion);
    });
  }

  /** Đăng xuất / mất phiên: đóng kênh và xóa dữ liệu khỏi trang. */
  function close() {
    return queueWrite(() => {
      const had = session || S.tanks.length || S.materials.length || S.tx.length;
      stop();
      useData({ settings: { ...DEFAULT_SETTINGS }, materials: [], tanks: [], tx: [] });
      serverVersion = 0;
      if (had) emit({ type: 'reset' });
    });
  }

  async function reload(ws, evt) {
    const data = await ws.adapter.load();
    if (ws !== session) return false;
    useServer(data);
    emit(evt || { type: 'remote', full: true });
    return true;
  }

  function refresh() {
    return queueWrite(() => (session ? reload(session, { type: 'remote', full: true }) : false));
  }

  function resync(ws) {
    return queueWrite(() => (ws === session ? reload(ws, { type: 'remote', full: true }) : false))
      .catch((e) => console.warn('Không tải lại được dữ liệu:', e));
  }

  /**
   * Gộp các dòng máy chủ gửi về (kết quả ghi hoặc thay đổi từ máy khác) vào trạng thái.
   * Dòng giống hệt dòng đang có thì giữ nguyên đối tượng cũ (không làm mất cache).
   * → { settings: boolean } nếu có thay đổi, null nếu không.
   */
  function merge(evt) {
    let any = false;
    let settings = false;
    for (const kind of ['materials', 'tanks', 'tx']) {
      const gone = (evt.deleted && evt.deleted[kind]) || [];
      const rows = (evt.rows && evt.rows[kind]) || [];
      if (!gone.length && !rows.length) continue;
      const map = new Map(S[kind].map((x) => [x.id, x]));
      for (const id of gone) if (map.delete(id)) any = true;
      for (const r of rows) {
        const row = kind === 'tanks' ? withTankDefaults(r) : r;
        const cur = map.get(row.id);
        // giao dịch: nhận thêm người tạo / thời điểm lưu do máy chủ ghi
        if (cur && M.canon(kind, cur) === M.canon(kind, row) && (kind !== 'tx' || cur.createdBy === row.createdBy)) continue;
        map.set(row.id, row);
        any = true;
      }
      S[kind] = [...map.values()];
    }
    if (evt.settings) {
      const next = settingsOf(evt.settings);
      if (M.stable(next) !== M.stable(S.settings)) {
        S.settings = next;
        keyFnCache = { hour: null, fn: null };
        any = settings = true;
      }
    }
    return any ? { settings } : null;
  }

  /**
   * Thay đổi do máy khác (hoặc chính máy này) ghi, nhận qua kênh cập nhật tức thì — theo đúng thứ tự ghi
   * trên máy chủ. Thay đổi đã có trong ảnh chụp vừa tải (phiên bản ≤ serverVersion) thì bỏ qua.
   */
  function onRemote(ws, evt) {
    queueWrite(() => {
      if (ws !== session || !(evt.version > serverVersion)) return;
      serverVersion = evt.version;
      const changed = merge(evt);
      if (!changed) return;
      reindex();
      emit({ type: 'remote', settings: changed.settings, by: evt.by || null });
    });
  }

  /**
   * Bọc một thao tác ghi: chạy thử trên bộ nhớ, lập kế hoạch thay đổi (thêm/sửa/xóa từng dòng),
   * ghi xuống PostgreSQL trong một giao dịch; chỉ hiển thị kết quả khi máy chủ xác nhận.
   */
  function mutate(operation) {
    return (...args) => queueWrite(async () => {
      const ws = session;
      if (!ws) throw new Error(NOT_CONNECTED);
      const before = refs();
      const events = [];
      deferredChanges = events;
      recalcN = 0;
      let result;
      let after = null;
      try {
        result = await operation(...args);
        after = refs();
      } finally {
        deferredChanges = null;
        useData(before);
      }
      if (!events.length) { lastRecalc = 0; return result; }
      const plan = M.plan(before, after);
      let res = null;
      if (plan.size) {
        try {
          res = await ws.adapter.apply(plan);
        } catch (error) {
          // Máy khác vừa sửa/xóa đúng dữ liệu này → tải lại để số liệu trên màn hình khớp máy chủ
          if (error && error.status === 409) resync(ws);
          throw error;
        }
      }
      if (ws !== session) return result; // đã đăng xuất trong lúc chờ máy chủ
      useData(after);
      lastRecalc = recalcN;
      if (res && merge(res)) reindex();
      events.forEach(emit);
      return result;
    });
  }

  function reindex() {
    byTank.clear();
    slips = [];
    const codes = new Map(S.tanks.map((t) => [t.id, { split: C.txSplitter(t), many: unitsOf(t).length > 1 }]));
    for (const raw of S.tx) {
      const { split, many } = codes.get(raw.tankId) || {};
      for (const x of split ? split(raw) : [raw]) {
        const id = many ? C.unitId(x.tankId, x.part) : x.tankId;
        if (!byTank.has(id)) byTank.set(id, []);
        byTank.get(id).push(x);
        slips.push(x);
      }
    }
    for (const arr of byTank.values()) arr.sort(C.txCompare);
    replayCache.clear();
    metricCache.clear();
    densCache.clear();
  }

  function emit(what) {
    if (deferredChanges) {
      deferredChanges.push(what);
      return;
    }
    version++;
    metricCache.clear();
    listeners.forEach((fn) => {
      try { fn(what); } catch (e) { console.error(e); }
    });
  }

  const keyOf = () => {
    const h = S.settings.dayStartHour || 0;
    if (keyFnCache.hour !== h) keyFnCache = { hour: h, fn: C.makeKeyFn(h) };
    return keyFnCache.fn;
  };

  /* ------------------------------------------------------------------ *
   *  Truy vấn
   * ------------------------------------------------------------------ */
  /** Các mã bồn đúng như trong cơ sở dữ liệu (mã gồm nhiều bồn là một mục). */
  const tanks = () => S.tanks;
  /** Các bồn của một mã: mã gồm nhiều bồn → từng bồn riêng, mã một bồn → chính nó. */
  function unitsOf(code) {
    if (!code) return [];
    let u = unitCache.get(code);
    if (!u) { u = C.tankUnits(code); unitCache.set(code, u); }
    return u;
  }
  /** Tìm theo id: id của một bồn ("t101", "t117~2") → bồn đó; id của mã gồm nhiều bồn ("t117") → cấu hình của mã. */
  function tank(id) {
    const [codeId, part] = C.parseUnitId(id);
    const code = S.tanks.find((t) => t.id === codeId) || null;
    return part ? unitsOf(code).find((u) => u.part === part) || null : code;
  }
  /**
   * Luôn trả về một bồn (để xem số liệu): id của mã gồm nhiều bồn → bồn đang dùng đầu tiên của mã; id của một bồn mà nay mã chỉ
   * còn đúng bồn đó ("t101~2") → chính nó.
   */
  function unit(id) {
    const [, part] = C.parseUnitId(id);
    const code = codeOf(id);
    const t = tank(id) || (part && code && code.partNo === part ? code : null);
    const us = t && !t.part ? unitsOf(t) : [t];
    return us.length < 2 ? us[0] : us.find(C.tankActive) || us[0];
  }
  /** Cấu hình của mã chứa bồn id (id của bồn hoặc của mã). */
  const codeOf = (id) => tank(C.parseUnitId(id)[0]);
  /** Bồn của một giao dịch. */
  const tankOf = (x) => (x.part ? tank(C.unitId(x.tankId, x.part)) : null) || unit(x.tankId);
  const materials = () => S.materials;
  const material = (id) => S.materials.find((m) => m.id === id) || null;
  /** Mọi giao dịch, mỗi giao dịch thuộc đúng một bồn (tankOf). */
  const txAll = () => slips;
  const txOfTank = (id) => byTank.get(id) || [];
  /** Mọi bồn theo thứ tự mã; các bồn của một mã đứng liền nhau, theo thứ tự thêm vào. */
  const tanksSorted = () => [...S.tanks].sort((a, b) => String(a.code).localeCompare(String(b.code), 'vi', { numeric: true })).flatMap(unitsOf);

  function geoOf(t) {
    if (!t) return C.geometry({});
    let g = geoCache.get(t);
    if (!g) { g = C.geometry(t); geoCache.set(t, g); }
    return g;
  }

  function replayOf(tankId) {
    let r = replayCache.get(tankId);
    if (!r) { r = C.replay(txOfTank(tankId)); replayCache.set(tankId, r); }
    return r;
  }

  /**
   * Khối lượng riêng (kg/L = g/cm³) để quy đổi kg ↔ lít của bồn: theo tỉ trọng nhập ở lần đo bồn gần nhất
   * (bảng đo); chưa đo lần nào thì 1 kg/L. Không lấy theo nguyên liệu nữa — xưởng không theo dõi bồn chứa
   * nguyên liệu gì (đã bỏ trang Nguyên liệu).
   */
  function densityOf(t) {
    if (!t) return 1;
    let d = densCache.get(t.id);
    if (d === undefined) {
      d = 1;
      const list = txOfTank(t.id);
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].type === 'measure' && +list[i].density > 0) { d = +list[i].density; break; }
      }
      densCache.set(t.id, d);
    }
    return d;
  }

  /** Chỉ mục giao dịch (đối tượng trong txAll()) → dòng sổ (tồn trước/sau, chênh lệch...). Cache theo phiên bản dữ liệu. */
  let rowIndexCache = { ver: -1, map: null };
  function rowIndex() {
    if (rowIndexCache.ver === version && rowIndexCache.map) return rowIndexCache.map;
    const map = new Map();
    for (const id of byTank.keys()) for (const r of replayOf(id).rows) map.set(r.tx, r);
    rowIndexCache = { ver: version, map };
    return map;
  }

  /** Sổ cân đối theo ngày cho danh sách bồn trong [fromKey, toKey] → { per: Map, total: [] }. */
  function ledgers(tankIds, fromKey, toKey) {
    const kf = keyOf();
    const per = new Map();
    for (const id of tankIds) per.set(id, C.dailyLedger(replayOf(id).rows, fromKey, toKey, kf));
    const total = per.size ? C.sumLedgers([...per.values()]) : C.dailyLedger([], fromKey, toKey, kf);
    return { per, total };
  }

  /** Ngày (khoá) của giao dịch sớm nhất. Cache theo phiên bản dữ liệu và hàm tính ngày (giờ bắt đầu ngày sản xuất). */
  let firstKeyCache = { ver: -1, kf: null, key: null };
  function firstKey() {
    const kf = keyOf();
    if (firstKeyCache.ver === version && firstKeyCache.kf === kf) return firstKeyCache.key;
    let min = Infinity;
    for (const x of S.tx) { const t = Date.parse(x.ts); if (t < min) min = t; }
    firstKeyCache = { ver: version, kf, key: Number.isFinite(min) ? kf(min) : null };
    return firstKeyCache.key;
  }

  /** Chỉ số tổng hợp của 1 bồn (có cache). */
  function metrics(id, now = Date.now()) {
    const t = unit(id);
    if (!t) return null;
    const kf = keyOf();
    const day = kf(now);
    const c = metricCache.get(t.id);
    if (c && c.ver === version && c.day === day && Math.abs(c.now - now) < 60000) return c.m;
    const { rows, balance } = replayOf(t.id);
    const geo = geoOf(t);
    const m = C.tankMetrics(t, geo, rows, balance, { density: densityOf(t), keyOf: kf, now });
    m.tank = t;
    m.geo = geo;
    m.info = C.STATUS[m.status];
    metricCache.set(t.id, { ver: version, day, now, m });
    return m;
  }

  /* ------------------------------------------------------------------ *
   *  Giao dịch
   * ------------------------------------------------------------------ */
  /** Phiếu mở lúc mã còn một bồn, máy khác vừa thêm bồn vào mã → câu báo lỗi (không đoán là của bồn nào); bình thường → ''. */
  function unclear(tx) {
    const code = tx.part ? null : tank(tx.tankId);
    return unitsOf(code).length > 1 ? `Mã ${code.code} vừa có thêm bồn. Đóng phiếu rồi mở lại để chọn đúng bồn.` : '';
  }
  /**
   * Kiểm tra 1 giao dịch trước khi lưu: mô phỏng chèn vào sổ & phát lại.
   * Trả về { errors[], warnings[], row (dòng sổ của giao dịch), metricsAfter }.
   * tx.tankId: id của bồn (bồn của mã gồm nhiều bồn: "t117~2", hoặc id của mã kèm part).
   * over.tank: kích thước bồn dùng thay cấu hình đang lưu (xem trước khi lưu kết quả đo cùng kích thước bồn mới).
   */
  function checkTx(tx, over) {
    const errors = [];
    const warnings = [];
    const saved = tankOf(tx);
    const t = saved && over && over.tank ? { ...saved, ...over.tank, id: saved.id } : saved;
    if (!t) return { errors: ['Chưa chọn bồn.'], warnings };
    if (unclear(tx)) return { errors: [unclear(tx)], warnings };
    const ms = Date.parse(tx.ts);
    if (!Number.isFinite(ms)) errors.push('Thời gian không hợp lệ.');
    else if (ms > Date.now() + 5 * 60e3) errors.push('Thời gian không được ở tương lai.');
    if (tx.type === 'refill' || tx.type === 'usage') {
      if (!(tx.qtyKg > 0)) errors.push('Số lượng phải lớn hơn 0.');
    } else if (tx.type === 'adjust') {
      if (!tx.qtyKg) errors.push('Lượng điều chỉnh phải khác 0.');
    } else if (tx.type === 'measure') {
      if (!(tx.measuredKg >= 0)) errors.push('Giá trị đo không hợp lệ.');
    } else errors.push('Loại giao dịch không hợp lệ.');
    if (errors.length) return { errors, warnings };

    const geo = geoOf(t);
    const dens = densityOf(t);
    const probe = { ...tx, id: tx.id || '__probe__', createdAt: tx.createdAt || Date.now() + 1 };
    const list = txOfTank(t.id).filter((x) => x.id !== probe.id).concat([probe]).sort(C.txCompare);
    const { rows } = C.replay(list);
    const idx = rows.findIndex((r) => r.tx === probe);
    const row = rows[idx];
    const capKg = geo.valid ? geo.capacityL * dens : Infinity;
    const maxKg = geo.valid ? (geo.capacityL * (t.maxFillPct || 95) * dens) / 100 : Infinity;
    const neg = rows.find((r) => r.after < -1e-6);
    if (neg) {
      const when = new Date(neg.tx.ts).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
      errors.push(
        neg.tx === probe
          ? `Khối lượng xuất vượt tồn sổ sách tại thời điểm đó (còn ${KN.fmt ? KN.fmt.kg(row.before) : row.before.toFixed(2)}). Hãy kiểm tra lại khối lượng hoặc ghi "Đo mức" để cập nhật tồn thực tế.`
          : `Giao dịch này làm tồn bị âm ở thời điểm sau đó (${when}). Kiểm tra lại số lượng/thời gian.`
      );
    }
    if (!C.tankActive(t) && (tx.type === 'refill' || tx.type === 'usage')) {
      warnings.push(`Bồn ${C.tankRef(t)} đang tắt (không dùng). Kiểm tra đã chọn đúng bồn chưa; nếu dùng lại bồn này thì bật nút gạt ở Bồn chứa.`);
    }
    if (tx.type === 'refill' || (tx.type === 'adjust' && tx.qtyKg > 0)) {
      if (row.after > capKg * 1.002) errors.push(`Vượt dung tích bồn (${KN.fmt ? KN.fmt.kg(capKg) : capKg}). Tối đa còn nạp được ${KN.fmt ? KN.fmt.kg(Math.max(0, capKg - row.before)) : ''}.`);
      else if (row.after > maxKg * 1.0005) warnings.push(`Sau khi nạp, bồn vượt mức nạp an toàn ${t.maxFillPct || 95}% (${KN.fmt ? KN.fmt.kg(maxKg) : maxKg}).`);
    }
    if (tx.type === 'measure' && row && !row.opening && row.before > 0) {
      const pct = (row.variance / row.before) * 100;
      if (Math.abs(pct) >= (S.settings.varianceTolPct || 1)) {
        const pctText = KN.fmt ? KN.fmt.signed(pct, '%', 2) : pct.toFixed(2) + '%';
        const tolText = KN.fmt ? KN.fmt.n(S.settings.varianceTolPct, 2) : S.settings.varianceTolPct;
        warnings.push(`Chênh lệch so với sổ sách ${pctText} — vượt ngưỡng ${tolText}%. Kiểm tra rò rỉ, sai số đo hoặc giao dịch chưa ghi.`);
      }
    }
    // So theo thể tích với tỉ trọng của chính lần đo (bảng đo nhập tỉ trọng, có thể khác 1 kg/L mặc định). Bồn đo bằng bảng chứa
    // được tới khi đầy miệng bồn (geo.fullL: 3,14 × r² × chiều cao bồn), có thể hơn dung tích một chút — VD bồn 2,1 m³ đường kính
    // 1,274 m cao 1,85 m: 2,357 m³.
    const measuredL = tx.type === 'measure' ? tx.measuredKg / (+tx.density > 0 ? +tx.density : dens) : 0;
    const roomL = geo.valid ? Math.max(geo.capacityL, +geo.fullL || 0) : 0;
    if (tx.type === 'measure' && geo.valid && measuredL > roomL * 1.002) {
      const m3 = KN.fmt ? KN.fmt.n(roomL / 1000, 3) : (roomL / 1000).toFixed(3);
      // Đếm bao (bồn Jumbo): thể tích bồn là sức chứa xưởng tự nhập → nói rõ chỗ sửa
      errors.push(C.txBags(tx)
        ? `Số bao đếm được nhiều hơn sức chứa của bồn (thể tích ${m3} m³, tỉ trọng ${KN.fmt ? KN.fmt.n(+tx.density > 0 ? +tx.density : dens, 3) : dens}). Nếu đếm đúng, tăng thể tích ở nút Sửa của bồn rồi ghi lại.`
        : `Giá trị đo vượt dung tích bồn (${m3} m³).`);
    }
    return { errors, warnings, row };
  }

  /** Lưu kết quả đo bồn, kèm cấu hình bồn vừa sửa (kích thước, ngưỡng cảnh báo) nếu có, trong cùng một lần ghi lên máy chủ. */
  function addMeasure(tx, tankInput) {
    if (tankInput) saveTank(tankInput);
    return addTx(tx);
  }

  function normalizeTx(tx) {
    const t = tankOf(tx);
    const mat = t ? material(t.materialId) : null;
    const out = { ...tx };
    // Mã gồm nhiều bồn: phiếu ghi theo mã (tankId) kèm số của bồn (part)
    if (t) out.tankId = t.part ? t.codeId : t.id;
    if (t && t.part) out.part = t.part;
    else delete out.part;
    out.id = out.id || uid('x');
    out.createdAt = out.createdAt || Date.now();
    out.ts = new Date(out.ts).toISOString();
    out.density = out.density || densityOf(t);
    out.materialId = out.materialId != null ? out.materialId : (mat ? mat.id : '');
    out.materialName = out.materialName != null ? out.materialName : (mat ? mat.name : '');
    for (const k of ['lot', 'supplier', 'docNo', 'batchNo', 'product', 'operator', 'note', 'reason']) {
      if (out[k] != null) out[k] = String(out[k]).trim();
      if (!out[k]) delete out[k];
    }
    return out;
  }

  function addTx(tx) {
    if (unclear(tx)) throw new Error(unclear(tx));
    const x = normalizeTx(tx);
    const chk = checkTx(x);
    if (chk.errors.length) throw new Error(chk.errors.join('\n'));
    S.tx = S.tx.concat([x]);
    reindex();
    emit({ type: 'tx', tankId: x.tankId });
    return x;
  }

  function deleteTx(ids) {
    const set = new Set(Array.isArray(ids) ? ids : [ids]);
    S.tx = S.tx.filter((x) => !set.has(x.id));
    reindex();
    emit({ type: 'tx-delete' });
  }

  /** Kiểm tra nếu xóa các giao dịch thì sổ có bị âm không. */
  function checkDelete(ids) {
    const set = new Set(ids);
    for (const [id, list] of byTank) {
      if (!list.some((x) => set.has(x.id))) continue;
      const { rows } = C.replay(list.filter((x) => !set.has(x.id)));
      const neg = rows.find((r) => r.after < -1e-6);
      if (neg) return `Xóa giao dịch này sẽ làm tồn bồn ${C.tankRef(tank(id))} bị âm vào ${new Date(neg.tx.ts).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   *  Bồn, nguyên liệu, cài đặt
   * ------------------------------------------------------------------ */
  /** Ngưỡng cảnh báo hợp lệ để lưu: { on, kg, unit }; chưa đặt lần nào → null. */
  function normAlert(a) {
    if (!a || typeof a !== 'object') return null;
    const kg = +a.kg;
    return { on: a.on === true, kg: kg > 0 ? Math.round(kg * 1000) / 1000 : null, unit: a.unit === 't' ? 't' : 'kg' };
  }

  const CHANGED = (code) => `Mã ${code} vừa được thêm hoặc xóa bồn ở máy khác. Đóng hộp thoại rồi mở lại để xem đúng bồn.`;
  /**
   * Thêm mã bồn mới hoặc sửa cấu hình. input: một bồn đã sửa, đủ trường như trong tanksSorted(). Bồn của mã gồm nhiều bồn (có
   * part): phần riêng của bồn ấy (hình, loại, thể tích, đường kính, ngưỡng cảnh báo, bật / tắt) ghi cho riêng nó, mã bồn và
   * nhóm giám sát là của cả mã. Cũng nhận cấu hình cả mã như trong tanks(): chỉ ghi phần dùng chung, các bồn giữ nguyên.
   */
  function saveTank(input) {
    const id = input.codeId || input.id;
    const old = id ? S.tanks.find((t) => t.id === id) || null : null;
    const many = unitsOf(old).length > 1;
    if (input.part) {
      if (!many || !tank(input.id)) throw new Error(CHANGED(input.code));
      return putTank(C.withUnit(old, { ...input, alert: normAlert(input.alert) }), old);
    }
    if (many) {
      if (C.tankParts(input).length < 2) throw new Error(CHANGED(old.code));
      const { models, parts, basePart, oldNames } = old;
      return putTank({ ...old, ...input, models, parts, basePart, oldNames }, old);
    }
    const t = { ...TANK_DEFAULTS, ...(old || {}), ...input };
    // Loại bồn (hình hiển thị), loại, ngưỡng cảnh báo… lưu trong cột extra; chưa chọn / giá trị lạ thì bỏ hẳn trường
    const [model] = C.tankModels(t);
    if (model) t.models = [model];
    else delete t.models;
    if (!Object.prototype.hasOwnProperty.call(C.TANK_KINDS, t.kind)) delete t.kind;
    t.alert = normAlert(t.alert);
    if (!t.alert) delete t.alert;
    if (C.tankActive(t)) delete t.active; // đang dùng thì không lưu cờ
    // Chưa có đường kính (noD): theo kích thước vừa nhập; chỉ khi input không có kích thước thì mới giữ như đang lưu
    if (!(input.D === undefined ? t : input).noD) delete t.noD;
    ['parts', 'basePart', 'oldNames'].forEach((k) => { delete t[k]; });
    return putTank(t, old);
  }
  /** Kiểm tra cấu hình t của một mã rồi đưa vào danh sách: thay old, hoặc thêm mã mới khi old = null. */
  function putTank(t, old) {
    const code = String(t.code || '').trim();
    if (!code) throw new Error('Mã bồn không được để trống.');
    const dup = S.tanks.find((x) => x.id !== t.id && String(x.code).toLowerCase() === code.toLowerCase());
    if (dup) throw new Error(`Mã bồn "${code}" đã tồn tại.`);
    const lo = +t.lowPct, cr = +t.critPct, mx = +t.maxFillPct;
    if (!(mx > 0 && mx <= 100)) throw new Error('Mức nạp tối đa phải trong khoảng 1–100%.');
    if (!(cr >= 0 && lo >= cr && lo < mx)) throw new Error('Ngưỡng phải thỏa: 0 ≤ rất thấp ≤ thấp < mức nạp tối đa.');
    const now = Date.now();
    const out = { ...t, code, updatedAt: now, name: String(t.name || '').trim() || `Bồn ${code}` };
    if (!Object.prototype.hasOwnProperty.call(C.TANK_GROUPS, out.group)) delete out.group;
    // Quy cách nạp (của cả mã): chỉ lưu { type, kg } hợp lệ; chọn "Không" hoặc giá trị lạ thì bỏ hẳn trường
    const pack = C.packNorm(out.pack);
    if (pack) out.pack = pack;
    else delete out.pack;
    for (const u of C.tankUnits(out)) {
      const geo = C.geometry(u);
      if (!geo.valid) throw new Error(`${u.part ? `Bồn ${C.tankRef(u)}: ` : ''}${geo.errors.join('\n') || 'Kích thước bồn không hợp lệ.'}`);
    }
    if (!old) { out.id = t.id || uid('t'); out.createdAt = now; S.tanks = S.tanks.concat([out]); }
    else S.tanks = S.tanks.map((x) => (x === old ? out : x));
    // Đổi đường kính / chiều cao bồn → các phiếu Đo mức bằng bảng đã ghi của bồn đó tính lại theo số mới, ghi cùng lần lưu bồn
    // (xưởng chốt ngày 23/12/2026: phiếu đo luôn tính theo số đang lưu ở bồn — C.sheetRecalc)
    const redo = old ? C.sheetRecalc(old, out, S.tx) : [];
    if (redo.length) {
      const by = new Map(redo.map((x) => [x.id, x]));
      S.tx = S.tx.map((x) => by.get(x.id) || x);
      recalcN += redo.length;
      reindex();
    }
    emit({ type: 'tank', tankId: out.id });
    return out;
  }

  /**
   * Thêm một bồn (bồn, tote, phuy) vào mã đã có. id: id của mã hoặc của một bồn trong mã; input: bồn mới, đủ trường như một bồn
   * thường (models, kích thước, kind, alert, active). Bồn đang có của mã giữ nguyên số liệu. Trả về id của bồn vừa thêm.
   */
  function addTank(id, input) {
    const old = codeOf(id);
    if (!old) throw new Error('Không tìm thấy mã bồn — có thể máy khác vừa xóa.');
    // Số của bồn: lớn hơn mọi số đã dùng trong mã (kể cả số còn ghi trên phiếu) nên không bao giờ nhận nhầm phiếu của bồn khác
    const used = [old.partNo || 1, ...C.tankParts(old).map((p) => p.n), ...S.tx.filter((x) => x.tankId === old.id && x.part > 0).map((x) => x.part)];
    const n = used.reduce((a, v) => Math.max(a, v), 0) + 1;
    putTank(C.addUnit(old, { ...TANK_DEFAULTS, ...input, alert: normAlert(input.alert) }, n), old);
    return C.unitId(old.id, n);
  }

  /**
   * Bật / tắt dùng một bồn (bồn, tote, phuy) — chỉ đổi cờ bật / tắt, nên bồn chưa có kích thước hợp lệ vẫn tắt được.
   * id của một bồn trong mã gồm nhiều bồn: chỉ bồn đó; id của mã: mọi bồn của mã.
   */
  function setTankActive(id, on) {
    const u = tank(id);
    const old = u && codeOf(id);
    if (!old) throw new Error('Không tìm thấy bồn — có thể máy khác vừa xóa hoặc đổi cấu hình.');
    const parts = C.tankParts(old);
    let t;
    if (parts.length) {
      const next = parts.map((p) => (!u.part || p.n === u.part ? { ...p, on: !!on } : p));
      if (next.every((p, i) => p.on === parts[i].on)) return old;
      t = C.withParts(old, next);
    } else {
      if (C.tankActive(old) === !!on) return old;
      t = { ...old };
      if (on) delete t.active;
      else t.active = false;
    }
    t.updatedAt = Date.now();
    S.tanks = S.tanks.map((x) => (x === old ? t : x));
    emit({ type: 'tank', tankId: id });
    return t;
  }

  /**
   * Xóa một bồn cùng giao dịch của bồn đó. Mã còn bồn khác: các bồn kia và số liệu của chúng giữ nguyên; bồn cuối cùng của mã
   * thì xóa luôn mã. Ghi trong một lần.
   */
  function deleteTank(id) {
    const u = tank(id);
    const old = u && codeOf(id);
    if (!old) throw new Error('Không tìm thấy bồn — có thể máy khác vừa xóa.');
    if (u.part) {
      const keep = C.slipKeeper(old, u.part);
      const t = { ...C.removeUnit(old, u.part), updatedAt: Date.now() };
      S.tx = S.tx.map((x) => (x.tankId === old.id ? keep(x) : x)).filter(Boolean);
      S.tanks = S.tanks.map((x) => (x === old ? t : x));
    } else {
      if (unitsOf(old).length > 1) throw new Error(CHANGED(old.code)); // hộp thoại mở lúc mã còn một bồn
      S.tanks = S.tanks.filter((t) => t !== old);
      S.tx = S.tx.filter((x) => x.tankId !== old.id);
    }
    reindex();
    emit({ type: 'tank-delete', tankId: id });
  }

  function saveMaterial(input) {
    const name = String(input.name || '').trim();
    const code = String(input.code || '').trim();
    if (!name) throw new Error('Tên nguyên liệu không được để trống.');
    if (!code) throw new Error('Mã nguyên liệu không được để trống.');
    if (S.materials.find((m) => m.id !== input.id && m.code.toLowerCase() === code.toLowerCase())) throw new Error(`Mã nguyên liệu "${code}" đã tồn tại.`);
    const density = +input.density;
    if (!(density > 0 && density < 25)) throw new Error('Khối lượng riêng phải > 0 (kg/L).');
    const old = input.id ? material(input.id) : null;
    const m = {
      ...(old || {}), ...input, code, name, density,
      leadTimeDays: Math.max(0, +input.leadTimeDays || 0),
      safetyDays: Math.max(0, +input.safetyDays || 0),
      updatedAt: Date.now(),
    };
    if (!old) { m.id = input.id || uid('m'); m.createdAt = Date.now(); S.materials = S.materials.concat([m]); }
    else S.materials = S.materials.map((x) => (x === old ? m : x));
    emit({ type: 'material' });
    return m;
  }

  function deleteMaterial(id) {
    const used = S.tanks.filter((t) => t.materialId === id);
    if (used.length) throw new Error(`Nguyên liệu đang được gán cho bồn: ${used.map((t) => t.code).join(', ')}. Hãy đổi nguyên liệu của các bồn này trước.`);
    S.materials = S.materials.filter((m) => m.id !== id);
    emit({ type: 'material' });
  }

  /** Thông số dùng chung (chỉ quản trị viên ghi được — máy chủ kiểm tra). */
  function saveSettings(patch) {
    S.settings = settingsOf({ ...S.settings, ...patch });
    if ('dayStartHour' in patch) keyFnCache = { hour: null, fn: null };
    emit({ type: 'settings', patch });
  }

  /* ------------------------------------------------------------------ *
   *  Sao lưu / khôi phục bằng file .json
   * ------------------------------------------------------------------ */
  function exportData() {
    return {
      app: 'KovaNano-TMS',
      schema: SCHEMA,
      exportedAt: new Date().toISOString(),
      settings: clone(S.settings),
      materials: clone(S.materials),
      tanks: clone(S.tanks),
      tx: clone(S.tx),
    };
  }

  /** Đọc file sao lưu (của bản này hoặc các bản trước); bỏ dòng hỏng và giao dịch mẫu của bản cũ. */
  function parseBackup(obj) {
    if (!obj || typeof obj !== 'object' || obj.app !== 'KovaNano-TMS') throw new Error('File không phải bản sao lưu của hệ thống này.');
    const mats = (Array.isArray(obj.materials) ? obj.materials : [])
      .filter((m) => m && m.id && m.name)
      .map((m) => ({ ...m, code: String(m.code || m.id), name: String(m.name), density: +m.density > 0 ? +m.density : 1 }));
    const matIds = new Set(mats.map((m) => m.id));
    const tks = (Array.isArray(obj.tanks) ? obj.tanks : [])
      .filter((t) => t && t.id && t.code && C.SHAPES[t.shape])
      .map((t) => ({ ...TANK_DEFAULTS, ...t, code: String(t.code), materialId: matIds.has(t.materialId) ? t.materialId : '' }));
    const tankIds = new Set(tks.map((t) => t.id));
    let dropped = 0;
    let demo = 0;
    const tx = (Array.isArray(obj.tx) ? obj.tx : []).filter((x) => {
      if (x && x.demo) { demo++; return false; }
      const ok = x && x.id && tankIds.has(x.tankId) && C.TX_TYPES[x.type] && Number.isFinite(Date.parse(x.ts));
      if (!ok) dropped++;
      return ok;
    }).map((x) => {
      const out = { ...x, ts: new Date(x.ts).toISOString() };
      delete out.demo;
      return out;
    });
    return { settings: M.sharedSettings(obj.settings || {}), materials: mats, tanks: tks, tx, dropped, demo };
  }

  /** Khôi phục file sao lưu: thay toàn bộ dữ liệu trên máy chủ (cho mọi máy) trong một lần ghi. */
  function importData(obj) {
    const { settings, materials: mats, tanks: tks, tx, dropped, demo } = parseBackup(obj);
    useData({ settings: settingsOf({ ...S.settings, ...settings }), materials: mats, tanks: tks, tx });
    emit({ type: 'reset' });
    return { materials: mats.length, tanks: tks.length, tx: tx.length, dropped, demo };
  }

  KN.store = {
    SCHEMA, DEFAULT_SETTINGS, TANK_DEFAULTS,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    get version() { return version; },
    get serverVersion() { return serverVersion; },
    get settings() { return S.settings; },
    get connected() { return Boolean(session); },
    open, close, refresh,
    keyOf,
    tanks, tanksSorted, unitsOf, tank, unit, codeOf, tankOf, materials, material, txAll, txOfTank,
    geoOf, replayOf, densityOf, metrics, rowIndex, ledgers, firstKey,
    checkTx, normalizeTx, checkDelete, parseBackup,
    addTx: mutate(addTx), addMeasure: mutate(addMeasure), deleteTx: mutate(deleteTx),
    saveTank: mutate(saveTank), addTank: mutate(addTank), setTankActive: mutate(setTankActive), deleteTank: mutate(deleteTank),
    saveMaterial: mutate(saveMaterial), deleteMaterial: mutate(deleteMaterial), saveSettings: mutate(saveSettings),
    exportData, importData: mutate(importData),
    /** Số phiếu Đo mức được tính lại theo đường kính / chiều cao mới ở lần ghi gần nhất (lưu bồn, lưu kết quả đo kèm kích thước). */
    lastRecalc: () => lastRecalc,
    idle: () => writes,
    uid,
  };
})();
