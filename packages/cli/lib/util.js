'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const DATA_DIR = '.agent-agt';

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function exists(file) {
  return fs.existsSync(file);
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function isDir(file) {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function walk(dir, base = dir, acc = []) {
  if (!isDir(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, base, acc);
    else if (entry.isFile()) acc.push({ abs, rel: toPosix(path.relative(base, abs)) });
  }
  return acc;
}

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

function relTo(root, abs) {
  return toPosix(path.relative(root, abs));
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function pad3(n) {
  return String(n).padStart(3, '0');
}

function dateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function isoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isoDateTime(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${isoDate(date)} ${hh}:${mm}`;
}

function isoInstant(date = new Date()) {
  return date.toISOString();
}

// ---------- frontmatter ----------

function splitFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(normalized);
  if (!m) return { meta: null, body: normalized, raw: '' };
  return { meta: parseYamlSubset(m[1]), body: normalized.slice(m[0].length), raw: m[1] };
}

function splitTopLevel(input, sep = ',') {
  const out = [];
  let buf = '';
  let quote = null;
  let depth = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quote) {
      buf += c;
      if (c === quote && input[i - 1] !== '\\') quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      buf += c;
      continue;
    }
    if (c === '[' || c === '{' || c === '(') depth++;
    if (c === ']' || c === '}' || c === ')') depth--;
    if (c === sep && depth === 0) {
      out.push(buf.trim());
      buf = '';
      continue;
    }
    buf += c;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function unquote(s) {
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseScalar(raw) {
  const value = String(raw).trim();
  if (value === '') return '';
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner).map((item) => parseScalar(item));
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  return unquote(value);
}

function parseYamlSubset(raw) {
  const meta = {};
  let currentKey = null;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.match(/^[ \t]*/)[0].length;
    if (indent === 0) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const key = line.slice(0, idx).trim();
      const value = line.slice(idx + 1).trim();
      currentKey = key;
      meta[key] = value === '' ? [] : parseScalar(value);
    } else if (currentKey && line.trim().startsWith('- ')) {
      if (!Array.isArray(meta[currentKey])) meta[currentKey] = [];
      meta[currentKey].push(parseScalar(line.trim().slice(2).trim()));
    }
  }
  return meta;
}

// ---------- placeholders ----------

const FRONTMATTER_PLACEHOLDER = /<[^<>\n]{1,60}>|YYYYMMDD|YYYY-MM|第N轮|第N版|T-X\b|vN\b|\bL0\|L1\b|\bL2\|L3\b|\b奠基\|并行\|收尾\b/;
const HTML_TAG = /^<\/?(?:div|span|br|p|a|code|pre|table|tr|td|th|ul|ol|li|img|strong|em|h[1-6])\b/i;

function stripGuidance(body) {
  return String(body || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '');
}

function findPlaceholders(meta, body) {
  const hits = [];
  if (meta) {
    for (const [key, value] of Object.entries(meta)) {
      const values = Array.isArray(value) ? value : [value];
      for (const v of values) {
        if (typeof v === 'string' && FRONTMATTER_PLACEHOLDER.test(v)) hits.push(`${key}: ${v}`);
      }
    }
  }
  const cleaned = stripGuidance(body);
  for (const m of cleaned.matchAll(/<[^<>\n]{1,60}>/g)) {
    if (HTML_TAG.test(m[0])) continue;
    if (/^<(?:https?:\/\/|mailto:)/i.test(m[0])) continue;
    hits.push(m[0]);
  }
  for (const token of ['YYYYMMDD', '第N轮', '第N版', 'T-X']) {
    if (cleaned.includes(token)) hits.push(token);
  }
  return [...new Set(hits)];
}

// ---------- paths & globs ----------

function isAbsolutePath(p) {
  const s = String(p);
  return /^[A-Za-z]:[\\/]/.test(s) || /^[\\/]/.test(s) || /^\\\\/.test(s);
}

function globToRegExp(glob) {
  const g = toPosix(glob).replace(/^\.\//, '');
  let re = '^';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if ('\\^$+?.()|{}[]'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  return new RegExp(re + '$');
}

function matchesScope(file, scope) {
  const f = toPosix(file).replace(/^\.\//, '');
  const s = toPosix(scope).replace(/^\.\//, '');
  if (!/[*?]/.test(s)) {
    const dir = s.replace(/\/+$/, '');
    return f === dir || f.startsWith(dir + '/');
  }
  return globToRegExp(s).test(f);
}

function staticPrefix(glob) {
  const s = toPosix(glob).replace(/^\.\//, '');
  const idx = s.search(/[*?]/);
  if (idx === -1) return s.replace(/\/+$/, '');
  return s.slice(0, idx).replace(/\/+$/, '');
}

function scopesOverlap(a, b) {
  const aGlob = /[*?]/.test(a);
  const bGlob = /[*?]/.test(b);
  if (!aGlob && !bGlob) return a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
  const pa = staticPrefix(a);
  const pb = staticPrefix(b);
  if (pa === '' || pb === '') return true;
  if (pa === pb) return true;
  return pa.startsWith(pb + '/') || pb.startsWith(pa + '/');
}

// ---------- git ----------

function runGit(cwd, args) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return { ok: true, out: out.trim() };
  } catch (e) {
    return { ok: false, out: '', error: e };
  }
}

function gitIsRepo(cwd) {
  return runGit(cwd, ['rev-parse', '--is-inside-work-tree']).out === 'true';
}

function gitHead(cwd) {
  const r = runGit(cwd, ['rev-parse', '--short', 'HEAD']);
  return r.ok ? r.out : '';
}

function gitHasCommit(cwd, hash) {
  if (!/^[0-9a-f]{7,40}$/i.test(hash)) return false;
  return runGit(cwd, ['cat-file', '-e', `${hash}^{commit}`]).ok;
}

// ---------- ledger ----------

const LEDGER_HEADING = /^## (S-\d{8}-\d{3})\s*·\s*(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}\s*·\s*(L[0-4])\s*$/;

function parseLedgerEntries(text) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  let current = null;
  for (const line of lines) {
    const m = LEDGER_HEADING.exec(line);
    if (m) {
      if (current) entries.push(current);
      current = { id: m[1], date: m[2], mode: m[3], lines: [], fields: {} };
      continue;
    }
    if (current) {
      current.lines.push(line);
      const f = /^-\s*([^：:]+)[：:]\s*(.*)$/.exec(line);
      if (f) current.fields[f[1].trim()] = f[2].trim();
    }
  }
  if (current) entries.push(current);
  return entries;
}

function listLedgerFiles(root) {
  const dir = path.join(root, DATA_DIR, '单轨', '台账');
  if (!isDir(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => /^\d{4}-\d{2}\.md$/.test(n))
    .sort()
    .map((n) => path.join(dir, n));
}

function collectDailyIds(root) {
  const ids = [];
  const cardDir = path.join(root, DATA_DIR, '分流卡');
  if (isDir(cardDir)) {
    for (const n of fs.readdirSync(cardDir)) {
      const m = /^S-(\d{8})-(\d{3})\.md$/.exec(n);
      if (m) ids.push({ stamp: m[1], seq: Number(m[2]) });
    }
  }
  for (const file of listLedgerFiles(root)) {
    for (const entry of parseLedgerEntries(readText(file))) {
      const m = /^S-(\d{8})-(\d{3})$/.exec(entry.id);
      if (m) ids.push({ stamp: m[1], seq: Number(m[2]) });
    }
  }
  return ids;
}

function nextDailyId(root, date = new Date()) {
  const stamp = dateStamp(date);
  const seqs = collectDailyIds(root)
    .filter((x) => x.stamp === stamp)
    .map((x) => x.seq);
  const next = seqs.length ? Math.max(...seqs) + 1 : 1;
  return { stamp, seq: next, id: `S-${stamp}-${pad3(next)}` };
}

// ---------- project layout ----------

function projectDir(root) {
  return path.join(root, DATA_DIR);
}

function projectSkeletonDirs(root) {
  return [
    '分流卡',
    '单轨/任务卡',
    '单轨/台账',
    '契约',
    '转达',
    '回执',
    '交接手册',
  ].map((p) => path.join(root, DATA_DIR, p));
}

module.exports = {
  DATA_DIR,
  readText,
  writeText,
  ensureDir,
  exists,
  isFile,
  isDir,
  walk,
  toPosix,
  relTo,
  sha256File,
  pad3,
  dateStamp,
  isoDate,
  isoDateTime,
  isoInstant,
  splitFrontmatter,
  parseYamlSubset,
  parseScalar,
  splitTopLevel,
  findPlaceholders,
  isAbsolutePath,
  globToRegExp,
  matchesScope,
  staticPrefix,
  scopesOverlap,
  runGit,
  gitIsRepo,
  gitHead,
  gitHasCommit,
  LEDGER_HEADING,
  parseLedgerEntries,
  listLedgerFiles,
  collectDailyIds,
  nextDailyId,
  projectDir,
  projectSkeletonDirs,
};
