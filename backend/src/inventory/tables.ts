/**
 * Các cột được phép ghi qua API cho từng bảng (danh sách trắng) và cách tạo câu SQL ghi hàng loạt.
 * Cột do máy chủ quản lý (updated_at, updated_by, inserted_at, created_by) không ghi được từ trình duyệt.
 */
export type Kind = 'materials' | 'tanks' | 'tx';
export const KINDS: Kind[] = ['materials', 'tanks', 'tx'];

type ColumnType = 'text' | 'numeric' | 'boolean' | 'jsonb' | 'timestamptz' | 'bigint';

interface Column {
  type: ColumnType;
  /** Bắt buộc có giá trị (khác null) */
  required?: boolean;
  /** Giá trị mặc định (biểu thức SQL) khi trình duyệt không gửi hoặc gửi null */
  fallback?: string;
  /** jsonb phải là object */
  object?: boolean;
  /** Độ dài tối đa (ký tự) với cột chữ */
  max?: number;
}

export interface TableSpec {
  kind: Kind;
  table: string;
  label: string;
  columns: Record<string, Column>;
  /** Cột trả về khi đọc (gồm cột do máy chủ ghi) */
  select: string;
}

const NOTE = 2000;
const SHORT = 200;

export const TABLES: Record<Kind, TableSpec> = {
  materials: {
    kind: 'materials',
    table: 'kovanano_materials',
    label: 'nguyên liệu',
    columns: {
      id: { type: 'text', required: true, max: 64 },
      code: { type: 'text', required: true, max: 40 },
      name: { type: 'text', required: true, max: 160 },
      density: { type: 'numeric', required: true },
      lead_time_days: { type: 'numeric', fallback: '0' },
      safety_days: { type: 'numeric', fallback: '0' },
      note: { type: 'text', fallback: "''", max: NOTE },
      extra: { type: 'jsonb', fallback: "'{}'::jsonb", object: true },
    },
    select: 'id, code, name, density, lead_time_days, safety_days, note, extra, updated_at, updated_by',
  },
  tanks: {
    kind: 'tanks',
    table: 'kovanano_tanks',
    label: 'bồn',
    columns: {
      id: { type: 'text', required: true, max: 64 },
      code: { type: 'text', required: true, max: 40 },
      name: { type: 'text', fallback: "''", max: SHORT },
      material_id: { type: 'text', max: 64 },
      location: { type: 'text', fallback: "''", max: SHORT },
      note: { type: 'text', fallback: "''", max: NOTE },
      shape: { type: 'text', required: true, max: 20 },
      geometry: { type: 'jsonb', fallback: "'{}'::jsonb", object: true },
      max_fill_pct: { type: 'numeric', fallback: '95' },
      low_pct: { type: 'numeric', fallback: '20' },
      crit_pct: { type: 'numeric', fallback: '10' },
      dead_volume_l: { type: 'numeric', fallback: '0' },
      ref_height_mm: { type: 'numeric', fallback: '0' },
      extra: { type: 'jsonb', fallback: "'{}'::jsonb", object: true },
    },
    select:
      'id, code, name, material_id, location, note, shape, geometry, max_fill_pct, low_pct, crit_pct, dead_volume_l, ref_height_mm, extra, updated_at, updated_by',
  },
  tx: {
    kind: 'tx',
    table: 'kovanano_tx',
    label: 'giao dịch',
    columns: {
      id: { type: 'text', required: true, max: 64 },
      tank_id: { type: 'text', required: true, max: 64 },
      type: { type: 'text', required: true, max: 20 },
      ts: { type: 'timestamptz', required: true },
      qty_kg: { type: 'numeric' },
      qty_l: { type: 'numeric' },
      measured_kg: { type: 'numeric' },
      density: { type: 'numeric' },
      unit: { type: 'text', max: 20 },
      height_mm: { type: 'numeric' },
      volume_l: { type: 'numeric' },
      input: { type: 'jsonb' },
      material_id: { type: 'text', max: 64 },
      material_name: { type: 'text', max: SHORT },
      lot: { type: 'text', max: SHORT },
      supplier: { type: 'text', max: SHORT },
      doc_no: { type: 'text', max: SHORT },
      batch_no: { type: 'text', max: SHORT },
      product: { type: 'text', max: SHORT },
      reason: { type: 'text', max: NOTE },
      operator: { type: 'text', max: SHORT },
      note: { type: 'text', max: NOTE },
      created_ms: { type: 'bigint', fallback: '(floor(extract(epoch from clock_timestamp()) * 1000))::bigint' },
      extra: { type: 'jsonb', fallback: "'{}'::jsonb", object: true },
    },
    select:
      'id, tank_id, type, ts, qty_kg, qty_l, measured_kg, density, unit, height_mm, volume_l, input, material_id, material_name, lot, ' +
      'supplier, doc_no, batch_no, product, reason, operator, note, created_ms, extra, inserted_at, created_by',
  },
};

