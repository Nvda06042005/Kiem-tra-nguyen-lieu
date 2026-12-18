import { escapeLiteral } from 'pg';
import { sqlText } from '../src/database/database.service';
import { createDatabase, describeDb, sql } from './harness';

/** Chuỗi dễ làm hỏng câu SQL: dấu nháy, gạch chéo ngược, dấu ;, $, chữ có dấu, emoji; thêm chuỗi ngẫu nhiên từ các ký tự đó */
function samples(): string[] {
  const list = [
    '', 'abc', "O'Brien", '\\', "\\'", "''", "a\\b'c", "E'x'", "'; DROP TABLE public.kovanano_tx; --", '$1 $$ $tag$',
    'nháy "kép"', 'xuống\ndòng\ttab', 'Tiếng Việt có dấu ✓ 😀', JSON.stringify({ a: "O'B\\n", b: ['x', "y'"], c: '\u0001' }),
  ];
  const alphabet = ["'", '\\', '"', ';', '$', 'E', 'a', ' ', '\n', 'ệ', '😀', '-'];
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let n = 0; n < 300; n += 1) list.push(Array.from({ length: 1 + Math.floor(rand() * 24) }, () => alphabet[Math.floor(rand() * alphabet.length)]).join(''));
  return list;
}

describe('sqlText — chèn chuỗi thẳng vào câu SQL', () => {
  it('cho kết quả giống hệt escapeLiteral của node-postgres', () => {
    for (const s of samples()) expect(sqlText(s)).toBe(escapeLiteral(s));
  });

  it('từ chối ký tự NUL', () => {
    expect(() => sqlText('a\0b')).toThrow();
  });
});

describeDb('sqlText trên PostgreSQL', () => {
  it('PostgreSQL đọc lại đúng nguyên văn, kể cả trong JSON', async () => {
    const url = await createDatabase('kovanano_sql_text');
    const list = samples();
    const text = list.map((s, i) => `SELECT ${i} AS i, ${sqlText(s)} AS v, (${sqlText(JSON.stringify({ s }))}::jsonb)->>'s' AS j`).join(' UNION ALL ');
    const rows = await sql<{ i: number; v: string; j: string }>(url, `${text} ORDER BY i`);
    expect(rows).toHaveLength(list.length);
    rows.forEach((r) => {
      expect(r.v).toBe(list[r.i]);
      expect(r.j).toBe(list[r.i]);
    });
  });
});
