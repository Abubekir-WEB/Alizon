import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from './csv';

describe('parseCsv', () => {
  it('reads quoted fields, doubled quotes and line breaks inside quotes', () => {
    const result = parseCsv('a,b,c\r\n"x, y","say ""hi""","two\nlines"\n');
    expect(result).toEqual({ ok: true, rows: [['a', 'b', 'c'], ['x, y', 'say "hi"', 'two\nlines']] });
  });

  it("skips Excel's byte order mark and empty lines, keeps empty fields", () => {
    expect(parseCsv('\uFEFFslug,price\n\nteff,120\n,\n')).toEqual({
      ok: true,
      rows: [['slug', 'price'], ['teff', '120'], ['', '']],
    });
  });

  it('reads ";" between fields when the header uses it', () => {
    expect(parseCsv('slug;price\nteff;1250,50\n')).toEqual({ ok: true, rows: [['slug', 'price'], ['teff', '1250,50']] });
  });

  it('keeps Amharic text', () => {
    expect(parseCsv('name_am\nጤፍ\n')).toEqual({ ok: true, rows: [['name_am'], ['ጤፍ']] });
  });

  it('refuses an unclosed quote and too many rows', () => {
    expect(parseCsv('a\n"open\n')).toEqual({ ok: false, problem: 'unclosed_quote' });
    expect(parseCsv('a\n1\n2\n3\n', 3)).toEqual({ ok: false, problem: 'too_many_rows' });
  });

  it('reads back what toCsv wrote, including text a spreadsheet would run as a formula', () => {
    const rows = [
      ['slug', 'name_en', 'aliases'],
      ['x', '=HYPERLINK("http://evil")', '+1, @me'],
      ['y', 'Line one\nline two', ' padded '],
    ];
    const csv = toCsv(rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).toContain(`"'+1, @me"`);
    expect(parseCsv(csv)).toEqual({ ok: true, rows });
  });

  it('keeps a leading apostrophe that does not protect a formula', () => {
    expect(parseCsv("name\n'Twas\n")).toEqual({ ok: true, rows: [['name'], ["'Twas"]] });
  });
});
