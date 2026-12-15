// Minimal reader for the legacy Excel .xls format (BIFF8 inside an OLE2 "compound file"), so LinkedIn's .xls
// exports can be imported without converting them first. Dependency-free; reads sheet names and cell values
// (text, numbers, formula results). Everything is bounds-checked: a damaged file throws a clear error.
import type { Sheet } from "./parse";

const FREE = 0xfffffffe;
const MAX_CELLS = 400_000;
const bad = () => new Error("Couldn't read that .xls file (it may be damaged). Re-download it, or Save As .xlsx or CSV in Excel.");

// ---------- OLE2 container ----------

function readOle(buf: Buffer): Buffer {
  if (buf.length < 512 || buf.readUInt32BE(0) !== 0xd0cf11e0) throw bad();
  const ss = 1 << buf.readUInt16LE(0x1e);
  const mss = 1 << buf.readUInt16LE(0x20);
  if (![512, 4096].includes(ss)) throw bad();
  const sector = (id: number) => {
    const off = (id + 1) * ss;
    if (id < 0 || off + ss > buf.length + ss) throw bad();
    return buf.subarray(off, Math.min(off + ss, buf.length));
  };

  // FAT: sector ids come from the header (first 109) and then the DIFAT chain.
  const fatIds: number[] = [];
  for (let i = 0; i < 109; i++) { const id = buf.readUInt32LE(0x4c + i * 4); if (id < FREE) fatIds.push(id); }
  let dif = buf.readUInt32LE(0x44);
  for (let n = buf.readUInt32LE(0x48), guard = 0; n > 0 && dif < FREE && guard < 10_000; n--, guard++) {
    const s = sector(dif);
    for (let i = 0; i < ss / 4 - 1; i++) { const id = s.readUInt32LE(i * 4); if (id < FREE) fatIds.push(id); }
    dif = s.readUInt32LE(ss - 4);
  }
  const fat: number[] = [];
  for (const id of fatIds) { const s = sector(id); for (let i = 0; i + 4 <= s.length; i += 4) fat.push(s.readUInt32LE(i)); }

  const chain = (start: number, table: number[], get: (id: number) => Buffer): Buffer => {
    const parts: Buffer[] = [];
    const seen = new Set<number>();
    for (let id = start; id < FREE; id = table[id] ?? FREE) {
      if (seen.has(id)) throw bad();
      seen.add(id);
      parts.push(get(id));
      if (parts.length > 200_000) throw bad();
    }
    return Buffer.concat(parts);
  };

  const dir = chain(buf.readUInt32LE(0x30), fat, sector);
  type Entry = { name: string; type: number; start: number; size: number };
  const entries: Entry[] = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const len = dir.readUInt16LE(o + 0x40);
    entries.push({ name: len >= 2 ? dir.toString("utf16le", o, o + len - 2) : "", type: dir.readUInt8(o + 0x42), start: dir.readUInt32LE(o + 0x74), size: dir.readUInt32LE(o + 0x78) });
  }
  const wb = entries.find((e) => e.type === 2 && (e.name === "Workbook" || e.name === "Book"));
  if (!wb) throw new Error("That .xls file has no workbook data (it may be password-protected or not a real Excel file).");

  const cutoff = buf.readUInt32LE(0x38);
  if (wb.size < cutoff) {
    const root = entries.find((e) => e.type === 5);
    if (!root) throw bad();
    const mini = chain(root.start, fat, sector);
    const miniFatBuf = chain(buf.readUInt32LE(0x3c), fat, sector);
    const miniFat: number[] = [];
    for (let i = 0; i + 4 <= miniFatBuf.length; i += 4) miniFat.push(miniFatBuf.readUInt32LE(i));
    return chain(wb.start, miniFat, (id) => mini.subarray(id * mss, id * mss + mss)).subarray(0, wb.size);
  }
  return chain(wb.start, fat, sector).subarray(0, wb.size);
}

// ---------- BIFF8 records ----------

type Rec = { id: number; start: number; data: Buffer };
function records(wb: Buffer): Rec[] {
  const out: Rec[] = [];
  for (let p = 0; p + 4 <= wb.length; ) {
    const id = wb.readUInt16LE(p), len = wb.readUInt16LE(p + 2);
    if (p + 4 + len > wb.length) break;
    out.push({ id, start: p, data: wb.subarray(p + 4, p + 4 + len) });
    p += 4 + len;
  }
  return out;
}

/** Reads across a record and its CONTINUE records, as the shared string table is split over several. */
class Chunks {
  ci = 0; pos = 0;
  private c: Buffer[];
  constructor(c: Buffer[]) { this.c = c; }
  private roll() { while (this.ci < this.c.length && this.pos >= this.c[this.ci].length) { this.ci++; this.pos = 0; } }
  get done() { this.roll(); return this.ci >= this.c.length; }
  u8() { this.roll(); if (this.ci >= this.c.length) throw bad(); return this.c[this.ci][this.pos++]; }
  u16() { const a = this.u8(); return a | (this.u8() << 8); }
  u32() { const a = this.u16(); return (a + this.u16() * 65536) >>> 0; }
  skip(n: number) { while (n > 0) { this.roll(); if (this.ci >= this.c.length) throw bad(); const k = Math.min(n, this.c[this.ci].length - this.pos); this.pos += k; n -= k; } }
  chars(n: number, wide: boolean): string {
    let s = "";
    while (n > 0) {
      if (this.pos >= (this.c[this.ci]?.length ?? 0)) {
        this.ci++; this.pos = 0;
        if (this.ci >= this.c.length) throw bad();
        wide = (this.c[this.ci][this.pos++] & 1) === 1; // a continued string restates its encoding
      }
      const chunk = this.c[this.ci];
      const unit = wide ? 2 : 1;
      const k = Math.min(n, Math.floor((chunk.length - this.pos) / unit));
      if (k <= 0) { this.pos = chunk.length; continue; }
      s += chunk.toString(wide ? "utf16le" : "latin1", this.pos, this.pos + k * unit);
      this.pos += k * unit; n -= k;
    }
    return s;
  }
}

