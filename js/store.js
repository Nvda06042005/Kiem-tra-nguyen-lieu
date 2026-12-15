/*
 * KovaNano — Lưu trữ & trạng thái dữ liệu.
 * Lưu bằng IndexedDB (dung lượng lớn, dùng được cả khi mở file trực tiếp), dự phòng localStorage.
 * Dữ liệu: settings, materials (nguyên liệu), tanks (bồn), tx (giao dịch nạp/xuất/đo/điều chỉnh).
 */
(function () {
  'use strict';
  const C = window.KNCalc;
  const KN = (window.KN = window.KN || {});

  const SCHEMA = 3;
  const DB_NAME = 'kovanano-tms';
  const DB_VERSION = 1;
  const LS_KV = 'kovanano.v3.kv';
  const LS_TX = 'kovanano.v3.tx';

  const DEFAULT_SETTINGS = {
    plantName: 'KovaNano',
    avgWindowDays: 14,
    dayStartHour: 0,
    varianceTolPct: 1,
    forecastWarnDays: 3,
    operator: '',
    theme: 'dark',
    lastBackupAt: null,
    demoActive: false,
    legacyDismissed: false,
  };

  /* ------------------------------------------------------------------ *
   *  Lớp lưu trữ
   * ------------------------------------------------------------------ */
  const Persist = (() => {
    let db = null;
    let mode = 'memory';
    let getSnapshot = () => ({ kv: {}, tx: [] });
    let onError = (e) => console.error(e);
    let lsTimer = null;

    const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const doneP = (t) => new Promise((res, rej) => {
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Giao dịch lưu trữ bị hủy'));
    });

    async function open(opts) {
      getSnapshot = opts.getSnapshot;
      onError = opts.onError || onError;
      if (typeof indexedDB !== 'undefined') {
        try {
          db = await new Promise((res, rej) => {
            const r = indexedDB.open(DB_NAME, DB_VERSION);
            r.onupgradeneeded = () => {
              const d = r.result;
              if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
              if (!d.objectStoreNames.contains('tx')) d.createObjectStore('tx', { keyPath: 'id' });
            };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
            r.onblocked = () => rej(new Error('IndexedDB đang bị chặn bởi tab khác'));
          });
          mode = 'idb';
          return mode;
        } catch (e) {
          console.warn('Không dùng được IndexedDB, chuyển sang localStorage:', e);
        }
      }
      try {
        localStorage.setItem('__kn_probe', '1');
        localStorage.removeItem('__kn_probe');
        mode = 'ls';
      } catch {
        mode = 'memory';
      }
      return mode;
    }

    async function loadAll() {
      if (mode === 'idb') {
        const t = db.transaction(['kv', 'tx'], 'readonly');
        const kvs = t.objectStore('kv');
        const rk = kvs.getAllKeys();
        const rv = kvs.getAll();
        const rt = t.objectStore('tx').getAll();
        const [keys, vals, tx] = await Promise.all([reqP(rk), reqP(rv), reqP(rt)]);
        const kv = {};
        keys.forEach((k, i) => { kv[k] = vals[i]; });
        return { kv, tx };
      }
      if (mode === 'ls') {
        try {
          return {
            kv: JSON.parse(localStorage.getItem(LS_KV) || '{}'),
            tx: JSON.parse(localStorage.getItem(LS_TX) || '[]'),
          };
        } catch (e) {
          onError(e);
          return { kv: {}, tx: [] };
        }
      }
      return { kv: {}, tx: [] };
    }

    function flushLs() {
      lsTimer = null;
      if (mode !== 'ls') return;
      try {
        const s = getSnapshot();
        localStorage.setItem(LS_KV, JSON.stringify(s.kv));
        localStorage.setItem(LS_TX, JSON.stringify(s.tx));
      } catch (e) {
        onError(e);
      }
    }
    function scheduleLs() {
      if (mode !== 'ls') return Promise.resolve();
      if (!lsTimer) lsTimer = setTimeout(flushLs, 120);
      return Promise.resolve();
    }

    function write(stores, fn) {
      if (mode !== 'idb') return scheduleLs();
      try {
        const t = db.transaction(stores, 'readwrite');
        fn(t);
        return doneP(t).catch((e) => { onError(e); throw e; });
      } catch (e) {
        onError(e);
        return Promise.reject(e);
      }
    }

    return {
      open,
      loadAll,
      get mode() { return mode; },
      putKV: (key, val) => write(['kv'], (t) => t.objectStore('kv').put(val, key)),
      putTx: (list) => write(['tx'], (t) => { const s = t.objectStore('tx'); list.forEach((x) => s.put(x)); }),
      delTx: (ids) => write(['tx'], (t) => { const s = t.objectStore('tx'); ids.forEach((id) => s.delete(id)); }),
      replaceAll: (kv, tx) => write(['kv', 'tx'], (t) => {
        const k = t.objectStore('kv');
        k.clear();
        Object.entries(kv).forEach(([key, v]) => k.put(v, key));
        const s = t.objectStore('tx');
        s.clear();
        tx.forEach((x) => s.put(x));
      }),
      flushNow: flushLs,
    };
  })();

  /* ------------------------------------------------------------------ *
   *  Trạng thái trong bộ nhớ
   * ------------------------------------------------------------------ */
  const S = { settings: { ...DEFAULT_SETTINGS }, materials: [], tanks: [], tx: [] };
  const M = window.KNDbMap;
  const DEVICE_SETTINGS = M.DEVICE_SETTINGS;
  let localWorkspace = null;  // dữ liệu trên máy, cất lại trong lúc làm việc với kho chung
  let sharedWorkspace = null; // { adapter, unwatch } khi đang dùng kho chung (PostgreSQL)
  let deferredChanges = null;
  let writes = Promise.resolve();
  let version = 0;
  const byTank = new Map();
  const replayCache = new Map();
  const metricCache = new Map();
  const geoCache = new WeakMap();
  const listeners = new Set();
  let keyFnCache = { hour: null, fn: null };

  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function snapshotForPersist() {
    const data = localWorkspace || S;
    return { kv: { meta: { schema: SCHEMA }, settings: data.settings, materials: data.materials, tanks: data.tanks }, tx: data.tx };
  }

  function queueWrite(run) {
    const result = writes.then(run);
    writes = result.catch(() => {});
    return result;
  }

  function saveLocal(run) {
    if (!sharedWorkspace) return run();
  }

  function useData(data) {
    S.settings = { ...DEFAULT_SETTINGS, ...data.settings };
    S.materials = data.materials;
    S.tanks = data.tanks;
    S.tx = data.tx;
    keyFnCache = { hour: null, fn: null };
    reindex();
  }

  const deviceSettings = (settings) => M.deviceSettings(settings || {});

  /* ------------------------------------------------------------------ *
   *  Kho dữ liệu chung (PostgreSQL qua adapter)
   *  adapter: { load() → {settings, materials, tanks, tx}, apply(plan), watch(onEvents, onResync) → unwatch }
   * ------------------------------------------------------------------ */
  /** Ảnh chụp nông của trạng thái: các thao tác luôn tạo đối tượng mới thay vì sửa tại chỗ. */
  const refs = () => ({ settings: S.settings, materials: S.materials.slice(), tanks: S.tanks.slice(), tx: S.tx.slice() });

  function useShared(data, evt) {
    useData({
      settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}), ...deviceSettings(localWorkspace.settings) },
      materials: data.materials || [],
      tanks: (data.tanks || []).map((t) => ({ ...TANK_DEFAULTS, ...t })),
      tx: data.tx || [],
    });
    emit(evt || { type: 'reset' });
  }

  function openShared(adapter) {
    return queueWrite(async () => {
      if (sharedWorkspace) stopShared();
      const ws = { adapter, unwatch: null };
      // Đăng ký nhận thay đổi trước khi đọc để không sót thay đổi xảy ra trong lúc tải.
      ws.unwatch = adapter.watch((events) => onRemote(ws, events), () => resync(ws));
      let data;
      try {
        data = await adapter.load();
      } catch (e) {
        try { ws.unwatch(); } catch { /* bỏ qua */ }
        throw e;
      }
      localWorkspace = localWorkspace || exportData();
      sharedWorkspace = ws;
      useShared(data);
    });
  }

  function stopShared() {
    const ws = sharedWorkspace;
    sharedWorkspace = null;
    try { if (ws && ws.unwatch) ws.unwatch(); } catch { /* bỏ qua */ }
    const local = localWorkspace;
    localWorkspace = null;
    if (local) useData({ ...local, settings: { ...local.settings, ...deviceSettings(S.settings) } });
  }

  function closeShared() {
    return queueWrite(() => {
      if (!sharedWorkspace) return;
      stopShared();
      emit({ type: 'reset' });
    });
  }

  async function reload(ws, evt) {
    const data = await ws.adapter.load();
    if (ws !== sharedWorkspace) return false;
    useShared(data, evt);
    return true;
  }

  function refreshShared() {
    return queueWrite(() => (sharedWorkspace ? reload(sharedWorkspace, { type: 'remote', full: true }) : false));
  }

  function resync(ws) {
    queueWrite(() => (ws === sharedWorkspace ? reload(ws, { type: 'remote', full: true }) : false))
      .catch((e) => console.warn('Không tải lại được dữ liệu chung:', e));
  }

  /** Áp dụng thay đổi do máy khác ghi (Realtime). Bỏ qua bản sao của chính thay đổi mình vừa lưu. */
  function onRemote(ws, events) {
    queueWrite(() => {
      if (ws !== sharedWorkspace) return;
      const maps = {
        materials: new Map(S.materials.map((x) => [x.id, x])),
        tanks: new Map(S.tanks.map((x) => [x.id, x])),
        tx: new Map(S.tx.map((x) => [x.id, x])),
      };
      let changed = false;
      let settings = false;
      for (const e of events) {
        if (e.kind === 'settings') {
          const next = { ...DEFAULT_SETTINGS, ...e.data, ...deviceSettings(S.settings) };
          if (M.stable(M.sharedSettings(next)) !== M.stable(M.sharedSettings(S.settings))) {
            S.settings = next;
            changed = settings = true;
          }
          continue;
        }
        const map = maps[e.kind];
        if (!map) continue;
        if (e.type === 'delete') {
          if (e.id != null && map.delete(e.id)) changed = true;
          continue;
        }
        const row = e.kind === 'tanks' ? { ...TANK_DEFAULTS, ...e.row } : e.row;
        const cur = map.get(row.id);
        if (cur && M.canon(e.kind, cur) === M.canon(e.kind, row)) {
          // Bản sao thay đổi của chính mình: chỉ bổ sung người tạo/thời điểm lưu do máy chủ ghi.
          if (e.kind === 'tx' && row.createdBy && !cur.createdBy) { cur.createdBy = row.createdBy; cur.insertedAt = row.insertedAt; }
          continue;
        }
        map.set(row.id, row);
        changed = true;
      }
      if (!changed) return;
      S.materials = [...maps.materials.values()];
      S.tanks = [...maps.tanks.values()];
      S.tx = [...maps.tx.values()];
      reindex();
      emit({ type: 'remote', settings });
    });
  }

  /**
   * Bọc một thao tác ghi. Trên máy: chạy thẳng. Với kho chung: chạy thử trên bộ nhớ, lập kế hoạch
   * thay đổi (thêm/sửa/xóa từng dòng), ghi xuống PostgreSQL; chỉ hiển thị kết quả khi máy chủ xác nhận.
   */
  function mutate(operation) {
    return (...args) => {
      const target = sharedWorkspace;
      return queueWrite(async () => {
        if (target !== sharedWorkspace) throw new Error('Nơi lưu dữ liệu vừa thay đổi. Hãy mở lại thao tác và thử lại.');
        if (!target) return operation(...args);

        const before = refs();
        const events = [];
        deferredChanges = events;
        let result;
        let after = null;
        try {
          result = await operation(...args);
          after = refs();
        } finally {
          deferredChanges = null;
          useData(before);
        }
        if (!events.length) return result;

        const plan = M.plan(before, after);
        if (plan.size) {
          try {
            await target.adapter.apply(plan);
          } catch (error) {
            // Ghi dở dang (lỗi giữa chừng) → tải lại để số liệu trên màn hình khớp máy chủ.
            if (error.partial) await reload(target, { type: 'remote', full: true }).catch(() => {});
            throw error;
          }
        }
        const prefs = deviceSettings(after.settings);
        if (DEVICE_SETTINGS.some((key) => prefs[key] !== localWorkspace.settings[key])) {
          localWorkspace.settings = { ...localWorkspace.settings, ...prefs };
          await Persist.putKV('settings', localWorkspace.settings).catch(() => {});
        }
        useData(after);
        events.forEach(emit);
        return result;
      });
    };
  }

  /** Kho chung còn trống → chép dữ liệu đang có trên máy này lên. */
  async function copyLocal() {
    if (!sharedWorkspace) throw new Error('Chưa mở kho dữ liệu chung.');
    if (S.tanks.length || S.materials.length || S.tx.length) throw new Error('Kho dữ liệu chung đã có dữ liệu — không chép đè. Dùng “Khôi phục từ file sao lưu” nếu muốn thay toàn bộ.');
    const local = localWorkspace;
    useData({
      settings: { ...local.settings, ...deviceSettings(S.settings) },
      materials: clone(local.materials), tanks: clone(local.tanks), tx: clone(local.tx),
    });
    emit({ type: 'reset' });
    return { tanks: S.tanks.length, materials: S.materials.length, tx: S.tx.length };
  }

  function reindex() {
    byTank.clear();
    for (const t of S.tx) {
      if (!byTank.has(t.tankId)) byTank.set(t.tankId, []);
      byTank.get(t.tankId).push(t);
    }
    for (const arr of byTank.values()) arr.sort(C.txCompare);
    replayCache.clear();
    metricCache.clear();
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
  const tanks = () => S.tanks;
  const tank = (id) => S.tanks.find((t) => t.id === id) || null;
  const materials = () => S.materials;
  const material = (id) => S.materials.find((m) => m.id === id) || null;
  const txAll = () => S.tx;
  const txOfTank = (id) => byTank.get(id) || [];
  const tanksSorted = () => [...S.tanks].sort((a, b) => String(a.code).localeCompare(String(b.code), 'vi', { numeric: true }));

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

  function densityOf(t) {
    const m = t && material(t.materialId);
    return m && m.density > 0 ? m.density : 1;
  }

  /** Chỉ mục id giao dịch → dòng sổ (tồn trước/sau, chênh lệch...). Cache theo phiên bản dữ liệu. */
  let rowIndexCache = { ver: -1, map: null };
  function rowIndex() {
    if (rowIndexCache.ver === version && rowIndexCache.map) return rowIndexCache.map;
    const map = new Map();
    for (const t of S.tanks) for (const r of replayOf(t.id).rows) map.set(r.tx.id, r);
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

  /** Ngày (khoá) của giao dịch sớm nhất. */
  function firstKey() {
    let min = Infinity;
    for (const x of S.tx) { const t = Date.parse(x.ts); if (t < min) min = t; }
    return Number.isFinite(min) ? keyOf()(min) : null;
  }

  /** Chỉ số tổng hợp của 1 bồn (có cache). */
  function metrics(tankId, now = Date.now()) {
    const t = tank(tankId);
    if (!t) return null;
    const kf = keyOf();
    const day = kf(now);
    const c = metricCache.get(tankId);
    if (c && c.ver === version && c.day === day && Math.abs(c.now - now) < 60000) return c.m;
    const mat = material(t.materialId);
    const { rows, balance } = replayOf(tankId);
    const geo = geoOf(t);
    const m = C.tankMetrics(t, geo, rows, balance, {
      density: densityOf(t),
      leadTimeDays: mat ? mat.leadTimeDays : 0,
      safetyDays: mat ? mat.safetyDays : 0,
      windowDays: S.settings.avgWindowDays,
      keyOf: kf,
      now,
    });
    m.tank = t;
    m.material = mat;
    m.geo = geo;
    m.info = C.STATUS[m.status];
    metricCache.set(tankId, { ver: version, day, now, m });
    return m;
  }

  /* ------------------------------------------------------------------ *
   *  Giao dịch
   * ------------------------------------------------------------------ */
  /**
   * Kiểm tra 1 giao dịch trước khi lưu: mô phỏng chèn vào sổ & phát lại.
   * Trả về { errors[], warnings[], row (dòng sổ của giao dịch), metricsAfter }.
   */
  function checkTx(tx) {
    const errors = [];
    const warnings = [];
    const t = tank(tx.tankId);
    if (!t) return { errors: ['Chưa chọn bồn.'], warnings };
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
      const when = new Date(neg.tx.ts).toLocaleString('vi-VN');
      errors.push(
        neg.tx === probe
          ? `Lượng xuất vượt tồn sổ sách tại thời điểm đó (còn ${KN.fmt ? KN.fmt.kg(row.before) : row.before.toFixed(2)}). Hãy kiểm tra lại số lượng hoặc ghi "Đo kiểm" để cập nhật tồn thực tế.`
          : `Giao dịch này làm tồn bị âm ở thời điểm sau đó (${when}). Kiểm tra lại số lượng/thời gian.`
      );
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
    if (tx.type === 'measure' && geo.valid && tx.measuredKg > capKg * 1.002) errors.push('Giá trị đo vượt dung tích bồn.');
    return { errors, warnings, row };
  }

  function normalizeTx(tx) {
    const t = tank(tx.tankId);
    const mat = t ? material(t.materialId) : null;
    const out = { ...tx };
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

  async function addTx(tx) {
    const x = normalizeTx(tx);
    const chk = checkTx(x);
    if (chk.errors.length) throw new Error(chk.errors.join('\n'));
    S.tx.push(x);
    if (!byTank.has(x.tankId)) byTank.set(x.tankId, []);
    const arr = byTank.get(x.tankId);
    arr.push(x);
    arr.sort(C.txCompare);
    replayCache.delete(x.tankId);
    emit({ type: 'tx', tankId: x.tankId });
    try {
      await saveLocal(() => Persist.putTx([x]));
    } catch (e) {
      // Ghi không thành công → hoàn tác trong bộ nhớ để dữ liệu hiển thị khớp với dữ liệu đã lưu
      S.tx = S.tx.filter((y) => y !== x);
      byTank.set(x.tankId, (byTank.get(x.tankId) || []).filter((y) => y !== x));
      replayCache.delete(x.tankId);
      emit({ type: 'tx-rollback', tankId: x.tankId });
      throw new Error('Không lưu được giao dịch: ' + (e && e.message ? e.message : e));
    }
    return x;
  }

  async function deleteTx(ids) {
    const set = new Set(Array.isArray(ids) ? ids : [ids]);
    const touched = new Set();
    S.tx = S.tx.filter((x) => {
      if (set.has(x.id)) { touched.add(x.tankId); return false; }
      return true;
    });
    for (const id of touched) {
      byTank.set(id, (byTank.get(id) || []).filter((x) => !set.has(x.id)));
      replayCache.delete(id);
    }
    emit({ type: 'tx-delete' });
    await saveLocal(() => Persist.delTx([...set]));
  }

  /** Kiểm tra nếu xóa các giao dịch thì sổ có bị âm không. */
  function checkDelete(ids) {
    const set = new Set(ids);
    const tankIds = new Set(S.tx.filter((x) => set.has(x.id)).map((x) => x.tankId));
    for (const id of tankIds) {
      const { rows } = C.replay(txOfTank(id).filter((x) => !set.has(x.id)));
      const neg = rows.find((r) => r.after < -1e-6);
      if (neg) return `Xóa giao dịch này sẽ làm tồn bồn ${tank(id)?.code || ''} bị âm vào ${new Date(neg.tx.ts).toLocaleString('vi-VN')}.`;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   *  Bồn, nguyên liệu, cài đặt
   * ------------------------------------------------------------------ */
  const TANK_DEFAULTS = {
    name: '', materialId: '', location: '', note: '',
    shape: 'vcyl', D: 1200, H: 1500, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0,
    L: 2000, W: 1000, heads: 'flat', headZ: 0, table: [],
    maxFillPct: 95, lowPct: 20, critPct: 10, deadVolumeL: 0, refHeightMm: 0,
  };

  async function saveTank(input) {
    const code = String(input.code || '').trim();
    if (!code) throw new Error('Mã bồn không được để trống.');
    const dup = S.tanks.find((t) => t.id !== input.id && String(t.code).toLowerCase() === code.toLowerCase());
    if (dup) throw new Error(`Mã bồn "${code}" đã tồn tại.`);
    const geo = C.geometry(input);
    if (!geo.valid) throw new Error(geo.errors.join('\n') || 'Kích thước bồn không hợp lệ.');
    const lo = +input.lowPct, cr = +input.critPct, mx = +input.maxFillPct;
    if (!(mx > 0 && mx <= 100)) throw new Error('Mức nạp tối đa phải trong khoảng 1–100%.');
    if (!(cr >= 0 && lo >= cr && lo < mx)) throw new Error('Ngưỡng phải thỏa: 0 ≤ rất thấp ≤ thấp < mức nạp tối đa.');
    const now = Date.now();
    const old = input.id ? tank(input.id) : null;
    const t = { ...TANK_DEFAULTS, ...(old || {}), ...input, code, updatedAt: now };
    t.name = String(t.name || '').trim() || `Bồn ${code}`;
    if (!old) { t.id = input.id || uid('t'); t.createdAt = now; S.tanks.push(t); }
    else S.tanks[S.tanks.indexOf(old)] = t;
    emit({ type: 'tank', tankId: t.id });
    await saveLocal(() => Persist.putKV('tanks', S.tanks));
    return t;
  }

  async function deleteTank(id) {
    S.tanks = S.tanks.filter((t) => t.id !== id);
    S.tx = S.tx.filter((x) => x.tankId !== id);
    byTank.delete(id);
    replayCache.delete(id);
    emit({ type: 'tank-delete', tankId: id });
    await saveLocal(() => Persist.replaceAll(snapshotForPersist().kv, S.tx));
  }

  async function saveMaterial(input) {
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
    if (!old) { m.id = input.id || uid('m'); m.createdAt = Date.now(); S.materials.push(m); }
    else S.materials[S.materials.indexOf(old)] = m;
    emit({ type: 'material' });
    await saveLocal(() => Persist.putKV('materials', S.materials));
    return m;
  }

  async function deleteMaterial(id) {
    const used = S.tanks.filter((t) => t.materialId === id);
    if (used.length) throw new Error(`Nguyên liệu đang được gán cho bồn: ${used.map((t) => t.code).join(', ')}. Hãy đổi nguyên liệu của các bồn này trước.`);
    S.materials = S.materials.filter((m) => m.id !== id);
    emit({ type: 'material' });
    await saveLocal(() => Persist.putKV('materials', S.materials));
  }

  async function saveSettings(patch) {
    S.settings = { ...S.settings, ...patch };
    if ('dayStartHour' in patch) keyFnCache = { hour: null, fn: null };
    emit({ type: 'settings', patch });
    await saveLocal(() => Persist.putKV('settings', S.settings));
  }

  /* ------------------------------------------------------------------ *
   *  Khởi tạo, sao lưu, dữ liệu mẫu, nhập dữ liệu cũ
   * ------------------------------------------------------------------ */
  async function replaceAllData({ settings, materials: mats, tanks: tks, tx }) {
    useData({ settings, materials: mats || [], tanks: tks || [], tx: tx || [] });
    emit({ type: 'reset' });
    const snap = snapshotForPersist();
    await saveLocal(() => Persist.replaceAll(snap.kv, snap.tx));
  }

  async function seed(withDemo) {
    const keep = { theme: S.settings.theme, operator: S.settings.operator, plantName: S.settings.plantName };
    const d = withDemo ? window.KNDemo.generate(Date.now()) : window.KNDemo.blank(Date.now());
    await replaceAllData({
      settings: { ...DEFAULT_SETTINGS, ...keep, demoActive: !!withDemo, legacyDismissed: S.settings.legacyDismissed },
      materials: d.materials,
      tanks: d.tanks,
      tx: d.tx,
    });
  }

  async function clearDemoTx() {
    const ids = S.tx.filter((x) => x.demo).map((x) => x.id);
    S.tx = S.tx.filter((x) => !x.demo);
    reindex();
    S.settings = { ...S.settings, demoActive: false };
    emit({ type: 'reset' });
    await saveLocal(() => Persist.replaceAll(snapshotForPersist().kv, S.tx));
    return ids.length;
  }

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
    const tx = (Array.isArray(obj.tx) ? obj.tx : []).filter((x) => {
      const ok = x && x.id && tankIds.has(x.tankId) && C.TX_TYPES[x.type] && Number.isFinite(Date.parse(x.ts));
      if (!ok) dropped++;
      return ok;
    }).map((x) => ({ ...x, ts: new Date(x.ts).toISOString() }));
    return { settings: obj.settings || {}, materials: mats, tanks: tks, tx, dropped };
  }

  /** Nhập file sao lưu (thay toàn bộ dữ liệu). Trả về thống kê. */
  async function importData(obj) {
    const { settings: imported, materials: mats, tanks: tks, tx, dropped } = parseBackup(obj);
    const settings = { ...S.settings, ...imported };
    if (sharedWorkspace) Object.assign(settings, deviceSettings(S.settings));
    await replaceAllData({ settings, materials: mats, tanks: tks, tx });
    return { materials: mats.length, tanks: tks.length, tx: tx.length, dropped };
  }

  /* ---- Dữ liệu phiên bản cũ (localStorage: kovaNano_tanks / kovaNano_history) ---- */
  function legacyDetect() {
    try {
      const t = localStorage.getItem('kovaNano_tanks');
      const h = localStorage.getItem('kovaNano_history');
      if (!t && !h) return null;
      const tanksOld = JSON.parse(t || '[]');
      const hist = JSON.parse(h || '[]');
      return { tanks: Array.isArray(tanksOld) ? tanksOld : [], history: Array.isArray(hist) ? hist : [] };
    } catch {
      return null;
    }
  }

  /**
   * Chuyển dữ liệu bản cũ: mỗi bồn cũ → 1 lần "đo kiểm" tồn đầu + các lần "xuất dùng" theo lịch sử.
   * Bản cũ hiển thị kg = (thể tích × KLR) / 1000, nên giữ nguyên con số người dùng đã thấy.
   * Giao dịch hiện có của các bồn trùng mã sẽ được thay thế.
   */
  async function legacyImport() {
    const L = legacyDetect();
    if (!L) return { tanks: 0, usages: 0, skipped: 0 };
    const codeOf = (name) => String(name || '').replace(/^Bồn\s*/i, '').trim().toLowerCase();
    const n = (v) => (Number.isFinite(+v) ? +v : 0);
    const newTx = [];
    const replaced = new Set();
    let skipped = 0;
    let usages = 0;
    for (const ot of L.tanks) {
      const code = codeOf(ot.name || ot.id);
      const t = S.tanks.find((x) => String(x.code).toLowerCase() === code);
      if (!t) { skipped++; continue; }
      replaced.add(t.id);
      const currentKg = Math.max(0, (n(ot.currentVolume) * n(ot.density || 1)) / 1000);
      const uses = L.history
        .filter((h) => codeOf(h.tankName) === code)
        .map((h) => ({ ts: new Date(h.timestamp), kg: Math.max(0, n(h.usedMass) / 1000) }))
        .filter((u) => !Number.isNaN(u.ts.getTime()) && u.kg > 0)
        .sort((a, b) => a.ts - b.ts);
      const used = uses.reduce((s, u) => s + u.kg, 0);
      const openTs = uses.length ? new Date(uses[0].ts.getTime() - 60e3) : new Date(ot.lastUpdated || Date.now() - 60e3);
      const dens = densityOf(t);
      const base = { tankId: t.id, density: dens, materialId: t.materialId || '', materialName: material(t.materialId)?.name || '' };
      newTx.push({ ...base, id: uid('x'), createdAt: Date.now(), type: 'measure', ts: openTs.toISOString(), measuredKg: currentKg + used, input: { mode: 'mass', value: currentKg + used }, note: 'Tồn đầu nhập từ phiên bản cũ' });
      for (const u of uses) {
        usages++;
        newTx.push({ ...base, id: uid('x'), createdAt: Date.now() + usages, type: 'usage', ts: u.ts.toISOString(), qtyKg: u.kg, qtyL: u.kg / dens, unit: 'kg', note: 'Nhập từ phiên bản cũ' });
      }
    }
    S.tx = S.tx.filter((x) => !replaced.has(x.tankId)).concat(newTx);
    S.settings = { ...S.settings, legacyDismissed: true };
    reindex();
    emit({ type: 'reset' });
    await saveLocal(() => Persist.replaceAll(snapshotForPersist().kv, S.tx));
    return { tanks: replaced.size, usages, skipped };
  }

  async function init() {
    const mode = await Persist.open({
      getSnapshot: snapshotForPersist,
      onError: (e) => {
        console.error('Lỗi lưu dữ liệu:', e);
        if (KN.ui && KN.ui.toast) KN.ui.toast('critical', 'Không lưu được dữ liệu vào trình duyệt: ' + (e && e.message ? e.message : e));
      },
    });
    const data = await Persist.loadAll();
    const kv = data.kv || {};
    if (!kv.meta || !Array.isArray(kv.tanks)) {
      // Lần chạy đầu: nếu có dữ liệu bản cũ → tạo 26 bồn trống để nhập; nếu không → dữ liệu mẫu.
      await seed(!legacyDetect());
    } else {
      S.settings = { ...DEFAULT_SETTINGS, ...(kv.settings || {}) };
      S.materials = Array.isArray(kv.materials) ? kv.materials : [];
      S.tanks = (kv.tanks || []).map((t) => ({ ...TANK_DEFAULTS, ...t }));
      S.tx = Array.isArray(data.tx) ? data.tx : [];
      reindex();
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return mode;
  }

  async function storageInfo() {
    let usage = null, quota = null, persisted = null;
    try {
      if (navigator.storage && navigator.storage.estimate) ({ usage, quota } = await navigator.storage.estimate());
      if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted();
    } catch { /* bỏ qua */ }
    return { mode: sharedWorkspace ? 'cloud' : Persist.mode, usage, quota, persisted, txCount: S.tx.length };
  }

  KN.store = {
    SCHEMA, DEFAULT_SETTINGS, TANK_DEFAULTS,
    init, on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    get version() { return version; },
    get settings() { return S.settings; },
    get shared() { return Boolean(sharedWorkspace); },
    openShared, closeShared, refreshShared, copyLocalToShared: mutate(copyLocal),
    get localSummary() { const d = localWorkspace || S; return { tanks: d.tanks.length, materials: d.materials.length, tx: d.tx.length, demo: !!(d.settings && d.settings.demoActive) }; },
    keyOf,
    tanks, tanksSorted, tank, materials, material, txAll, txOfTank,
    geoOf, replayOf, densityOf, metrics, rowIndex, ledgers, firstKey,
    checkTx, normalizeTx, checkDelete,
    addTx: mutate(addTx), deleteTx: mutate(deleteTx),
    saveTank: mutate(saveTank), deleteTank: mutate(deleteTank),
    saveMaterial: mutate(saveMaterial), deleteMaterial: mutate(deleteMaterial), saveSettings: mutate(saveSettings),
    seed: mutate(seed), clearDemoTx: mutate(clearDemoTx), exportData, importData: mutate(importData),
    legacyDetect, legacyImport: mutate(legacyImport), storageInfo,
    flush: () => Persist.flushNow(),
    idle: () => writes,
    uid,
  };
})();
