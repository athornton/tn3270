/**
 * Pure parsers for the vendored x3270 sources (tools/x3270/README.md). No I/O: callers pass text.
 * Prototyped and checked against suite3270 4.5ga6 on 2026-12-04 (41 pages, 46 aliases, 32 menu lines).
 */

/** C comments blanked to spaces, so offsets and line structure survive. */
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/** The text inside the `{` that ends `marker` and its matching `}`. */
function block(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error(`unicode.c: no '${marker}'`);
  const open = src.indexOf('{', at + marker.length - 1);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error(`unicode.c: '${marker}' is not closed`);
}

/** The top-level `{ ... }` groups of a block, without their braces. */
function groups(body) {
  const out = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '{') { if (depth++ === 0) start = i + 1; }
    else if (body[i] === '}' && --depth === 0) out.push(body.slice(start, i));
  }
  return out;
}

/**
 * `groups()` only matches braces, so an entry wrapped in a disabled `#if 0` ... `#endif` (or any
 * other preprocessor conditional) would still parse as live data. Rather than try to evaluate the
 * conditional, refuse the whole block: every preprocessor line in `uni[]` or `cpaliases[]` today
 * is none, so one appearing means the vendored source changed in a way this parser doesn't
 * understand yet.
 */
function rejectPreprocessor(body, where) {
  const bad = body.split('\n').find((l) => /^\s*#/.test(l));
  if (bad !== undefined) throw new Error(`unicode.c: preprocessor line inside ${where}: ${bad.trim()}`);
}

/** `uni[]` (unicode.c:93-295) and `cpaliases[]` (:376-424). */
export function parseUnicodeC(text) {
  const src = stripComments(text);
  const uniBody = block(src, 'static uni_t uni[] = {');
  rejectPreprocessor(uniBody, 'uni[]');
  const pages = groups(uniBody)
    .filter((g) => !/^\s*NULL\s*$/.test(g))
    .map((g) => {
      const name = /^\s*"([^"]+)"/.exec(g)?.[1];
      if (name === undefined) throw new Error(`unicode.c: entry without a name: ${JSON.stringify(g.slice(0, 40))}`);
      const codes = block(g, '{').split(',').map((t) => t.trim()).filter((t) => t !== '').map((t) => {
        if (!/^0x[0-9a-fA-F]+$/.test(t)) throw new Error(`unicode.c: ${name}: bad code '${t}'`);
        return parseInt(t, 16);
      });
      if (codes.length !== 190) throw new Error(`unicode.c: ${name}: ${codes.length} codes, expected 190`);
      const m = /^\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*(true|false)\s*,\s*"([^"]*)"\s*$/
        .exec(g.slice(g.indexOf('}') + 1));
      if (!m) throw new Error(`unicode.c: ${name}: cannot read host page, CGCSGID, DBCS flag and keyboard type`);
      return { name, codes, hostCodePage: m[1], cgcsgid: m[2], dbcs: m[3] === 'true', kybdtype: m[4] };
    });
  const aliasBody = block(src, 'cpalias_t cpaliases[] = {');
  rejectPreprocessor(aliasBody, 'cpaliases[]');
  const aliases = groups(aliasBody).flatMap((g) => {
    if (/^\s*NULL/.test(g)) return [];
    const m = /^\s*"([^"]+)"\s*,\s*"([^"]+)"\s*$/.exec(g);
    if (!m) throw new Error(`unicode.c: bad alias ${JSON.stringify(g)}`);
    return [{ alias: m[1], canon: m[2] }];
  });
  return { pages, aliases };
}

/**
 * x3270's `charsetList` resource (fb-x3270:107-149): `{ label, name }` per line, in order. Lines
 * between `#ifdef X3270_DBCS` and `#endif` are dropped; their pages are DBCS.
 */
export function parseCharsetList(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.startsWith('x3270.charsetList:'));
  if (start < 0) throw new Error('fb-x3270: no x3270.charsetList');
  const out = [];
  let dbcs = false;
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.startsWith('#ifdef X3270_DBCS')) { dbcs = true; continue; }
    if (raw.startsWith('#endif')) { dbcs = false; continue; }
    // Anything else in the `#if` family: #else and #elif flip state this parser cannot track
    // (there is no matching #ifdef to resume), and any other #if/#ifdef/#ifndef is a condition
    // besides X3270_DBCS this parser does not understand. Refuse rather than mishandle.
    if (/^\s*#\s*(if|ifdef|ifndef|else|elif)\b/.test(raw)) {
      throw new Error(`fb-x3270: unexpected preprocessor line inside charsetList: ${raw.trim()}`);
    }
    const body = (i === start ? raw.slice('x3270.charsetList:'.length) : raw).trim();
    const continued = body.endsWith('\\');
    const item = body.replace(/\\$/, '').replace(/\\n$/, '').trim();
    if (item !== '' && !dbcs) {
      const m = /^(.*):\s*([A-Za-z0-9-]+)$/.exec(item);
      if (!m) throw new Error(`fb-x3270: bad charsetList line ${JSON.stringify(item)}`);
      out.push({ label: m[1].trim(), name: m[2] });
    }
    if (!continued) break;
  }
  return out;
}