function sharedStrings(chunks: Buffer[]): string[] {
  const r = new Chunks(chunks);
  r.skip(4); // total count
  const unique = r.u32();
  const out: string[] = [];
  for (let i = 0; i < unique && !r.done && out.length < 500_000; i++) {
    const cch = r.u16(), flags = r.u8();
    const wide = (flags & 1) === 1, ext = (flags & 4) === 4, rich = (flags & 8) === 8;
    const runs = rich ? r.u16() : 0;
    const extLen = ext ? r.u32() : 0;
    out.push(r.chars(cch, wide));
    if (runs) r.skip(runs * 4);
    if (extLen) r.skip(extLen);
  }
  return out;
}

function rk(v: number): number {
  let n: number;
  if (v & 2) n = v >> 2;
  else { const b = Buffer.alloc(8); b.writeUInt32LE((v & 0xfffffffc) >>> 0, 4); n = b.readDoubleLE(0); }
  return v & 1 ? n / 100 : n;
}
const numText = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 1e10) / 1e10) : "");

function shortString(d: Buffer, off: number): { text: string; end: number } {
  const cch = d.readUInt8(off), wide = (d.readUInt8(off + 1) & 1) === 1;
  const s = off + 2, n = cch * (wide ? 2 : 1);
  return { text: d.toString(wide ? "utf16le" : "latin1", s, s + n), end: s + n };
}

export function readXls(buf: Buffer): Sheet[] {
  const wb = readOle(buf);
  const recs = records(wb);

  let sst: string[] = [];
  const sheetsMeta: { name: string; offset: number }[] = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.id === 0x00fc) { // SST + its CONTINUE records
      const parts = [r.data];
      while (recs[i + 1]?.id === 0x003c) parts.push(recs[++i].data);
      sst = sharedStrings(parts);
    } else if (r.id === 0x0085 && r.data.length >= 8) { // BOUNDSHEET
      if (r.data.readUInt8(5) === 0) sheetsMeta.push({ name: shortString(r.data, 6).text, offset: r.data.readUInt32LE(0) });
    }
  }
  if (!sheetsMeta.length) throw bad();

  const byStart = new Map<number, number>();
  recs.forEach((r, i) => byStart.set(r.start, i));
  let cells = 0;
  const sheets: Sheet[] = [];

  for (const meta of sheetsMeta) {
    let i = byStart.get(meta.offset);
    if (i === undefined) continue;
    const grid = new Map<number, Map<number, string>>();
    const put = (row: number, col: number, v: string) => {
      if (v === "" || row > 100_000 || col > 2_000 || ++cells > MAX_CELLS) return;
      (grid.get(row) ?? grid.set(row, new Map()).get(row)!).set(col, v);
    };
    let depth = 0;
    let pending: { row: number; col: number } | null = null; // a formula whose text result arrives in a STRING record
    for (; i < recs.length; i++) {
      const { id, data: d } = recs[i];
      if (id === 0x0809) depth++;
      else if (id === 0x000a) { if (--depth <= 0) break; }
      else if (depth === 1) {
        if (id === 0x00fd && d.length >= 10) put(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? "");
        else if (id === 0x0203 && d.length >= 14) put(d.readUInt16LE(0), d.readUInt16LE(2), numText(d.readDoubleLE(6)));
        else if (id === 0x027e && d.length >= 10) put(d.readUInt16LE(0), d.readUInt16LE(2), numText(rk(d.readUInt32LE(6))));
        else if (id === 0x00bd && d.length >= 6) {
          const row = d.readUInt16LE(0), first = d.readUInt16LE(2);
          for (let o = 4, c = first; o + 6 <= d.length - 2; o += 6, c++) put(row, c, numText(rk(d.readUInt32LE(o + 2))));
        } else if (id === 0x0204 && d.length >= 9) { // LABEL (text stored in the cell itself)
          const cch = d.readUInt16LE(6), wide = (d.readUInt8(8) & 1) === 1;
          put(d.readUInt16LE(0), d.readUInt16LE(2), d.toString(wide ? "utf16le" : "latin1", 9, 9 + cch * (wide ? 2 : 1)));
        } else if (id === 0x0006 && d.length >= 14) { // FORMULA: number, or text in the next STRING record
          const row = d.readUInt16LE(0), col = d.readUInt16LE(2);
          if (d.readUInt16LE(12) === 0xffff && d.readUInt8(6) === 0) pending = { row, col };
          else if (d.readUInt16LE(12) !== 0xffff) put(row, col, numText(d.readDoubleLE(6)));
        } else if (id === 0x0207 && pending && d.length >= 3) { // STRING
          const cch = d.readUInt16LE(0), wide = (d.readUInt8(2) & 1) === 1;
          put(pending.row, pending.col, d.toString(wide ? "utf16le" : "latin1", 3, 3 + cch * (wide ? 2 : 1)));
          pending = null;
        }
      }
    }
    const maxRow = Math.max(-1, ...grid.keys());
    const rows: string[][] = [];
    for (let r = 0; r <= maxRow; r++) {
      const m = grid.get(r);
      const row: string[] = [];
      if (m) { const maxCol = Math.max(...m.keys()); for (let c = 0; c <= maxCol; c++) row.push(m.get(c) ?? ""); }
      rows.push(row);
    }
    sheets.push({ name: meta.name, rows });
  }
  if (!sheets.length) throw bad();
  return sheets;
}
