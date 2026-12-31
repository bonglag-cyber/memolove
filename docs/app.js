/* ==========================================================================
 * 간단문서함 v1.0.0 — 오프라인 문서 뷰어·편집기 프론트엔드
 *
 *  · 안드로이드 APK  : Java 네이티브 브리지(window.AndroidDocs) 와 통신
 *                      (Java ZIP/XML/OLE2/PdfRenderer 코덱 · SAF 파일 열기/저장)
 *  · 웹(docs/) 배포   : 같은 UI + 아래 WebCodec(JS 오프라인 파서)으로 단독 동작
 *                      (ZIP 읽기/쓰기 · HWPX/DOCX/XLSX/HWP5 파서 · CP949 감지)
 *  · 외부 CDN·네트워크 요청 없음 — 파일은 모두 이 기기(브라우저) 안에서만 처리한다.
 * ========================================================================== */
(function () {
  'use strict';

  /* ======================================================================
   * 0. 공통 유틸
   * ====================================================================== */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const NATIVE = !!(window.AndroidDocs && typeof window.AndroidDocs.getAppInfo === 'function');

  const FORMAT_LABEL = { hwpx: 'HWPX', hwp: 'HWP', docx: 'DOCX', xlsx: 'XLSX', csv: 'CSV', pdf: 'PDF', txt: 'TXT', md: 'MD' };
  const FONT_STEPS = [
    { name: '작게', px: 15 },
    { name: '보통', px: 17 },
    { name: '크게', px: 20 },
    { name: '아주 크게', px: 24 }
  ];

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const y = new Date(now.getTime() - 86400000);
    const yesterday = d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate();
    const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (sameDay) return '오늘 ' + hm;
    if (yesterday) return '어제 ' + hm;
    if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm;
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '. ' + hm;
  }

  let toastTimer = null;
  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2600);
  }

  function show(el) { if (el) el.classList.remove('hidden'); }
  function hide(el) { if (el) el.classList.add('hidden'); }

  function isVisible(el) { return !!el && !el.classList.contains('hidden'); }

  function extOf(name) {
    const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }
  function baseName(name) {
    const s = String(name || '문서');
    return s.replace(/\.[^.]+$/, '') || '문서';
  }

  /* ======================================================================
   * 1. WebCodec — 브라우저 단독(웹 배포)용 오프라인 문서 파서·저장기
   *    ZIP(STORED 쓰기 · deflate-raw 읽기) · XML DOM · CP949 감지 · HWPX · DOCX · XLSX · HWP5
   * ====================================================================== */
  const WebCodec = (function () {
    const encoder = new TextEncoder();
    let crcTable = null;

    function crc32(u8) {
      if (!crcTable) {
        crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
          let c = n;
          for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
          crcTable[n] = c >>> 0;
        }
      }
      let crc = 0xFFFFFFFF;
      for (let i = 0; i < u8.length; i++) crc = crcTable[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
      return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    // ---------------------------------------------------------- ZIP 읽기
    function readZipDirectory(u8) {
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      let eocd = -1;
      const min = Math.max(0, u8.length - 65557);
      for (let i = u8.length - 22; i >= min; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new Error('ZIP 구조를 찾지 못했습니다.');
      const total = dv.getUint16(eocd + 10, true);
      const cdOffset = dv.getUint32(eocd + 16, true);
      const dec = new TextDecoder('utf-8');
      const list = [];
      let p = cdOffset;
      for (let n = 0; n < total; n++) {
        if (dv.getUint32(p, true) !== 0x02014b50) break;
        const method = dv.getUint16(p + 10, true);
        const compSize = dv.getUint32(p + 20, true);
        const uncompSize = dv.getUint32(p + 24, true);
        const nameLen = dv.getUint16(p + 28, true);
        const extraLen = dv.getUint16(p + 30, true);
        const commentLen = dv.getUint16(p + 32, true);
        const localOffset = dv.getUint32(p + 42, true);
        const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
        list.push({ name, method, compSize, uncompSize, localOffset });
        p += 46 + nameLen + extraLen + commentLen;
      }
      return list;
    }

    async function inflateRaw(data) {
      if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 압축 해제(DecompressionStream)를 지원하지 않습니다.');
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([data]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function inflateZlib(data) {
      const ds = new DecompressionStream('deflate');
      const stream = new Blob([data]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    async function extractEntry(u8, dv, e) {
      const p = e.localOffset;
      if (dv.getUint32(p, true) !== 0x04034b50) throw new Error('ZIP 로컬 헤더 오류: ' + e.name);
      const nameLen = dv.getUint16(p + 26, true);
      const extraLen = dv.getUint16(p + 28, true);
      const start = p + 30 + nameLen + extraLen;
      const comp = u8.subarray(start, start + e.compSize);
      if (e.method === 0) return comp.slice();
      if (e.method === 8) return await inflateRaw(comp);
      throw new Error('지원하지 않는 ZIP 압축 방식(' + e.method + '): ' + e.name);
    }

    /** ZIP 전체를 읽어 [{name, data:Uint8Array}] 로 돌려준다(엔트리 순서 보존). */
    async function readZip(bytes) {
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const dir = readZipDirectory(u8);
      const out = [];
      for (const e of dir) {
        out.push({ name: e.name, data: await extractEntry(u8, dv, e) });
      }
      return out;
    }

    // ---------------------------------------------------------- ZIP 쓰기 (모두 STORED)
    function writeZip(entries) {
      const chunks = [];
      const central = [];
      let offset = 0;
      const now = new Date();
      const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
      const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
      for (const e of entries) {
        const data = e.data instanceof Uint8Array ? e.data : new Uint8Array(e.data);
        const nameBytes = encoder.encode(e.name);
        const crc = crc32(data);
        const lh = new Uint8Array(30 + nameBytes.length);
        const dv = new DataView(lh.buffer);
        dv.setUint32(0, 0x04034b50, true);
        dv.setUint16(4, 20, true);
        dv.setUint16(6, 0x0800, true);
        dv.setUint16(8, 0, true); // STORED
        dv.setUint16(10, dosTime, true);
        dv.setUint16(12, dosDate, true);
        dv.setUint32(14, crc, true);
        dv.setUint32(18, data.length, true);
        dv.setUint32(22, data.length, true);
        dv.setUint16(26, nameBytes.length, true);
        dv.setUint16(28, 0, true);
        lh.set(nameBytes, 30);
        chunks.push(lh, data);
        const ch = new Uint8Array(46 + nameBytes.length);
        const cdv = new DataView(ch.buffer);
        cdv.setUint32(0, 0x02014b50, true);
        cdv.setUint16(4, 20, true);
        cdv.setUint16(6, 20, true);
        cdv.setUint16(8, 0x0800, true);
        cdv.setUint16(10, 0, true);
        cdv.setUint16(12, dosTime, true);
        cdv.setUint16(14, dosDate, true);
        cdv.setUint32(16, crc, true);
        cdv.setUint32(20, data.length, true);
        cdv.setUint32(24, data.length, true);
        cdv.setUint16(28, nameBytes.length, true);
        cdv.setUint32(42, offset, true);
        ch.set(nameBytes, 46);
        central.push(ch);
        offset += lh.length + data.length;
      }
      let cdSize = 0;
      for (const c of central) cdSize += c.length;
      const eocd = new Uint8Array(22);
      const edv = new DataView(eocd.buffer);
      edv.setUint32(0, 0x06054b50, true);
      edv.setUint16(8, entries.length, true);
      edv.setUint16(10, entries.length, true);
      edv.setUint32(12, cdSize, true);
      edv.setUint32(16, offset, true);
      const out = new Uint8Array(offset + cdSize + 22);
      let p = 0;
      for (const c of chunks) { out.set(c, p); p += c.length; }
      for (const c of central) { out.set(c, p); p += c.length; }
      out.set(eocd, p);
      return out;
    }

    function zipFind(entries, name) {
      for (const e of entries) if (e.name === name) return e;
      return null;
    }
    function zipPut(entries, name, data) {
      const e = zipFind(entries, name);
      if (e) e.data = data; else entries.push({ name, data });
    }

    // ---------------------------------------------------------- 텍스트 인코딩
    function detectEncoding(u8) {
      if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) return 'UTF-8(BOM)';
      if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) return 'UTF-16LE';
      if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) return 'UTF-16BE';
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(u8);
        return 'UTF-8';
      } catch (e) {
        return 'EUC-KR(CP949)';
      }
    }

    function decodeText(u8) {
      const enc = detectEncoding(u8);
      try {
        if (enc === 'UTF-8(BOM)') return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: enc };
        if (enc === 'UTF-16LE') return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: enc };
        if (enc === 'UTF-16BE') return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: enc };
        if (enc === 'EUC-KR(CP949)') return { text: new TextDecoder('euc-kr').decode(u8), encoding: enc };
        return { text: new TextDecoder('utf-8').decode(u8), encoding: enc };
      } catch (e) {
        return { text: new TextDecoder('utf-8').decode(u8), encoding: 'UTF-8' };
      }
    }

    let cp949Map = null;
    function cp949EncodeMap() {
      if (cp949Map) return cp949Map;
      const dec = new TextDecoder('euc-kr');
      const map = new Map();
      for (let b = 0x80; b <= 0xFF; b++) {
        const ch = dec.decode(new Uint8Array([b]));
        if (ch.length === 1 && ch !== '\uFFFD' && !map.has(ch)) map.set(ch, [b]);
      }
      for (let lead = 0x81; lead <= 0xFE; lead++) {
        for (let trail = 0x41; trail <= 0xFE; trail++) {
          if (trail >= 0x5B && trail <= 0x60) continue;
          if (trail === 0x7F) continue;
          const ch = dec.decode(new Uint8Array([lead, trail]));
          if (ch.length === 1 && ch !== '\uFFFD' && !map.has(ch)) map.set(ch, [lead, trail]);
        }
      }
      cp949Map = map;
      return map;
    }

    /** enc: 'UTF-8' | 'UTF-8BOM' | 'EUC-KR' */
    function encodeText(text, enc) {
      let e = String(enc || 'UTF-8').toUpperCase();
      if (e === 'UTF-8BOM') {
        const body = encoder.encode(text);
        const out = new Uint8Array(body.length + 3);
        out[0] = 0xEF; out[1] = 0xBB; out[2] = 0xBF;
        out.set(body, 3);
        return out;
      }
      if (e === 'EUC-KR' || e.indexOf('949') >= 0) {
        const map = cp949EncodeMap();
        const bytes = [];
        for (const ch of text) {
          const cp = ch.codePointAt(0);
          if (cp < 0x80) { bytes.push(cp); continue; }
          const m = map.get(ch);
          if (m) { for (const b of m) bytes.push(b); } else bytes.push(0x3F);
        }
        return new Uint8Array(bytes);
      }
      return encoder.encode(text);
    }

    function normalizeEncoding(enc) {
      if (!enc) return 'UTF-8';
      const e = String(enc).toUpperCase();
      if (e.indexOf('BOM') >= 0) return 'UTF-8BOM';
      if (e.indexOf('949') >= 0 || e.indexOf('EUC') >= 0 || e.indexOf('KOR') >= 0) return 'EUC-KR';
      return 'UTF-8';
    }

    function encodingToDisplay(enc) {
      const n = normalizeEncoding(enc);
      if (n === 'UTF-8BOM') return 'UTF-8(BOM)';
      if (n === 'EUC-KR') return 'EUC-KR(CP949)';
      return 'UTF-8';
    }

    // ---------------------------------------------------------- XML 도우미
    function parseXml(u8) {
      const text = new TextDecoder('utf-8').decode(u8);
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      const err = doc.getElementsByTagName('parsererror');
      if (err && err.length) throw new Error('XML을 해석하지 못했습니다.');
      return doc;
    }
    function localName(n) {
      if (n.localName) return n.localName;
      const s = n.nodeName || '';
      const i = s.indexOf(':');
      return i >= 0 ? s.substring(i + 1) : s;
    }
    function kids(el, local) {
      const out = [];
      if (!el) return out;
      for (let n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1 && (!local || localName(n) === local)) out.push(n);
      }
      return out;
    }
    function firstChild(el, local) {
      if (!el) return null;
      for (let n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1 && localName(n) === local) return n;
      }
      return null;
    }
    function byLocal(root, local) {
      if (!root) return [];
      return Array.from(root.getElementsByTagNameNS('*', local));
    }
    function firstByLocal(root, local) {
      const l = byLocal(root, local);
      return l.length ? l[0] : null;
    }
    function esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function ser(el) { return new XMLSerializer().serializeToString(el); }
    function directText(el) {
      let s = '';
      if (!el) return s;
      for (let n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3 || n.nodeType === 4) s += n.nodeValue;
      }
      return s;
    }

    // ---------------------------------------------------------- HWPX (OWPML)
    const HPX = 'http://www.hancom.co.kr/hwpml/2011/paragraph';

    function hwpxRootStartTag(xmlText) {
      const p = xmlText.indexOf('?>');
      const start = xmlText.indexOf('<', p >= 0 ? p + 2 : 0);
      const end = xmlText.indexOf('>', start);
      if (start < 0 || end < 0) return '<hs:sec xmlns:hp="' + HPX + '" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">';
      return xmlText.substring(start, end + 1);
    }

    function hwpxCollectT(t, sb) {
      for (let n = t.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3 || n.nodeType === 4) sb.push(n.nodeValue);
        else if (n.nodeType === 1) {
          const ln = localName(n);
          if (ln === 'lineBreak') sb.push('\n');
          else if (ln === 'tab') sb.push('\t');
        }
      }
    }

    function hwpxRunText(p, sb) {
      for (const run of kids(p, 'run')) {
        for (const ch of kids(run, null)) {
          const ln = localName(ch);
          if (ln === 't') hwpxCollectT(ch, sb);
          else if (ln === 'lineBreak') sb.push('\n');
          else if (ln === 'tab') sb.push('\t');
          else if (ln === 'ctrl' || ln === 'secPr') { /* 설정 */ }
          else if (ln === 'tbl') { /* 표는 표 블록으로 따로 읽는다 */ }
          else {
            for (const t of byLocal(ch, 't')) hwpxCollectT(t, sb);
          }
        }
      }
    }

    function hwpxHasText(run) {
      return byLocal(run, 't').length > 0 || byLocal(run, 'lineBreak').length > 0 || byLocal(run, 'tab').length > 0;
    }

    function parseHwpx(zipEntries) {
      const secs = [];
      for (const e of zipEntries) {
        const m = /^Contents\/section(\d+)\.xml$/.exec(e.name);
        if (m) secs.push({ n: parseInt(m[1], 10), e });
      }
      if (!secs.length) throw new Error('한글(.hwpx) 문서가 아닙니다: 본문(section0.xml)이 없습니다.');
      secs.sort((a, b) => a.n - b.n);
      const sectionNames = [];
      const nsHeaders = [];
      const blocks = [];
      let secPrefix = '';
      secs.forEach((s, si) => {
        sectionNames.push(s.e.name);
        const xmlText = new TextDecoder('utf-8').decode(s.e.data);
        nsHeaders.push(hwpxRootStartTag(xmlText));
        const dom = parseXml(s.e.data);
        const root = dom.documentElement;
        const paras = kids(root, 'p');
        paras.forEach((p, pi) => {
          if (si === 0 && pi === 0) {
            let pre = '';
            for (const run of kids(p, 'run')) {
              if (hwpxHasText(run)) break;
              if (byLocal(run, 'secPr').length || byLocal(run, 'ctrl').length) pre += ser(run);
              else break;
            }
            secPrefix = pre;
          }
          const ppr = p.getAttribute('paraPrIDRef') || '0';
          const runs = kids(p, 'run');
          const cpr = runs.length ? (runs[0].getAttribute('charPrIDRef') || '0') : '0';
          const sb = [];
          hwpxRunText(p, sb);
          const text = sb.join('');
          const tbls = [];
          for (const run of kids(p, 'run')) {
            for (const ch of kids(run, null)) if (localName(ch) === 'tbl') tbls.push(ch);
          }
          if (text.length > 0 || tbls.length === 0) {
            blocks.push({ type: 'p', text: text, ppr: ppr, cpr: cpr });
          }
          for (const tbl of tbls) blocks.push(parseHwpxTable(tbl));
        });
      });
      return {
        doc: { kind: 'blocks', blocks: blocks },
        ctx: { kind: 'hwpx', sectionNames: sectionNames, nsHeaders: nsHeaders, secPrefix: secPrefix }
      };
    }

    function parseHwpxTable(tbl) {
      let rowCnt = parseInt(tbl.getAttribute('rowCnt') || '0', 10) || 0;
      let colCnt = parseInt(tbl.getAttribute('colCnt') || '0', 10) || 0;
      const bf = tbl.getAttribute('borderFillIDRef') || '2';
      const szEl = firstChild(tbl, 'sz');
      const width = szEl ? (parseInt(szEl.getAttribute('width') || '41952', 10) || 41952) : 41952;
      const cells = [];
      let maxR = rowCnt, maxC = colCnt, seqRow = 0;
      const colWidths = new Array(Math.max(colCnt, 1)).fill(0);
      for (const tr of kids(tbl, 'tr')) {
        let seqC = 0;
        for (const tc of kids(tr, 'tc')) {
          let r = seqRow, c = seqC, rs = 1, cs = 1;
          const addr = firstChild(tc, 'cellAddr');
          if (addr) {
            r = parseInt(addr.getAttribute('rowAddr') || r, 10);
            c = parseInt(addr.getAttribute('colAddr') || c, 10);
          }
          const span = firstChild(tc, 'cellSpan');
          if (span) {
            rs = parseInt(span.getAttribute('rowSpan') || '1', 10) || 1;
            cs = parseInt(span.getAttribute('colSpan') || '1', 10) || 1;
          }
          let w = 0;
          const csz = firstChild(tc, 'cellSz');
          if (csz) w = parseInt(csz.getAttribute('width') || '0', 10) || 0;
          if (seqRow === 0 && c < colWidths.length && w > 0) colWidths[c] = w;
          const sb = [];
          const sub = firstChild(tc, 'subList');
          if (sub) {
            const ps = kids(sub, 'p');
            ps.forEach((pp, i) => { if (i > 0) sb.push('\n'); hwpxRunText(pp, sb); });
          } else {
            hwpxRunText(tc, sb);
          }
          cells.push({ r: r, c: c, rs: rs, cs: cs, text: sb.join(''), w: w });
          maxR = Math.max(maxR, r + rs);
          maxC = Math.max(maxC, c + cs);
          seqC = c + cs;
        }
        seqRow = seqRow + 1;
      }
      if (maxR <= 0) maxR = 1;
      if (maxC <= 0) maxC = 1;
      const rows = [];
      for (let r = 0; r < maxR; r++) rows.push(new Array(maxC).fill(''));
      const spans = [];
      for (const cell of cells) {
        if (cell.r >= 0 && cell.r < maxR && cell.c >= 0 && cell.c < maxC) rows[cell.r][cell.c] = cell.text;
        if (cell.rs > 1 || cell.cs > 1) spans.push({ r: cell.r, c: cell.c, rs: cell.rs, cs: cell.cs });
      }
      const out = { type: 'table', rows: rows, spans: spans, bf: bf, width: width };
      if (colWidths.some(w => w > 0)) out.colWidths = colWidths;
      return out;
    }

    function hwpxTextXml(text) {
      let s = '<hp:t>';
      const str = String(text == null ? '' : text);
      for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (c === '\n') s += '<hp:lineBreak/>';
        else if (c === '\t') s += '<hp:tab width="0" leader="0" type="1"/>';
        else if (c === '&') s += '&amp;';
        else if (c === '<') s += '&lt;';
        else if (c === '>') s += '&gt;';
        else if (c === '"') s += '&quot;';
        else if (str.charCodeAt(i) >= 0x20) s += c;
      }
      return s + '</hp:t>';
    }

    function buildHwpxSection(ctx, blocks) {
      const out = [];
      const ns0 = (ctx.nsHeaders && ctx.nsHeaders.length) ? ctx.nsHeaders[0] : '<hs:sec>';
      out.push(ns0);
      let id = 0;
      const nextId = () => id++;
      let prefixLeft = ctx.secPrefix || '';
      const list = blocks || [];
      if (!list.length) {
        out.push('<hp:p id="' + nextId() + '" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' + prefixLeft + '</hp:p>');
      }
      list.forEach((b, i) => {
        if (b.type === 'table') {
          out.push('<hp:p id="' + nextId() + '" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">');
          if (prefixLeft) { out.push(prefixLeft); prefixLeft = ''; }
          out.push('<hp:run charPrIDRef="0">');
          out.push(buildHwpxTable(b, nextId));
          out.push('</hp:run></hp:p>');
        } else {
          const text = b.text == null ? '' : String(b.text);
          out.push('<hp:p id="' + nextId() + '" paraPrIDRef="' + esc(b.ppr || '0') + '" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">');
          if (prefixLeft) { out.push(prefixLeft); prefixLeft = ''; }
          if (text.length > 0) {
            out.push('<hp:run charPrIDRef="' + esc(b.cpr || '0') + '">' + hwpxTextXml(text) + '</hp:run>');
          } else if (i === 0) {
            out.push('<hp:run charPrIDRef="' + esc(b.cpr || '0') + '"><hp:t></hp:t></hp:run>');
          }
          out.push('</hp:p>');
        }
      });
      out.push('</hs:sec>');
      return out.join('');
    }

    function buildHwpxTable(block, nextId) {
      const rows = block.rows || [];
      const rowCnt = rows.length;
      let colCnt = 1;
      for (const r of rows) if (r && r.length > colCnt) colCnt = r.length;
      let width = block.width || 41952;
      if (width <= 0) width = 41952;
      const bf = block.bf || '2';
      const cw = [];
      let sumW = 0;
      for (let c = 0; c < colCnt; c++) {
        let w = (block.colWidths && block.colWidths[c]) ? Number(block.colWidths[c]) : 0;
        if (!(w > 0)) w = Math.floor(width / colCnt);
        cw.push(w);
        sumW += w;
      }
      const rowH = 1282;
      const covered = [];
      for (let r = 0; r < rowCnt; r++) covered.push(new Array(colCnt).fill(false));
      const spanMap = {};
      for (const sp of (block.spans || [])) {
        let r = sp.r | 0, c = sp.c | 0;
        let rs = Math.max(1, sp.rs | 0), cs = Math.max(1, sp.cs | 0);
        if (r < 0 || c < 0 || r >= rowCnt || c >= colCnt) continue;
        rs = Math.min(rs, rowCnt - r);
        cs = Math.min(cs, colCnt - c);
        if (rs <= 1 && cs <= 1) continue;
        spanMap[r + ':' + c] = [rs, cs];
        for (let rr = r; rr < r + rs; rr++) {
          for (let cc = c; cc < c + cs; cc++) if (rr !== r || cc !== c) covered[rr][cc] = true;
        }
      }
      const out = [];
      out.push('<hp:tbl id="' + nextId() + '" zOrder="0" numberingType="NONE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="' + rowCnt + '" colCnt="' + colCnt + '" cellSpacing="0" borderFillIDRef="' + esc(bf) + '" noAdjust="0">');
      out.push('<hp:sz width="' + (sumW > 0 ? sumW : width) + '" widthRelTo="ABSOLUTE" height="' + (rowH * rowCnt) + '" heightRelTo="ABSOLUTE" protect="0"/>');
      out.push('<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="0" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>');
      out.push('<hp:outMargin left="283" right="283" top="283" bottom="283"/>');
      out.push('<hp:inMargin left="510" right="510" top="141" bottom="141"/>');
      for (let r = 0; r < rowCnt; r++) {
        out.push('<hp:tr>');
        const row = rows[r] || [];
        for (let c = 0; c < colCnt; c++) {
          if (covered[r][c]) continue;
          const sp = spanMap[r + ':' + c];
          const rs = sp ? sp[0] : 1;
          const cs = sp ? sp[1] : 1;
          let cellW = 0;
          for (let cc = c; cc < Math.min(colCnt, c + cs); cc++) cellW += cw[cc];
          const text = row[c] == null ? '' : String(row[c]);
          out.push('<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="' + esc(bf) + '">');
          out.push('<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">');
          for (const line of text.split('\n')) {
            out.push('<hp:p id="' + nextId() + '" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">' + hwpxTextXml(line) + '</hp:run></hp:p>');
          }
          out.push('</hp:subList>');
          out.push('<hp:cellAddr colAddr="' + c + '" rowAddr="' + r + '"/>');
          out.push('<hp:cellSpan colSpan="' + cs + '" rowSpan="' + rs + '"/>');
          out.push('<hp:cellSz width="' + cellW + '" height="' + (rowH * rs) + '"/>');
          out.push('<hp:cellMargin left="510" right="510" top="141" bottom="141"/>');
          out.push('</hp:tc>');
        }
        out.push('</hp:tr>');
      }
      out.push('</hp:tbl>');
      return out.join('');
    }

    async function saveHwpx(originalBytes, ctx, blocks) {
      const entries = await readZip(originalBytes);
      const sec0 = buildHwpxSection(ctx, blocks);
      zipPut(entries, ctx.sectionNames[0], encoder.encode(sec0));
      for (let s = 1; s < ctx.sectionNames.length; s++) {
        const ns = (ctx.nsHeaders && ctx.nsHeaders[s]) ? ctx.nsHeaders[s] : ctx.nsHeaders[0];
        zipPut(entries, ctx.sectionNames[s], encoder.encode(ns + '<hp:p id="0" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"/></hs:sec>'));
      }
      // mimetype 이 항상 첫 엔트리(무압축 STORED) — 원본 순서를 그대로 쓴다
      const mt = zipFind(entries, 'mimetype');
      if (mt) {
        const rest = entries.filter(e => e.name !== 'mimetype');
        return writeZip([mt].concat(rest));
      }
      return writeZip(entries);
    }

    // ---------------------------------------------------------- DOCX (OOXML)
    function docxParaText(el, sb) {
      for (const ch of kids(el, null)) {
        const ln = localName(ch);
        if (ln === 't') sb.push(directText(ch));
        else if (ln === 'tab') sb.push('\t');
        else if (ln === 'br' || ln === 'cr') sb.push('\n');
        else if (ln === 'delText' || ln === 'instrText' || ln === 'pPr' || ln === 'rPr' || ln === 'sectPr') { /* skip */ }
        else if (ln === 'p' || ln === 'tbl') { /* skip nested */ }
        else docxParaText(ch, sb);
      }
    }

    function parseDocxTable(tbl) {
      const trs = kids(tbl, 'tr');
      const tblGrid = firstChild(tbl, 'tblGrid');
      let gridCols = tblGrid ? kids(tblGrid, 'gridCol').length : 0;
      const raws = [];
      let maxC = gridCols;
      let r = 0;
      for (const tr of trs) {
        let c = 0;
        for (const tc of kids(tr, 'tc')) {
          let cs = 1, vm = 0;
          const tcPr = firstChild(tc, 'tcPr');
          if (tcPr) {
            const gs = firstChild(tcPr, 'gridSpan');
            if (gs) cs = Math.max(1, parseInt(gs.getAttribute('w:val') || '1', 10) || 1);
            const v = firstChild(tcPr, 'vMerge');
            if (v) {
              const val = v.getAttribute('w:val');
              vm = (val === 'restart') ? 1 : 2;
            }
          }
          const sb = [];
          const ps = kids(tc, 'p');
          ps.forEach((pp, i) => { if (i > 0) sb.push('\n'); docxParaText(pp, sb); });
          raws.push({ r: r, c: c, cs: cs, vm: vm, text: sb.join('') });
          c += cs;
          maxC = Math.max(maxC, c);
        }
        r++;
      }
      const rowCnt = Math.max(1, trs.length);
      const colCnt = Math.max(1, maxC);
      const rows = [];
      for (let i = 0; i < rowCnt; i++) rows.push(new Array(colCnt).fill(''));
      const spans = [];
      for (const rc of raws) {
        if (rc.vm === 2) continue;
        let rs = 1;
        if (rc.vm === 1) {
          for (let k = 1; rc.r + k < rowCnt; k++) {
            const found = raws.some(o => o.r === rc.r + k && o.c === rc.c && o.vm === 2);
            if (found) rs++; else break;
          }
        }
        if (rc.r < rowCnt && rc.c < colCnt) rows[rc.r][rc.c] = rc.text;
        if (rs > 1 || rc.cs > 1) spans.push({ r: rc.r, c: rc.c, rs: rs, cs: rc.cs });
      }
      return { type: 'table', rows: rows, spans: spans };
    }

    function parseDocx(zipEntries) {
      const docEntry = zipFind(zipEntries, 'word/document.xml');
      if (!docEntry) throw new Error('워드(.docx) 문서가 아닙니다: word/document.xml 이 없습니다.');
      const dom = parseXml(docEntry.data);
      const root = dom.documentElement;
      const body = firstChild(root, 'body');
      if (!body) throw new Error('워드 본문(<w:body>)을 찾을 수 없습니다.');
      const blocks = [];
      let sectPr = '';
      for (const el of kids(body, null)) {
        const ln = localName(el);
        if (ln === 'p') {
          const pPrEl = firstChild(el, 'pPr');
          const sb = [];
          docxParaText(el, sb);
          const b = { type: 'p', text: sb.join('') };
          if (pPrEl) b.pprXml = ser(pPrEl);
          blocks.push(b);
        } else if (ln === 'tbl') {
          blocks.push(parseDocxTable(el));
        } else if (ln === 'sectPr') {
          sectPr = ser(el);
        }
      }
      return { doc: { kind: 'blocks', blocks: blocks }, ctx: { kind: 'docx', sectPr: sectPr } };
    }

    function docxRunText(text) {
      let s = '';
      const str = String(text == null ? '' : text);
      for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (c === '\n') s += '</w:t><w:br/><w:t xml:space="preserve">';
        else if (c === '\t') s += '</w:t><w:tab/><w:t xml:space="preserve">';
        else if (c === '&') s += '&amp;';
        else if (c === '<') s += '&lt;';
        else if (c === '>') s += '&gt;';
        else if (str.charCodeAt(i) >= 0x20) s += c;
      }
      return s;
    }

    function buildDocxTable(block) {
      const rows = block.rows || [];
      const rowCnt = Math.max(1, rows.length);
      let colCnt = 1;
      for (const r of rows) if (r && r.length > colCnt) colCnt = r.length;
      const gridW = Math.max(1200, Math.floor(9000 / colCnt));
      const covered = [];
      const cont = [];
      for (let r = 0; r < rowCnt; r++) { covered.push(new Array(colCnt).fill(false)); cont.push(new Array(colCnt).fill(false)); }
      const spanMap = {};
      for (const sp of (block.spans || [])) {
        let r = sp.r | 0, c = sp.c | 0;
        let rs = Math.max(1, sp.rs | 0), cs = Math.max(1, sp.cs | 0);
        if (r < 0 || c < 0 || r >= rowCnt || c >= colCnt) continue;
        rs = Math.min(rs, rowCnt - r);
        cs = Math.min(cs, colCnt - c);
        if (rs <= 1 && cs <= 1) continue;
        spanMap[r + ':' + c] = [rs, cs];
        for (let rr = r; rr < r + rs; rr++) {
          for (let cc = c; cc < c + cs; cc++) {
            if (rr !== r || cc !== c) {
              covered[rr][cc] = true;
              if (cc === c) cont[rr][cc] = true;
            }
          }
        }
      }
      const out = [];
      out.push('<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>');
      for (const e of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
        out.push('<w:' + e + ' w:val="single" w:sz="4" w:space="0" w:color="8C9A7B"/>');
      }
      out.push('</w:tblBorders></w:tblPr><w:tblGrid>');
      for (let c = 0; c < colCnt; c++) out.push('<w:gridCol w:w="' + gridW + '"/>');
      out.push('</w:tblGrid>');
      for (let r = 0; r < rowCnt; r++) {
        out.push('<w:tr>');
        const row = rows[r] || [];
        for (let c = 0; c < colCnt; c++) {
          if (covered[r][c]) {
            if (cont[r][c]) out.push('<w:tc><w:tcPr><w:tcW w:w="' + gridW + '" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>');
            continue;
          }
          const sp = spanMap[r + ':' + c];
          const rs = sp ? sp[0] : 1;
          const cs = sp ? sp[1] : 1;
          out.push('<w:tc><w:tcPr><w:tcW w:w="' + (gridW * cs) + '" w:type="dxa"/>');
          if (cs > 1) out.push('<w:gridSpan w:val="' + cs + '"/>');
          if (rs > 1) out.push('<w:vMerge w:val="restart"/>');
          out.push('</w:tcPr><w:p>');
          const text = row[c] == null ? '' : String(row[c]);
          if (text.length > 0) out.push('<w:r><w:t xml:space="preserve">' + docxRunText(text) + '</w:t></w:r>');
          out.push('</w:p></w:tc>');
        }
        out.push('</w:tr>');
      }
      out.push('</w:tbl>');
      return out.join('');
    }

    async function saveDocx(originalBytes, ctx, blocks) {
      const entries = await readZip(originalBytes);
      const docEntry = zipFind(entries, 'word/document.xml');
      if (!docEntry) throw new Error('워드(.docx) 문서가 아닙니다: word/document.xml 이 없습니다.');
      const xml = new TextDecoder('utf-8').decode(docEntry.data);
      let bodyIdx = -1;
      let from = 0;
      while (true) {
        const idx = xml.indexOf('<w:body', from);
        if (idx < 0) break;
        const next = xml.charAt(idx + 7);
        if (next === '>' || next === ' ' || next === '/' || next === '\n' || next === '\r' || next === '\t') { bodyIdx = idx; break; }
        from = idx + 1;
      }
      if (bodyIdx < 0) throw new Error('워드 본문(<w:body>)을 찾을 수 없습니다.');
      const openEnd = xml.indexOf('>', bodyIdx);
      const selfClosing = openEnd > 0 && xml.charAt(openEnd - 1) === '/';
      const closeIdx = xml.indexOf('</w:body>', openEnd);
      let prefix, suffix;
      if (selfClosing) {
        prefix = xml.substring(0, bodyIdx) + xml.substring(bodyIdx, openEnd - 1) + '>';
        suffix = '</w:body>' + (closeIdx >= 0 ? xml.substring(closeIdx + '</w:body>'.length) : '');
      } else {
        prefix = xml.substring(0, openEnd + 1);
        suffix = closeIdx >= 0 ? xml.substring(closeIdx) : '</w:body></w:document>';
      }
      const inner = [];
      const list = blocks || [];
      if (!list.length) inner.push('<w:p/>');
      let lastWasTable = false;
      list.forEach((b) => {
        if (b.type === 'table') { inner.push(buildDocxTable(b)); lastWasTable = true; }
        else {
          const text = b.text == null ? '' : String(b.text);
          inner.push('<w:p>' + (b.pprXml || '') + (text.length > 0 ? '<w:r><w:t xml:space="preserve">' + docxRunText(text) + '</w:t></w:r>' : '') + '</w:p>');
          lastWasTable = false;
        }
      });
      if (lastWasTable) inner.push('<w:p/>');
      if (ctx.sectPr) inner.push(ctx.sectPr);
      zipPut(entries, 'word/document.xml', encoder.encode(prefix + inner.join('') + suffix));
      return writeZip(entries);
    }

    // ---------------------------------------------------------- XLSX (OOXML)
    function colLetter(c) {
      let s = '';
      let n = c + 1;
      while (n > 0) {
        const rem = (n - 1) % 26;
        s = String.fromCharCode(65 + rem) + s;
        n = Math.floor((n - 1) / 26);
      }
      return s;
    }

    function sharedStringOf(si) {
      let s = '';
      for (const ch of kids(si, null)) {
        const ln = localName(ch);
        if (ln === 't') s += directText(ch);
        else if (ln === 'r') for (const t of kids(ch, 't')) s += directText(t);
      }
      return s;
    }

    function parseXlsxSheet(u8, shared) {
      const dom = parseXml(u8);
      const sheetData = firstByLocal(dom.documentElement, 'sheetData');
      let maxR = 0, maxC = 0;
      const pos = [], vals = [];
      if (sheetData) {
        let seqRow = 0;
        for (const row of kids(sheetData, 'row')) {
          let r = parseInt(row.getAttribute('r') || '0', 10);
          r = r > 0 ? r - 1 : seqRow;
          seqRow = r + 1;
          let seqCol = 0;
          for (const c of kids(row, 'c')) {
            const ref = c.getAttribute('r');
            let col = seqCol;
            if (ref) {
              let ci = 0, k = 0;
              while (k < ref.length && /[A-Za-z]/.test(ref.charAt(k))) {
                ci = ci * 26 + (ref.toUpperCase().charCodeAt(k) - 64);
                k++;
              }
              col = ci - 1;
            }
            seqCol = col + 1;
            const t = c.getAttribute('t') || 'n';
            let v = '';
            if (t === 's') {
              const vEl = firstChild(c, 'v');
              const idx = vEl ? parseInt(directText(vEl).trim(), 10) : NaN;
              if (!isNaN(idx) && idx >= 0 && idx < shared.length) v = shared[idx];
            } else if (t === 'inlineStr') {
              const is = firstChild(c, 'is');
              if (is) {
                let s = '';
                for (const tt of byLocal(is, 't')) s += directText(tt);
                v = s;
              }
            } else if (t === 'b') {
              const vEl = firstChild(c, 'v');
              v = vEl && directText(vEl).trim() === '1' ? 'TRUE' : 'FALSE';
            } else {
              const vEl = firstChild(c, 'v');
              v = vEl ? directText(vEl) : '';
            }
            if (r < 0 || col < 0 || r >= 2000 || col >= 100) continue;
            pos.push([r, col]);
            vals.push(v);
            if (v) { maxR = Math.max(maxR, r); maxC = Math.max(maxC, col); }
          }
        }
      }
      const rowsN = Math.max(1, maxR + 1);
      const colsN = Math.max(1, maxC + 1);
      const rows = [];
      for (let r = 0; r < rowsN; r++) rows.push(new Array(colsN).fill(''));
      for (let i = 0; i < pos.length; i++) {
        const [r, c] = pos[i];
        if (r < rowsN && c < colsN && vals[i]) rows[r][c] = vals[i];
      }
      return rows;
    }

    function parseXlsx(zipEntries) {
      const wbEntry = zipFind(zipEntries, 'xl/workbook.xml');
      if (!wbEntry) throw new Error('엑셀(.xlsx) 문서가 아닙니다: xl/workbook.xml 이 없습니다.');
      const rels = {};
      const relEntry = zipFind(zipEntries, 'xl/_rels/workbook.xml.rels');
      if (relEntry) {
        const rd = parseXml(relEntry.data);
        for (const rel of byLocal(rd.documentElement, 'Relationship')) {
          const id = rel.getAttribute('Id'), target = rel.getAttribute('Target');
          if (id && target) rels[id] = target;
        }
      }
      const shared = [];
      const ssEntry = zipFind(zipEntries, 'xl/sharedStrings.xml');
      if (ssEntry) {
        const sd = parseXml(ssEntry.data);
        for (const si of kids(sd.documentElement, 'si')) shared.push(sharedStringOf(si));
      }
      const wd = parseXml(wbEntry.data);
      const dec = new TextDecoder('utf-8');
      const sheets = [];
      const sheetPaths = [];
      for (const sh of byLocal(wd.documentElement, 'sheet')) {
        const name = sh.getAttribute('name') || '시트';
        let rid = null;
        for (const a of Array.from(sh.attributes)) {
          if ((a.name === 'r:id' || /:id$/.test(a.name) || a.name === 'id') && /^rId/.test(a.value)) { rid = a.value; break; }
        }
        let path = rid ? rels[rid] : null;
        if (!path) continue;
        if (path.charAt(0) === '/') path = path.substring(1);
        else if (path.indexOf('xl/') !== 0) path = 'xl/' + path;
        const se = zipFind(zipEntries, path);
        if (!se) continue;
        sheets.push({ name: name, rows: parseXlsxSheet(se.data, shared) });
        sheetPaths.push({ name: name, path: path });
      }
      if (!sheets.length) throw new Error('엑셀 문서에서 시트를 찾지 못했습니다.');
      return { doc: { kind: 'sheets', sheets: sheets }, ctx: { kind: 'xlsx', sheetPaths: sheetPaths } };
    }

    async function saveXlsx(originalBytes, ctx, sheets) {
      const entries = await readZip(originalBytes);
      const dec = new TextDecoder('utf-8'), enc = new TextEncoder();
      const numRe = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
      for (let i = 0; i < ctx.sheetPaths.length && sheets && i < sheets.length; i++) {
        const sp = ctx.sheetPaths[i];
        const se = zipFind(entries, sp.path);
        if (!se) continue;
        const sheet = sheets[i];
        const rows = (sheet && sheet.rows) || [];
        let xml = dec.decode(se.data);
        const dataParts = [];
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r] || [];
          const cells = [];
          for (let c = 0; c < row.length; c++) {
            const v = row[c] == null ? '' : String(row[c]);
            if (!v) continue;
            const ref = colLetter(c) + (r + 1);
            if (numRe.test(v) && v.length < 16) cells.push('<c r="' + ref + '"><v>' + v + '</v></c>');
            else cells.push('<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>');
          }
          if (cells.length) dataParts.push('<row r="' + (r + 1) + '">' + cells.join('') + '</row>');
        }
        const data = dataParts.join('');
        // <sheetData> 교체
        let idx = -1;
        let from = 0;
        while (true) {
          const k = xml.indexOf('sheetData', from);
          if (k < 0) break;
          const before = k > 0 ? xml.charAt(k - 1) : ' ';
          if (before === '<' || before === ':') {
            const lt = xml.lastIndexOf('<', k);
            const after = xml.charAt(k + 9);
            if (after === '>' || after === ' ' || after === '/' || after === '\n' || after === '\r' || after === '\t') { idx = lt; break; }
          }
          from = k + 1;
        }
        if (idx >= 0) {
          const openEnd = xml.indexOf('>', idx);
          const selfClosing = xml.charAt(openEnd - 1) === '/';
          if (selfClosing) {
            xml = xml.substring(0, idx) + '<sheetData>' + data + '</sheetData>' + xml.substring(openEnd + 1);
          } else {
            let ne = idx + 1;
            while (ne < xml.length && ' \t\n\r>'.indexOf(xml.charAt(ne)) < 0) ne++;
            const qName = xml.substring(idx + 1, ne);
            const close = xml.indexOf('</' + qName, openEnd);
            if (close >= 0) {
              const closeEnd = xml.indexOf('>', close);
              xml = xml.substring(0, openEnd + 1) + data + '</' + qName + '>' + xml.substring(closeEnd + 1);
            }
          }
        }
        // dimension 갱신
        const dIdx = xml.indexOf('<dimension');
        if (dIdx >= 0) {
          const dEnd = xml.indexOf('>', dIdx);
          const tag = xml.substring(dIdx, dEnd + 1);
          let lastRow = 1, lastCol = 1;
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r] || [];
            for (let c = 0; c < row.length; c++) {
              if (row[c] != null && String(row[c]) !== '') { lastRow = Math.max(lastRow, r + 1); lastCol = Math.max(lastCol, c + 1); }
            }
          }
          const ref = 'A1:' + colLetter(lastCol - 1) + lastRow;
          const newTag = /ref="[^"]*"/.test(tag) ? tag.replace(/ref="[^"]*"/, 'ref="' + ref + '"') : tag;
          xml = xml.substring(0, dIdx) + newTag + xml.substring(dEnd + 1);
        }
        zipPut(entries, sp.path, enc.encode(xml));
      }
      return writeZip(entries);
    }

    // ---------------------------------------------------------- HWP 5.0 (CFB + deflate + 레코드)
    function cfbStreams(u8) {
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const magic = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
      for (let i = 0; i < 8; i++) if (u8[i] !== magic[i]) throw new Error('한글(.hwp) 5.0 바이너리 문서가 아닙니다.');
      const secShift = dv.getUint16(30, true), miniShift = dv.getUint16(32, true);
      const secSize = 1 << secShift, miniSize = 1 << miniShift;
      const numFat = dv.getUint32(44, true);
      const dirStart = dv.getUint32(48, true);
      const miniCutoff = dv.getUint32(56, true);
      const miniFatStart = dv.getUint32(60, true);
      const numMiniFat = dv.getUint32(64, true);
      const difatStart = dv.getUint32(68, true);
      const numDifat = dv.getUint32(72, true);
      const MAXREG = 0xFFFFFFFA;
      const ENDOFCHAIN = 0xFFFFFFFE, FREESECT = 0xFFFFFFFF;
      const difat = [];
      for (let i = 0; i < 109; i++) difat.push(dv.getUint32(76 + i * 4, true));
      let nt = difatStart, guard = 0;
      while (nt < MAXREG && nt !== ENDOFCHAIN && nt !== FREESECT && guard++ < numDifat + 8) {
        const off = (nt + 1) * secSize;
        const cnt = secSize / 4;
        for (let i = 0; i < cnt - 1; i++) difat.push(dv.getUint32(off + i * 4, true));
        nt = dv.getUint32(off + (cnt - 1) * 4, true);
      }
      const fat = [];
      const per = secSize / 4;
      for (let i = 0; i < numFat && i < difat.length; i++) {
        const s = difat[i];
        if (s >= MAXREG) continue;
        const off = (s + 1) * secSize;
        for (let k = 0; k < per; k++) fat.push(dv.getUint32(off + k * 4, true));
      }
      function chain(start, table) {
        const out = [];
        let cur = start, g = 0;
        while (cur < MAXREG && cur < table.length && g++ < table.length + 8) { out.push(cur); cur = table[cur]; }
        return out;
      }
      function readChain(start, size) {
        const parts = [];
        let total = 0;
        for (const s of chain(start, fat)) {
          const off = (s + 1) * secSize;
          if (off >= u8.length) break;
          const len = Math.min(secSize, u8.length - off);
          parts.push(u8.subarray(off, off + len));
          total += len;
        }
        const out = new Uint8Array(total);
        let p = 0;
        for (const part of parts) { out.set(part, p); p += part.length; }
        return (size >= 0 && size < out.length) ? out.subarray(0, size) : out;
      }
      const dirBytes = readChain(dirStart, -1);
      const count = Math.floor(dirBytes.length / 128);
      if (!count) throw new Error('CFB 디렉터리가 비어 있습니다.');
      const ddv = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
      const names = [], types = [], starts = [], sizes = [], lefts = [], rights = [], kidsArr = [];
      const nameDec = new TextDecoder('utf-16le');
      for (let i = 0; i < count; i++) {
        const o = i * 128;
        const nlen = ddv.getUint16(o + 64, true);
        const clen = Math.max(0, Math.min(64, nlen - 2));
        names.push(nameDec.decode(dirBytes.subarray(o, o + clen)));
        types.push(dirBytes[o + 66]);
        lefts.push(ddv.getUint32(o + 68, true));
        rights.push(ddv.getUint32(o + 72, true));
        kidsArr.push(ddv.getUint32(o + 76, true));
        starts.push(ddv.getUint32(o + 116, true));
        sizes.push(ddv.getUint32(o + 120, true) + ddv.getUint32(o + 124, true) * 4294967296);
      }
      const miniStream = starts[0] < MAXREG ? readChain(starts[0], sizes[0]) : new Uint8Array(0);
      const miniFat = [];
      if (numMiniFat > 0 && miniFatStart < MAXREG) {
        const mfb = readChain(miniFatStart, numMiniFat * secSize);
        const mdv = new DataView(mfb.buffer, mfb.byteOffset, mfb.byteLength);
        for (let k = 0; k + 3 < mfb.length; k += 4) miniFat.push(mdv.getUint32(k, true));
      }
      function readMini(start, size) {
        const parts = [];
        let total = 0;
        for (const s of chain(start, miniFat)) {
          const off = s * miniSize;
          if (off >= miniStream.length) break;
          const len = Math.min(miniSize, miniStream.length - off);
          parts.push(miniStream.subarray(off, off + len));
          total += len;
        }
        const out = new Uint8Array(total);
        let p = 0;
        for (const part of parts) { out.set(part, p); p += part.length; }
        return (size >= 0 && size < out.length) ? out.subarray(0, size) : out;
      }
      const streams = {};
      const seen = new Array(count).fill(false);
      function walk(idx, prefix) {
        if (idx >= count || seen[idx]) return;
        seen[idx] = true;
        walk(lefts[idx], prefix);
        walk(rights[idx], prefix);
        if (types[idx] === 1) walk(kidsArr[idx], prefix + names[idx] + '/');
        else if (types[idx] === 2) {
          const sz = sizes[idx];
          streams[prefix + names[idx]] = sz < miniCutoff ? readMini(starts[idx], sz) : readChain(starts[idx], sz);
        }
      }
      walk(kidsArr[0], '');
      return streams;
    }

    function hwp5ExtractText(payload) {
      const words = Math.floor(payload.length / 2);
      const out = [];
      let i = 0;
      while (i < words) {
        const c = payload[i * 2] | (payload[i * 2 + 1] << 8);
        if (c === 0x000D) break;
        if (c === 0x000A) { out.push('\n'); i++; continue; }
        if (c === 0x0000) { i++; continue; }
        if (c < 0x0020) {
          if (c >= 24) {
            if (c === 24) out.push('-');
            else if (c === 30 || c === 31) out.push(' ');
            i += 1;
          } else {
            if (c === 9) out.push('\t');
            i += 8;
          }
          continue;
        }
        out.push(String.fromCharCode(c));
        i++;
      }
      return out.join('');
    }

    async function parseHwp5(u8) {
      const streams = cfbStreams(u8);
      const fh = streams['FileHeader'];
      if (!fh || fh.length < 40) throw new Error('HWP FileHeader 스트림이 없습니다.');
      let sig = '';
      for (let i = 0; i < 32 && i < fh.length; i++) if (fh[i]) sig += String.fromCharCode(fh[i]);
      if (sig.indexOf('HWP Document File') !== 0) throw new Error('HWP 서명이 아닙니다.');
      const fdv = new DataView(fh.buffer, fh.byteOffset, fh.byteLength);
      const ver = fdv.getUint32(32, true);
      const flags = fdv.getUint32(36, true);
      const compressed = (flags & 1) === 1;
      const names = Object.keys(streams).filter(n => n.indexOf('BodyText/Section') === 0)
        .sort((a, b) => parseInt(a.substring(16), 10) - parseInt(b.substring(16), 10));
      if (!names.length) throw new Error('HWP 본문(BodyText) 스트림이 없습니다.');
      const blocks = [];
      for (const nm of names) {
        const raw = streams[nm];
        let body = raw;
        if (compressed) {
          try { body = await inflateRaw(raw); }
          catch (e) {
            try { body = await inflateZlib(raw); } catch (e2) { body = null; }
          }
          if (!body) throw new Error('HWP 본문 압축을 풀지 못했습니다.');
        }
        const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
        let p = 0;
        while (p + 4 <= body.length) {
          const h = dv.getUint32(p, true);
          p += 4;
          const tag = h & 0x3FF;
          let size = (h >>> 20) & 0xFFF;
          if (size === 0xFFF) { if (p + 4 > body.length) break; size = dv.getUint32(p, true); p += 4; }
          if (p + size > body.length) break;
          if (tag === 67) {
            const text = hwp5ExtractText(body.subarray(p, p + size));
            if (text) blocks.push({ type: 'p', text: text, ppr: '0', cpr: '0' });
          }
          p += size;
        }
      }
      const version = [(ver >>> 24) & 0xFF, (ver >>> 16) & 0xFF, (ver >>> 8) & 0xFF, ver & 0xFF].join('.');
      return {
        doc: { kind: 'blocks', blocks: blocks },
        ctx: { kind: 'hwp5', version: version, compressed: compressed }
      };
    }

    // ---------------------------------------------------------- CSV
    function parseCsv(text) {
      const rows = [];
      if (text && text.charCodeAt(0) === 0xFEFF) text = text.substring(1);
      let row = [], cell = '', inQuotes = false, i = 0;
      const n = text ? text.length : 0;
      while (i < n) {
        const c = text.charAt(i);
        if (inQuotes) {
          if (c === '"') {
            if (text.charAt(i + 1) === '"') { cell += '"'; i += 2; continue; }
            inQuotes = false; i++; continue;
          }
          cell += c; i++; continue;
        }
        if (c === '"' && cell.length === 0) { inQuotes = true; i++; continue; }
        if (c === ',') { row.push(cell); cell = ''; i++; continue; }
        if (c === '\r' || c === '\n') {
          row.push(cell); cell = '';
          rows.push(row); row = [];
          if (c === '\r' && text.charAt(i + 1) === '\n') i += 2; else i++;
          continue;
        }
        cell += c; i++;
      }
      if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
      return rows;
    }

    function serializeCsv(rows) {
      const out = [];
      for (const row of (rows || [])) {
        const cells = (row || []).map(v => {
          const s = v == null ? '' : String(v);
          return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        });
        out.push(cells.join(','));
      }
      return out.join('\r\n') + (out.length ? '\r\n' : '');
    }

    // ---------------------------------------------------------- 형식 판별·열기·저장
    function formatFromName(name) {
      const ext = extOf(name);
      if (ext === 'markdown') return 'md';
      if (ext === 'text') return 'txt';
      if (ext === 'tsv') return 'csv';
      if (['hwpx', 'hwp', 'docx', 'xlsx', 'csv', 'pdf', 'txt', 'md'].indexOf(ext) >= 0) return ext;
      return null;
    }

    function detectFormat(name, u8) {
      const byName = formatFromName(name);
      if (u8 && u8.length >= 8) {
        if (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) return 'pdf';
        if (u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) return 'hwp';
      }
      if (byName) return byName;
      return 'txt';
    }

    function mimeOf(format) {
      switch (format) {
        case 'hwpx': return 'application/hwp+zip';
        case 'hwp': return 'application/x-hwp';
        case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        case 'csv': return 'text/csv';
        case 'pdf': return 'application/pdf';
        case 'md': return 'text/markdown';
        default: return 'text/plain';
      }
    }

    async function openDocument(name, bytes) {
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const format = detectFormat(name, u8);
      const out = { format: format, editable: !(format === 'hwp' || format === 'pdf'), doc: null, ctx: null };
      if (format === 'hwpx' || format === 'docx' || format === 'xlsx') {
        const zipEntries = await readZip(u8);
        let r;
        if (format === 'hwpx') r = parseHwpx(zipEntries);
        else if (format === 'docx') r = parseDocx(zipEntries);
        else r = parseXlsx(zipEntries);
        out.doc = r.doc;
        out.ctx = r.ctx;
      } else if (format === 'hwp') {
        const r = await parseHwp5(u8);
        out.doc = r.doc;
        out.ctx = r.ctx;
        out.hwpVersion = r.ctx.version;
      } else if (format === 'csv') {
        const d = decodeText(u8);
        out.encoding = d.encoding;
        out.doc = { kind: 'sheets', sheets: [{ name: 'CSV', rows: parseCsv(d.text) }] };
        out.ctx = { kind: 'csv' };
      } else if (format === 'pdf') {
        out.doc = { kind: 'pdf' };
        out.ctx = { kind: 'pdf' };
      } else {
        const d = decodeText(u8);
        out.encoding = d.encoding;
        out.doc = { kind: 'text', text: d.text };
        out.ctx = { kind: 'text', format: format };
      }
      return out;
    }

    /** format: 'hwpx'|'docx'|'xlsx'|'csv'|'txt'|'md' */
    async function saveDocument(session, content, format, encoding) {
      const fmt = format || session.format;
      if (fmt === 'hwpx') return saveHwpx(session.original, session.ctx, content.blocks || []);
      if (fmt === 'docx') return saveDocx(session.original, session.ctx, content.blocks || []);
      if (fmt === 'xlsx') return saveXlsx(session.original, session.ctx, content.sheets || []);
      if (fmt === 'csv') {
        const rows = (content.sheets && content.sheets[0] && content.sheets[0].rows) || [];
        return encodeText(serializeCsv(rows), normalizeEncoding(encoding));
      }
      return encodeText(content.text == null ? '' : String(content.text), normalizeEncoding(encoding));
    }

    async function blocksToHwpx(templateBytes, blocks) {
      const entries = await readZip(templateBytes);
      const parsed = parseHwpx(entries);
      const clean = (blocks || []).filter(b => b && b.type === 'p' && b.text).map(b => ({ type: 'p', text: b.text, ppr: '0', cpr: '0' }));
      return saveHwpx(templateBytes, parsed.ctx, clean);
    }

    function blocksToText(blocks) {
      const out = [];
      for (const b of (blocks || [])) {
        if (b && b.type === 'p' && b.text) out.push(b.text);
      }
      return out.join('\n') + (out.length ? '\n' : '');
    }

    return {
      readZip, writeZip, decodeText, encodeText, normalizeEncoding, encodingToDisplay, detectEncoding,
      openDocument, saveDocument, blocksToHwpx, blocksToText, parseCsv, serializeCsv, mimeOf, formatFromName,
      parseHwpx, parseDocx, parseXlsx, parseHwp5, saveHwpx, saveDocx, saveXlsx, colLetter
    };
  })();

  /* ======================================================================
   * 2. 엔진 — 네이티브(AndroidDocs) / 웹(WebCodec) 공통 인터페이스
   * ====================================================================== */
  let pendingOpen = null;
  let pendingSave = null;
  let pendingPdf = null;
  let pendingNotice = null;

  const NativeEngine = {
    platform: 'android',
    async init() {
      try { window.AndroidDocs.appReady(); } catch (e) { /* ignore */ }
    },
    getAppInfo() {
      try { return JSON.parse(window.AndroidDocs.getAppInfo()); } catch (e) { return { name: '간단문서함', version: '1.0.0' }; }
    },
    async getRecents() {
      try {
        const r = JSON.parse(window.AndroidDocs.getRecents());
        return (r && r.items) || [];
      } catch (e) { return []; }
    },
    async removeRecent(id) { try { window.AndroidDocs.removeRecent(id); } catch (e) { /* ignore */ } },
    async clearRecents() { try { window.AndroidDocs.clearRecents(); } catch (e) { /* ignore */ } },
    pickDocument() {
      return new Promise((resolve) => {
        pendingOpen = resolve;
        try { window.AndroidDocs.pickDocument(); } catch (e) { pendingOpen = null; resolve(null); }
      });
    },
    openRecent(id) {
      return new Promise((resolve) => {
        pendingOpen = resolve;
        try { window.AndroidDocs.openRecent(id); } catch (e) { pendingOpen = null; resolve(null); }
      });
    },
    newDocument(fmt) {
      return new Promise((resolve) => {
        pendingOpen = resolve;
        try { window.AndroidDocs.newDocument(fmt); } catch (e) { pendingOpen = null; resolve(null); }
      });
    },
    async save(session, content, opts) {
      const payload = JSON.stringify({ sessionId: session.id, format: opts.format || session.format, encoding: opts.encoding || session.encoding, content: content });
      let res;
      try { res = JSON.parse(window.AndroidDocs.save(payload)); } catch (e) { res = { ok: false, error: String(e) }; }
      if (res && res.needSaveAs) {
        return await this.saveAs(session, content, opts);
      }
      return res;
    },
    saveAs(session, content, opts) {
      return new Promise((resolve) => {
        pendingSave = resolve;
        try {
          window.AndroidDocs.saveAs(JSON.stringify({
            sessionId: session.id, format: opts.format || session.format, encoding: opts.encoding || session.encoding,
            content: content, convertFromHwp: !!opts.convertFromHwp
          }));
        } catch (e) { pendingSave = null; resolve({ ok: false, message: String(e) }); }
      });
    },
    async share(session, content, opts) {
      try {
        window.AndroidDocs.share(JSON.stringify({ sessionId: session.id, content: content, encoding: opts.encoding || session.encoding }));
        return { ok: true };
      } catch (e) { return { ok: false, message: String(e) }; }
    },
    closeSession(id) { try { window.AndroidDocs.closeSession(id); } catch (e) { /* ignore */ } },
    renderPdfPage(sessionId, page, width) {
      return new Promise((resolve) => {
        pendingPdf = resolve;
        try { window.AndroidDocs.renderPdfPage(sessionId, page, width); } catch (e) { pendingPdf = null; resolve({ ok: false, error: String(e) }); }
      });
    },
    finishApp() { try { window.AndroidDocs.finishApp(); } catch (e) { /* ignore */ } }
  };

  /* ---------------------------------------------------------------- 웹 엔진(IndexedDB 최근 문서 + 내려받기) */
  const WebStore = (function () {
    let dbPromise = null;
    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('IndexedDB 없음')); return; }
        const req = indexedDB.open('kdoc-web-db', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return dbPromise;
    }
    async function tx(mode, fn) {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const t = db.transaction('docs', mode);
        const store = t.objectStore('docs');
        const out = fn(store);
        t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
        t.onerror = () => reject(t.error);
      });
    }
    return {
      async put(rec) { return tx('readwrite', s => s.put(rec)); },
      async get(id) { return tx('readonly', s => s.get(id)); },
      async del(id) { return tx('readwrite', s => s.delete(id)); },
      async all() {
        const db = await openDb();
        return await new Promise((resolve) => {
          const t = db.transaction('docs', 'readonly');
          const req = t.objectStore('docs').getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        });
      },
      async clear() { return tx('readwrite', s => s.clear()); }
    };
  })();

  const WebEngine = {
    platform: 'web',
    _seq: 0,
    async init() { /* nothing */ },
    getAppInfo() { return { name: '간단문서함', version: '1.0.0', platform: 'web' }; },
    async getRecents() {
      try {
        const all = await WebStore.all();
        return all.map(r => ({ id: r.id, name: r.name, format: r.format, size: r.size, openedAt: r.openedAt }))
          .sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
      } catch (e) { return []; }
    },
    async removeRecent(id) { try { await WebStore.del(id); } catch (e) { /* ignore */ } },
    async clearRecents() { try { await WebStore.clear(); } catch (e) { /* ignore */ } },
    pickDocument() {
      return new Promise((resolve) => {
        const input = $('#web-file-input');
        input.value = '';
        const onChange = async () => {
          input.removeEventListener('change', onChange);
          const file = input.files && input.files[0];
          if (!file) { resolve(null); return; }
          try {
            const buf = new Uint8Array(await file.arrayBuffer());
            resolve(await this.openFromBytes(file.name, buf, true));
          } catch (e) {
            toast('문서를 여는 중 문제가 생겼습니다: ' + (e && e.message ? e.message : e));
            resolve(null);
          }
        };
        input.addEventListener('change', onChange);
        input.click();
      });
    },
    async openFromBytes(name, bytes, store) {
      const parsed = await WebCodec.openDocument(name, bytes);
      const id = 'w' + Date.now().toString(36) + (++this._seq);
      const session = {
        id: id, name: name, format: parsed.format, uri: '', size: bytes.length,
        openedAt: Date.now(), editable: parsed.editable, canOverwrite: false,
        encoding: parsed.encoding || 'UTF-8', hwpVersion: parsed.hwpVersion || '',
        doc: parsed.doc, ctx: parsed.ctx, original: bytes, storageId: id
      };
      if (store) {
        try {
          await WebStore.put({ id: id, name: name, format: parsed.format, size: bytes.length, openedAt: session.openedAt, bytes: bytes });
        } catch (e) { /* 저장소를 못 써도 열람은 된다 */ }
      }
      return session;
    },
    async openRecent(id) {
      try {
        const rec = await WebStore.get(id);
        if (!rec || !rec.bytes) return null;
        const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
        const session = await this.openFromBytes(rec.name, bytes, false);
        session.storageId = id;
        return session;
      } catch (e) {
        toast('최근 문서를 다시 열지 못했습니다.');
        return null;
      }
    },
    async ensureTemplate(fmt) {
      if (fmt === 'txt') return new Uint8Array(0);
      const res = await fetch('templates/blank.' + fmt);
      if (!res.ok) throw new Error('빈 서식(templates/blank.' + fmt + ')을 불러오지 못했습니다.');
      return new Uint8Array(await res.arrayBuffer());
    },
    async newDocument(fmt) {
      try {
        const bytes = await this.ensureTemplate(fmt);
        const names = { hwpx: '새 문서.hwpx', docx: '새 문서.docx', xlsx: '새 문서.xlsx', txt: '새 문서.txt' };
        const session = await this.openFromBytes(names[fmt] || ('새 문서.' + fmt), bytes, false);
        if (fmt === 'docx' && session.doc.kind === 'blocks' && session.doc.blocks.length === 0) {
          session.doc.blocks.push({ type: 'p', text: '' });
        }
        session.isNew = true;
        session.uri = '';
        return session;
      } catch (e) {
        toast('새 문서를 만들지 못했습니다: ' + (e && e.message ? e.message : e));
        return null;
      }
    },
    async downloadBytes(bytes, name, mime) {
      const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
      // File System Access API 를 지원하면 저장 위치를 고르게 해 준다(데스크톱 크롬/엣지 · 자동화 테스트에서는 내려받기)
      if (window.showSaveFilePicker && !navigator.webdriver) {
        try {
          const handle = await window.showSaveFilePicker({ suggestedName: name });
          const w = await handle.createWritable();
          await w.write(blob);
          await w.close();
          return { ok: true, name: name };
        } catch (e) {
          if (e && e.name === 'AbortError') return { ok: false, canceled: true, message: '저장을 취소했습니다.' };
          // 그 밖의 오류는 내려받기로 대체
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
      return { ok: true, name: name };
    },
    async serialize(session, content, fmt, encoding) {
      if (fmt === 'hwpx' && (session.format === 'hwp' || session.format !== 'hwpx')) {
        const tmpl = await this.ensureTemplate('hwpx');
        const bytes = await WebCodec.blocksToHwpx(tmpl, content.blocks || []);
        const parsed = await WebCodec.openDocument('변환.hwpx', bytes);
        return { bytes: bytes, ctx: parsed.ctx };
      }
      if ((fmt === 'txt' || fmt === 'md') && session.doc.kind === 'blocks') {
        const text = content.text != null ? content.text : WebCodec.blocksToText(content.blocks || []);
        return { bytes: WebCodec.encodeText(text, WebCodec.normalizeEncoding(encoding)), ctx: { kind: 'text', format: fmt } };
      }
      const bytes = await WebCodec.saveDocument(session, content, fmt, encoding);
      return { bytes: bytes, ctx: session.ctx };
    },
    async save(session, content, opts) {
      const fmt = opts.format || session.format;
      try {
        const r = await this.serialize(session, content, fmt, opts.encoding || session.encoding);
        const name = baseName(session.name) + '.' + fmt;
        const dl = await this.downloadBytes(r.bytes, name, WebCodec.mimeOf(fmt));
        if (!dl.ok) return { ok: false, canceled: true, message: dl.message || '저장을 취소했습니다.' };
        session.original = r.bytes;
        session.ctx = r.ctx;
        session.format = fmt;
        session.name = name;
        session.size = r.bytes.length;
        session.editable = !(fmt === 'hwp' || fmt === 'pdf');
        session.encoding = WebCodec.encodingToDisplay(opts.encoding || session.encoding);
        try {
          const id = session.storageId || ('w' + Date.now().toString(36));
          session.storageId = id;
          await WebStore.put({ id: id, name: name, format: fmt, size: r.bytes.length, openedAt: Date.now(), bytes: r.bytes });
        } catch (e) { /* ignore */ }
        return { ok: true, mode: 'saveAs', message: '내려받았습니다: ' + name, session: session };
      } catch (e) {
        return { ok: false, message: '저장하지 못했습니다: ' + (e && e.message ? e.message : e) };
      }
    },
    async saveAs(session, content, opts) {
      return await this.save(session, content, opts);
    },
    async share(session, content, opts) {
      try {
        const fmt = opts.format || session.format;
        const r = await this.serialize(session, content, fmt, opts.encoding || session.encoding);
        const blob = new Blob([r.bytes], { type: WebCodec.mimeOf(fmt) });
        const file = new File([blob], session.name, { type: WebCodec.mimeOf(fmt) });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: session.name });
          return { ok: true };
        }
        await this.downloadBytes(r.bytes, baseName(session.name) + '.' + fmt, WebCodec.mimeOf(fmt));
        return { ok: true, message: '공유 대신 파일로 내려받았습니다.' };
      } catch (e) {
        return { ok: false, message: '공유하지 못했습니다.' };
      }
    },
    closeSession() { /* nothing */ },
    async renderPdfPage() { return { ok: false, error: '웹에서는 브라우저 기본 PDF 뷰어로 엽니다.' }; },
    finishApp() { /* nothing */ }
  };

  const Engine = NATIVE ? NativeEngine : WebEngine;

  /* ======================================================================
   * 3. 앱 상태
   * ====================================================================== */
  const App = {
    view: 'home',
    session: null,
    dirty: false,
    fontStep: 1,
    encodingChoice: null,
    recents: [],
    mdPreview: false,
    sheetIdx: 0,
    gridExtra: { rows: 0, cols: 0 },
    search: { open: false, query: '', matches: [], idx: -1 },
    pdf: { zoom: 1, pages: 0, rendered: {}, observer: null, loading: {}, width: 0 },
    busy: false
  };

  /* ======================================================================
   * 4. 홈 화면
   * ====================================================================== */
  function renderRecents() {
    const list = $('#recents-list');
    list.innerHTML = '';
    const items = App.recents || [];
    $('#btn-clear-recents').classList.toggle('hidden', items.length === 0);
    if (!items.length) {
      const box = document.createElement('div');
      box.className = 'empty-box';
      box.textContent = '아직 연 문서가 없습니다. 위의 「문서 열기」를 눌러 한글(.hwpx)·워드(.docx)·엑셀(.xlsx)·PDF를 열어 보세요.';
      list.appendChild(box);
      return;
    }
    for (const it of items) {
      const card = document.createElement('div');
      card.className = 'recent-card';
      card.dataset.id = it.id;
      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'recent-main';
      main.dataset.recentOpen = it.id;
      const badge = document.createElement('span');
      badge.className = 'fmt-badge fmt-' + (it.format || 'txt');
      badge.textContent = FORMAT_LABEL[it.format] || String(it.format || 'TXT').toUpperCase();
      const info = document.createElement('span');
      info.className = 'recent-info';
      const nm = document.createElement('span');
      nm.className = 'recent-name';
      nm.textContent = it.name || '문서';
      const meta = document.createElement('span');
      meta.className = 'recent-meta';
      meta.textContent = (FORMAT_LABEL[it.format] || '') + ' · ' + fmtSize(it.size) + ' · ' + fmtTime(it.openedAt);
      info.appendChild(nm);
      info.appendChild(meta);
      main.appendChild(badge);
      main.appendChild(info);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'recent-del';
      del.dataset.recentDel = it.id;
      del.setAttribute('aria-label', '최근 목록에서 삭제');
      del.textContent = '✕';
      card.appendChild(main);
      card.appendChild(del);
      list.appendChild(card);
    }
  }

  async function refreshRecents() {
    try {
      App.recents = await Engine.getRecents();
    } catch (e) { App.recents = []; }
    renderRecents();
  }

  function showView(name) {
    App.view = name;
    $$('.view').forEach(v => v.classList.remove('active'));
    $('#view-' + name).classList.add('active');
  }

  /* ======================================================================
   * 5. 문서 열기 · 세션
   * ====================================================================== */
  function normalizeIncoming(sess) {
    if (!sess) return null;
    // 네이티브 세션 JSON 은 doc 안에 model 이 들어 있고, 웹 세션은 doc 자체가 model
    if (!sess.doc && sess.model) sess.doc = sess.model;
    return sess;
  }

  function openSession(raw) {
    const sess = normalizeIncoming(raw);
    if (!sess || !sess.doc) return;
    App.session = sess;
    App.dirty = false;
    App.encodingChoice = null;
    App.mdPreview = false;
    App.sheetIdx = 0;
    App.gridExtra = { rows: 0, cols: 0 };
    closeSearch(true);
    hideMenu();
    hideFontPop();
    hideModal();
    showView('editor');
    renderEditor();
    refreshRecents();
  }

  async function doOpen() {
    if (App.busy) return;
    App.busy = true;
    try {
      const res = await Engine.pickDocument();
      if (res) openSession(res);
    } finally { App.busy = false; }
  }

  async function doOpenRecent(id) {
    if (App.busy) return;
    App.busy = true;
    try {
      const res = await Engine.openRecent(id);
      if (res) openSession(res);
      else refreshRecents();
    } finally { App.busy = false; }
  }

  async function doNew(fmt) {
    if (App.busy) return;
    App.busy = true;
    try {
      const res = await Engine.newDocument(fmt);
      if (res) openSession(res);
    } finally { App.busy = false; }
  }

  /* ======================================================================
   * 6. 편집기 화면
   * ====================================================================== */
  function applyFontStep() {
    const step = FONT_STEPS[App.fontStep] || FONT_STEPS[1];
    document.documentElement.style.setProperty('--fs', step.px + 'px');
    const eb = $('#editor-body');
    if (eb) eb.style.setProperty('--fs', step.px + 'px');
    $$('#font-pop .font-opt').forEach(b => b.classList.toggle('active', Number(b.dataset.fs) === App.fontStep));
  }

  function setFontStep(step) {
    App.fontStep = Math.max(0, Math.min(3, step));
    try { localStorage.setItem('kdoc_font_step', String(App.fontStep)); } catch (e) { /* ignore */ }
    applyFontStep();
    hideFontPop();
    toast('글자 크기: ' + FONT_STEPS[App.fontStep].name);
  }

  function setDirty(v) {
    App.dirty = !!v;
    $('#dirty-dot').classList.toggle('hidden', !App.dirty);
  }

  function renderEditor() {
    const s = App.session;
    if (!s) return;
    const fmt = s.format;
    $('#doc-name').textContent = s.name || '문서';
    $('#dirty-dot').classList.toggle('hidden', !App.dirty);
    const editable = !!s.editable;
    $('#btn-save').style.display = editable ? '' : 'none';
    renderBanner();
    renderSearchAvailability();
    const body = $('#editor-body');
    body.innerHTML = '';
    body.style.setProperty('--fs', (FONT_STEPS[App.fontStep] || FONT_STEPS[1]).px + 'px');
    const kind = s.doc.kind;
    if (kind === 'blocks') renderBlocks(body);
    else if (kind === 'sheets') renderSheets(body);
    else if (kind === 'text') renderText(body);
    else if (kind === 'pdf') renderPdf(body);
  }

  function renderBanner() {
    const s = App.session;
    const b = $('#banner');
    b.innerHTML = '';
    b.className = 'banner hidden';
    if (!s) return;
    const fmt = s.format;
    if (fmt === 'hwp') {
      b.className = 'banner';
      const p = document.createElement('div');
      p.textContent = '구형 .hwp는 열람 전용이며, 편집하려면 .hwpx나 .txt로 변환 저장해 주세요.';
      b.appendChild(p);
      const acts = document.createElement('div');
      acts.className = 'b-actions';
      const b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'b-btn'; b1.dataset.convert = 'hwpx'; b1.textContent = '📝 .hwpx로 변환 저장';
      const b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'b-btn ghost'; b2.dataset.convert = 'txt'; b2.textContent = '📃 .txt로 변환 저장';
      acts.appendChild(b1); acts.appendChild(b2);
      b.appendChild(acts);
      return;
    }
    if (fmt === 'pdf') {
      b.className = 'banner pdf';
      const p = document.createElement('div');
      p.textContent = NATIVE ? 'PDF는 열람 전용입니다(원본 수정 불가). 페이지 이동·확대/축소·세로 스크롤로 볼 수 있습니다.'
        : 'PDF는 브라우저 기본 뷰어로 엽니다(원본 수정 불가).';
      b.appendChild(p);
      const acts = document.createElement('div');
      acts.className = 'b-actions';
      if (NATIVE) {
        const b1 = document.createElement('button');
        b1.type = 'button'; b1.className = 'b-btn'; b1.dataset.share = '1'; b1.textContent = '📤 공유';
        acts.appendChild(b1);
      } else {
        const b1 = document.createElement('button');
        b1.type = 'button'; b1.className = 'b-btn'; b1.dataset.pdfOpen = '1'; b1.textContent = '📄 새 탭에서 PDF 열기';
        acts.appendChild(b1);
      }
      b.appendChild(acts);
      return;
    }
    if (fmt === 'txt' || fmt === 'md' || fmt === 'csv') {
      b.className = 'banner';
      const p = document.createElement('div');
      p.textContent = '🔤 인코딩 자동 감지: ' + (s.encoding || 'UTF-8') + ' · 저장 인코딩은 ⋯ 메뉴에서 바꿉니다.';
      b.appendChild(p);
    }
  }

  function renderSearchAvailability() {
    const s = App.session;
    const canSearch = s && s.doc.kind !== 'pdf';
    $('#btn-search').classList.toggle('hidden', !canSearch);
  }

  function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.max(34, ta.scrollHeight + 2) + 'px';
  }

  /* ---------------------------------------------------------------- 문단·표 블록 */
  function renderBlocks(root) {
    const s = App.session;
    const blocks = s.doc.blocks || (s.doc.blocks = []);
    const editable = !!s.editable;
    const wrap = document.createElement('div');
    wrap.className = 'blocks';
    wrap.id = 'blocks-root';

    let paraNo = 0;
    blocks.forEach((b, bi) => {
      if (b.type === 'table') wrap.appendChild(buildTableBlock(b, bi, editable));
      else { paraNo += 1; wrap.appendChild(buildParaBlock(b, bi, editable, paraNo)); }
    });

    if (!blocks.length) {
      const empty = document.createElement('div');
      empty.className = 'doc-empty';
      empty.textContent = editable ? '문서가 비어 있습니다. 아래 「＋ 문단 추가」로 내용을 적어 보세요.' : '문서에서 글자를 찾지 못했습니다.';
      wrap.appendChild(empty);
    }

    if (editable) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'add-para';
      add.id = 'btn-add-para';
      add.textContent = '＋ 문단 추가';
      add.addEventListener('click', () => {
        blocks.push({ type: 'p', text: '', ppr: '0', cpr: '0' });
        setDirty(true);
        renderEditor();
        const rootEl = $('#blocks-root');
        const tas = $$('textarea.para', rootEl);
        if (tas.length) { const last = tas[tas.length - 1]; last.focus(); autoGrow(last); last.scrollIntoView({ block: 'center' }); }
      });
      wrap.appendChild(add);
    }
    root.appendChild(wrap);
    $$('textarea', wrap).forEach(autoGrow);
  }

  function buildParaBlock(block, bi, editable, paraNo) {
    const el = document.createElement('div');
    el.className = 'blk p';
    el.dataset.bi = String(bi);
    const idx = document.createElement('span');
    idx.className = 'para-index';
    idx.textContent = String(paraNo || (bi + 1));
    const ta = document.createElement('textarea');
    ta.className = 'para';
    ta.dataset.bi = String(bi);
    ta.value = block.text || '';
    ta.rows = 1;
    ta.spellcheck = false;
    ta.setAttribute('aria-label', '문단 ' + (bi + 1));
    if (!editable) {
      ta.readOnly = true;
      ta.tabIndex = -1;
    }
    ta.addEventListener('input', () => {
      block.text = ta.value;
      setDirty(true);
      autoGrow(ta);
    });
    ta.addEventListener('keydown', (ev) => {
      if (!editable) return;
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        const pos = ta.selectionStart;
        const before = ta.value.slice(0, pos);
        const after = ta.value.slice(pos);
        block.text = before;
        const blocks = App.session.doc.blocks;
        blocks.splice(bi + 1, 0, { type: 'p', text: after, ppr: '0', cpr: '0' });
        setDirty(true);
        renderEditor();
        const next = $('#blocks-root textarea.para[data-bi="' + (bi + 1) + '"]');
        if (next) {
          next.focus();
          next.setSelectionRange(0, 0);
          autoGrow(next);
          next.scrollIntoView({ block: 'center' });
        }
      } else if (ev.key === 'Backspace' && ta.value === '' && bi > 0 && !ev.isComposing) {
        const blocks = App.session.doc.blocks;
        const prev = blocks[bi - 1];
        if (prev && prev.type === 'p') {
          ev.preventDefault();
          blocks.splice(bi, 1);
          setDirty(true);
          renderEditor();
          const pt = $('#blocks-root textarea.para[data-bi="' + (bi - 1) + '"]');
          if (pt) { pt.focus(); const len = pt.value.length; pt.setSelectionRange(len, len); }
        }
      }
    });
    el.appendChild(idx);
    el.appendChild(ta);
    return el;
  }

  function buildTableBlock(block, bi, editable) {
    const el = document.createElement('div');
    el.className = 'blk table';
    el.dataset.bi = String(bi);
    const rows = block.rows || (block.rows = [['']]);
    const rowCnt = rows.length;
    let colCnt = 1;
    for (const r of rows) if (r && r.length > colCnt) colCnt = r.length;
    // 병합 정보
    const covered = {}, spanMap = {};
    for (let r = 0; r < rowCnt; r++) covered[r] = {};
    for (const sp of (block.spans || [])) {
      if (!sp) continue;
      const r = sp.r | 0, c = sp.c | 0, rs = Math.max(1, sp.rs | 0), cs = Math.max(1, sp.cs | 0);
      if (r < 0 || c < 0 || r >= rowCnt || c >= colCnt) continue;
      if (rs <= 1 && cs <= 1) continue;
      spanMap[r + ':' + c] = [rs, cs];
      for (let rr = r; rr < r + rs; rr++) {
        for (let cc = c; cc < c + cs; cc++) if (rr !== r || cc !== c) covered[rr][cc] = true;
      }
    }
    const scroll = document.createElement('div');
    scroll.className = 'tbl-scroll';
    const table = document.createElement('table');
    table.className = 'edit-tbl';
    const tbody = document.createElement('tbody');
    for (let r = 0; r < rowCnt; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < colCnt; c++) {
        if (covered[r][c]) continue;
        const td = document.createElement('td');
        const sp = spanMap[r + ':' + c];
        if (sp) { if (sp[1] > 1) td.colSpan = sp[1]; if (sp[0] > 1) td.rowSpan = sp[0]; }
        const ta = document.createElement('textarea');
        ta.className = 'cell';
        ta.dataset.bi = String(bi);
        ta.dataset.r = String(r);
        ta.dataset.c = String(c);
        ta.value = (rows[r] && rows[r][c] != null) ? rows[r][c] : '';
        ta.rows = 1;
        ta.spellcheck = false;
        ta.setAttribute('aria-label', '표 ' + (r + 1) + '행 ' + (c + 1) + '열');
        if (!editable) { ta.readOnly = true; ta.tabIndex = -1; }
        ta.addEventListener('input', () => {
          if (!rows[r]) rows[r] = [];
          rows[r][c] = ta.value;
          setDirty(true);
          autoGrow(ta);
        });
        td.appendChild(ta);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    el.appendChild(scroll);

    if (editable) {
      const tools = document.createElement('div');
      tools.className = 'tbl-tools';
      const mk = (act, label) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tool-btn'; b.dataset.tblAct = act; b.dataset.bi = String(bi); b.textContent = label;
        tools.appendChild(b);
        return b;
      };
      mk('addrow', '＋ 행').addEventListener('click', () => tableAddRow(block));
      mk('addcol', '＋ 열').addEventListener('click', () => tableAddCol(block));
      mk('delrow', '－ 행').addEventListener('click', () => tableDelRow(block));
      mk('delcol', '－ 열').addEventListener('click', () => tableDelCol(block));
      el.appendChild(tools);
    }
    return el;
  }

  function tableColCount(block) {
    let n = 1;
    for (const r of (block.rows || [])) if (r && r.length > n) n = r.length;
    return n;
  }

  function tableAddRow(block) {
    const cols = tableColCount(block);
    const row = new Array(cols).fill('');
    block.rows.push(row);
    setDirty(true);
    renderEditor();
  }
  function tableAddCol(block) {
    for (const r of block.rows) r.push('');
    delete block.colWidths;
    setDirty(true);
    renderEditor();
  }
  function tableDelRow(block) {
    if (block.rows.length <= 1) { toast('표에는 행이 하나 이상 있어야 합니다.'); return; }
    block.rows.pop();
    block.spans = (block.spans || []).filter(sp => sp.r < block.rows.length).map(sp => {
      const maxRs = block.rows.length - sp.r;
      return Object.assign({}, sp, { rs: Math.min(sp.rs, maxRs) });
    });
    setDirty(true);
    renderEditor();
  }
  function tableDelCol(block) {
    const cols = tableColCount(block);
    if (cols <= 1) { toast('표에는 열이 하나 이상 있어야 합니다.'); return; }
    for (const r of block.rows) r.pop();
    block.spans = (block.spans || []).filter(sp => sp.c < cols - 1).map(sp => {
      const maxCs = cols - 1 - sp.c;
      return Object.assign({}, sp, { cs: Math.min(sp.cs, maxCs) });
    });
    delete block.colWidths;
    setDirty(true);
    renderEditor();
  }

  /* ---------------------------------------------------------------- 표(.xlsx/.csv) 격자 */
  function sheetUsedSize(rows) {
    let maxR = 0, maxC = 0;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        if (row[c] != null && String(row[c]) !== '') { maxR = Math.max(maxR, r + 1); maxC = Math.max(maxC, c + 1); }
      }
    }
    return { rows: maxR, cols: maxC };
  }

  function renderSheets(root) {
    const s = App.session;
    const sheets = s.doc.sheets || (s.doc.sheets = [{ name: '시트1', rows: [['']] }]);
    if (App.sheetIdx >= sheets.length) App.sheetIdx = 0;
    const editable = !!s.editable;
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';

    if (sheets.length > 1 || s.format === 'xlsx') {
      const tabs = document.createElement('div');
      tabs.className = 'sheet-tabs';
      tabs.id = 'sheet-tabs';
      sheets.forEach((sh, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sheet-tab' + (i === App.sheetIdx ? ' active' : '');
        b.dataset.sheet = String(i);
        b.textContent = sh.name || ('시트' + (i + 1));
        b.addEventListener('click', () => {
          App.sheetIdx = i;
          App.gridExtra = { rows: 0, cols: 0 };
          renderEditor();
        });
        tabs.appendChild(b);
      });
      wrap.appendChild(tabs);
    }

    const sheet = sheets[App.sheetIdx];
    const rows = sheet.rows || (sheet.rows = [['']]);
    const used = sheetUsedSize(rows);
    const dispRows = Math.min(200, Math.max(used.rows + 4, 12) + App.gridExtra.rows);
    const dispCols = Math.min(40, Math.max(used.cols + 1, 6) + App.gridExtra.cols);

    const scroll = document.createElement('div');
    scroll.className = 'grid-scroll';
    const table = document.createElement('table');
    table.className = 'grid-tbl';
    table.id = 'grid-tbl';
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    const corner = document.createElement('th');
    corner.className = 'corner';
    htr.appendChild(corner);
    for (let c = 0; c < dispCols; c++) {
      const th = document.createElement('th');
      th.textContent = WebCodec.colLetter(c);
      th.dataset.col = String(c);
      htr.appendChild(th);
    }
    thead.appendChild(htr);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (let r = 0; r < dispRows; r++) {
      const tr = document.createElement('tr');
      const rh = document.createElement('th');
      rh.className = 'rowno';
      rh.textContent = String(r + 1);
      tr.appendChild(rh);
      for (let c = 0; c < dispCols; c++) {
        const td = document.createElement('td');
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.inputMode = 'text';
        inp.dataset.r = String(r);
        inp.dataset.c = String(c);
        inp.setAttribute('aria-label', WebCodec.colLetter(c) + (r + 1));
        inp.value = (rows[r] && rows[r][c] != null) ? rows[r][c] : '';
        if (!editable) inp.readOnly = true;
        inp.addEventListener('input', () => {
          if (!rows[r]) rows[r] = [];
          rows[r][c] = inp.value;
          setDirty(true);
        });
        td.appendChild(inp);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    wrap.appendChild(scroll);

    if (editable) {
      const tools = document.createElement('div');
      tools.className = 'grid-tools';
      const b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'tool-btn'; b1.id = 'grid-add-row'; b1.textContent = '＋ 20행';
      b1.addEventListener('click', () => { App.gridExtra.rows += 20; renderEditor(); });
      const b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'tool-btn'; b2.id = 'grid-add-col'; b2.textContent = '＋ 5열';
      b2.addEventListener('click', () => { App.gridExtra.cols += 5; renderEditor(); });
      tools.appendChild(b1); tools.appendChild(b2);
      wrap.appendChild(tools);
    }
    root.appendChild(wrap);
  }

  /* ---------------------------------------------------------------- 텍스트(.txt/.md) */
  function renderText(root) {
    const s = App.session;
    const editable = !!s.editable;
    const wrap = document.createElement('div');
    wrap.className = 'text-wrap';
    if (s.format === 'md') {
      const toggle = document.createElement('div');
      toggle.className = 'md-toggle';
      const bEdit = document.createElement('button');
      bEdit.type = 'button'; bEdit.dataset.md = 'edit'; bEdit.textContent = '편집'; bEdit.id = 'md-edit-btn';
      bEdit.classList.toggle('active', !App.mdPreview);
      const bPrev = document.createElement('button');
      bPrev.type = 'button'; bPrev.dataset.md = 'preview'; bPrev.textContent = '미리보기'; bPrev.id = 'md-preview-btn';
      bPrev.classList.toggle('active', App.mdPreview);
      bEdit.addEventListener('click', () => { App.mdPreview = false; renderEditor(); });
      bPrev.addEventListener('click', () => { App.mdPreview = true; renderEditor(); });
      toggle.appendChild(bEdit);
      toggle.appendChild(bPrev);
      wrap.appendChild(toggle);
    }
    if (s.format === 'md' && App.mdPreview) {
      const prev = document.createElement('div');
      prev.className = 'md-preview';
      prev.id = 'md-preview';
      prev.innerHTML = renderMarkdown(s.doc.text || '');
      wrap.appendChild(prev);
      if (App.search.open && App.search.query) highlightPreviewMatches(prev);
    } else {
      const ta = document.createElement('textarea');
      ta.className = 'text-editor';
      ta.id = 'text-editor';
      ta.value = s.doc.text || '';
      ta.spellcheck = false;
      ta.setAttribute('aria-label', '본문');
      if (!editable) ta.readOnly = true;
      ta.addEventListener('input', () => { s.doc.text = ta.value; setDirty(true); });
      wrap.appendChild(ta);
    }
    root.appendChild(wrap);
  }

  /* ---------------------------------------------------------------- 마크다운 미리보기(작은 자체 렌더러) */
  function mdInline(text) {
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
    return s;
  }

  function renderMarkdown(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let inCode = false, codeBuf = [];
    let listType = null;
    const closeList = () => { if (listType) { out.push('</' + listType + '>'); listType = null; } };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^```/.test(line)) {
        if (!inCode) { inCode = true; codeBuf = []; closeList(); }
        else { inCode = false; out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>'); }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }
      if (/^\s*$/.test(line)) { closeList(); continue; }
      let m;
      if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
        closeList();
        const lvl = Math.min(3, m[1].length);
        out.push('<h' + lvl + '>' + mdInline(m[2]) + '</h' + lvl + '>');
        continue;
      }
      if (/^(\*\*\*|---|___)\s*$/.test(line)) { closeList(); out.push('<hr>'); continue; }
      if ((m = /^>\s?(.*)$/.exec(line))) { closeList(); out.push('<blockquote>' + mdInline(m[1]) + '</blockquote>'); continue; }
      if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
        if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
        out.push('<li>' + mdInline(m[1]) + '</li>');
        continue;
      }
      if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
        if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
        out.push('<li>' + mdInline(m[1]) + '</li>');
        continue;
      }
      closeList();
      out.push('<p>' + mdInline(line) + '</p>');
    }
    if (inCode) out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
    closeList();
    return out.join('\n') || '<p style="color:var(--muted)">미리 보기할 내용이 없습니다.</p>';
  }

  function highlightPreviewMatches(container) {
    const q = App.search.query;
    if (!q) return;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    const lower = q.toLowerCase();
    for (const node of nodes) {
      const text = node.nodeValue;
      const idx = text.toLowerCase().indexOf(lower);
      if (idx < 0) continue;
      const span = document.createElement('span');
      const before = document.createTextNode(text.slice(0, idx));
      const mark = document.createElement('mark');
      mark.textContent = text.slice(idx, idx + q.length);
      const after = document.createTextNode(text.slice(idx + q.length));
      const parent = node.parentNode;
      parent.insertBefore(before, node);
      parent.insertBefore(mark, node);
      parent.insertBefore(after, node);
      parent.removeChild(node);
    }
  }

  /* ---------------------------------------------------------------- PDF 뷰어 */
  function renderPdf(root) {
    const s = App.session;
    if (!NATIVE) {
      const box = document.createElement('div');
      box.className = 'pdf-web';
      const big = document.createElement('div');
      big.className = 'big';
      big.textContent = '📄';
      const p1 = document.createElement('div');
      p1.textContent = 'PDF 문서: ' + (s.name || 'document.pdf');
      const p2 = document.createElement('div');
      p2.style.fontSize = '12.5px';
      p2.style.color = 'var(--muted)';
      p2.textContent = '웹 브라우저에서는 기본 PDF 뷰어로 엽니다. 안드로이드 앱(APK)에서는 앱 안에서 페이지를 넘기며 볼 수 있어요.';
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'b-btn'; btn.dataset.pdfOpen = '1'; btn.textContent = '📄 새 탭에서 PDF 열기';
      btn.style.background = 'var(--olive)'; btn.style.color = '#f3f6ee'; btn.style.borderRadius = '12px'; btn.style.padding = '11px 12px'; btn.style.fontSize = '14px';
      box.appendChild(big); box.appendChild(p1); box.appendChild(p2); box.appendChild(btn);
      root.appendChild(box);
      return;
    }
    // 네이티브 PdfRenderer 뷰어
    const doc = s.doc;
    App.pdf.pages = doc.pages || 0;
    App.pdf.zoom = 1;
    App.pdf.rendered = {};
    App.pdf.loading = {};
    const bar = document.createElement('div');
    bar.className = 'pdf-toolbar';
    const prev = document.createElement('button'); prev.type = 'button'; prev.id = 'pdf-prev'; prev.textContent = '◀ 이전';
    const input = document.createElement('input'); input.type = 'number'; input.id = 'pdf-page-input'; input.min = '1'; input.value = '1'; input.setAttribute('aria-label', '쪽 번호');
    const info = document.createElement('span'); info.className = 'pdf-info'; info.id = 'pdf-info'; info.textContent = '/ ' + App.pdf.pages + ' 쪽';
    const next = document.createElement('button'); next.type = 'button'; next.id = 'pdf-next'; next.textContent = '다음 ▶';
    const zo = document.createElement('button'); zo.type = 'button'; zo.id = 'pdf-zoom-out'; zo.textContent = '−';
    const zi = document.createElement('button'); zi.type = 'button'; zi.id = 'pdf-zoom-in'; zi.textContent = '＋';
    const zl = document.createElement('span'); zl.className = 'pdf-info'; zl.id = 'pdf-zoom-label'; zl.textContent = '100%';
    bar.appendChild(prev); bar.appendChild(input); bar.appendChild(info); bar.appendChild(next);
    bar.appendChild(zo); bar.appendChild(zl); bar.appendChild(zi);
    root.appendChild(bar);

    const pagesEl = document.createElement('div');
    pagesEl.className = 'pdf-pages';
    pagesEl.id = 'pdf-pages';
    if (!App.pdf.pages) {
      const err = document.createElement('div');
      err.className = 'pdf-web';
      err.textContent = (doc && doc.error) ? doc.error : 'PDF를 열지 못했습니다.';
      root.appendChild(err);
      return;
    }
    for (let i = 0; i < App.pdf.pages; i++) {
      const pg = document.createElement('div');
      pg.className = 'pdf-page';
      pg.dataset.page = String(i);
      const ph = document.createElement('div');
      ph.className = 'ph';
      ph.textContent = (i + 1) + '쪽';
      pg.appendChild(ph);
      pagesEl.appendChild(pg);
    }
    root.appendChild(pagesEl);

    prev.addEventListener('click', () => jumpPdfPage(Math.max(0, App.pdf.curPage - 1)));
    next.addEventListener('click', () => jumpPdfPage(Math.min(App.pdf.pages - 1, App.pdf.curPage + 1)));
    input.addEventListener('change', () => {
      const v = Math.max(1, Math.min(App.pdf.pages, parseInt(input.value, 10) || 1));
      jumpPdfPage(v - 1);
    });
    zo.addEventListener('click', () => setPdfZoom(App.pdf.zoom - 0.25));
    zi.addEventListener('click', () => setPdfZoom(App.pdf.zoom + 0.25));

    App.pdf.curPage = 0;
    App.pdf.zoom = 1;
    zl.textContent = '100%';
    setTimeout(() => {
      setupPdfObserver();
      // 첫 페이지는 바로 그린다
      requestPdfPage(0);
    }, 30);
    const body = $('#editor-body');
    body.onscroll = () => {
      if (!App.session || App.session.doc.kind !== 'pdf') return;
      const pages = $$('#pdf-pages .pdf-page');
      if (!pages.length) return;
      const br = body.getBoundingClientRect();
      const line = br.top + body.clientHeight * 0.35;
      let cur = 0;
      for (let i = 0; i < pages.length; i++) {
        if (pages[i].getBoundingClientRect().top <= line) cur = i;
      }
      App.pdf.curPage = cur;
      const inp = $('#pdf-page-input');
      if (inp && document.activeElement !== inp) inp.value = String(cur + 1);
    };
  }

  function setPdfZoom(z) {
    const nz = Math.max(0.5, Math.min(3, Math.round(z * 100) / 100));
    if (nz === App.pdf.zoom) return;
    App.pdf.zoom = nz;
    App.pdf.rendered = {};
    App.pdf.loading = {};
    const lbl = $('#pdf-zoom-label');
    if (lbl) lbl.textContent = Math.round(nz * 100) + '%';
    $$('#pdf-pages .pdf-page').forEach(pg => {
      pg.innerHTML = '';
      const ph = document.createElement('div');
      ph.className = 'ph';
      ph.textContent = (Number(pg.dataset.page) + 1) + '쪽';
      pg.appendChild(ph);
    });
    requestPdfPage(App.pdf.curPage);
  }

  function jumpPdfPage(i) {
    const pg = $('#pdf-pages .pdf-page[data-page="' + i + '"]');
    if (!pg) return;
    App.pdf.curPage = i;
    const inp = $('#pdf-page-input');
    if (inp) inp.value = String(i + 1);
    pg.scrollIntoView({ block: 'start', behavior: 'smooth' });
    requestPdfPage(i);
  }

  function pdfRenderWidth() {
    const body = $('#editor-body');
    const cw = Math.max(200, (body ? body.clientWidth : 370) - 24);
    const dpr = Math.min(3, window.devicePixelRatio || 2);
    return Math.max(200, Math.min(1600, Math.round(cw * dpr * App.pdf.zoom)));
  }

  function setupPdfObserver() {
    if (App.pdf.observer) { try { App.pdf.observer.disconnect(); } catch (e) { /* ignore */ } }
    const body = $('#editor-body');
    if (!body || !window.IntersectionObserver) return;
    const obs = new IntersectionObserver((entries) => {
      for (const ent of entries) {
        if (ent.isIntersecting) requestPdfPage(Number(ent.target.dataset.page));
      }
    }, { root: body, rootMargin: '240px 0px' });
    $$('#pdf-pages .pdf-page').forEach(pg => obs.observe(pg));
    App.pdf.observer = obs;
  }

  async function requestPdfPage(i) {
    if (!NATIVE || App.session.format !== 'pdf') return;
    if (i < 0 || i >= App.pdf.pages) return;
    if (App.pdf.rendered[i] || App.pdf.loading[i + '']) return;
    App.pdf.loading[i + ''] = true;
    const width = pdfRenderWidth();
    const res = await Engine.renderPdfPage(App.session.id, i, width);
    App.pdf.loading[i + ''] = false;
    if (!res || !res.ok) {
      if (res && res.error) toast(res.error);
      return;
    }
    if (!App.session || App.session.doc.kind !== 'pdf') return;
    App.pdf.rendered[i] = true;
    const pg = $('#pdf-pages .pdf-page[data-page="' + i + '"]');
    if (!pg) return;
    const img = document.createElement('img');
    img.alt = (i + 1) + '쪽';
    img.src = res.dataUrl;
    pg.innerHTML = '';
    pg.appendChild(img);
  }

  function openPdfInNewTab() {
    const s = App.session;
    if (!s) return;
    try {
      const blob = new Blob([s.original], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (e) {
      toast('PDF를 열지 못했습니다.');
    }
  }

  /* ======================================================================
   * 7. 검색(찾기)
   * ====================================================================== */
  function renderSearchAvailability2() { /* placeholder */ }

  function openSearch() {
    const s = App.session;
    if (!s) return;
    if (s.doc.kind === 'pdf') { toast('PDF는 그림으로 보여 주어 본문 찾기를 지원하지 않습니다.'); return; }
    if (s.format === 'md' && App.mdPreview) { App.mdPreview = false; renderEditor(); }
    App.search.open = true;
    show($('#search-bar'));
    $('#btn-search').classList.add('on');
    const inp = $('#search-input');
    inp.value = App.search.query || '';
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    if (App.search.query) runSearch(App.search.query, true);
  }

  function closeSearch(silent) {
    App.search.open = false;
    hide($('#search-bar'));
    const btn = $('#btn-search');
    if (btn) btn.classList.remove('on');
    App.search.matches = [];
    App.search.idx = -1;
    $$('.para-hit,.cell-hit').forEach(el => el.classList.remove('para-hit', 'cell-hit'));
    $$('#editor-body .hit').forEach(el => el.classList.remove('hit'));
    if (!silent) { const c = $('#search-count'); if (c) c.textContent = '0 / 0'; }
  }

  function runSearch(query, keepIdx) {
    const s = App.session;
    const q = query || '';
    App.search.query = q;
    const matches = [];
    if (q) {
      const lower = q.toLowerCase();
      if (s.doc.kind === 'blocks') {
        (s.doc.blocks || []).forEach((b, bi) => {
          if (b.type === 'table') {
            (b.rows || []).forEach((row, r) => (row || []).forEach((val, c) => {
              const t = String(val || '').toLowerCase();
              let from = 0, k;
              while ((k = t.indexOf(lower, from)) >= 0) { matches.push({ kind: 'cell', bi: bi, r: r, c: c, start: k, len: q.length }); from = k + q.length; }
            }));
          } else {
            const t = String(b.text || '').toLowerCase();
            let from = 0, k;
            while ((k = t.indexOf(lower, from)) >= 0) { matches.push({ kind: 'p', bi: bi, start: k, len: q.length }); from = k + q.length; }
          }
        });
      } else if (s.doc.kind === 'sheets') {
        const sheet = s.doc.sheets[App.sheetIdx];
        (sheet.rows || []).forEach((row, r) => (row || []).forEach((val, c) => {
          const t = String(val || '').toLowerCase();
          let from = 0, k;
          while ((k = t.indexOf(lower, from)) >= 0) { matches.push({ kind: 'grid', r: r, c: c, start: k, len: q.length }); from = k + q.length; }
        }));
      } else if (s.doc.kind === 'text') {
        const t = String(s.doc.text || '').toLowerCase();
        let from = 0, k;
        while ((k = t.indexOf(lower, from)) >= 0) { matches.push({ kind: 'text', start: k, len: q.length }); from = k + q.length; }
      }
    }
    App.search.matches = matches;
    App.search.idx = keepIdx && matches.length ? 0 : (matches.length ? 0 : -1);
    updateSearchCount();
    $$('.para-hit,.cell-hit').forEach(el => el.classList.remove('para-hit', 'cell-hit'));
    $$('#editor-body .hit').forEach(el => el.classList.remove('hit'));
    if (matches.length) goMatch(App.search.idx, false);
  }

  function updateSearchCount() {
    const el = $('#search-count');
    if (!el) return;
    const total = App.search.matches.length;
    el.textContent = total ? (App.search.idx + 1) + ' / ' + total : '0 / 0';
  }

  function goMatch(i, scroll) {
    const matches = App.search.matches;
    if (!matches.length) return;
    const n = matches.length;
    const idx = ((i % n) + n) % n;
    App.search.idx = idx;
    updateSearchCount();
    const m = matches[idx];
    $$('.para-hit,.cell-hit').forEach(el => el.classList.remove('para-hit', 'cell-hit'));
    $$('#editor-body .hit').forEach(el => el.classList.remove('hit'));
    if (m.kind === 'p') {
      const ta = $('#blocks-root textarea.para[data-bi="' + m.bi + '"]');
      if (!ta) return;
      ta.classList.add('para-hit');
      ta.focus({ preventScroll: true });
      try { ta.setSelectionRange(m.start, m.start + m.len); } catch (e) { /* ignore */ }
      if (scroll !== false) ta.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else if (m.kind === 'cell') {
      const ta = $('#blocks-root textarea.cell[data-bi="' + m.bi + '"][data-r="' + m.r + '"][data-c="' + m.c + '"]');
      if (!ta) return;
      ta.classList.add('cell-hit');
      ta.focus({ preventScroll: true });
      try { ta.setSelectionRange(m.start, m.start + m.len); } catch (e) { /* ignore */ }
      if (scroll !== false) ta.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else if (m.kind === 'grid') {
      const inp = $('#grid-tbl input[data-r="' + m.r + '"][data-c="' + m.c + '"]');
      if (!inp) { toast('이 셀은 화면 밖에 있습니다. 표를 아래로 스크롤해 보세요.'); return; }
      inp.classList.add('hit');
      inp.focus({ preventScroll: true });
      try { inp.setSelectionRange(m.start, m.start + m.len); } catch (e) { /* ignore */ }
      if (scroll !== false) inp.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    } else if (m.kind === 'text') {
      const ta = $('#text-editor');
      if (!ta) return;
      ta.focus({ preventScroll: true });
      try { ta.setSelectionRange(m.start, m.start + m.len); } catch (e) { /* ignore */ }
      if (scroll !== false) ta.scrollIntoView({ block: 'center' });
    }
  }

  /* ======================================================================
   * 8. 저장 · 변환 · 공유
   * ====================================================================== */
  function buildContent() {
    const s = App.session;
    if (!s) return {};
    if (s.doc.kind === 'blocks') return { blocks: s.doc.blocks };
    if (s.doc.kind === 'sheets') return { sheets: s.doc.sheets };
    if (s.doc.kind === 'text') return { text: s.doc.text || '' };
    return {};
  }

  function effectiveEncoding() {
    if (App.encodingChoice) return App.encodingChoice;
    const enc = (App.session && App.session.encoding) || 'UTF-8';
    return WebCodec.normalizeEncoding(enc);
  }

  function syncSessionMeta(newSess) {
    const s = App.session;
    if (!s || !newSess) return;
    if (newSess.name) s.name = newSess.name;
    if (newSess.format) s.format = newSess.format;
    if (newSess.uri !== undefined) s.uri = newSess.uri;
    if (newSess.size !== undefined) s.size = newSess.size;
    if (newSess.editable !== undefined) s.editable = newSess.editable;
    if (newSess.canOverwrite !== undefined) s.canOverwrite = newSess.canOverwrite;
    if (newSess.encoding) s.encoding = newSess.encoding;
  }

  async function doSave(forceSaveAs) {
    const s = App.session;
    if (!s) return false;
    if (s.doc.kind === 'pdf') { toast('PDF는 열람 전용입니다(원본 수정 불가).'); return false; }
    if (!s.editable) {
      toast('구형 .hwp는 열람 전용입니다. .hwpx나 .txt로 변환 저장해 주세요.');
      showMenu();
      return false;
    }
    const content = buildContent();
    const opts = { format: s.format, encoding: effectiveEncoding() };
    let res;
    if (forceSaveAs) res = await Engine.saveAs(s, content, opts);
    else res = await Engine.save(s, content, opts);
    return handleSaveResult(res);
  }

  function handleSaveResult(res) {
    if (!res) return false;
    if (res.ok) {
      const prevFormat = App.session ? App.session.format : null;
      syncSessionMeta(res.session);
      setDirty(false);
      renderEditor();
      hideMenu();
      refreshRecents();
      toast(res.message || '저장했습니다');
      return true;
    }
    if (res.canceled) {
      if (res.message) toast(res.message);
      return false;
    }
    toast(res.message || res.error || '저장하지 못했습니다.');
    return false;
  }

  async function doConvert(target) {
    const s = App.session;
    if (!s) return false;
    const prevBlocks = (s.doc.blocks || []).slice();
    const content = (target === 'txt')
      ? { blocks: prevBlocks, text: WebCodec.blocksToText(prevBlocks) }
      : { blocks: prevBlocks };
    const opts = { format: target, encoding: effectiveEncoding(), convertFromHwp: true };
    const res = await Engine.saveAs(s, content, opts);
    if (res && res.ok) {
      syncSessionMeta(res.session);
      if (target === 'txt') {
        s.doc = { kind: 'text', text: content.text };
      }
      s.format = target;
      s.editable = true;
      setDirty(false);
      renderEditor();
      hideMenu();
      refreshRecents();
      toast(res.message || ((target === 'hwpx' ? '.hwpx' : '.txt') + '로 변환 저장했습니다'));
      return true;
    }
    if (res && res.canceled) {
      if (res.message) toast(res.message);
      return false;
    }
    toast((res && (res.message || res.error)) || '변환 저장을 하지 못했습니다.');
    return false;
  }

  async function doShare() {
    const s = App.session;
    if (!s) return;
    const res = await Engine.share(s, buildContent(), { encoding: effectiveEncoding() });
    hideMenu();
    if (res && res.ok) {
      if (res.message) toast(res.message);
    } else if (res && res.message) {
      toast(res.message);
    }
  }

  /* ======================================================================
   * 9. 메뉴 · 글자 크기 · 모달 · 뒤로가기
   * ====================================================================== */
  function showMenu() {
    const s = App.session;
    if (!s) return;
    const isText = (s.format === 'txt' || s.format === 'md' || s.format === 'csv');
    $('#enc-row').classList.toggle('hidden', !isText);
    const enc = effectiveEncoding();
    $$('#enc-opts .enc-opt').forEach(b => b.classList.toggle('active', b.dataset.enc === enc));
    const isHwp = s.format === 'hwp';
    $('#mi-convert-hwpx').classList.toggle('hidden', !isHwp);
    $('#mi-convert-txt').classList.toggle('hidden', !isHwp);
    const editable = !!s.editable;
    $('#mi-save').style.display = editable ? '' : 'none';
    $('#mi-saveas').style.display = editable ? '' : 'none';
    show($('#menu-mask'));
  }

  function hideMenu() { hide($('#menu-mask')); }

  function showFontPop() { show($('#font-pop')); applyFontStep(); }
  function hideFontPop() { hide($('#font-pop')); }

  let modalAction = null;
  function showModal(opts) {
    $('#modal-title').textContent = opts.title || '';
    $('#modal-text').textContent = opts.text || '';
    const p = $('#modal-primary');
    const d = $('#modal-danger');
    const c = $('#modal-cancel');
    p.textContent = opts.primary || '확인';
    d.textContent = opts.danger || '취소';
    c.textContent = opts.cancel || '닫기';
    p.classList.toggle('hidden', !opts.primary);
    d.classList.toggle('hidden', !opts.danger);
    c.classList.toggle('hidden', !opts.cancel);
    modalAction = opts;
    show($('#modal'));
  }
  function hideModal() { hide($('#modal')); modalAction = null; }

  function confirmLeave(onLeave) {
    if (!App.dirty) { onLeave(); return; }
    showModal({
      title: '저장하지 않은 변경이 있습니다',
      text: '지금 나가면 고친 내용이 사라집니다. 저장할까요?',
      primary: '저장하고 나가기',
      danger: '저장 안 함',
      cancel: '취소',
      onPrimary: async () => {
        hideModal();
        const ok = await doSave();
        if (ok) onLeave();
      },
      onDanger: () => { hideModal(); setDirty(false); onLeave(); },
      onCancel: () => hideModal()
    });
  }

  function leaveToHome() {
    const s = App.session;
    if (s) { try { Engine.closeSession(s.id); } catch (e) { /* ignore */ } }
    if (App.pdf.observer) { try { App.pdf.observer.disconnect(); } catch (e) { /* ignore */ } App.pdf.observer = null; }
    closeSearch(true);
    hideMenu();
    hideFontPop();
    hideModal();
    const body = $('#editor-body');
    if (body) { body.onscroll = null; body.innerHTML = ''; }
    App.session = null;
    setDirty(false);
    showView('home');
    refreshRecents();
  }

  function handleBack() {
    if (isVisible($('#modal'))) { hideModal(); return true; }
    if (isVisible($('#menu-mask'))) { hideMenu(); return true; }
    if (isVisible($('#font-pop'))) { hideFontPop(); return true; }
    if (App.search.open) { closeSearch(); return true; }
    if (App.view === 'editor') {
      confirmLeave(() => leaveToHome());
      return true;
    }
    return false;
  }

  /* ======================================================================
   * 10. 이벤트 연결
   * ====================================================================== */
  function bindEvents() {
    $('#btn-open').addEventListener('click', doOpen);

    $$('.new-btn').forEach(b => b.addEventListener('click', () => doNew(b.dataset.new)));

    $('#recents-list').addEventListener('click', (ev) => {
      const del = ev.target.closest('[data-recent-del]');
      if (del) {
        ev.stopPropagation();
        const id = del.dataset.recentDel;
        Engine.removeRecent(id).then(refreshRecents);
        return;
      }
      const open = ev.target.closest('[data-recent-open]');
      if (open) doOpenRecent(open.dataset.recentOpen);
    });

    $('#btn-clear-recents').addEventListener('click', async () => {
      await Engine.clearRecents();
      refreshRecents();
      toast('최근 연 문서 목록을 지웠습니다.');
    });

    $('#btn-back').addEventListener('click', () => handleBack());

    $('#btn-search').addEventListener('click', () => {
      if (App.search.open) closeSearch(); else openSearch();
    });
    $('#search-close').addEventListener('click', () => closeSearch());
    $('#search-prev').addEventListener('click', () => goMatch(App.search.idx - 1, true));
    $('#search-next').addEventListener('click', () => goMatch(App.search.idx + 1, true));
    let searchTimer = null;
    $('#search-input').addEventListener('input', (ev) => {
      clearTimeout(searchTimer);
      const val = ev.target.value;
      searchTimer = setTimeout(() => runSearch(val, true), 120);
    });
    $('#search-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); goMatch(App.search.idx + (ev.shiftKey ? -1 : 1), true); }
      if (ev.key === 'Escape') closeSearch();
    });

    $('#btn-font').addEventListener('click', () => {
      if (isVisible($('#font-pop'))) hideFontPop(); else showFontPop();
    });
    $$('#font-pop .font-opt').forEach(b => b.addEventListener('click', () => setFontStep(Number(b.dataset.fs))));

    $('#btn-save').addEventListener('click', () => doSave(false));
    $('#btn-menu').addEventListener('click', showMenu);
    $('#menu-mask').addEventListener('click', (ev) => { if (ev.target === $('#menu-mask')) hideMenu(); });
    $('#mi-close').addEventListener('click', hideMenu);
    $('#mi-save').addEventListener('click', () => { hideMenu(); doSave(false); });
    $('#mi-saveas').addEventListener('click', () => { hideMenu(); doSave(true); });
    $('#mi-share').addEventListener('click', doShare);
    $('#mi-convert-hwpx').addEventListener('click', () => doConvert('hwpx'));
    $('#mi-convert-txt').addEventListener('click', () => doConvert('txt'));
    $$('#enc-opts .enc-opt').forEach(b => b.addEventListener('click', () => {
      App.encodingChoice = b.dataset.enc;
      $$('#enc-opts .enc-opt').forEach(x => x.classList.toggle('active', x === b));
      toast('저장 인코딩: ' + b.textContent);
    }));

    $('#banner').addEventListener('click', (ev) => {
      const conv = ev.target.closest('[data-convert]');
      if (conv) { doConvert(conv.dataset.convert); return; }
      const share = ev.target.closest('[data-share]');
      if (share) { doShare(); return; }
      const pdfOpen = ev.target.closest('[data-pdf-open]');
      if (pdfOpen) { openPdfInNewTab(); return; }
    });

    $('#editor-body').addEventListener('click', (ev) => {
      const pdfOpen = ev.target.closest('[data-pdf-open]');
      if (pdfOpen) openPdfInNewTab();
    });

    $('#modal-primary').addEventListener('click', () => { if (modalAction && modalAction.onPrimary) modalAction.onPrimary(); });
    $('#modal-danger').addEventListener('click', () => { if (modalAction && modalAction.onDanger) modalAction.onDanger(); });
    $('#modal-cancel').addEventListener('click', () => { if (modalAction && modalAction.onCancel) modalAction.onCancel(); else hideModal(); });

    // 폰트 팝오버 바깥 터치로 닫기
    document.addEventListener('pointerdown', (ev) => {
      if (isVisible($('#font-pop')) && !ev.target.closest('#font-pop') && !ev.target.closest('#btn-font')) hideFontPop();
    }, true);

    window.addEventListener('resize', () => {
      $$('textarea.para, textarea.cell').forEach(autoGrow);
    });
  }

  /* ======================================================================
   * 11. 네이티브 브리지 콜백 (window.kdoc.*)
   * ====================================================================== */
  window.kdoc = {
    onDoc(jsonStr) {
      let j;
      try { j = JSON.parse(jsonStr); } catch (e) { return; }
      const resolve = pendingOpen;
      pendingOpen = null;
      if (j && j.ok) {
        if (resolve) resolve(j.session); else openSession(j.session);
      } else {
        toast((j && (j.message || j.error)) || '문서를 열 수 없습니다.');
        if (resolve) resolve(null);
      }
    },
    onSaveResult(jsonStr) {
      let j;
      try { j = JSON.parse(jsonStr); } catch (e) { return; }
      const resolve = pendingSave;
      pendingSave = null;
      if (resolve) resolve(j);
      else handleSaveResult(j);
    },
    onPdfPage(jsonStr) {
      let j;
      try { j = JSON.parse(jsonStr); } catch (e) { return; }
      if (pendingPdf) {
        const resolve = pendingPdf;
        pendingPdf = null;
        resolve(j);
      }
    },
    onNotice(jsonStr) {
      let j;
      try { j = JSON.parse(jsonStr); } catch (e) { return; }
      if (j && j.message) toast(j.message);
      if (pendingNotice) { const r = pendingNotice; pendingNotice = null; r(j); }
    },
    handleBack() {
      return handleBack();
    }
  };

  /* ======================================================================
   * 12. 시작
   * ====================================================================== */
  async function init() {
    try {
      const raw = localStorage.getItem('kdoc_font_step');
      if (raw !== null && raw !== '') {
        const saved = Number(raw);
        if (!isNaN(saved) && saved >= 0 && saved <= 3) App.fontStep = saved;
      }
    } catch (e) { /* ignore */ }
    applyFontStep();
    bindEvents();

    const info = Engine.getAppInfo();
    if (NATIVE) {
      $('#apk-box').classList.add('hidden');
      $('#home-sub').textContent = 'v' + (info.version || '1.0.0') + ' · 오프라인 문서 뷰어 · 편집기';
      $('#privacy-note').textContent = '🔒 모든 문서는 이 기기 안에서만 열립니다. 인터넷 권한 없이 동작합니다.';
    } else {
      $('#apk-box').classList.remove('hidden');
      $('#home-sub').textContent = 'v' + (info.version || '1.0.0') + ' · 웹 문서 뷰어 · 편집기';
      $('#privacy-note').textContent = '🔒 문서는 브라우저 안에서만 처리됩니다. 서버로 올리지 않습니다.';
    }
    await Engine.init();
    await refreshRecents();
    showView('home');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // 테스트·디버깅용 최소 노출 (UI 동작에는 쓰지 않음)
  window.__kdoc = { App: App, Engine: Engine, WebCodec: WebCodec, renderMarkdown: renderMarkdown };
})();
