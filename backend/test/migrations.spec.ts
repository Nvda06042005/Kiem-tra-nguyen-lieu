import { readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { applyMigrations, loadMigrations, migrationStatus, MigrationError, validateSql } from '../src/database/migrator';
import { createDatabase, describeDb, sql, tempDir } from './harness';

const DIR = resolve(__dirname, '..', '..', 'database', 'migrations');
const C = require('../../frontend/js/calc.js'); // công thức bồn của trang web
const DEFAULT_GEO = { D: 1200, H: 1500, L: 2000, W: 1000, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0, heads: 'flat', headZ: 0, table: [] };
/** Thư mục chỉ có các migration tới số version */
function upTo(version: number): string {
  const dir = tempDir();
  for (const m of loadMigrations(DIR).filter((x) => x.version <= version)) writeFileSync(join(dir, m.name), m.sql);
  return dir;
}

describe('kiểm tra file migration (không cần cơ sở dữ liệu)', () => {
  it('đọc đủ file theo thứ tự, checksum ổn định với CRLF', () => {
    const list = loadMigrations(DIR);
    expect(list.map((m) => m.version)).toEqual(list.map((_, i) => i + 1));
    expect(list[0].name).toBe('001_core_tables.sql');
    const copy = tempDir();
    for (const m of list) writeFileSync(join(copy, m.name), '﻿' + readFileSync(join(DIR, m.name), 'utf8').replace(/\n/g, '\r\n'));
    expect(loadMigrations(copy).map((m) => m.checksum)).toEqual(list.map((m) => m.checksum));
  });

  it('không cho tự mở/đóng transaction hay lệnh ngoài transaction', () => {
    expect(() => validateSql('begin; select 1;', 'x')).toThrow(MigrationError);
    expect(() => validateSql('select 1; commit', 'x')).toThrow(MigrationError);
    expect(() => validateSql('create index concurrently i on t (a)', 'x')).toThrow(MigrationError);
    expect(() => validateSql('-- chỉ có chú thích', 'x')).toThrow(/no SQL/);
    // chữ "commit" trong chuỗi, chú thích, thân DO $$ … $$ không tính
    expect(() => validateSql("select 'commit;'; -- begin;\ndo $$ begin perform 1; end $$;", 'x')).not.toThrow();
  });
});

describeDb('migration trên PostgreSQL', () => {
  let url: string;
  beforeAll(async () => {
    url = await createDatabase('kovanano_migrations');
  });

  it('cơ sở dữ liệu mới: tạo bảng, 38 bồn mặc định kèm loại bồn; chạy lại không đổi gì', async () => {
    const first = await applyMigrations(url, DIR);
    expect(first).toHaveLength(loadMigrations(DIR).length);
    expect(await applyMigrations(url, DIR)).toEqual([]);
    expect((await migrationStatus(url, DIR)).every((m) => m.applied)).toBe(true);

    const tanks = await sql<{ id: string; code: string; name: string; shape: string; geometry: Record<string, unknown>; ref_height_mm: string; extra: Record<string, unknown> }>(
      url, 'select id, code, name, shape, geometry, ref_height_mm, extra from kovanano_tanks order by code',
    );
    expect(tanks).toHaveLength(38); // 26 bồn 101–126 (005) + 205–208, 218, 219 (006) + 214, 215 (008) + 501, 502, 600 (011) + 338 (024)
    const codes = tanks.map((t) => t.code);
    expect(codes).toContain('101');
    expect(tanks.find((t) => t.code === '338')).toMatchObject({ id: 't338', name: 'Bồn 338', shape: 'vcyl', ref_height_mm: '4400', extra: { models: ['20m3'], noD: true } });
    expect(codes).toContain('FM112');
    expect(codes).toContain('FM124');
    expect(codes).toContain('FM126');
    expect(codes).not.toContain('112');
    const t101 = tanks.find((t) => t.code === '101')!;
    expect(t101).toMatchObject({ id: 't101', name: 'Bồn 101', shape: 'vcyl' });
    expect(typeof t101.extra.createdAt).toBe('number');
    expect(tanks.find((t) => t.code === 'FM112')!.id).toBe('tFM112');

    // 006: loại bồn (hình trên màn hình giám sát) lưu ở extra.models; 117 và 125 gồm 2 bồn; 113, 115, 122 để trống
    const models = (code: string) => tanks.find((t) => t.code === code)!.extra.models;
    expect(models('101')).toEqual(['2m3']);
    expect(models('FM112')).toEqual(['6m3']);
    expect(models('117')).toEqual(['6m3', '20m3']);
    expect(models('125')).toEqual(['20m3', '14m3']);
    expect(models('103')).toEqual(['tote']);
    expect(models('111')).toEqual(['phuy']);
    for (const code of ['113', '115', '122']) expect(models(code)).toBeUndefined();
    for (const code of ['205', '206', '207', '208']) expect(models(code)).toEqual(['14m3']);
    const t218 = tanks.find((t) => t.code === '218')!;
    expect(t218).toMatchObject({ id: 't218', name: 'Bồn 218', shape: 'vcyl' });
    expect(t218.extra).toMatchObject({ models: ['7m3'], createdAt: expect.any(Number) });
    expect(models('219')).toEqual(['7m3']);
    // 008, 011: bồn bột (nhóm chất rắn tính theo mã ở trang web)
    for (const [code, model] of [['214', '50m3'], ['215', '50m3'], ['501', '35m3'], ['502', '50m3'], ['600', '75m3']]) {
      const t = tanks.find((x) => x.code === code)!;
      expect(t).toMatchObject({ id: 't' + code, name: 'Bồn ' + code, shape: 'vcyl' });
      expect(t.extra).toEqual({ createdAt: expect.any(Number), updatedAt: expect.any(Number), models: [model], noD: true });
      expect([C.tankGroup(t), C.tankKind({ ...t, ...t.extra }), C.modelInfo(model).custom]).toEqual(['solid', 'powder', undefined]);
    }
    // 011, 012: dung tích theo loại bồn; bồn chưa chọn loại và mã 2 bồn giữ kích thước mặc định. 019: chưa ai nhập đường kính nên
    // mọi bồn đều là chưa có (noD) — D trong geometry chỉ là số tạm để ra đúng thể tích. 021: bồn 2,1 m³ (2m3) có đường kính 1,274 m
    // xưởng cho, kích thước như trang web lưu khi nhập đường kính
    for (const t of tanks) {
      const [model, two] = (t.extra.models as string[] | undefined) || [];
      const typed = model === '2m3' && !two;
      const size = model && !two ? C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, typed ? 1274 : model === 'tote' ? 1200 : 0, C.modelInfo(model).m3 * 1000) : DEFAULT_GEO;
      expect([t.code, t.geometry, t.extra.noD]).toEqual([t.code, { ...DEFAULT_GEO, D: size.D, H: size.H }, typed ? undefined : true]);
      // 018: chiều cao theo loại bồn, như trang web tự điền; mã 2 bồn (117, 125) theo loại của từng bồn, không ghi ở dòng của mã
      expect([t.code, Number(t.ref_height_mm)]).toEqual([t.code, model && !two ? C.modelInfo(model).h || 0 : 0]);
    }
    const heights = await sql<{ name: string; height_m: string }>(url, "select name, height_m from kovanano_tank_stock where code in ('101', '117', '125', '218', '502', '600')");
    expect(heights.map((r) => [r.name, r.height_m && Number(r.height_m)])).toEqual([
      ['101', 1.85], ['117 (6m3)', 2.1], ['117 (20m3)', 4.4], ['125 (20m3)', 4.4], ['125 (14m3)', 4.94], ['218', 2.5], ['502', 5.8], ['600', null],
    ]);
    expect(await sql(url, 'select count(*)::int as tanks, count(diameter_m)::int as with_diameter from kovanano_tank_stock')).toEqual([{ tanks: 40, with_diameter: 10 }]);
    expect(await sql(url, 'select distinct diameter_m::float8 as d, height_m::float8 as h, volume_m3::float8 as v from kovanano_tank_stock where diameter_m is not null')).toEqual([{ d: 1.274, h: 1.85, v: 2.1 }]);

    // 013, 015: quy cách nạp của bồn 101 — 1 phuy = 200 kg (015 bỏ pallet); các mã khác chưa khai báo
    expect(t101.extra.pack).toEqual({ type: 'phuy', kg: 200 });
    expect(tanks.filter((t) => t.extra.pack).map((t) => t.code)).toEqual(['101']);
    const specs = await sql<Record<string, unknown>>(url, 'select * from kovanano_refill_specs');
    expect(specs).toHaveLength(38);
    expect(specs.filter((s) => s.spec)).toEqual([
      { tank_id: 't101', code: '101', pack_type: 'phuy', kg_each: '200', spec: '1 phuy = 200 kg', formula: 'Khối lượng nạp = số phuy × 200 kg' },
    ]);

    const cols = await sql<{ column_name: string }>(url, "select column_name from information_schema.columns where table_name = 'kovanano_tx'");
    expect(cols.map((c) => c.column_name)).not.toContain('demo');
    const rls = await sql<{ relname: string; relrowsecurity: boolean }>(
      url, "select relname, relrowsecurity from pg_class where relname like 'kovanano\\_%' and relkind = 'r'",
    );
    expect(rls.length).toBeGreaterThanOrEqual(7);
    expect(rls.every((r) => r.relrowsecurity)).toBe(true);
  });

  it('006 trên cơ sở dữ liệu đang dùng: giữ loại bồn đã chọn, nhận bồn đã đổi mã, không tạo trùng bồn đã có', async () => {
    const db = await createDatabase('kovanano_migrations_006');
    expect(await applyMigrations(db, upTo(5))).toHaveLength(5);
    await sql(db, `
      update kovanano_tanks set code = '112' where code = 'FM112';
      update kovanano_tanks set extra = extra || '{"models": ["tote"]}' where code = '101';
      insert into kovanano_tanks (id, code, shape) values ('tu205', '205', 'hcyl');`);
    expect(await applyMigrations(db, DIR)).toEqual(loadMigrations(DIR).filter((x) => x.version >= 6).map((x) => x.name));
    const tanks = await sql<{ id: string; code: string; shape: string; extra: { models?: string[] } }>(db, 'select id, code, shape, extra from kovanano_tanks');
    const by = (code: string) => tanks.find((t) => t.code === code)!;
    expect(tanks).toHaveLength(38); // 024 thêm bồn 338
    expect(by('101').extra.models).toEqual(['tote']);
    expect(by('112').extra.models).toEqual(['6m3']);
    expect(by('205')).toMatchObject({ id: 'tu205', shape: 'hcyl' });
    expect(by('205').extra.models).toBeUndefined();
    expect(by('206').extra.models).toEqual(['14m3']);
  });

  it('011 trên cơ sở dữ liệu đang dùng: bồn bột đúng cỡ, giữ số đã nhập; bồn khác và giao dịch không đổi', async () => {
    const db = await createDatabase('kovanano_migrations_011');
    await applyMigrations(db, upTo(10));
    const geo = (id: string, D: number, m3: number) => {
      const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000);
      return `update kovanano_tanks set geometry = geometry || '{"D": ${D}, "H": ${t.H}}' where id = '${id}';`;
    };
    await sql(db, `
      ${geo('t214', 3600, 48.5)}
      update kovanano_tanks set extra = extra || '{"group": "liquid", "kind": "tote", "alert": {"on": true, "kg": 900, "unit": "kg"}}' where id = 't214';
      ${geo('t215', 2800, 20)}
      update kovanano_tanks set extra = extra || '{"models": ["20m3"], "active": false}' where id = 't215';
      insert into kovanano_tanks (id, code, shape, geometry, extra) values
        ('tu501', '501', 'hcyl', '{"D": 1500, "L": 2000, "heads": "flat"}', '{}'),
        ('tu502', '502', 'vcyl', '{"D": 1200, "H": 1500}', '{"models": ["2m3", "50m3"], "parts": [{"n": 1}, {"n": 2, "capL": 49000}], "basePart": 1}'),
        ('t600', '601', 'vcyl', '{"D": 1200, "H": 1500}', '{}');
      insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density) values ('x1', 't214', 'measure', now(), 12000, 0.6), ('x2', 't101', 'measure', now(), 700, 1);`);
    type Row = { id: string; code: string; shape: string; geometry: Record<string, any>; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select id, code, shape, geometry, extra from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const [before, tx] = [await read(), await slips()];
    expect(await applyMigrations(db, upTo(11))).toEqual(['011_powder_tanks_501_502_600.sql']);
    const after = await read();
    const by = (code: string) => after.find((t) => t.code === code)!;
    const litres = (t: Row) => Math.round(C.geometry({ ...t.geometry, shape: t.shape }).capacityL);

    // 214: thể tích đo thật 48,5 m³ và đường kính 3,6 m đã nhập → giữ; chỉ đổi loại, về nhóm chất rắn, loại bột; ngưỡng cảnh báo còn
    expect(by('214').geometry).toEqual(before.find((t) => t.id === 't214')!.geometry);
    expect(by('214').extra).toEqual({ createdAt: expect.any(Number), updatedAt: expect.any(Number), models: ['50m3'], alert: { on: true, kg: 900, unit: 'kg' } });
    // 215: đang ghi 20 m³ → 50 m³, đường kính đã nhập giữ nguyên, vẫn đang tắt
    expect(by('215').geometry).toEqual({ ...DEFAULT_GEO, D: 2800, H: C.resizeTank({ shape: 'vcyl', bottom: 'flat' }, 2800, 50000).H });
    expect(by('215').extra).toMatchObject({ models: ['50m3'], active: false });
    expect(by('215').extra.noD).toBeUndefined();
    // 501 có sẵn (bồn nằm, 3,5 m³) → bồn 35 m³; 502 đã gồm 2 bồn → giữ nguyên; id t600 đang là của mã khác → bồn 600 có id riêng
    expect(by('501')).toMatchObject({ id: 'tu501', shape: 'vcyl', extra: { models: ['35m3'], noD: true } });
    expect(by('502')).toEqual(before.find((t) => t.code === '502'));
    expect(by('600')).toMatchObject({ id: expect.stringMatching(/^t600-\d+$/), extra: { models: ['75m3'], noD: true } });
    expect(['214', '215', '501', '600'].map((code) => litres(by(code)))).toEqual([48500, 50000, 35000, 75000]);

    const touched = ['214', '215', '501', '600'];
    expect(after.filter((t) => !touched.includes(t.code))).toEqual(before.filter((t) => !touched.includes(t.code)));
    expect(after).toHaveLength(before.length + 1);
    expect(await slips()).toEqual(tx);
  });

  it('012 trên cơ sở dữ liệu đang dùng: bồn còn để kích thước tạm 1,696 m³ lấy dung tích theo loại; số đã nhập và giao dịch giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_012');
    await applyMigrations(db, upTo(11));
    const set = (id: string, geometry: object, extra: object = {}) =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra || '${JSON.stringify(extra)}' where id = '${id}';`;
    const size = (D: number, m3: number) => { const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000); return { D, H: t.H }; };
    const measured = (id: string, tank: string, kg: number, density = 1) =>
      `insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density) values ('${id}', '${tank}', 'measure', now(), ${kg}, ${density});`;
    await sql(db, [
      set('t101', size(1200, 2.1)), // đã nhập thể tích
      set('t120', size(1900, 1.696)), // 6m3: mới nhập đường kính ở phiếu Đo mức, thể tích còn để số tạm
      set('tFM124', {}, { noD: true }), // 6m3: đã xóa trống đường kính
      set('t118', {}, { active: false, alert: { on: true, kg: 100, unit: 'kg' } }),
      measured('x1', 't102', 1500), measured('x2', 't109', 1600), measured('x3', 't114', 150), measured('x4', 't111', 800), measured('x5', 't103', 1300, 1.25),
    ].join('\n'));
    type Row = { id: string; geometry: Record<string, any>; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const [before, tx] = [await read(), await slips()];
    expect(await applyMigrations(db, upTo(12))).toEqual(['012_volume_by_tank_type.sql']);
    const after = await read();
    const was = (id: string) => before.find((t) => t.id === id)!;
    const now = (id: string) => after.find((t) => t.id === id)!;
    const changed = after.filter((t) => JSON.stringify(t.geometry) !== JSON.stringify(was(t.id).geometry));
    const brief = (id: string) => { const t = now(id); return [Math.round(C.geometry({ ...t.geometry, shape: 'vcyl' }).capacityL), t.extra.noD ? null : t.geometry.D]; };
    // [dung tích L, đường kính mm (null = chưa có)]
    expect(Object.fromEntries(['t102', 't103', 't109', 't114', 't120', 'tFM124', 't118', 't205', 't218'].map((id) => [id, brief(id)]))).toEqual({
      t102: [2000, 1200], t103: [1696, 1200], t109: [6000, null], t114: [200, null], t120: [6000, 1900], tFM124: [6000, null], t118: [1000, 1200], t205: [14000, null], t218: [7000, null],
    });
    expect(now('t118').extra).toEqual({ ...was('t118').extra, updatedAt: expect.any(Number) });
    // Giữ nguyên: 101 đã nhập 2,1 m³; tồn nhiều hơn cỡ bồn (phuy 111 đang có 800 kg, tote 103 đang có 1.040 L); chưa chọn loại; mã 2 bồn; bồn bột của 011
    for (const id of ['t101', 't111', 't103', 't113', 't115', 't122', 't117', 't125', 't214', 't215', 't501', 't502', 't600']) expect(now(id)).toEqual(was(id));
    expect(changed).toHaveLength(37 - 13);
    expect(await slips()).toEqual(tx);
  });

  it('013 trên cơ sở dữ liệu đang dùng: giữ quy cách đã khai báo; view bỏ quy cách không hợp lệ; giao dịch không đổi', async () => {
    const db = await createDatabase('kovanano_migrations_013');
    await applyMigrations(db, upTo(12));
    const pack = (code: string, p: unknown) => `update kovanano_tanks set extra = extra || '${JSON.stringify({ pack: p })}' where code = '${code}';`;
    await sql(db, [
      pack('101', { type: 'tote', kg: 1000, per: 1 }), // đã khai báo trên trang → giữ nguyên, không đổi thành phuy
      pack('102', { type: 'tote', kg: 1000 }), // không ghi số tote một pallet → 1
      pack('103', { type: 'phuy', kg: 180.5, per: 4 }),
      pack('104', { type: 'phuy', kg: 200, per: 2.5 }), // số phuy một pallet không nguyên → không hợp lệ
      pack('105', { type: 'bao', kg: 25, per: 40 }), // loại lạ → không hợp lệ
      pack('106', { type: 'phuy', kg: 0, per: 4 }),
      pack('117', { type: 'phuy', kg: 1250.75, per: 4 }), // mã 2 bồn: một dòng cho cả mã
      `insert into kovanano_tx (id, tank_id, type, ts, qty_kg, qty_l, density, unit, input) values
         ('x1', 't101', 'refill', now(), 1600, 1600, 1, 'pallet', '{"mode": "pack", "n": 2, "type": "phuy", "kg": 200, "per": 4}');`,
    ].join('\n'));
    type Row = { id: string; code: string; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const [before, tx] = [await read(), await slips()];
    expect(await applyMigrations(db, upTo(13))).toEqual(['013_refill_pack_spec.sql']);
    expect(await read()).toEqual(before);
    expect(await slips()).toEqual(tx);

    type Spec = { code: string; pack_type: string | null; kg_each: string | null; per_pallet: number | null; pallet_kg: string | null; spec: string | null };
    const specs = await sql<Spec>(db, "select code, pack_type, kg_each, per_pallet, pallet_kg, spec from kovanano_refill_specs where code in ('101', '102', '103', '104', '105', '106', '117', '118') order by code");
    const none = { pack_type: null, kg_each: null, per_pallet: null, pallet_kg: null, spec: null };
    expect(specs).toEqual([
      { code: '101', pack_type: 'tote', kg_each: '1000', per_pallet: 1, pallet_kg: '1000', spec: '1 tote = 1.000 kg' },
      { code: '102', pack_type: 'tote', kg_each: '1000', per_pallet: 1, pallet_kg: '1000', spec: '1 tote = 1.000 kg' },
      { code: '103', pack_type: 'phuy', kg_each: '180.5', per_pallet: 4, pallet_kg: '722.0', spec: '1 pallet = 4 phuy × 180,5 kg = 722 kg' },
      { code: '104', ...none },
      { code: '105', ...none },
      { code: '106', ...none },
      { code: '117', pack_type: 'phuy', kg_each: '1250.75', per_pallet: 4, pallet_kg: '5003.00', spec: '1 pallet = 4 phuy × 1.250,75 kg = 5.003 kg' },
      { code: '118', ...none },
    ]);
  });

  it('014 trên cơ sở dữ liệu đang dùng: view có thêm công thức khối lượng nạp của từng mã, cột cũ giữ nguyên; dữ liệu không đổi', async () => {
    const db = await createDatabase('kovanano_migrations_014');
    await applyMigrations(db, upTo(13));
    const pack = (code: string, p: unknown) => `update kovanano_tanks set extra = extra || '${JSON.stringify({ pack: p })}' where code = '${code}';`;
    await sql(db, [
      pack('102', { type: 'tote', kg: 1000 }),
      pack('103', { type: 'phuy', kg: 180.5, per: 4 }),
      pack('104', { type: 'phuy', kg: 200, per: 2.5 }), // không hợp lệ → không có quy cách, không có công thức
      pack('117', { type: 'phuy', kg: 1250.75, per: 4 }),
      `insert into kovanano_tx (id, tank_id, type, ts, qty_kg, qty_l, density, unit, input) values
         ('x1', 't101', 'refill', now(), 1600, 1600, 1, 'pallet', '{"mode": "pack", "n": 2, "type": "phuy", "kg": 200, "per": 4}');`,
    ].join('\n'));
    const read = () => sql(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const [before, tx] = [await read(), await slips()];
    expect(await applyMigrations(db, upTo(14))).toEqual(['014_refill_spec_formula.sql']);
    expect(await read()).toEqual(before);
    expect(await slips()).toEqual(tx);

    const cols = await sql<{ column_name: string }>(db, "select column_name from information_schema.columns where table_name = 'kovanano_refill_specs' order by ordinal_position");
    expect(cols.map((c) => c.column_name)).toEqual(['tank_id', 'code', 'pack_type', 'kg_each', 'per_pallet', 'pallet_kg', 'spec', 'formula']);
    const specs = await sql<{ code: string; spec: string | null; formula: string | null }>(
      db, "select code, spec, formula from kovanano_refill_specs where code in ('101', '102', '103', '104', '117', '118') order by code",
    );
    expect(specs).toEqual([
      { code: '101', spec: '1 pallet = 4 phuy × 200 kg = 800 kg', formula: 'Khối lượng nạp = số pallet × 800 kg hoặc số phuy × 200 kg' },
      { code: '102', spec: '1 tote = 1.000 kg', formula: 'Khối lượng nạp = số tote × 1.000 kg' },
      { code: '103', spec: '1 pallet = 4 phuy × 180,5 kg = 722 kg', formula: 'Khối lượng nạp = số pallet × 722 kg hoặc số phuy × 180,5 kg' },
      { code: '104', spec: null, formula: null },
      { code: '117', spec: '1 pallet = 4 phuy × 1.250,75 kg = 5.003 kg', formula: 'Khối lượng nạp = số pallet × 5.003 kg hoặc số phuy × 1.250,75 kg' },
      { code: '118', spec: null, formula: null },
    ]);
    // Vẫn chạy với quyền của người xem; chú thích chỉ chỗ khai báo trên trang web và ghi công thức
    const [view] = await sql<{ opts: string[]; note: string }>(
      db, "select reloptions as opts, obj_description('public.kovanano_refill_specs'::regclass, 'pg_class') as note from pg_class where relname = 'kovanano_refill_specs'",
    );
    expect(view.opts).toContain('security_invoker=true');
    expect(view.note).toContain('trang Quy cách nạp');
    expect(view.note).toContain('pallet_kg = per_pallet × kg_each');
  });

  it('015 trên cơ sở dữ liệu đang dùng: quy cách nạp bỏ pallet; view chỉ còn kg mỗi phuy / tote, vẫn khóa; giao dịch cũ giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_015');
    // Như Supabase: có sẵn hai vai trò này và bảng, view mới tạo trong public tự được cấp quyền cho họ
    await sql(db, `
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      end $$;
      alter default privileges in schema public grant all on tables to anon, authenticated;`);
    await applyMigrations(db, upTo(14));
    const pack = (code: string, p: unknown) => `update kovanano_tanks set extra = extra || '${JSON.stringify({ pack: p })}' where code = '${code}';`;
    await sql(db, [
      pack('102', { type: 'tote', kg: 1000 }),
      pack('103', { type: 'phuy', kg: 180.5, per: 4 }),
      pack('104', { type: 'phuy', kg: 200, per: 2.5 }), // trước đây không hợp lệ vì số phuy một pallet lẻ → nay chỉ cần loại và kg
      pack('105', { type: 'bao', kg: 25, per: 40 }), // loại lạ → vẫn không hợp lệ
      pack('117', { type: 'phuy', kg: 1250.75, per: 4 }), // mã 2 bồn: một dòng cho cả mã
      `insert into kovanano_tx (id, tank_id, type, ts, qty_kg, qty_l, density, unit, input) values
         ('x1', 't101', 'refill', now(), 1600, 1600, 1, 'pallet', '{"mode": "pack", "n": 2, "type": "phuy", "kg": 200, "per": 4}');`,
    ].join('\n'));
    type Row = { id: string; code: string; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const [before, tx] = [await read(), await slips()];
    expect(await applyMigrations(db, upTo(15))).toEqual(['015_refill_spec_without_pallet.sql']);
    const after = await read();

    // Chỉ bỏ "per" ở các mã có số phuy một pallet; mọi thứ khác và các mã còn lại giữ nguyên
    const had = before.filter((t) => t.extra.pack && 'per' in t.extra.pack).map((t) => t.code);
    expect(had).toEqual(['101', '103', '104', '105', '117']);
    for (const t of after) {
      const old = before.find((x) => x.id === t.id)!;
      if (!had.includes(t.code)) { expect(t).toEqual(old); continue; }
      const p = { ...old.extra.pack };
      delete p.per;
      expect(t.extra).toEqual({ ...old.extra, pack: p, updatedAt: expect.any(Number) });
    }
    expect(await slips()).toEqual(tx);

    const cols = await sql<{ column_name: string }>(db, "select column_name from information_schema.columns where table_name = 'kovanano_refill_specs' order by ordinal_position");
    expect(cols.map((c) => c.column_name)).toEqual(['tank_id', 'code', 'pack_type', 'kg_each', 'spec', 'formula']);
    type Spec = { code: string; pack_type: string | null; kg_each: string | null; spec: string | null; formula: string | null };
    const specs = await sql<Spec>(db, "select code, pack_type, kg_each, spec, formula from kovanano_refill_specs where code in ('101', '102', '103', '104', '105', '117', '118') order by code");
    const none = { pack_type: null, kg_each: null, spec: null, formula: null };
    expect(specs).toEqual([
      { code: '101', pack_type: 'phuy', kg_each: '200', spec: '1 phuy = 200 kg', formula: 'Khối lượng nạp = số phuy × 200 kg' },
      { code: '102', pack_type: 'tote', kg_each: '1000', spec: '1 tote = 1.000 kg', formula: 'Khối lượng nạp = số tote × 1.000 kg' },
      { code: '103', pack_type: 'phuy', kg_each: '180.5', spec: '1 phuy = 180,5 kg', formula: 'Khối lượng nạp = số phuy × 180,5 kg' },
      { code: '104', pack_type: 'phuy', kg_each: '200', spec: '1 phuy = 200 kg', formula: 'Khối lượng nạp = số phuy × 200 kg' },
      { code: '105', ...none },
      { code: '117', pack_type: 'phuy', kg_each: '1250.75', spec: '1 phuy = 1.250,75 kg', formula: 'Khối lượng nạp = số phuy × 1.250,75 kg' },
      { code: '118', ...none },
    ]);
    // Cùng điều kiện hợp lệ với trang web (C.packOf)
    for (const s of specs) {
      const p = C.packOf(after.find((t) => t.code === s.code)!.extra);
      expect([s.code, p ? [p.type, p.kg] : null]).toEqual([s.code, s.pack_type ? [s.pack_type, +s.kg_each!] : null]);
    }

    // View tạo lại vẫn khóa với khóa công khai, chạy với quyền của người xem; chú thích không còn pallet
    const [view] = await sql<{ opts: string[]; note: string; anon: boolean; auth: boolean }>(
      db, `select reloptions as opts, obj_description('public.kovanano_refill_specs'::regclass, 'pg_class') as note,
             has_table_privilege('anon', 'public.kovanano_refill_specs', 'select') as anon,
             has_table_privilege('authenticated', 'public.kovanano_refill_specs', 'select') as auth
           from pg_class where relname = 'kovanano_refill_specs'`,
    );
    expect([view.anon, view.auth]).toEqual([false, false]);
    expect(view.opts).toContain('security_invoker=true');
    expect(view.note).toContain('trang Quy cách nạp');
    expect(view.note).not.toContain('pallet');
  });

  it('016 trên cơ sở dữ liệu đang dùng: phiếu nạp nhập kg kèm số phuy — chỉ sửa chú thích, phiếu cũ và mới đều đọc ra số phuy', async () => {
    const db = await createDatabase('kovanano_migrations_016');
    await applyMigrations(db, upTo(15));
    await sql(db, `insert into kovanano_tx (id, tank_id, type, ts, qty_kg, qty_l, density, unit, input) values
         ('x1', 't101', 'refill', '2026-12-20 08:00+07', 1600, 1600, 1, 'pallet', '{"mode": "pack", "n": 2, "type": "phuy", "kg": 200, "per": 4}'),
         ('x2', 't101', 'refill', '2026-12-21 08:00+07', 600, 600, 1, 'phuy', '{"mode": "pack", "n": 3, "type": "phuy", "kg": 200}'),
         ('x3', 't101', 'refill', '2026-12-21 09:00+07', 780, 780, 1, 'kg', '{"mode": "pack", "n": 4, "type": "phuy", "kg": 200}'),
         ('x4', 't101', 'refill', '2026-12-21 10:00+07', 50, 50, 1, 'kg', null);`);
    const read = () => Promise.all(['kovanano_tanks', 'kovanano_tx'].map((t) => sql(db, `select * from ${t} order by id`)));
    const before = await read();
    expect(await applyMigrations(db, upTo(16))).toEqual(['016_refill_slip_drum_count.sql']);
    expect(await read()).toEqual(before);

    const notes = await sql<{ name: string; note: string }>(db, `select a.attname as name, col_description(a.attrelid, a.attnum) as note
      from pg_attribute a where a.attrelid = 'public.kovanano_tx'::regclass and a.attname in ('unit', 'input') order by 1`);
    expect(notes.map((n) => n.name)).toEqual(['input', 'unit']);
    expect(notes[0].note).toContain('{mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}');
    expect(notes[1].note).toContain('phiếu cũ nhập theo quy cách nạp: phuy, tote, pallet');
    for (const n of notes) expect(n.note).toContain('qty_kg');

    // Trang web đọc số phuy như chú thích; tồn kho cộng số kg thật (780, không phải 4 × 200)
    const slips = await sql<{ id: string; unit: string; input: unknown; qty_kg: string }>(db, 'select id, unit, input, qty_kg from kovanano_tx order by id');
    const count = (s: (typeof slips)[number]) => C.txPack({ type: 'refill', unit: s.unit, input: s.input, qtyKg: +s.qty_kg })?.items ?? null;
    expect(slips.map((s) => [s.id, count(s)])).toEqual([['x1', 8], ['x2', 3], ['x3', 4], ['x4', null]]);
    const [stock] = await sql<{ kg: string }>(db, "select balance_kg as kg from kovanano_tank_stock where tank_id = 't101'");
    expect(+stock.kg).toBe(1600 + 600 + 780 + 50);
  });

  it('017 trên cơ sở dữ liệu đang dùng: xóa hết phiếu đã nhập, mọi bồn về 0; giữ bồn, cấu hình và phiếu nhập sau; lấy lại được', async () => {
    const db = await createDatabase('kovanano_migrations_017');
    await applyMigrations(db, upTo(16));
    // Bồn đã nhập kích thước, ngưỡng cảnh báo, bồn đang tắt, mã 2 bồn; đủ bốn loại phiếu. x7 ghi lùi ngày nhưng nhập sau mốc xóa
    await sql(db, `
      update kovanano_tanks set geometry = geometry || '{"D": 1274, "H": 1647.36}', extra = extra || '{"alert": {"on": true, "kg": 300, "unit": "kg"}}' where id = 't104';
      update kovanano_tanks set extra = extra || '{"active": false}' where id = 't105';
      insert into kovanano_tx (id, tank_id, type, ts, qty_kg, measured_kg, density, unit, input, extra) values
        ('x1', 't104', 'measure', '2026-12-21 16:02+07', null, 65.3, 1, null, '{"mode": "sheet", "V": 2.1, "D": 1.274, "hCm": 159.7, "density": 1}', '{}'),
        ('x2', 't101', 'refill', '2026-12-18 14:09+07', 500, null, 1, 'kg', null, '{}'),
        ('x3', 't101', 'measure', '2026-12-18 16:41+07', null, 1252, 1, null, null, '{}'),
        ('x4', 't102', 'usage', '2026-12-19 08:00+07', 40, null, 1, 'kg', null, '{}'),
        ('x5', 't105', 'adjust', '2026-12-19 09:00+07', -12.5, null, 1, 'kg', null, '{}'),
        ('x6', 't117', 'measure', '2026-12-20 09:00+07', null, 9000, 1.2, null, null, '{"part": 2}'),
        ('x7', 't103', 'refill', '2026-12-20 07:00+07', 200, null, 1, 'kg', null, '{}');
      alter table kovanano_tx disable trigger all;
      update kovanano_tx set inserted_at = case id when 'x7' then '2026-12-21 16:41:01+07' when 'x6' then '2026-12-21 16:41+07' else ts end::timestamptz;
      alter table kovanano_tx enable trigger all;`);
    const others = ['kovanano_tanks', 'kovanano_materials', 'kovanano_settings', 'kovanano_users', 'kovanano_backups'];
    const kept = () => Promise.all(others.map((t) => sql(db, `select * from ${t} order by 1`)));
    const slips = () => sql<Record<string, unknown>>(db, 'select * from kovanano_tx order by id');
    const stock = () => sql(db, 'select tank_id, balance_kg::float8 as kg, slips::int as slips from kovanano_tank_stock where slips > 0 or balance_kg <> 0 order by 1');
    const [keptBefore, before, stockBefore] = await Promise.all([kept(), slips(), stock()]);
    expect(stockBefore.map((s) => s.tank_id)).toEqual(['t101', 't102', 't103', 't104', 't105', 't117~2']);

    expect(await applyMigrations(db, upTo(17))).toEqual(['017_clear_all_slips.sql']);
    expect(await kept()).toEqual(keptBefore);
    expect(await slips()).toEqual(before.filter((x) => x.id === 'x7'));
    expect(await stock()).toEqual([{ tank_id: 't103', kg: 200, slips: 1 }]); // các bồn khác: không phiếu nào, tồn 0

    // Lấy lại bằng đúng câu lệnh ghi trong tài liệu; chạy hai lần không trùng. Chỉ thời điểm lưu là mới
    const guide = readFileSync(join(DIR, '..', 'HUONG_DAN_SUPABASE.md'), 'utf8');
    const restore = /```sql\r?\n(insert into public\.kovanano_tx[\s\S]*?)```/.exec(guide)![1];
    await sql(db, restore);
    await sql(db, restore);
    const noStamp = (list: Record<string, unknown>[]) => list.map((x) => ({ ...x, inserted_at: null }));
    expect(noStamp(await slips())).toEqual(noStamp(before));
    expect(await stock()).toEqual(stockBefore);
  });

  it('018 trên cơ sở dữ liệu đang dùng: sáu loại bồn có chiều cao, 2m3 là 2,1 m³ và 7m3 là 7,2 m³; số đã nhập, bồn khác và phiếu giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_018');
    await applyMigrations(db, upTo(17));
    const size = (D: number, m3: number) => JSON.stringify({ D, H: C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000).H });
    const parts = JSON.stringify([
      { n: 1, capL: 2000, D: 1200, alert: { on: true, kg: 90, unit: 'kg' } }, { n: 2, capL: 10000 }, { n: 5, capL: 2150, H: 1900, off: true }, { n: 6 }, { n: 7, capL: 7000 },
      { n: 8, geo: { shape: 'rect', L: 1000, W: 1000, H: 2000 } },
    ]);
    await sql(db, `
      update kovanano_tanks set geometry = geometry || '${size(1274, 2.1)}' where id = 't104'; -- đã nhập 2,1 m³ và đường kính
      update kovanano_tanks set geometry = geometry || '${size(1900, 6.65)}', extra = extra - 'noD' where id = 't109';
      update kovanano_tanks set geometry = geometry || '${size(1900, 7)}', extra = extra - 'noD' where id = 't219'; -- mới nhập đường kính
      update kovanano_tanks set ref_height_mm = 5000 where id in ('t205', 't117', 't102', 't501'); -- "điểm đo tham chiếu" của bản cũ
      update kovanano_tanks set shape = 'hcyl', geometry = geometry || '{"L": 3000}' where id = 't206';
      update kovanano_tanks set extra = extra || '{"models": ["2.1m3"]}', geometry = geometry || '${size(1200, 2.1)}' where id = 't110'; -- cỡ tự gõ
      update kovanano_tanks set extra = extra || '{"models": ["2m3", "10m3", "2m3", "20m3", "7m3", "tote"], "parts": ${parts}, "basePart": 1}' where id = 't102';
      insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, extra) values ('x1', 't104', 'measure', now(), 65.3, 1, '{}'), ('x2', 't102', 'measure', now(), 1500, 1.2, '{"part": 7}');`);
    type Row = { id: string; code: string; shape: string; geometry: Record<string, any>; ref_height_mm: string; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const [before, tx] = [await read(), await slips()];
    expect(await applyMigrations(db, upTo(18))).toEqual(['018_tank_heights.sql']);
    const after = await read();
    const was = (id: string) => before.find((t) => t.id === id)!;
    const now = (id: string) => after.find((t) => t.id === id)!;
    // [thể tích L, đường kính mm (null = chưa nhập), chiều cao mm] — chưa ai nhập thể tích thì theo loại bồn
    const brief = (id: string) => { const t = now(id); return [Math.round(C.geometry({ ...t.geometry, shape: 'vcyl' }).capacityL), t.extra.noD ? null : t.geometry.D, Number(t.ref_height_mm)]; };
    expect(Object.fromEntries(['t101', 't104', 't109', 't110', 't120', 't218', 't219', 't205', 't207', 't502'].map((id) => [id, brief(id)]))).toEqual({
      t101: [2100, 1200, 1850], t104: [2100, 1274, 1850], t109: [6650, 1900, 2100], t110: [2100, 1200, 1850], t120: [6000, null, 2100],
      t218: [7200, null, 2500], t219: [7200, 1900, 2500], t205: [14000, null, 4940], t207: [14000, null, 4940], t502: [50000, null, 5800],
    });
    for (const id of ['t104', 't109', 't110', 't120', 't207', 't502']) expect(now(id).geometry).toEqual(was(id).geometry);
    // Mã nhiều bồn: ghi vào từng bồn, số đã nhập của từng bồn giữ nguyên; bồn hộp (không phải trụ đứng) không có chiều cao này
    expect(Number(now('t102').ref_height_mm)).toBe(0);
    expect(now('t102').extra.parts).toEqual([
      { n: 1, capL: 2100, D: 1200, H: 1850, alert: { on: true, kg: 90, unit: 'kg' } }, { n: 2, capL: 10000 }, { n: 5, capL: 2150, H: 1900, off: true }, { n: 6, H: 4400 },
      { n: 7, capL: 7200, H: 2500 }, { n: 8, geo: { shape: 'rect', L: 1000, W: 1000, H: 2000 } },
    ]);
    // Mã 2 bồn chưa lưu riêng từng bồn: chiều cao theo loại của từng bồn, không theo số cũ ở dòng của mã
    expect(Number(now('t117').ref_height_mm)).toBe(0);
    expect(now('t117').geometry).toEqual(was('t117').geometry);
    // Không đổi: 35, 75 m³ (số cũ giữ), tote, phuy, chưa chọn loại, mã 2 bồn, bồn nằm ngang
    for (const id of ['t501', 't600', 't103', 't118', 't111', 't113', 't125', 't206']) expect(now(id)).toEqual(was(id));
    expect(await slips()).toEqual(tx);
    // Cột height_m của view = chiều cao trang web đang dùng cho từng bồn
    const view = await sql<{ tank_id: string; height_m: string | null }>(db, 'select tank_id, height_m from kovanano_tank_stock');
    const page = after.flatMap((t) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) }));
    expect(Object.fromEntries(view.map((v) => [v.tank_id, Number(v.height_m) * 1000]))).toEqual(Object.fromEntries(page.map((u: any) => [u.id, C.tankHeight(u)])));
    const { granted } = (await sql<{ granted: boolean }>(db, `select exists (select 1 from information_schema.role_table_grants
      where table_name = 'kovanano_tank_stock' and grantee in ('anon', 'authenticated', 'PUBLIC')) as granted`))[0];
    expect(granted).toBe(false);
  });

  it('019 trên cơ sở dữ liệu đang dùng: đường kính 1,2 m không ai nhập → chưa có; số người dùng đã nhập, thể tích, chiều cao, phiếu giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_019');
    await applyMigrations(db, upTo(18));
    const size = (D: number, m3: number) => { const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000); return { D, H: t.H }; };
    const set = (id: string, geometry: object, extra: object = {}, drop = "''") =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra - ${drop} || '${JSON.stringify(extra)}' where id = '${id}';`;
    const add = (id: string, code: string, geometry: object, extra: object = {}) =>
      `insert into kovanano_tanks (id, code, shape, geometry, extra) values ('${id}', '${code}', 'vcyl', '${JSON.stringify(geometry)}', '${JSON.stringify(extra)}');`;
    const alert = { on: true, kg: 300, unit: 'kg' };
    // Người dùng lưu trên trang web (nhật ký ghi tài khoản)
    await sql(db, [
      "select set_config('kovanano.user_id', '11111111-2222-3333-4444-555555555555', false);",
      set('t104', size(1274, 2.1), { alert }), // nhập 1,274 m
      set('t102', size(1200, 2.15), { alert }), // chỉ sửa thể tích, ngưỡng cảnh báo; đường kính vẫn là số tạm
      set('t110', { H: 1500 }, { noD: true }), set('t110', size(1200, 2.1), {}, "'noD'"), // xóa trống rồi nhập đúng 1,2 m
      set('t105', size(1900, 2.1)), set('t105', size(1200, 2.1)), // nhập 1,9 rồi sửa thành 1,2
      set('t105', {}, { alert }),
      set('t109', size(1900, 6.65), {}, "'noD'"),
      // 103 (tote) thêm một tote nữa đường kính 1,2 m: số của bồn sẵn có chỉ là số tạm chép sang, số của bồn mới là người dùng nhập
      set('t103', {}, { models: ['tote', 'tote', 'phuy'], basePart: 1, parts: [{ n: 1, no: 1, capL: 1000, D: 1200, alert }, { n: 2, no: 2, capL: 1000, D: 1200 }, { n: 3, capL: 200 }] }),
      set('t103', {}, { parts: [{ n: 1, no: 1, capL: 1000, D: 1200 }, { n: 2, no: 2, capL: 1000, D: 1200, off: true }, { n: 3, capL: 200 }] }),
      // 125 lưu riêng từng bồn; 118 thêm bồn rồi xóa bồn đầu, còn lại bồn số 2 người dùng nhập 1,2 m
      set('t125', {}, { basePart: 1, parts: [{ n: 1, D: 2400 }, { n: 2, off: true }] }),
      set('t118', {}, { models: ['tote', 'tote'], basePart: 1, parts: [{ n: 1, no: 1, capL: 1000, D: 1200 }, { n: 2, no: 2, capL: 950, D: 1200 }] }),
      set('t118', size(1200, 0.95), { models: ['tote'], partNo: 2 }, "'parts'"),
      add('tu701', '701', size(1200, 3), { models: ['3m3'] }), // thêm mã mới, nhập 1,2 m
      add('tu702', '702', { D: 1200, H: 1500 }), // thêm mã mới, để nguyên kích thước mặc định
    ].join('\n'));
    // Ghi thẳng bằng SQL (không có người dùng): bồn có số 1,2 m; dòng bị xóa rồi thêm lại thì lần nhập cũ không tính; bồn nằm ngang
    await sql(db, `
      ${set('t120', size(1200, 6), {}, "'noD'")}
      update kovanano_tanks set shape = 'hcyl', geometry = geometry || '{"L": 3000}' where id = 't206';
      update kovanano_tanks set geometry = geometry || '{"D": 1200}', extra = extra - 'noD' where id = 't206';
      create temporary table old as select * from kovanano_tanks where id = 't110';
      insert into kovanano_tanks select (jsonb_populate_record(null::kovanano_tanks, to_jsonb(old) || '{"id": "t703", "code": "703"}')).* from old;
      insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, extra) values ('x1', 't104', 'measure', now(), 65.3, 1, '{}'), ('x2', 't103', 'measure', now(), 700, 1.2, '{"part": 2}');`);

    type Row = { id: string; code: string; shape: string; geometry: Record<string, any>; ref_height_mm: string; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const stock = () => sql<Record<string, unknown>>(db, 'select * from kovanano_tank_stock');
    const [before, tx, stockBefore] = [await read(), await slips(), await stock()];
    expect(await applyMigrations(db, upTo(19))).toEqual(['019_diameters_not_entered.sql']);
    const after = await read();
    const was = (id: string) => before.find((t) => t.id === id)!;
    const now = (id: string) => after.find((t) => t.id === id)!;

    // Đường kính trang web đọc ra (m) của từng bồn; chỉ còn số người dùng đã nhập
    const page = after.flatMap((t) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) }));
    const typed = Object.fromEntries(page.filter((u: any) => !u.noD).map((u: any) => [u.id, u.D / 1000]));
    expect(typed).toEqual({ t104: 1.274, t110: 1.2, t105: 1.2, t109: 1.9, 't103~2': 1.2, 't125~1': 2.4, t118: 1.2, tu701: 1.2, t206: 1.2 });
    // View: cột diameter_m đúng các số đó, trống ở mọi bồn khác; các cột khác không đổi số nào
    const view = await stock();
    expect(Object.fromEntries(view.filter((v) => v.diameter_m !== null).map((v) => [v.tank_id, Number(v.diameter_m)]))).toEqual(typed);
    expect(view.map(({ diameter_m, ...rest }) => rest)).toEqual(stockBefore);
    expect(Object.keys(view[0]).slice(6, 9)).toEqual(['volume_m3', 'diameter_m', 'height_m']);

    // Chỉ các bồn mang số tạm đổi, và chỉ đổi đúng chỗ ghi đường kính (kích thước, ngưỡng cảnh báo, bật / tắt giữ nguyên)
    for (const id of ['t104', 't110', 't105', 't109', 't118', 't125', 'tu701', 't206', 't205', 't218', 't214', 't600']) expect(now(id)).toEqual(was(id));
    for (const id of ['t101', 't102', 't120', 't106', 't113', 't117', 'tu702', 't703']) {
      expect({ ...now(id), updated_at: null }).toEqual({ ...was(id), updated_at: null, updated_by: null, extra: { ...was(id).extra, noD: true, updatedAt: expect.any(Number) } });
    }
    expect(now('t103').geometry).toEqual(was('t103').geometry);
    expect(now('t103').extra).toEqual({ ...was('t103').extra, updatedAt: expect.any(Number), parts: [{ n: 1, no: 1, capL: 1000 }, { n: 2, no: 2, capL: 1000, D: 1200, off: true }, { n: 3, capL: 200 }] });
    expect(await slips()).toEqual(tx);

    const { granted } = (await sql<{ granted: boolean }>(db, `select exists (select 1 from information_schema.role_table_grants
      where table_name = 'kovanano_tank_stock' and grantee in ('anon', 'authenticated', 'PUBLIC')) as granted`))[0];
    expect(granted).toBe(false);
    const [{ note }] = await sql<{ note: string }>(db, `select col_description('public.kovanano_tanks'::regclass, attnum) as note
      from pg_attribute where attrelid = 'public.kovanano_tanks'::regclass and attname = 'geometry'`);
    expect(note).toContain('CHƯA CÓ đường kính');
  });

  it('020 trên cơ sở dữ liệu đang dùng: bồn 104 lấy kích thước của nhóm bồn 2m3 đông nhất; tồn, phiếu, cảnh báo, quy cách nạp giữ nguyên', async () => {
    const size = (D: number, m3: number) => { const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000); return { D, H: t.H }; };
    const set = (id: string, geometry: object, extra: object = {}, drop = "''") =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra - ${drop} || '${JSON.stringify(extra)}' where id = '${id}';`;
    type Row = { id: string; shape: string; geometry: Record<string, any>; ref_height_mm: string; extra: Record<string, any> };
    const others = ['t101', 't102', 't105', 't106', 't107', 't108', 't110', 't116', 't123'];
    const alert = { on: true, kg: 300, unit: 'kg' };
    /** Cơ sở dữ liệu tới 019, người dùng sửa trên trang web (setup), có một phiếu ở bồn 104; rồi chạy 020 */
    const run = async (name: string, setup: string[]) => {
      const db = await createDatabase(name);
      await applyMigrations(db, upTo(19));
      await sql(db, ["select set_config('kovanano.user_id', '11111111-2222-3333-4444-555555555555', false);", ...setup].join('\n'));
      await sql(db, "insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, extra) values ('x1', 't104', 'measure', now(), 65.3, 1, '{}')");
      const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
      const view = () => sql<Record<string, any>>(db, "select tank_id, size, volume_m3::float8 as v, diameter_m::float8 as d, height_m::float8 as h, balance_kg::float8 as kg, slips::int as slips from kovanano_tank_stock where code = '104' order by tank_id");
      const [before, tx] = [await read(), await sql(db, 'select * from kovanano_tx order by id')];
      expect(await applyMigrations(db, upTo(20))).toEqual(['020_tank_104_like_2m3.sql']);
      const after = await read();
      expect(await sql(db, 'select * from kovanano_tx order by id')).toEqual(tx);
      // ngoài bồn 104 không bồn nào đổi
      expect(after.filter((t) => t.id !== 't104')).toEqual(before.filter((t) => t.id !== 't104'));
      const was = before.find((t) => t.id === 't104')!, now = after.find((t) => t.id === 't104')!;
      return { db, was, now, view: await view(), tank: (id: string) => after.find((t) => t.id === id)! };
    };

    // a) Như trên máy chủ thật: 104 đã nhập 1,274 m (thể tích 2,1 m³), các bồn 2m3 khác chưa có đường kính → 104 chưa có đường kính
    const a = await run('kovanano_migrations_020a', [set('t104', size(1274, 2.1), { alert, kind: 'liquid' }, "'noD'")]);
    expect(a.was.extra.noD).toBeUndefined();
    expect([a.now.shape, a.now.geometry, a.now.ref_height_mm]).toEqual([a.tank('t101').shape, a.tank('t101').geometry, a.tank('t101').ref_height_mm]);
    expect(a.now.extra).toEqual({ ...a.was.extra, noD: true, models: ['2m3'], updatedAt: expect.any(Number) });
    expect(a.view).toEqual([{ tank_id: 't104', size: '2m3', v: 2.1, d: null, h: 1.85, kg: 65.3, slips: 1 }]);
    const p = C.tankUnits({ ...a.now.extra, ...a.now.geometry, id: 't104', code: '104', shape: a.now.shape, refHeightMm: Number(a.now.ref_height_mm) })[0];
    const ref = a.tank('t105');
    const q = C.tankUnits({ ...ref.extra, ...ref.geometry, id: 't105', code: '105', shape: ref.shape, refHeightMm: Number(ref.ref_height_mm) })[0];
    expect([p.noD, C.geometry(p).capacityL, C.geometry(p).maxH]).toEqual([q.noD, C.geometry(q).capacityL, C.geometry(q).maxH]);

    // b) Phần lớn bồn 2m3 khác đã nhập 1,2 m → 104 cũng 1,2 m; bồn mẫu là mã nhỏ nhất trong nhóm đó
    const b = await run('kovanano_migrations_020b', [set('t104', size(1274, 2.1), {}, "'noD'"), ...others.slice(1).map((id) => set(id, size(1200, 2.1), {}, "'noD'"))]);
    expect([b.now.geometry, 'noD' in b.now.extra]).toEqual([b.tank('t102').geometry, false]);
    expect(b.view).toEqual([{ tank_id: 't104', size: '2m3', v: 2.1, d: 1.2, h: 1.85, kg: 65.3, slips: 1 }]);

    // c) Mã 104 đã có thêm bồn 6m3: chỉ bồn 2m3 đổi theo mẫu, bồn 6m3 giữ đường kính đã nhập
    const parts = [{ n: 1, no: 1, capL: 2100, D: 1274, H: 1850, alert }, { n: 2, no: 2, capL: 6000, D: 1900, H: 2100 }];
    const c = await run('kovanano_migrations_020c', [set('t104', size(1274, 2.1), { models: ['2m3', '6m3'], basePart: 1, parts }, "'noD'")]);
    expect(c.now.extra.parts).toEqual([{ n: 1, no: 1, capL: 2100, H: 1850, alert }, parts[1]]);
    expect(c.view.map((r) => [r.tank_id, r.size, r.v, r.d, r.h])).toEqual([['t104~1', '2m3', 2.1, null, 1.85], ['t104~2', '6m3', 6, 1.9, 2.1]]);
  });

  it('021 trên cơ sở dữ liệu đang dùng: mọi bồn 2,1 m³ có đường kính 1,274 m, cao 1,85 m; bồn khác, tồn, phiếu giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_021');
    await applyMigrations(db, upTo(20));
    const size = (D: number, m3: number, g: object = { bottom: 'flat' }) => { const t = C.fitVcyl({ shape: 'vcyl', ...g }, D, m3 * 1000); return { ...g, D, H: t.H }; };
    const set = (id: string, geometry: object, extra: object = {}, drop = "''") =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra - ${drop} || '${JSON.stringify(extra)}' where id = '${id}';`;
    const alert = { on: true, kg: 300, unit: 'kg' };
    // Người dùng lưu trên trang web: 105 đã nhập 1,2 m; 106 tắt; 101 thêm một tote (mã 2 bồn); 109 (6m3) nhập 1,9 m; 113 (chưa chọn
    // loại) thành 2,1 m³ đáy côn kiểu khác
    await sql(db, [
      "select set_config('kovanano.user_id', '11111111-2222-3333-4444-555555555555', false);",
      set('t105', size(1200, 2.1), { alert }, "'noD'"),
      set('t106', {}, { active: false }),
      set('t101', {}, { models: ['2m3', 'tote'], basePart: 1, parts: [{ n: 1, no: 1, capL: 2100, H: 1850, alert }, { n: 2, no: 2, capL: 1000, D: 1100 }] }),
      set('t109', size(1900, 6.65), {}, "'noD'"),
      set('t113', size(1300, 2.1, { bottom: 'cone', coneH: 300, coneD: 0 }), {}, "'noD'"),
      "insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, extra) values ('x1', 't104', 'measure', now(), 65.3, 1, '{}'), ('x2', 't101', 'measure', now(), 900, 1.2, '{\"part\": 1}');",
    ].join('\n'));
    type Row = { id: string; code: string; shape: string; geometry: Record<string, any>; ref_height_mm: string; extra: Record<string, any> };
    const read = () => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const slips = () => sql(db, 'select * from kovanano_tx order by id');
    const stock = () => sql<Record<string, any>>(db, 'select * from kovanano_tank_stock');
    const [before, tx, stockBefore] = [await read(), await slips(), await stock()];
    expect(await applyMigrations(db, upTo(21))).toEqual(['021_tank_2m3_diameter_1274.sql']);
    const after = await read();
    const was = (id: string) => before.find((t) => t.id === id)!;
    const now = (id: string) => after.find((t) => t.id === id)!;

    // Mã một bồn 2m3: đường kính 1,274 m, thân trụ tính lại đúng như trang web lưu khi nhập đường kính; giữ ngưỡng, nút tắt
    const singles = ['t102', 't104', 't105', 't106', 't107', 't108', 't110', 't116', 't123'];
    for (const id of singles) {
      expect([id, now(id).geometry, Number(now(id).ref_height_mm), now(id).extra]).toEqual([id, { ...was(id).geometry, ...size(1274, 2.1) }, 1850,
        { ...was(id).extra, noD: undefined, updatedAt: expect.any(Number) }]);
      expect('noD' in now(id).extra).toBe(false);
    }
    expect([now('t105').extra.alert, now('t106').extra.active]).toEqual([alert, false]);
    // Mã 2 bồn: chỉ bồn 2m3 đổi; tote, bồn 6m3 đã nhập, bồn đáy côn kiểu khác và mọi bồn khác không đổi
    expect(now('t101').extra.parts).toEqual([{ n: 1, no: 1, capL: 2100, D: 1274, H: 1850, alert }, { n: 2, no: 2, capL: 1000, D: 1100 }]);
    expect({ ...now('t101'), updated_at: null, extra: { ...now('t101').extra, parts: null } }).toEqual({ ...was('t101'), updated_at: null, updated_by: null, extra: { ...was('t101').extra, parts: null, updatedAt: expect.any(Number) } });
    expect(after.filter((t) => ![...singles, 't101'].includes(t.id))).toEqual(before.filter((t) => ![...singles, 't101'].includes(t.id)));
    expect(await slips()).toEqual(tx);

    // View: bồn 2,1 m³ đường kính 1,274 m, cao 1,85 m; mọi cột khác của mọi bồn không đổi (thể tích, tồn kg, số phiếu)
    const view = await stock();
    const twoOne = view.filter((v) => Number(v.volume_m3) === 2.1).map((v) => [v.tank_id, v.diameter_m && Number(v.diameter_m), v.height_m && Number(v.height_m)]);
    expect(twoOne.sort()).toEqual([['t101~1', 1.274, 1.85], ['t113', 1.3, null], ...singles.map((id) => [id, 1.274, 1.85])].sort());
    expect(view.map(({ diameter_m, ...rest }) => rest)).toEqual(stockBefore.map(({ diameter_m, ...rest }) => rest));
    expect(view.filter((v) => Number(v.volume_m3) !== 2.1)).toEqual(stockBefore.filter((v) => Number(v.volume_m3) !== 2.1));

    // Trang web: bồn 104 có đường kính 1,274 m, dung tích 2,1 m³, cao 1,85 m; đo 180 cm (còn 5 cm) ra số dương, không âm
    const page = after.flatMap((t) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) }));
    const u = page.find((x: any) => x.id === 't104');
    const g = C.geometry(u);
    expect([u.noD, u.D, Math.round(g.capacityL), g.maxH]).toEqual([undefined, 1274, 2100, 1850]);
    const s = C.sheetMass(2.1, 1.274, 180, 1, 1.85);
    expect([s.ok, Math.round(s.kg * 1000) / 1000]).toEqual([true, 63.706]);
    const [{ note }] = await sql<{ note: string }>(db, `select col_description('public.kovanano_tanks'::regclass, attnum) as note
      from pg_attribute where attrelid = 'public.kovanano_tanks'::regclass and attname = 'geometry'`);
    expect(note).toContain('D = 1274');
  });

  it('023 trên cơ sở dữ liệu đang dùng: phiếu Đo mức đo vào đáy côn của bồn 2,1 m³ tính lại như trang web; phiếu khác, bồn khác giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_023');
    await applyMigrations(db, upTo(22));
    const size = (D: number, m3: number) => { const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000); return { D, H: t.H }; };
    const set = (id: string, geometry: object, extra: object = {}, drop = "''") =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra - ${drop} || '${JSON.stringify(extra)}' where id = '${id}';`;
    // Số các phiếu ghi trước 3667f51: công thức Excel của thân trụ thẳng (âm thì ghi 0)
    const excel = (V: number, D: number, h: number, den: number) => {
      const m3 = Math.max(0, V - 3.14 * (D / 2) * (D / 2) * (h / 100));
      return { kg: Math.round(m3 * den * 1e6) / 1000, l: Math.round(m3 * 1e6) / 1000 };
    };
    const slip = (id: string, tank: string, h: number, den: number, extra: object = {}, V = 2.1, D = 1.274, mm: number | null = 120, ts = '2026-12-21 08:00+07') => {
      const o = excel(V, D, h, den);
      return `('${id}', '${tank}', 'measure', '${ts}', ${o.kg}, ${den}, ${o.l}, ${mm}, '${JSON.stringify({ mode: 'sheet', V, D, hCm: h, density: den })}', '${JSON.stringify(extra)}')`;
    };
    // 101 thêm một tote (mã 2 bồn); 109 (6m3, cao 2,1 m) nhập đường kính 2 m: theo quy tắc cũng có đáy côn, nhưng không phải bồn 2,1 m³
    await sql(db, [
      set('t101', {}, { models: ['2m3', 'tote'], basePart: 1, parts: [{ n: 1, no: 1, capL: 2100, D: 1274, H: 1850 }, { n: 2, no: 2, capL: 1000, D: 1100 }] }),
      set('t109', size(2000, 6), {}, "'noD'"),
      `insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, volume_l, height_mm, input, extra) values
        ${slip('x1', 't107', 160, 1)},
        ${slip('x2', 't101', 158, 1.2, { part: 1 })},
        ${slip('x3', 't102', 100, 1)},
        ('x4', 't105', 'measure', '2026-12-22 08:00+07', 0.579, 1, 0.579, 5, '{"mode": "sheet", "V": 2.1, "D": 1.274, "hCm": 180, "density": 1}', '{}'),
        ${slip('x5', 't104', 185, 1, {}, 2.1, 1.274, 0)},
        ('x6', 't108', 'measure', '2026-12-21 08:00+07', 50, 1, 50, 240, '{"mode": "kg", "kg": 50}', '{}'),
        ${slip('x7', 't109', 185, 1, {}, 6, 2)},
        ${slip('x8', 't116', 170, 1, {}, 2.1, 1.2)},
        ${slip('x9', 't101', 50, 1, { part: 2 }, 1, 1.1, null)},
        ${slip('x10', 't101', 160, 1, {}, 2.1, 1.274, 120, '2026-12-20 08:00+07')};`,
      "insert into kovanano_tx (id, tank_id, type, ts, qty_kg, extra) values ('x11', 't107', 'refill', '2026-12-21 09:00+07', 500, '{}');",
    ].join('\n'));
    type Tx = Record<string, any>;
    const slips = () => sql<Tx>(db, 'select * from kovanano_tx order by id');
    const stock = () => sql<Record<string, any>>(db, 'select * from kovanano_tank_stock order by tank_id');
    const read = () => sql(db, 'select * from kovanano_tanks order by id');
    const [before, stockBefore, tanks] = [await slips(), await stock(), await read()];
    expect(before.find((x) => x.id === 'x1')!.measured_kg).toBe('61.417'); // 61,4 kg trên ảnh của xưởng (bồn 107)
    expect(await applyMigrations(db, upTo(23))).toEqual(['023_recalc_cone_measures.sql']);
    const after = await slips();

    // Như trang web lúc chạy 023 (đo mức nhập đúng các số đó): khối lượng, thể tích còn, mức tính từ đáy. Trang web đã đổi sang cách tính
    // theo phần còn lại (026) nên công thức đáy côn lúc đó được chép lại ở đây để thử đúng migration này.
    const page = tanks.flatMap((t: any) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) }));
    const coneMass = (V: number, D: number, h: number, den: number, H: number) => {
      const a = 3.14 * (D / 2) * (D / 2), deep = H * 100, zero = (V / a) * 100;
      const c = deep > 0 && zero > 0 && zero < deep && zero * 3 >= deep ? 1.5 * (deep - zero) : 0; // chiều cao đáy côn (cm)
      const inCone = c > 0 && h > deep - c && h < deep - 1e-6;
      const m3 = inCone ? ((a * c) / 300) * ((deep - h) / c) ** 3 : V - a * (h / 100);
      return { inCone, m3, tons: m3 * den, deep };
    };
    const want = (unit: string, V: number, D: number, h: number, den: number) => {
      const u = page.find((x: any) => x.id === unit);
      const s = coneMass(V, D, h, den, C.tankHeight(u) / 1000);
      const l = Math.round(Math.max(0, s.m3 * 1000) * 1000) / 1000;
      return { inCone: s.inCone, kg: Math.round(Math.max(0, s.tons * 1000) * 1000) / 1000, l, mm: (s.deep - h) * 10 };
    };
    const got = (id: string) => { const x = after.find((y) => y.id === id)!; return [Number(x.measured_kg), Number(x.volume_l), Number(x.height_mm)]; };
    for (const [id, unit, h, den, mm] of [['x1', 't107', 160, 1, 250], ['x2', 't101~1', 158, 1.2, 270]] as const) {
      const w = want(unit, 2.1, 1.274, h, den);
      expect([id, w.inCone]).toEqual([id, true]);
      expect(got(id)).toEqual([w.kg, w.l, mm]);
      expect(Math.abs(w.mm - mm)).toBeLessThan(0.05);
    }
    expect(got('x1')).toEqual([72.426, 72.426, 250]);
    // Chỉ 3 cột đó đổi; mọi phiếu khác giữ nguyên
    const others = (list: Tx[]) => list.map((x) => (['x1', 'x2'].includes(x.id) ? { ...x, measured_kg: null, volume_l: null, height_mm: null } : x));
    expect(others(after)).toEqual(others(before));
    expect(after.filter((x) => !['x1', 'x2'].includes(x.id))).toEqual(before.filter((x) => !['x1', 'x2'].includes(x.id)));
    // Phiếu 109 không đổi dù trang web nay tính đáy côn cho nó (xưởng chỉ duyệt bồn 2,1 m³)
    expect(want('t109', 6, 2, 185, 1).inCone).toBe(true);

    // Nhật ký ghi số cũ → mới, lấy lại được
    const audit = await sql<{ row_id: string; was: string; now: string }>(db, `select row_id, old_row ->> 'measured_kg' as was, new_row ->> 'measured_kg' as now
      from kovanano_audit where table_name = 'kovanano_tx' and op = 'UPDATE' order by row_id`);
    expect(audit).toEqual([{ row_id: 'x1', was: '61.417', now: '72.426' }, { row_id: 'x2', was: String(excel(2.1, 1.274, 158, 1.2).kg), now: String(got('x2')[0]) }]);

    // View: bồn 107 tồn 72,426 + 500 kg nạp sau; bồn 101 (2m3) theo số mới; bồn khác không đổi
    const view = await stock();
    const row = (id: string, list = view) => list.find((v) => v.tank_id === id)!;
    expect([Number(row('t107').balance_kg), Number(row('t107').last_measure_kg)]).toEqual([572.426, 72.426]);
    expect(Number(row('t101~1').balance_kg)).toBe(got('x2')[0]);
    expect(Number(row('t101~1').fill_pct)).toBe(Math.round((got('x2')[0] / 1.2 / 2100) * 1000) / 10);
    expect(view.filter((v) => !['t107', 't101~1'].includes(v.tank_id))).toEqual(stockBefore.filter((v) => !['t107', 't101~1'].includes(v.tank_id)));
    expect(await read()).toEqual(tanks);
  });

  it('024: bồn 338 là loại 20m3 — chưa có thì thêm, đã có thì đổi như nút Sửa (giữ đường kính đã nhập, cảnh báo, nút tắt, phiếu); mã nhiều bồn không đổi', async () => {
    type Row = { id: string; code: string; name: string; shape: string; geometry: Record<string, any>; ref_height_mm: string; extra: Record<string, any> };
    const read = (db: string) => sql<Row>(db, 'select * from kovanano_tanks order by id');
    const view = (db: string) => sql<Record<string, any>>(db, `select tank_id, size, volume_m3::float8 as v, height_m::float8 as h, diameter_m::float8 as d,
      balance_kg::float8 as kg, in_use from kovanano_tank_stock where code = '338' order by tank_id`);
    const page = (t: Row) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) });
    const stamp = (x: Row) => ({ ...x, extra: { ...x.extra, updatedAt: null }, updated_at: null });

    // a) Chưa có bồn 338: thêm "Bồn 338" loại 20m3 — như bồn mới thêm trên trang web mà để trống đường kính
    const a = await createDatabase('kovanano_migrations_024a');
    await applyMigrations(a, upTo(23));
    const beforeA = await read(a);
    expect(await applyMigrations(a, upTo(24))).toEqual(['024_tank_338_20m3.sql']);
    const afterA = await read(a);
    const n338 = afterA.find((t) => t.code === '338')!;
    const web = C.resizeTank({ ...DEFAULT_GEO, shape: 'vcyl', models: ['20m3'], refHeightMm: 4400 }, 0, 20000);
    expect(n338).toMatchObject({ id: 't338', name: 'Bồn 338', shape: 'vcyl', ref_height_mm: '4400', extra: { noD: true, models: ['20m3'] } });
    expect([n338.geometry.D, n338.geometry.bottom, Math.abs(n338.geometry.H - web.H) < 0.01, web.D, web.noD]).toEqual([2714, 'flat', true, 2714, true]);
    expect(afterA.filter((t) => t.code !== '338')).toEqual(beforeA);
    expect(await view(a)).toEqual([{ tank_id: 't338', size: '20m3', v: 20, h: 4.4, d: null, kg: 0, in_use: true }]);
    const [ua] = page(n338);
    expect([Math.round(C.geometry(ua).capacityL), C.tankHeight(ua), ua.noD, C.tankGroup(ua), C.tankKind(ua), C.tankModels(ua)[0]]).toEqual([20000, 4400, true, 'liquid', 'liquid', '20m3']);

    // b) Đã có (thêm trên trang web: loại 14m3, đáy côn, đường kính tự nhập 2,5 m, cao 4,94 m, cảnh báo 500 kg, đang tắt, nhóm chất
    //    rắn, có phiếu): thành 20m3, cao 4,4 m, giữ đường kính 2,5 m, kiểu đáy, cảnh báo, nút tắt, nhóm, phiếu
    const b = await createDatabase('kovanano_migrations_024b');
    await applyMigrations(b, upTo(23));
    const g14 = C.fitVcyl({ ...DEFAULT_GEO, shape: 'vcyl', bottom: 'cone', coneH: 300, coneD: 0 }, 2500, 14000);
    const ex = { models: ['14m3'], alert: { on: true, kg: 500, unit: 'kg' }, active: false, group: 'solid', createdAt: 1766300000000, updatedAt: 1766300000000 };
    await sql(b, `insert into kovanano_tanks (id, code, name, shape, geometry, ref_height_mm, extra) values ('tk7x9', '338', 'Bồn 338', 'vcyl', '${JSON.stringify({ ...DEFAULT_GEO, ...g14, shape: undefined })}', 4940, '${JSON.stringify(ex)}');
      insert into kovanano_tx (id, tank_id, type, ts, qty_kg, extra) values ('r1', 'tk7x9', 'refill', now(), 1000, '{}');`);
    const [beforeB, txB] = [await read(b), await sql(b, 'select * from kovanano_tx order by id')];
    expect(await applyMigrations(b, upTo(24))).toEqual(['024_tank_338_20m3.sql']);
    const afterB = await read(b);
    const was = beforeB.find((t) => t.id === 'tk7x9')!, now = afterB.find((t) => t.id === 'tk7x9')!;
    const want = C.fitVcyl({ ...was.geometry, shape: 'vcyl' }, 2500, 20000);
    expect([now.geometry.D, now.geometry.bottom, Math.abs(now.geometry.H - want.H) < 0.01, now.ref_height_mm, 'noD' in now.extra]).toEqual([2500, 'cone', true, '4400', false]);
    expect(stamp(now)).toEqual(stamp({ ...was, geometry: now.geometry, ref_height_mm: '4400', extra: { ...ex, models: ['20m3'] } }));
    expect(afterB.filter((t) => t.id !== 'tk7x9')).toEqual(beforeB.filter((t) => t.id !== 'tk7x9'));
    expect(await sql(b, 'select * from kovanano_tx order by id')).toEqual(txB);
    expect(await view(b)).toEqual([{ tank_id: 'tk7x9', size: '20m3', v: 20, h: 4.4, d: 2.5, kg: 1000, in_use: false }]);
    const [ub] = page(now);
    expect([Math.round(C.geometry(ub).capacityL), C.tankHeight(ub), ub.noD, ub.D, C.tankActive(ub), ub.alert]).toEqual([20000, 4400, undefined, 2500, false, ex.alert]);

    // c) Mã 338 gồm hai bồn (6m3 + 20m3): chưa rõ bồn nào nên không đổi
    const c = await createDatabase('kovanano_migrations_024c');
    await applyMigrations(c, upTo(23));
    await sql(c, `insert into kovanano_tanks (id, code, name, shape, geometry, extra) values ('tq1', '338', 'Bồn 338', 'vcyl', '${JSON.stringify({ ...DEFAULT_GEO, bottom: 'flat' })}', '{"models": ["6m3", "20m3"], "noD": true}')`);
    const beforeC = await read(c);
    expect(await applyMigrations(c, upTo(24))).toEqual(['024_tank_338_20m3.sql']);
    expect(await read(c)).toEqual(beforeC);
    expect((await view(c)).map((v) => [v.tank_id, v.size])).toEqual([['tq1~1', '6m3'], ['tq1~2', '20m3']]);
  });

  it('025: bảng Đo mức có ô Chiều cao bồn, số đo không giới hạn — chỉ sửa chú thích hai cột, bồn và phiếu giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_025');
    await applyMigrations(db, upTo(24));
    // Phiếu cũ (không có H) và phiếu mới: ghi chiều cao bồn H, đo 190 cm — sâu hơn bồn 1,85 m nên 0 kg
    await sql(db, `insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, volume_l, height_mm, input, extra) values
        ('x1', 't101', 'measure', '2026-12-22 08:00+07', 825.885, 1, 825.885, 850, '{"mode": "sheet", "V": 2.1, "D": 1.274, "hCm": 100, "density": 1}', '{}'),
        ('x2', 't102', 'measure', '2026-12-22 09:00+07', 0, 1, 0, 0, '{"mode": "sheet", "V": 2.1, "D": 1.274, "H": 1.85, "hCm": 190, "density": 1}', '{}')`);
    const read = () => Promise.all(['kovanano_tanks', 'kovanano_tx'].map((t) => sql(db, `select * from ${t} order by id`)));
    const before = await read();
    expect(await applyMigrations(db, upTo(25))).toEqual(['025_measure_sheet_tank_height.sql']);
    expect(await read()).toEqual(before);

    const notes = await sql<{ name: string; note: string }>(db, `select a.attname as name, col_description(a.attrelid, a.attnum) as note
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      where (c.relname, a.attname) in (('kovanano_tx', 'input'), ('kovanano_tanks', 'ref_height_mm')) order by c.relname`);
    expect(notes.map((n) => n.name)).toEqual(['ref_height_mm', 'input']);
    expect(notes[0].note).toContain('ngay trong bảng Đo mức');
    expect(notes[0].note).toContain('extra.parts[].H');
    expect(notes[1].note).toContain('H chiều cao bồn m');
    expect(notes[1].note).toContain('hCm số đo cm (không giới hạn; tới hoặc sâu hơn đáy bồn thì measured_kg = 0)');
    expect(notes[1].note).toContain('{mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}');
    expect(notes[1].note).toContain('qty_kg');

    // View tồn kho đọc như trước: phiếu 0 kg (đo sâu hơn đáy bồn) là bồn hết
    expect(await sql(db, `select tank_id, balance_kg::float8 as kg, height_m::float8 as h from kovanano_tank_stock where tank_id in ('t101', 't102') order by 1`))
      .toEqual([{ tank_id: 't101', kg: 825.885, h: 1.85 }, { tank_id: 't102', kg: 0, h: 1.85 }]);
  });

  it('026: phiếu Đo mức bằng bảng tính lại theo phần còn lại (chiều cao bồn − h) như trang web; phiếu khác, bồn chưa có chiều cao giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_026');
    await applyMigrations(db, upTo(25));
    const size = (D: number, m3: number) => { const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000); return { D, H: t.H }; };
    const set = (id: string, geometry: object, extra: object = {}, drop = "''") =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra - ${drop} || '${JSON.stringify(extra)}' where id = '${id}';`;
    // Số ghi theo cách cũ (công thức Excel V × d − 3,14 × r² × h × d, âm thì 0) — chỉ để có số cũ khác số mới
    const excel = (V: number, D: number, h: number, den: number) => {
      const m3 = Math.max(0, V - 3.14 * (D / 2) * (D / 2) * (h / 100));
      return { kg: Math.round(m3 * den * 1e6) / 1000, l: Math.round(m3 * 1e6) / 1000 };
    };
    const slip = (id: string, tank: string, h: number, den: number, o: { extra?: object; V?: number; D?: number; H?: number; mm?: number | null; old?: { kg: number; l: number } } = {}) => {
      const V = o.V ?? 2.1, D = o.D ?? 1.274;
      const old = o.old ?? excel(V, D, h, den);
      const input = { mode: 'sheet', V, D, ...(o.H ? { H: o.H } : {}), hCm: h, density: den };
      return `('${id}', '${tank}', 'measure', '2026-12-22 0${id.length % 9}:00+07', ${old.kg}, ${den}, ${old.l}, ${o.mm === undefined ? 120 : o.mm}, '${JSON.stringify(input)}', '${JSON.stringify(o.extra ?? {})}')`;
    };
    // 101 thêm một tote (mã 2 bồn, tote chưa có chiều cao); 109 (6m3, cao 2,1 m) nhập đường kính 2 m; 501 (35m3) chưa có chiều cao
    await sql(db, [
      set('t101', {}, { models: ['2m3', 'tote'], basePart: 1, parts: [{ n: 1, no: 1, capL: 2100, D: 1274, H: 1850 }, { n: 2, no: 2, capL: 1000, D: 1100 }] }),
      set('t109', size(2000, 6), {}, "'noD'"),
      set('t501', size(2800, 35), {}, "'noD'"),
      `insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, volume_l, height_mm, input, extra) values
        ${slip('x1', 't107', 160, 1, { old: { kg: 72.426, l: 72.426 }, mm: 250 })},
        ${slip('x2', 't101', 158, 1.2, { extra: { part: 1 } })},
        ${slip('x3', 't102', 100, 1, { H: 1.85, mm: 850 })},
        ${slip('x4', 't105', 180, 1, { H: 2.1 })},
        ${slip('x5', 't104', 185, 1, { old: { kg: 0, l: 0 }, mm: 0 })},
        ('x6', 't108', 'measure', '2026-12-21 08:00+07', 50, 1, 50, 240, '{"mode": "kg", "kg": 50}', '{}'),
        ${slip('x7', 't109', 185, 1, { V: 6, D: 2 })},
        ${slip('x8', 't501', 300, 1, { V: 35, D: 2.8, mm: null })},
        ${slip('x9', 't101', 50, 1, { extra: { part: 2 }, V: 1, D: 1.1, mm: null })},
        ${slip('x10', 't102', 190, 1, { H: 1.85, old: { kg: 0, l: 0 }, mm: 0 })},
        ${slip('x12', 't110', 10, 1)};`,
      "insert into kovanano_tx (id, tank_id, type, ts, qty_kg, extra) values ('x11', 't107', 'refill', '2026-12-22 09:30+07', 500, '{}');",
    ].join('\n'));
    type Tx = Record<string, any>;
    const slips = () => sql<Tx>(db, 'select * from kovanano_tx order by id');
    const stock = () => sql<Record<string, any>>(db, 'select * from kovanano_tank_stock order by tank_id');
    const read = () => sql(db, 'select * from kovanano_tanks order by id');
    const [before, stockBefore, tanks] = [await slips(), await stock(), await read()];
    expect(await applyMigrations(db, upTo(26))).toEqual(['026_measures_by_remaining_height.sql']);
    const after = await slips();

    // Như trang web tính (đo mức nhập đúng các số đó; chiều cao bồn: số ghi trong phiếu, chưa có thì của bồn)
    const page = tanks.flatMap((t: any) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) }));
    const want = (unit: string, V: number, D: number, h: number, den: number, H?: number) => {
      const s = C.sheetMass(V, D, h, den, H ?? C.tankHeight(page.find((x: any) => x.id === unit)) / 1000);
      return [Math.round(s.tons * 1e6) / 1000, Math.round(s.paintM3 * 1e6) / 1000, Math.round(s.leftCm * 1e4) / 1000];
    };
    const got = (id: string) => { const x = after.find((y) => y.id === id)!; return [Number(x.measured_kg), Number(x.volume_l), Number(x.height_mm)]; };
    const fixed = ['x1', 'x2', 'x3', 'x4', 'x7', 'x12'];
    expect(got('x1')).toEqual([318.529, 318.529, 250]); // bồn 107 đo 160 cm: 72,426 kg (đáy côn) → 3,14 × 0,637² × 0,25 m
    expect(got('x1')).toEqual(want('t107', 2.1, 1.274, 160, 1));
    expect(got('x2')).toEqual(want('t101~1', 2.1, 1.274, 158, 1.2));
    expect(got('x3')).toEqual([1082.997, 1082.997, 850]); // đo 100 cm: 825,885 → 1.082,997 kg
    expect(got('x4')).toEqual([382.234, 382.234, 300]); // ví dụ của xưởng: bồn cao 2,1 m, đo 180 cm → còn 30 cm (chiều cao ghi trong phiếu)
    expect(got('x4')).toEqual(want('t105', 2.1, 1.274, 180, 1, 2.1));
    expect(got('x7')).toEqual(want('t109', 6, 2, 185, 1)); // 6m3 cao 2,1 m: còn 25 cm
    expect(got('x7')).toEqual([785, 785, 250]);
    expect(got('x12')).toEqual(want('t110', 2.1, 1.274, 10, 1)); // đo trống 10 cm: 2.229,7 kg, hơn 2,1 m³ vẫn ghi đúng số đo
    expect(got('x12')[0]).toBeGreaterThan(2100);
    // Chỉ 3 cột đó của các phiếu cần tính lại đổi; phiếu tới / quá đáy (đã 0), phiếu kiểu khác, bồn chưa có chiều cao, phiếu nạp giữ nguyên
    const blank = (list: Tx[]) => list.map((x) => (fixed.includes(x.id) ? { ...x, measured_kg: null, volume_l: null, height_mm: null } : x));
    expect(blank(after)).toEqual(blank(before));
    expect(after.filter((x) => !fixed.includes(x.id))).toEqual(before.filter((x) => !fixed.includes(x.id)));

    // Nhật ký ghi số cũ → mới, lấy lại được
    const audit = await sql<{ row_id: string; was: string; now: string }>(db, `select row_id, old_row ->> 'measured_kg' as was, new_row ->> 'measured_kg' as now
      from kovanano_audit where table_name = 'kovanano_tx' and op = 'UPDATE' order by row_id`);
    expect(audit.map((a) => a.row_id)).toEqual(['x1', 'x12', 'x2', 'x3', 'x4', 'x7']);
    expect(audit.find((a) => a.row_id === 'x1')).toEqual({ row_id: 'x1', was: '72.426', now: '318.529' });

    // View: bồn 107 tồn 318,529 + 500 kg nạp sau; % theo thể tích bồn (bồn 110 hơn 100%); bồn khác không đổi
    const view = await stock();
    const row = (id: string) => view.find((v) => v.tank_id === id)!;
    expect([Number(row('t107').balance_kg), Number(row('t107').last_measure_kg)]).toEqual([818.529, 318.529]);
    expect(Number(row('t102').balance_kg)).toBe(0);
    expect(Number(row('t110').fill_pct)).toBe(Math.round((got('x12')[1] / 2100) * 1000) / 10);
    expect(Number(row('t110').fill_pct)).toBeGreaterThan(100);
    const moved = ['t107', 't101~1', 't105', 't109', 't110'];
    expect(view.filter((v) => !moved.includes(v.tank_id))).toEqual(stockBefore.filter((v) => !moved.includes(v.tank_id)));
    expect(await read()).toEqual(tanks);

    // Chú thích cột ghi đúng cách tính mới
    const notes = await sql<{ name: string; note: string }>(db, `select c.relname || '.' || a.attname as name, col_description(a.attrelid, a.attnum) as note
      from pg_attribute a join pg_class c on c.oid = a.attrelid
      where (c.relname, a.attname) in (('kovanano_tx', 'input'), ('kovanano_tx', 'measured_kg'), ('kovanano_tx', 'volume_l'), ('kovanano_tx', 'height_mm'),
        ('kovanano_tank_stock', 'fill_pct'), ('kovanano_tank_stock', 'last_measure_kg')) order by 1`);
    const note = (name: string) => notes.find((n) => n.name === name)!.note;
    expect(notes).toHaveLength(6);
    expect(note('kovanano_tx.measured_kg')).toContain('phần còn lại = chiều cao bồn × 100 − số đo hCm');
    expect(note('kovanano_tx.input')).toContain('phần còn lại = H × 100 − hCm');
    expect(note('kovanano_tx.input')).toContain('{mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}');
    expect(note('kovanano_tx.height_mm')).toContain('(chiều cao bồn × 100 − hCm) × 10');
    expect(note('kovanano_tank_stock.fill_pct')).toContain('Có thể hơn 100');
    expect(note('kovanano_tank_stock.last_measure_kg')).toContain('chiều cao bồn − số đo');
    expect(note('kovanano_tank_stock.fill_pct')).not.toContain('đáy côn');
  });

  it('027: cột size của view kovanano_tank_stock có chú thích loại bồn (như dòng dưới mã bồn ở trang Bồn chứa) — không đổi dữ liệu', async () => {
    const db = await createDatabase('kovanano_migrations_027');
    await applyMigrations(db, upTo(26));
    const read = () => Promise.all(['kovanano_tanks', 'kovanano_tx', 'kovanano_tank_stock'].map((t) => sql(db, `select * from ${t} order by 1`)));
    const before = await read();
    expect(await applyMigrations(db, upTo(27))).toEqual(['027_tank_type_column_note.sql']);
    expect(await read()).toEqual(before);

    const [n] = await sql<{ size: string; view: string }>(db, `select
        col_description('kovanano_tank_stock'::regclass, (select attnum from pg_attribute where attrelid = 'kovanano_tank_stock'::regclass and attname = 'size')) as size,
        obj_description('kovanano_tank_stock'::regclass, 'pg_class') as view`);
    expect(n.size).toContain('giống dòng nhỏ dưới mã bồn ở bảng Bồn chứa');
    expect(n.size).toContain('Trống = chưa chọn loại bồn');
    expect(n.view).toContain('size: loại bồn');
    expect(n.view).toContain('diameter_m: đường kính xưởng đã nhập');
    // Cột size đúng loại bồn trang web ghi dưới mã bồn: 101 → 2m3, tote 103 → Tote, 113 chưa chọn → trống, 117 → 6m3 / 20m3, 125 → 14m3
    const sizes = await sql<{ tank_id: string; size: string | null }>(db,
      `select tank_id, size from kovanano_tank_stock where tank_id in ('t101', 't103', 't113', 't117~1', 't117~2', 't125~2') order by tank_id`);
    expect(sizes.map((r) => `${r.tank_id}:${r.size ?? ''}`)).toEqual(['t101:2m3', 't103:Tote', 't113:', 't117~1:6m3', 't117~2:20m3', 't125~2:14m3']);
  });

  it('028: phiếu Đo mức bằng bảng tính lại theo đường kính, chiều cao đang lưu ở bồn (như trang web); phiếu đã đúng, bồn chưa đủ số, phiếu khác giữ nguyên', async () => {
    const db = await createDatabase('kovanano_migrations_028');
    await applyMigrations(db, upTo(27));
    const size = (D: number, m3: number) => { const t = C.fitVcyl({ shape: 'vcyl', bottom: 'flat' }, D, m3 * 1000); return { D, H: t.H }; };
    const set = (id: string, geometry: object, extra: object = {}, drop = "''", ref?: number) =>
      `update kovanano_tanks set geometry = geometry || '${JSON.stringify(geometry)}', extra = extra - ${drop} || '${JSON.stringify(extra)}'${ref ? `, ref_height_mm = ${ref}` : ''} where id = '${id}';`;
    type In = { V?: number; D: number; H?: number; h: number; den?: number };
    // Số lúc ghi phiếu: như trang web tính với chính các số trong phiếu (phiếu chưa ghi H: chiều cao bồn lúc đó)
    const atSave = (o: In, H = o.H) => {
      const s = C.sheetMass(o.V ?? 2.1, o.D, o.h, o.den ?? 1, H);
      return { kg: Math.round(s.tons * 1e6) / 1000, l: Math.round(s.paintM3 * 1e6) / 1000, mm: Math.round(s.leftCm * 1e4) / 1000 };
    };
    const slip = (id: string, tank: string, o: In, saved: { kg: number; l: number; mm: number | null } = atSave(o), extra: object = {}) => {
      const input = { mode: 'sheet', V: o.V ?? 2.1, D: o.D, ...(o.H ? { H: o.H } : {}), hCm: o.h, density: o.den ?? 1 };
      return `('${id}', '${tank}', 'measure', '2026-12-22 08:${id.slice(1).padStart(2, '0')}+07', ${saved.kg}, ${o.den ?? 1}, ${saved.l}, ${saved.mm ?? 'null'}, '${JSON.stringify(input)}', '${JSON.stringify(extra)}')`;
    };
    // Xưởng nhập đủ số ở trang web: 104 cao 1,9 m (đo lúc còn 1,85 m); 109 (6m3) đường kính 1,9 m (đo lúc gõ 2 m, không lưu vào bồn);
    // 501 (35m3) Ø 2,8 m cao 5 m (lúc 026 chưa có chiều cao nên giữ số cũ); 117 bồn số 2 (20m3) Ø 2,5 m (đo lúc gõ 2,4 m); 105 Ø 1.274,4 mm
    // (view làm tròn 1,274 m — phiếu ghi 1,2744 m vẫn đúng); 600 (75m3) chưa có chiều cao
    await sql(db, [
      set('t104', {}, {}, "''", 1900),
      set('t109', size(1900, 6), {}, "'noD'"),
      set('t501', size(2800, 35), {}, "'noD'", 5000),
      set('t105', size(1274.4, 2.1)),
      set('t117', {}, { models: ['6m3', '20m3'], basePart: 1, parts: [{ n: 1, capL: 6000, H: 2100 }, { n: 2, capL: 20000, D: 2500, H: 4400 }] }),
      `insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, volume_l, height_mm, input, extra) values
        ${slip('y1', 't102', { D: 1.274, H: 1.85, h: 100 })},
        ${slip('y2', 't104', { D: 1.274, H: 1.85, h: 100 })},
        ${slip('y3', 't109', { V: 6, D: 2, H: 2.1, h: 180 })},
        ${slip('y4', 't501', { V: 35, D: 2.8, h: 300 }, { kg: 16536.8, l: 16536.8, mm: null })},
        ${slip('y5', 't600', { V: 75, D: 4, h: 200, den: 0.8 }, { kg: 50000, l: 62500, mm: null })},
        ${slip('y6', 't117', { V: 20, D: 2.4, H: 4.4, h: 100 }, undefined, { part: 2 })},
        ${slip('y7', 't105', { D: 1.2744, H: 1.85, h: 50 })},
        ('y8', 't108', 'measure', '2026-12-22 09:00+07', 50, 1, 50, 240, '{"mode": "kg", "kg": 50}', '{}'),
        ${slip('y10', 't110', { D: 1.274, h: 120 }, atSave({ D: 1.274, h: 120 }, 1.85))};`,
      "insert into kovanano_tx (id, tank_id, type, ts, qty_kg, extra) values ('y9', 't104', 'refill', '2026-12-22 10:00+07', 500, '{}');",
    ].join('\n'));
    type Tx = Record<string, any>;
    const slips = () => sql<Tx>(db, 'select * from kovanano_tx order by id');
    const stock = () => sql<Record<string, any>>(db, 'select * from kovanano_tank_stock order by tank_id');
    const read = () => sql(db, 'select * from kovanano_tanks order by id');
    const [before, stockBefore, tanks] = [await slips(), await stock(), await read()];
    expect(await applyMigrations(db, upTo(28))).toEqual(['028_recalc_measures_tank_numbers.sql']);
    const after = await slips();

    // Như trang web tính lại (calc.js: sheetRedo với đường kính, chiều cao bảng đo dùng cho bồn đó — sheetDims)
    const page = tanks.flatMap((t: any) => C.tankUnits({ ...t.extra, ...t.geometry, id: t.id, code: t.code, shape: t.shape, refHeightMm: Number(t.ref_height_mm) }));
    const unit = (id: string) => page.find((u: any) => u.id === id);
    const num = (v: any) => (v == null ? null : Number(v));
    const asTx = (x: Tx) => ({ id: x.id, tankId: x.tank_id, type: x.type, density: num(x.density), measuredKg: num(x.measured_kg), volumeL: num(x.volume_l), heightMm: num(x.height_mm), input: x.input, ...x.extra });
    const want = (id: string, unitId: string) => {
      const r = C.sheetRedo(asTx(before.find((x) => x.id === id)!), C.sheetDims(unit(unitId)));
      return r && [r.measuredKg, r.volumeL, r.heightMm, r.input.D, r.input.H];
    };
    const got = (id: string) => { const x = after.find((y) => y.id === id)!; return [num(x.measured_kg), num(x.volume_l), num(x.height_mm), x.input.D, x.input.H ?? null]; };
    expect(got('y2')).toEqual([1146.703, 1146.703, 900, 1.274, 1.9]); // bồn 104 cao 1,9 m, đo 100 cm → còn 90 cm (lúc ghi: 1.082,997 kg)
    expect(got('y2')).toEqual(want('y2', 't104'));
    expect(got('y3')).toEqual([850.155, 850.155, 300, 1.9, 2.1]); // 6m3 Ø 1,9 m cao 2,1 m, đo 180 cm → còn 30 cm
    expect(got('y3')).toEqual(want('y3', 't109'));
    expect(got('y4')).toEqual([12308.8, 12308.8, 2000, 2.8, 5]); // 35m3: công thức Excel cũ 16.536,8 kg → còn 200 cm
    expect(got('y4')).toEqual(want('y4', 't501'));
    expect(got('y6')).toEqual([16681.25, 16681.25, 3400, 2.5, 4.4]); // bồn 20m3 của mã 117: Ø 2,5 m
    expect(got('y6')).toEqual(want('y6', 't117~2'));
    expect(got('y10')).toEqual([828.175, 828.175, 650, 1.274, 1.85]); // số đã đúng, phiếu ghi thêm chiều cao bồn đã dùng
    expect(got('y10')).toEqual(want('y10', 't110'));
    // Phiếu đã đúng số (kể cả 105: lệch dưới 0,5 mm), bồn chưa có chiều cao (600), phiếu kiểu khác, phiếu nạp: giữ nguyên
    expect([want('y1', 't102'), want('y5', 't600'), want('y7', 't105')]).toEqual([null, null, null]);
    const fixed = ['y10', 'y2', 'y3', 'y4', 'y6'];
    const blank = (list: Tx[]) => list.map((x) => (fixed.includes(x.id)
      ? { ...x, measured_kg: null, volume_l: null, height_mm: null, input: { ...x.input, D: null, H: null } } : x));
    expect(blank(after)).toEqual(blank(before));
    expect(after.filter((x) => !fixed.includes(x.id))).toEqual(before.filter((x) => !fixed.includes(x.id)));

    // Trang web tính ra y hệt khi sửa chiều cao bồn 104 từ 1,85 m lên 1,9 m (calc.js: sheetRecalc — tự tính lại lúc lưu bồn)
    const t104 = tanks.find((t: any) => t.id === 't104') as any;
    const now104 = { ...t104.extra, ...t104.geometry, id: 't104', code: '104', shape: t104.shape, refHeightMm: 1900 };
    const redo = C.sheetRecalc({ ...now104, refHeightMm: 1850 }, now104, before.map(asTx));
    expect(redo.map((x: any) => [x.id, x.measuredKg, x.volumeL, x.heightMm, x.input.D, x.input.H])).toEqual([['y2', ...got('y2')]]);

    // Nhật ký ghi số cũ → mới, lấy lại được
    const audit = await sql<{ row_id: string; was: string; now: string }>(db, `select row_id, old_row ->> 'measured_kg' as was, new_row ->> 'measured_kg' as now
      from kovanano_audit where table_name = 'kovanano_tx' and op = 'UPDATE' order by row_id`);
    expect(audit.map((a) => a.row_id)).toEqual(['y10', 'y2', 'y3', 'y4', 'y6']);
    expect(audit.find((a) => a.row_id === 'y4')).toEqual({ row_id: 'y4', was: '16536.8', now: '12308.800' }); // số mới làm tròn 3 chữ số lẻ

    // View: tồn theo số mới (104: 1.146,703 kg đo + 500 kg nạp sau); bồn khác không đổi; cấu hình bồn giữ nguyên
    const view = await stock();
    const row = (id: string) => view.find((v) => v.tank_id === id)!;
    expect([Number(row('t104').balance_kg), Number(row('t104').last_measure_kg)]).toEqual([1646.703, 1146.703]);
    expect(Number(row('t501').balance_kg)).toBe(12308.8);
    const moved = ['t104', 't109', 't501', 't117~2'];
    expect(view.filter((v) => !moved.includes(v.tank_id))).toEqual(stockBefore.filter((v) => !moved.includes(v.tank_id)));
    expect(await read()).toEqual(tanks);

    // Chú thích cột: D, H là số đang lưu ở bồn; vẫn đủ cách tính và phiếu nạp theo phuy
    const [n] = await sql<{ input: string; kg: string }>(db, `select
        col_description('kovanano_tx'::regclass, (select attnum from pg_attribute where attrelid = 'kovanano_tx'::regclass and attname = 'input')) as input,
        col_description('kovanano_tx'::regclass, (select attnum from pg_attribute where attrelid = 'kovanano_tx'::regclass and attname = 'measured_kg')) as kg`);
    expect(n.input).toContain('D, H là số đang lưu ở bồn');
    expect(n.input).toContain('phần còn lại = H × 100 − hCm');
    expect(n.input).toContain('{mode: pack, n: số phuy/tote, type, kg: kg mỗi phuy/tote lúc nạp}');
    expect(n.kg).toContain('phần còn lại = chiều cao bồn × 100 − số đo hCm');
    expect(n.kg).toContain('migration 028');
  });

  it('029: bao jumbo — view tồn kho ghi loại Jumbo, view quy cách nạp nhận bao jumbo, chú thích mới; không đổi dòng dữ liệu nào', async () => {
    const db = await createDatabase('kovanano_migrations_029');
    await applyMigrations(db, upTo(28));
    // Như trang web ghi: bồn 110 là Jumbo (không có đường kính, chiều cao), quy cách 1 bao jumbo = 1.000 kg, phiếu đếm bao 3 × 1.000 + 250;
    // bồn 101 quy cách phuy 200 kg (phải giữ như cũ)
    await sql(db, [
      `update kovanano_tanks set extra = extra || '{"models": ["jumbo"], "noD": true, "pack": {"type": "jumbo", "kg": 1000}}'::jsonb, ref_height_mm = 0 where id = 't110';`,
      `update kovanano_tanks set extra = extra || '{"pack": {"type": "phuy", "kg": 200}}'::jsonb where id = 't101';`,
      `insert into kovanano_tx (id, tank_id, type, ts, measured_kg, density, volume_l, height_mm, input, extra) values
        ('j1', 't110', 'measure', '2026-12-25 08:00+07', 3250, 1, 3250, 0, '{"mode": "bags", "n": 3, "kg": 1000, "rest": 250}', '{}');`,
      `insert into kovanano_tx (id, tank_id, type, ts, qty_kg, unit, input, extra) values
        ('j2', 't110', 'refill', '2026-12-25 09:00+07', 1000, 'kg', '{"mode": "pack", "n": 1, "type": "jumbo", "kg": 1000}', '{}');`,
    ].join('\n'));
    const stock = () => sql<{ tank_id: string; size: string | null; balance_kg: string }>(db,
      `select tank_id, size, balance_kg from kovanano_tank_stock order by tank_id`);
    const specs = () => sql<{ tank_id: string; pack_type: string | null; kg_each: string | null; spec: string | null; formula: string | null }>(db,
      `select * from kovanano_refill_specs where pack_type is not null or tank_id = 't110' order by tank_id`);
    const read = () => Promise.all(['kovanano_tanks', 'kovanano_tx'].map((t) => sql(db, `select * from ${t} order by 1`)));
    const before = await read();
    const stock28 = await stock();
    // Trước 029: loại jumbo lạ nên size trống, quy cách bao jumbo không hiện
    expect(stock28.find((r) => r.tank_id === 't110')).toEqual({ tank_id: 't110', size: null, balance_kg: '4250.000' });
    expect((await specs()).map((r) => [r.tank_id, r.pack_type])).toEqual([['t101', 'phuy'], ['t110', null]]);

    expect(await applyMigrations(db, upTo(29))).toEqual(['029_jumbo_bags.sql']);
    expect(await read()).toEqual(before);
    // Sau 029: chỉ cột size của bồn Jumbo đổi; mọi bồn khác, mọi số tồn giữ nguyên
    const stock29 = await stock();
    expect(stock29).toEqual(stock28.map((r) => (r.tank_id === 't110' ? { ...r, size: 'Jumbo' } : r)));
    const [jb] = await sql<{ volume_m3: string; diameter_m: string | null; height_m: string | null; fill_pct: string }>(db,
      `select volume_m3, diameter_m, height_m, fill_pct from kovanano_tank_stock where tank_id = 't110'`);
    expect([jb.diameter_m, jb.height_m]).toEqual([null, null]);
    expect(Number(jb.fill_pct)).toBeCloseTo((4250 / (Number(jb.volume_m3) * 1000)) * 100, 0);
    expect(await specs()).toEqual([
      { tank_id: 't101', code: '101', pack_type: 'phuy', kg_each: '200', spec: '1 phuy = 200 kg', formula: 'Khối lượng nạp = số phuy × 200 kg' },
      { tank_id: 't110', code: '110', pack_type: 'jumbo', kg_each: '1000', spec: '1 bao jumbo = 1.000 kg', formula: 'Khối lượng nạp = số bao jumbo × 1.000 kg' },
    ]);
    // Quyền và cách chạy của hai view giữ như trước (create or replace)
    const opts = await sql<{ relname: string; reloptions: string[] }>(db,
      `select relname, reloptions from pg_class where relname in ('kovanano_refill_specs', 'kovanano_tank_stock') order by relname`);
    expect(opts.map((o) => [o.relname, o.reloptions])).toEqual([['kovanano_refill_specs', ['security_invoker=true']], ['kovanano_tank_stock', ['security_invoker=true']]]);

    const note = (rel: string, col?: string) => col
      ? `col_description('${rel}'::regclass, (select attnum from pg_attribute where attrelid = '${rel}'::regclass and attname = '${col}'))`
      : `obj_description('${rel}'::regclass, 'pg_class')`;
    const [n] = await sql<Record<string, string>>(db, `select ${note('kovanano_refill_specs')} as specs, ${note('kovanano_tank_stock')} as stock,
        ${note('kovanano_tank_stock', 'size')} as size, ${note('kovanano_tank_stock', 'balance_kg')} as balance, ${note('kovanano_tank_stock', 'fill_pct')} as fill,
        ${note('kovanano_tanks', 'extra')} as extra, ${note('kovanano_tx', 'input')} as input, ${note('kovanano_tx', 'unit')} as unit`);
    expect(n.specs).toContain('pack_type phuy, tote hoặc jumbo');
    expect(n.stock).toContain('Tote, Phuy, Jumbo');
    expect(n.size).toContain('Jumbo (hàng để nguyên trong bao jumbo');
    expect(n.extra).toContain('pack quy cách nạp {type: phuy|tote|jumbo');
    expect(n.extra).toContain('kind loại (liquid, powder, tote, drum, jumbo)');
    expect(n.input).toContain('{mode: bags, n số bao nguyên, kg kg mỗi bao, rest kg bao đang dùng dở}: measured_kg = n × kg + rest');
    expect(n.input).toContain('migration 028'); // phần cũ của chú thích vẫn còn
    expect(n.unit).toContain('phuy/tote/bao jumbo');
    // Chú thích cột cũ (022, 026) còn nguyên sau create or replace
    expect(n.balance).toBeTruthy();
    expect(n.fill).toBeTruthy();
  });

  it('trigger ghi người sửa theo kovanano.user_id; nhật ký ghi người thao tác; quay lại thời điểm trước', async () => {
    const uid = '11111111-2222-3333-4444-555555555555';
    await sql(url, `
      select set_config('kovanano.user_id', '${uid}', false);
      insert into kovanano_materials (id, code, name, density) values ('m1', 'NL1', 'Nước', 1);
      update kovanano_tanks set material_id = 'm1' where id = 't101';
      insert into kovanano_tx (id, tank_id, type, ts, qty_kg) values ('x1', 't101', 'refill', now(), 50);`);
    const [m] = await sql<{ updated_by: string }>(url, "select updated_by from kovanano_materials where id = 'm1'");
    expect(m.updated_by).toBe(uid);
    const [x] = await sql<{ created_by: string; inserted_at: Date }>(url, "select created_by, inserted_at from kovanano_tx where id = 'x1'");
    expect(x.created_by).toBe(uid);
    const audit = await sql<{ actor: string; table_name: string }>(url, "select actor, table_name from kovanano_audit where row_id in ('m1', 'x1')");
    expect(audit.length).toBe(2);
    expect(audit.every((a) => a.actor === uid)).toBe(true);

    // sửa bằng SQL (không có tài khoản): created_by giữ nguyên, updated_by trống
    await sql(url, "update kovanano_tx set note = 'sửa tay', created_by = null where id = 'x1'; update kovanano_tanks set name = 'Đổi' where id = 't102'");
    const [x2] = await sql<{ created_by: string; note: string }>(url, "select created_by, note from kovanano_tx where id = 'x1'");
    expect(x2).toEqual({ created_by: uid, note: 'sửa tay' });
    const [t] = await sql<{ updated_by: string | null }>(url, "select updated_by from kovanano_tanks where id = 't102'");
    expect(t.updated_by).toBeNull();

    const [{ at }] = await sql<{ at: Date }>(url, 'select now() as at');
    await new Promise((r) => setTimeout(r, 30));
    await sql(url, "delete from kovanano_tx; delete from kovanano_tanks where id = 't103'; update kovanano_settings set data = '{\"plantName\":\"X\"}' where id = 1");
    const [{ msg }] = await sql<{ msg: string }>(url, 'select kovanano_rollback_to($1) as msg', [at]);
    expect(msg).toMatch(/Đã đưa dữ liệu về/);
    expect(await sql(url, "select 1 from kovanano_tx where id = 'x1'")).toHaveLength(1);
    expect(await sql(url, "select 1 from kovanano_tanks where id = 't103'")).toHaveLength(1);
    const [{ data }] = await sql<{ data: Record<string, unknown> }>(url, 'select data from kovanano_settings where id = 1');
    expect(data.plantName).toBeUndefined();
  });

  it('không cho sửa migration đã chạy hoặc chèn migration vào giữa', async () => {
    const copy = tempDir();
    const list = loadMigrations(DIR);
    for (const m of list) writeFileSync(join(copy, m.name), m.sql);
    writeFileSync(join(copy, list[1].name), list[1].sql + '\n-- sửa sau khi chạy\n');
    await expect(applyMigrations(url, copy)).rejects.toThrow(/was changed/);
    writeFileSync(join(copy, list[1].name), list[1].sql);
    expect(await applyMigrations(url, copy)).toEqual([]);

    // đánh số giãn cách (010, 020, …) trên CSDL mới rồi thêm 025: số nhỏ hơn bản đã chạy → từ chối
    const spaced = tempDir();
    for (const m of list) writeFileSync(join(spaced, m.name.replace(/^\d+/, String(m.version * 10).padStart(3, '0'))), m.sql);
    const other = await createDatabase('kovanano_migrations_gap');
    expect(await applyMigrations(other, spaced)).toHaveLength(list.length);
    writeFileSync(join(spaced, '025_chen_giua.sql'), 'select 1;');
    await expect(applyMigrations(other, spaced)).rejects.toThrow(/inserted before/);
    expect(await sql(other, 'select 1 from kovanano_schema_migrations where version = 25')).toHaveLength(0);
  });

  it('lỗi kết nối không lộ chuỗi kết nối', async () => {
    const bad = 'postgresql://ai:mat-khau-bi-mat@127.0.0.1:1/khong_co?sslmode=disable';
    const err = await applyMigrations(bad, DIR).catch((e: Error) => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect(String((err as Error).message)).not.toMatch(/mat-khau-bi-mat/);
  });
});
