/**
 * View kovanano_tank_stock (xem tồn kho ngay trong Supabase) phải cho đúng số như trang web: chạy mã tính của giao diện
 * (calc.js, dbmap.js, store.js) trên API thật rồi so từng bồn của view với store.metrics.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { createContext, runInContext } from 'vm';
import { applyMigrations, loadMigrations } from '../src/database/migrator';
import { adminToken, call, createDatabase, describeDb, rows, sql, startApp, Started, tempDir } from './harness';

const DIR = resolve(__dirname, '..', '..', 'database', 'migrations');
const JS = resolve(__dirname, '..', '..', 'frontend', 'js');

/** Trang web (không có giao diện) nối với API đang chạy */
async function openPage(base: string, token: string): Promise<{ store: any; C: any }> {
  const page = createContext({ console, setTimeout, clearTimeout }) as any;
  runInContext('window = globalThis', page);
  for (const file of ['calc.js', 'dbmap.js', 'store.js']) runInContext(readFileSync(join(JS, file), 'utf8'), page);
  const M = page.KNDbMap;
  await page.KN.store.open({
    load: async () => {
      const { body } = await call(base, 'GET', '/api/data', undefined, token);
      return { version: body.version, settings: body.settings, ...M.fromRows(body) };
    },
    apply: async (plan: unknown) => {
      const { status, body } = await call(base, 'POST', '/api/data/apply', M.planRows(plan), token);
      if (status !== 200) throw new Error(JSON.stringify(body));
      return { ...body, rows: M.fromRows(body.rows) };
    },
    watch: () => () => undefined,
  });
  return { store: page.KN.store, C: page.KNCalc };
}

interface ViewRow {
  tank_id: string; code: string; part: number | null; name: string; size: string | null; in_use: boolean; volume_m3: string | null; diameter_m: string | null; height_m: string | null; balance_kg: string;
  balance_l: string; fill_pct: string | null; density: string; last_measure_kg: string | null; last_measure: string | null; last_refill: string | null; slips: string;
}
const readView = (url: string) =>
  sql<ViewRow>(url, "select *, to_char(last_measure_vn, 'DD/MM/YYYY HH24:MI') as last_measure, to_char(last_refill_vn, 'DD/MM/YYYY HH24:MI') as last_refill from kovanano_tank_stock");

/** Làm tròn như view; null giữ nguyên */
const round = (v: number | string | null, digits: number) => (v === null ? null : Number(Number(v).toFixed(digits)));

async function expectSameAsPage(url: string, { store, C }: { store: any; C: any }): Promise<ViewRow[]> {
  const view = await readView(url);
  const vn = (row: any) => {
    if (!row) return null;
    const p = C.vnParts(row.tx.ts);
    const z = (n: number) => String(n).padStart(2, '0');
    return `${z(p.d)}/${z(p.mo)}/${p.y} ${z(p.h)}:${z(p.mi)}`;
  };
  const onPage = store.tanksSorted().map((t: any) => {
    const m = store.metrics(t.id);
    const [model] = C.tankModels(t);
    const dia = ['vcyl', 'hcyl'].includes(t.shape) && !t.noD && t.D > 0 ? t.D / 1000 : null; // chưa ai nhập thì trống
    return {
      tank_id: t.id, code: t.code, part: t.part ?? null, name: C.tankRef(t), size: model ? C.modelInfo(model).label : null, in_use: C.tankActive(t),
      volume_m3: m.capL > 0 ? round(m.capL / 1000, 2) : null, diameter_m: round(dia, 3), height_m: C.tankHeight(t) / 1000 || null, balance_kg: round(m.balanceKg, 2), balance_l: round(m.volL, 2), fill_pct: m.capL > 0 ? round(round(m.pct, 1), 0) : null,
      density: m.density, last_measure_kg: m.lastMeasure ? m.lastMeasure.after : null, last_measure: vn(m.lastMeasure), last_refill: vn(m.lastRefill),
      slips: store.txOfTank(t.id).length,
    };
  });
  const inView = view.map((r) => ({
    tank_id: r.tank_id, code: r.code, part: r.part, name: r.name, size: r.size, in_use: r.in_use,
    volume_m3: round(r.volume_m3, 2), diameter_m: round(r.diameter_m, 3), height_m: round(r.height_m, 3), balance_kg: round(r.balance_kg, 2), balance_l: round(r.balance_l, 2), fill_pct: round(r.fill_pct, 0),
    density: Number(r.density), last_measure_kg: round(r.last_measure_kg, 9), last_measure: r.last_measure, last_refill: r.last_refill, slips: Number(r.slips),
  }));
  expect(inView).toEqual(onPage);
  return view;
}

