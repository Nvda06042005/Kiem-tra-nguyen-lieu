import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { applyMigrations, loadMigrations, migrationStatus, MigrationError, validateSql } from '../src/database/migrator';
import { createDatabase, describeDb, sql } from './harness';

const DIR = resolve(__dirname, '..', '..', 'database', 'migrations');

describe('kiểm tra file migration (không cần cơ sở dữ liệu)', () => {
  it('đọc đủ file theo thứ tự, checksum ổn định với CRLF', () => {
    const list = loadMigrations(DIR);
    expect(list.map((m) => m.version)).toEqual(list.map((_, i) => i + 1));
    expect(list[0].name).toBe('001_core_tables.sql');
    const copy = mkdtempSync(join(tmpdir(), 'kovanano_mig_'));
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

  it('cơ sở dữ liệu mới: tạo bảng, 34 bồn mặc định kèm loại bồn; chạy lại không đổi gì', async () => {
    const first = await applyMigrations(url, DIR);
    expect(first).toHaveLength(loadMigrations(DIR).length);
    expect(await applyMigrations(url, DIR)).toEqual([]);
    expect((await migrationStatus(url, DIR)).every((m) => m.applied)).toBe(true);

    const tanks = await sql<{ id: string; code: string; name: string; shape: string; geometry: Record<string, unknown>; extra: Record<string, unknown> }>(
      url, 'select id, code, name, shape, geometry, extra from kovanano_tanks order by code',
    );
    expect(tanks).toHaveLength(34); // 26 bồn 101–126 (005) + 205–208, 218, 219 (006) + 214, 215 (008)
    const codes = tanks.map((t) => t.code);
    expect(codes).toContain('101');
    expect(codes).toContain('FM112');
    expect(codes).toContain('FM124');
    expect(codes).toContain('FM126');
    expect(codes).not.toContain('112');
    const t101 = tanks.find((t) => t.code === '101')!;
    expect(t101).toMatchObject({ id: 't101', name: 'Bồn 101', shape: 'vcyl' });
    expect(t101.geometry).toEqual({ D: 1200, H: 1500, L: 2000, W: 1000, bottom: 'flat', coneH: 300, coneD: 0, dishZ: 0, heads: 'flat', headZ: 0, table: [] });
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
    expect(t218).toMatchObject({ id: 't218', name: 'Bồn 218', shape: 'vcyl', geometry: t101.geometry });
    expect(t218.extra).toMatchObject({ models: ['7m3'], createdAt: expect.any(Number) });
    expect(models('219')).toEqual(['7m3']);
    // 008: bồn 214, 215 (nhóm chất rắn tính theo mã ở trang web) — kích thước mặc định, chưa chọn hình bồn
    for (const code of ['214', '215']) {
      const t = tanks.find((x) => x.code === code)!;
      expect(t).toMatchObject({ id: 't' + code, name: 'Bồn ' + code, shape: 'vcyl', geometry: t101.geometry });
      expect(t.extra).toEqual({ createdAt: expect.any(Number), updatedAt: expect.any(Number) });
    }

    const cols = await sql<{ column_name: string }>(url, "select column_name from information_schema.columns where table_name = 'kovanano_tx'");
    expect(cols.map((c) => c.column_name)).not.toContain('demo');
    const rls = await sql<{ relname: string; relrowsecurity: boolean }>(
      url, "select relname, relrowsecurity from pg_class where relname like 'kovanano\\_%' and relkind = 'r'",
    );
    expect(rls.length).toBeGreaterThanOrEqual(7);
    expect(rls.every((r) => r.relrowsecurity)).toBe(true);
  });

  it('006 trên cơ sở dữ liệu đang dùng: giữ loại bồn đã chọn, nhận bồn đã đổi mã, không tạo trùng bồn đã có', async () => {
    const upTo5 = mkdtempSync(join(tmpdir(), 'kovanano_mig_'));
    for (const m of loadMigrations(DIR).filter((x) => x.version <= 5)) writeFileSync(join(upTo5, m.name), m.sql);
    const db = await createDatabase('kovanano_migrations_006');
    expect(await applyMigrations(db, upTo5)).toHaveLength(5);
    await sql(db, `
      update kovanano_tanks set code = '112' where code = 'FM112';
      update kovanano_tanks set extra = extra || '{"models": ["tote"]}' where code = '101';
      insert into kovanano_tanks (id, code, shape) values ('tu205', '205', 'hcyl');`);
    expect(await applyMigrations(db, DIR)).toEqual(loadMigrations(DIR).filter((x) => x.version >= 6).map((x) => x.name));
    const tanks = await sql<{ id: string; code: string; shape: string; extra: { models?: string[] } }>(db, 'select id, code, shape, extra from kovanano_tanks');
    const by = (code: string) => tanks.find((t) => t.code === code)!;
    expect(tanks).toHaveLength(34);
    expect(by('101').extra.models).toEqual(['tote']);
    expect(by('112').extra.models).toEqual(['6m3']);
    expect(by('205')).toMatchObject({ id: 'tu205', shape: 'hcyl' });
    expect(by('205').extra.models).toBeUndefined();
    expect(by('206').extra.models).toEqual(['14m3']);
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
    const copy = mkdtempSync(join(tmpdir(), 'kovanano_mig_'));
    const list = loadMigrations(DIR);
    for (const m of list) writeFileSync(join(copy, m.name), m.sql);
    writeFileSync(join(copy, list[1].name), list[1].sql + '\n-- sửa sau khi chạy\n');
    await expect(applyMigrations(url, copy)).rejects.toThrow(/was changed/);
    writeFileSync(join(copy, list[1].name), list[1].sql);
    expect(await applyMigrations(url, copy)).toEqual([]);

    // đánh số giãn cách (010, 020, …) trên CSDL mới rồi thêm 025: số nhỏ hơn bản đã chạy → từ chối
    const spaced = mkdtempSync(join(tmpdir(), 'kovanano_mig_'));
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
