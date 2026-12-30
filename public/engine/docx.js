// Minimal .docx reader and writer with no libraries. Output uses native Word tracked changes and comments.
import { diffWords } from './redline.js';

const enc = new TextEncoder();
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const le = (n, bytes) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 255);

function zip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
    const meta = [...le(20, 2), ...le(0x800, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2), ...le(0, 2)];
    local.push(new Uint8Array([...le(0x04034b50, 4), ...meta]), n, d);
    central.push(new Uint8Array([...le(0x02014b50, 4), ...le(20, 2), ...meta, ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(offset, 4)]), n);
    offset += 30 + n.length + d.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0), count = Object.keys(files).length;
  const end = new Uint8Array([...le(0x06054b50, 4), ...le(0, 4), ...le(count, 2), ...le(count, 2), ...le(size, 4), ...le(offset, 4), ...le(0, 2)]);
  const parts = [...local, ...central, end];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const run = (t, bold, tag = 't') => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}${t.split('\n').map((part) => `<w:${tag} xml:space="preserve">${esc(part)}</w:${tag}>`).join('<w:br/>')}</w:r>`;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/**
 * @param original clauses as received
 * @param revised clauses after accepted edits
 * @param notes {clauseIndex: ["comment text", ...]}
 */
export function redlineDocx(original, revised, notes = {}, author = 'SecondRead', date = new Date().toISOString().slice(0, 19) + 'Z') {
  let id = 0;
  const comments = [];
  const meta = () => `w:id="${++id}" w:author="${esc(author)}" w:date="${date}"`;
  const paragraphs = original.map((c, i) => {
    const body = diffWords(c.body, revised[i].body).map(([op, t]) =>
      op === '=' ? run(t) : op === '+' ? `<w:ins ${meta()}>${run(t)}</w:ins>` : `<w:del ${meta()}>${run(t, false, 'delText')}</w:del>`).join('');
    let start = '', end = '';
    for (const note of notes[c.index] || []) {
      const n = comments.length;
      comments.push(`<w:comment w:id="${n}" w:author="${esc(author)}" w:date="${date}"><w:p>${run(note)}</w:p></w:comment>`);
      start += `<w:commentRangeStart w:id="${n}"/>`;
      end += `<w:commentRangeEnd w:id="${n}"/><w:r><w:commentReference w:id="${n}"/></w:r>`;
    }
    const head = c.heading ? run(c.heading + ' ', true) : '';
    return `<w:p><w:pPr><w:spacing w:after="200" w:line="276" w:lineRule="auto"/></w:pPr>${start}${head}${body}${end}</w:p>`;
  });
  return zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${paragraphs.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`,
    'word/comments.xml': `<?xml version="1.0" encoding="UTF-8"?><w:comments ${NS}>${comments.join('')}</w:comments>`,
  });
}

/** Read paragraph text from an uploaded .docx using the browser's built-in inflate. */
export async function docxText(buffer) {
  const b = new Uint8Array(buffer), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a .docx file');
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < v.getUint16(e + 10, true); i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    if (name === 'word/document.xml') {
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      let data = b.subarray(from, from + size);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      if (data.length > 5e6) throw new Error('Document is too large');
      const xml = new TextDecoder().decode(data);
      const entity = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
      return (xml.match(/<w:p(?: [^>]*[^\/>])?>[\s\S]*?<\/w:p>/g) || []).map((para) =>
        [...para.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br)\/>/g)].map((m) => (m[2] ? ' ' : m[1])).join('')
          .replace(/&(#x?[0-9a-f]+|\w+);/gi, (s, c) => (c[0] === '#' ? String.fromCodePoint(Number(c[1] === 'x' ? '0x' + c.slice(2) : c.slice(1))) : entity[c] ?? s))
      ).join('\n');
    }
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error('No document text found');
}