const kgOf = (view: ViewRow[], code: string) => Object.fromEntries(view.filter((r) => r.code === code).map((r) => [r.name, Number(r.balance_kg)]));

describeDb('view kovanano_tank_stock: tồn từng bồn như trên trang web', () => {
  let url: string;
  let s: Started;
  let page: { store: any; C: any };
  afterAll(async () => s?.close());

  it('cập nhật cơ sở dữ liệu đang dùng: phiếu cũ của mã 2 bồn về đúng bồn, không đổi dòng dữ liệu nào', async () => {
    url = await createDatabase('kovanano_stock_view');
    const upTo = (version: number) => {
      const dir = tempDir();
      for (const m of loadMigrations(DIR).filter((x) => x.version <= version)) writeFileSync(join(dir, m.name), m.sql);
      return dir;
    };
    await applyMigrations(url, upTo(9));
    // Phiếu ghi lúc mã 117, 125 còn chung một sổ: đo riêng từng bồn trong một phiếu, ghi bồn đang dùng (use), hoặc không ghi gì
    const part = (name: string, kg: number) => ({ name, V: 6, D: 1.9, hCm: 50, kg });
    const old = [
      rows.tx('o1', 't117', { type: 'measure', qty_kg: null, measured_kg: 9000, density: 1.2, input: { mode: 'sheet', parts: [part('6m3', 2000), part('20m3', 7000)] } }),
      rows.tx('o2', 't117', { type: 'usage', qty_kg: 500, ts: '2026-12-16T02:00:00.000Z', extra: { use: '20m3' } }),
      rows.tx('o3', 't117', { qty_kg: 100, ts: '2026-12-16T03:00:00.000Z' }),
      rows.tx('o4', 't125', { type: 'measure', qty_kg: null, measured_kg: 4000, density: 1.1, input: { mode: 'sheet', parts: [part('14m3', 4000)] } }),
      rows.tx('o5', 't125', { type: 'adjust', qty_kg: -25.5, ts: '2026-12-16T04:00:00.000Z' }),
      rows.tx('o6', 't101', { type: 'measure', qty_kg: null, measured_kg: 800, density: 1.25, ts: '2026-12-16T17:30:00.000Z' }),
    ];
    for (const x of old) await sql(url, `insert into kovanano_tx select * from jsonb_populate_record(null::kovanano_tx, $1::jsonb || '{"inserted_at": "2026-12-16"}')`, [JSON.stringify(x)]);
    // 125: bồn 20m3 đang tắt, bồn 14m3 đã nhập thể tích và đường kính (dạng parts trước khi có số n)
    await sql(url, `update kovanano_tanks set extra = extra || '{"parts": [{"off": true}, {"capL": 14200, "D": 2100}]}' where id = 't125'`);
    // 117: kích thước chung đang lưu là của bồn 20m3 → phiếu không ghi bồn nào là của bồn 20m3
    await sql(url, `update kovanano_tanks set geometry = geometry || '{"D": 2400, "H": 4420.97}' where id = 't117'`);
    const all = () => sql(url, `select (select json_agg(t order by id) from kovanano_tanks t)::text as tanks, (select json_agg(x order by id) from kovanano_tx x)::text as tx,
      (select max(id) from kovanano_audit) as version`);
    const before = await all();
    expect(await applyMigrations(url, upTo(10))).toEqual(['010_tank_stock_per_tank.sql']);
    expect(await all()).toEqual(before);

    s = await startApp('', {}, url); // máy chủ tự chạy nốt các migration sau 010
    page = await openPage(s.base, await adminToken(s.base));
    const view = await expectSameAsPage(url, page);
    expect(view).toHaveLength(40); // 38 mã (có 338 của 024), trong đó 117 và 125 mỗi mã 2 bồn
    expect(kgOf(view, '117')).toEqual({ '117 (6m3)': 2000, '117 (20m3)': 6600 });
    expect(kgOf(view, '125')).toEqual({ '125 (20m3)': -25.5, '125 (14m3)': 4000 });
    expect(view.filter((r) => r.code === '125').map((r) => [r.in_use, Number(r.volume_m3)])).toEqual([[false, 20], [true, 14.2]]);
    expect(view.find((r) => r.code === '101')).toMatchObject({ tank_id: 't101', part: null, name: '101', size: '2m3', last_measure: '17/12/2026 00:30' });
    expect(view.filter((r) => ['101', '117', '125', '600'].includes(r.code)).map((r) => [r.name, round(r.height_m, 3)])).toEqual([
      ['101', 1.85], ['117 (6m3)', 2.1], ['117 (20m3)', 4.4], ['125 (20m3)', 4.4], ['125 (14m3)', 4.94], ['600', null],
    ]);
    // Đường kính: hai số đã nhập ở trên và 1,274 m của mọi bồn 2,1 m³ (021, số xưởng cho); không bồn nào khác có số
    const twoOne = Object.fromEntries(['101', '102', '104', '105', '106', '107', '108', '110', '116', '123'].map((code) => [code, 1.274]));
    expect(Object.fromEntries(view.filter((r) => r.diameter_m !== null).map((r) => [r.name, Number(r.diameter_m)]))).toEqual({ '117 (20m3)': 2.4, '125 (14m3)': 2.1, ...twoOne });
    // 022: các cột số có ghi chú cách tính, xem được ngay trong Supabase
    const notes = await sql<{ name: string; note: string | null }>(url, `select a.attname as name, col_description(a.attrelid, a.attnum) as note from pg_attribute a
      where a.attrelid = 'public.kovanano_tank_stock'::regclass and a.attname in ('volume_m3', 'balance_kg', 'balance_l', 'fill_pct', 'density', 'last_measure_kg') order by a.attnum`);
    expect(notes.map((n) => [n.name, (n.note || '').length > 30])).toEqual(['volume_m3', 'balance_kg', 'balance_l', 'fill_pct', 'density', 'last_measure_kg'].map((n) => [n, true]));
    expect(notes.find((n) => n.name === 'fill_pct')!.note).toContain('balance_l × 100 ÷ thể tích bồn (L)');
    expect(notes.find((n) => n.name === 'balance_kg')!.note).toContain('lần đo mức gần nhất, cộng các lần nạp, trừ các lần xuất');
  });

  it('thêm, đổi cỡ, tắt, xóa bồn và ghi phiếu trên trang web: view cho cùng số', async () => {
    const { store, C } = page;
    const made = (model: string, D: number, o: object = {}) => ({ ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, D, C.modelInfo(model).m3 * 1000), models: [model], ...o });
    let minute = 0;
    const slip = (tankId: string, type: string, o: object) => store.addTx({ tankId, type, ts: new Date(Date.UTC(2026, 11, 18, 1, minute++)).toISOString(), ...o });

    const tote = await store.addTank('t101', made('tote', 0));
    const ten = await store.addTank('t101', made('10m3', 2200, { refHeightMm: 2655 })); // chiều cao khai báo riêng cho bồn này
    await store.addTank('t101', made('tote', 0, { active: false }));
    await store.addTank('t101', made('tote', 1100));
    await slip('t101~1', 'usage', { qtyKg: 120.5 });
    await slip(tote, 'refill', { qtyKg: 300 });
    await slip(ten, 'measure', { measuredKg: 6000, density: 1.5 });
    await slip(ten, 'refill', { qtyKg: 1500 });
    let view = await expectSameAsPage(url, page);
    expect(view.filter((r) => r.code === '101').map((r) => [r.name, r.size, r.in_use, Number(r.volume_m3), Number(r.balance_kg), Number(r.fill_pct)])).toEqual([
      ['101 (2m3)', '2m3', true, 2.1, 679.5, 25.9], ['101 (Tote số 1)', 'Tote', true, 1, 300, 30], ['101 (10m3)', '10m3', true, 10, 7500, 50], ['101 (Tote số 2)', 'Tote', false, 1, 0, 0],
      ['101 (Tote số 3)', 'Tote', true, 1, 0, 0],
    ]);

    // Bồn 2m3 sẵn có giữ đường kính 1,274 m (021) khi mã có thêm bồn
    expect(view.filter((r) => r.code === '101').map((r) => [round(r.diameter_m, 3), round(r.height_m, 3)])).toEqual([[1.274, 1.85], [null, null], [2.2, 2.655], [null, null], [1.1, null]]);

    // Đổi cỡ 10m3 → 14m3, xóa tote số 1 cùng phiếu của nó (tote khác giữ số); 117 tắt một bồn, ghi phiếu mới; bồn chưa chọn loại
    await store.saveTank({ ...C.resizeTank(store.tank(ten), 2400, 14000), models: ['14m3'], refHeightMm: 0 }); // chiều cao để trống: theo loại bồn
    await store.deleteTank(tote);
    await store.setTankActive('t117~2', false);
    await slip('t117~1', 'adjust', { qtyKg: 33.25 });
    await store.addTank('t113', { ...made('2m3', 0), ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 0, 3456), models: [] });
    await store.addTank('t122', { ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 0, 7200), models: [] }); // đúng 7,2 m³ → gọi là 7m3
    // Bồn Jumbo (029): mã 105 thêm một bồn Jumbo sức chứa 5 m³ (xưởng tự nhập; không đường kính, chiều cao), quy cách 1 bao jumbo =
    // 1.000 kg, đếm bao 3 × 1.000 kg + 250 kg rồi nạp 1 bao; mã 110 đổi hẳn sang Jumbo 8 m³
    const jumbo = (V: number) => ({ ...C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 0, V * 1000), models: ['jumbo'], refHeightMm: 0 });
    const jb = await store.addTank('t105', jumbo(5));
    await store.saveTank({ ...store.tank(jb), pack: { type: 'jumbo', kg: 1000 } });
    await slip(jb, 'measure', { measuredKg: 3250, density: 1, volumeL: 3250, heightMm: 0, input: { mode: 'bags', n: 3, kg: 1000, rest: 250 } });
    await slip(jb, 'refill', { qtyKg: 1000, input: { mode: 'pack', n: 1, type: 'jumbo', kg: 1000 } });
    await store.saveTank({ ...store.tank('t110'), ...jumbo(8) });
    view = await expectSameAsPage(url, page);
    expect(view.filter((r) => r.size === 'Jumbo').map((r) => [r.name, round(r.volume_m3, 3), r.diameter_m, r.height_m, Number(r.balance_kg), Number(r.fill_pct)]))
      .toEqual([['105 (Jumbo)', 5, null, null, 4250, 85], ['110', 8, null, null, 0, 0]]);
    const big = view.find((r) => r.tank_id === ten)!;
    expect([big.size, round(big.height_m, 3)]).toEqual(['14m3', 4.94]);
    expect(view.filter((r) => r.code === '122').map((r) => [r.name, r.size])).toEqual([['122 (1,7m3)', null], ['122 (7m3)', null]]);
    expect(kgOf(view, '101')).toEqual({ '101 (2m3)': 679.5, '101 (14m3)': 7500, '101 (Tote số 2)': 0, '101 (Tote số 3)': 0 });
    expect(kgOf(view, '117')).toEqual({ '117 (6m3)': 2033.25, '117 (20m3)': 6600 });
    expect(view.filter((r) => r.code === '113').map((r) => [r.name, r.size])).toEqual([['113 (1,7m3)', null], ['113 (3,5m3)', null]]);

    // Mã còn một bồn: phiếu của bồn đã xóa không tính cho bồn còn lại
    for (const id of ['t101~1', 't101~4', 't101~5']) await store.deleteTank(id);
    view = await expectSameAsPage(url, page);
    expect(view.filter((r) => r.code === '101').map((r) => [r.tank_id, r.part, r.name, Number(r.balance_kg)])).toEqual([['t101', null, '101', 7500]]);
  });

  it('thể tích của mọi hình dạng bồn và bảng hiệu chuẩn', async () => {
    const shapes: Array<[string, string, Record<string, unknown>]> = [
      ['t102', 'vcyl', { D: 1500, H: 2000, bottom: 'cone', coneH: 400, coneD: 80 }], ['t104', 'vcyl', { D: 1400, H: 1800, bottom: 'ellip21' }],
      ['t105', 'vcyl', { D: 1400, H: 1800, bottom: 'hemi' }], ['t106', 'vcyl', { D: 1400, H: 1800, bottom: 'dish', dishZ: 250 }],
      ['t107', 'hcyl', { D: 1600, L: 3000, heads: 'flat' }], ['t108', 'hcyl', { D: 1600, L: 3000, heads: 'ellip21' }], ['t109', 'hcyl', { D: 1600, L: 3000, heads: 'hemi' }],
      ['t110', 'hcyl', { D: 1600, L: 3000, heads: 'tori' }], ['t116', 'hcyl', { D: 1600, L: 3000, heads: 'custom', headZ: 310 }],
      ['t120', 'rect', { L: 2000, W: 1000, H: 900 }], ['t123', 'table', { table: [[0, 0], [500, 900], [1500, 3120.5]] }],
    ];
    for (const [id, shape, geometry] of shapes) await sql(url, 'update kovanano_tanks set shape = $2, geometry = geometry || $3 where id = $1', [id, shape, JSON.stringify(geometry)]);
    await page.store.refresh();
    // Bồn không phải trụ đáy phẳng trong mã nhiều bồn: giữ hình dạng của riêng nó
    await page.store.addTank('t102', { ...page.C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 1200, 1000), models: ['tote'] });
    const view = await expectSameAsPage(url, page);
    const m3 = (id: string) => Number(view.find((r) => r.tank_id === id)!.volume_m3);
    expect([m3('t102~1'), m3('t102~2'), m3('t120'), m3('t123')]).toEqual([3.783, 1, 1.8, 3.121]);
    await sql(url, "update kovanano_tanks set geometry = '{}' where id = 't104'");
    expect((await readView(url)).find((r) => r.tank_id === 't104')).toMatchObject({ volume_m3: null, fill_pct: null });
  });
});