export type Row = Record<string, unknown>;

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Kiểm tra một dòng gửi lên; trả về lỗi (tiếng Việt) hoặc null */
export function rowProblem(spec: TableSpec, row: unknown, index: number): string | null {
  const where = `${spec.label} thứ ${index + 1}`;
  if (!isPlainObject(row)) return `Dữ liệu ${where} không hợp lệ.`;
  for (const key of Object.keys(row)) if (!spec.columns[key]) return `Cột "${key}" không có trong bảng ${spec.label}.`;
  for (const [name, col] of Object.entries(spec.columns)) {
    const v = row[name];
    if (v === undefined || v === null) {
      if (col.required) return `Thiếu "${name}" ở ${where}.`;
      continue;
    }
    switch (col.type) {
      case 'text':
        if (typeof v !== 'string') return `"${name}" ở ${where} phải là chữ.`;
        if (col.required && !v.trim()) return `"${name}" ở ${where} không được để trống.`;
        if (col.max && v.length > col.max) return `"${name}" ở ${where} dài quá ${col.max} ký tự.`;
        break;
      case 'numeric':
        if (typeof v !== 'number' || !Number.isFinite(v)) return `"${name}" ở ${where} phải là số.`;
        break;
      case 'bigint':
        if (typeof v !== 'number' || !Number.isSafeInteger(v)) return `"${name}" ở ${where} phải là số nguyên.`;
        break;
      case 'boolean':
        if (typeof v !== 'boolean') return `"${name}" ở ${where} phải là đúng/sai.`;
        break;
      case 'timestamptz':
        if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) return `"${name}" ở ${where} không phải thời điểm hợp lệ.`;
        break;
      case 'jsonb':
        if (col.object && !isPlainObject(v)) return `"${name}" ở ${where} phải là đối tượng JSON.`;
        break;
    }
  }
  return null;
}

/**
 * INSERT nhiều dòng một lần từ mảng JSON `source` (biểu thức jsonb: $1::jsonb hoặc giá trị chèn sẵn, xem DatabaseService.batch):
 * jsonb_to_recordset đổi từng phần tử thành bản ghi theo kiểu cột.
 * `upsert`: trùng id thì cập nhật (máy khác vừa sửa/xóa thì bản ghi của người lưu sau được giữ).
 */
export function insertSql(spec: TableSpec, upsert: boolean, source = '$1::jsonb'): string {
  const names = Object.keys(spec.columns);
  const record = names.map((n) => `${n} ${spec.columns[n].type}`).join(', ');
  const values = names.map((n) => (spec.columns[n].fallback ? `COALESCE(r.${n}, ${spec.columns[n].fallback})` : `r.${n}`)).join(', ');
  const conflict = upsert ? ` ON CONFLICT (id) DO UPDATE SET ${names.filter((n) => n !== 'id').map((n) => `${n} = excluded.${n}`).join(', ')}` : '';
  return `INSERT INTO public.${spec.table} (${names.join(', ')}) SELECT ${values} FROM jsonb_to_recordset(${source}) AS r(${record})${conflict} RETURNING ${spec.select}`;
}
