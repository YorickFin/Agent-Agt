'use strict';

const fs = require('fs');
const path = require('path');
const {
  DATA_DIR,
  isDir,
  isFile,
  readText,
  walk,
  splitFrontmatter,
  findPlaceholders,
  isAbsolutePath,
  matchesScope,
  scopesOverlap,
  parseLedgerEntries,
  listLedgerFiles,
  gitIsRepo,
  gitHasCommit,
  projectSkeletonDirs,
} = require('./util');
const { latestHandoverVersion } = require('./newfile');

const EXPECTED_KIND = {
  card: '分流卡',
  task: '任务卡',
  contract: '契约',
  relay: '转达',
  receipt: '回执',
  snapshot: '快照',
  handover: '交接手册',
};

const MODES = ['L0', 'L1', 'L2', 'L3', 'L4'];
const RESULTS = ['ok', 'failed', 'blocked'];
const STAGES = ['奠基', '并行', '收尾'];

function classify(rel) {
  const p = rel;
  if (p === '快照.md') return 'snapshot';
  if (p === '能力档案.md') return 'project-profile';
  if (p.startsWith('分流卡/')) return 'card';
  if (p.startsWith('单轨/任务卡/')) return 'task';
  if (p.startsWith('单轨/台账/')) return 'ledger';
  if (p.startsWith('契约/')) return 'contract';
  if (p.startsWith('转达/')) return 'relay';
  if (p.startsWith('回执/')) return 'receipt';
  if (p.startsWith('交接手册/')) return 'handover';
  return 'unknown';
}

function verify({ root, home, all = false, host }) {
  const errors = [];
  const warnings = [];
  const add = (code, file, message) => errors.push({ code, file: file || '', message });
  const warn = (code, file, message) => warnings.push({ code, file: file || '', message });

  // ---------- 全局共享数据 ----------
  const dataDir = path.join(home, DATA_DIR);
  for (const name of ['协议.md', '分流.md', '台账.md']) {
    const file = path.join(dataDir, 'references', name);
    if (!isFile(file)) add('GLOBAL_DATA_MISSING', file, `缺少 ${name}；运行 npx agent-agt init`);
  }

  if (all) {
    const templateDir = path.join(dataDir, 'templates');
    const templates = isDir(templateDir) ? fs.readdirSync(templateDir).filter((n) => n.endsWith('.md')) : [];
    if (templates.length !== 8) add('GLOBAL_DATA_INCOMPLETE', templateDir, `模板应为 8 个，实际 ${templates.length}；运行 npx agent-agt init`);
    const hostDir = path.join(dataDir, 'hosts');
    const hosts = isDir(hostDir) ? fs.readdirSync(hostDir).filter((n) => n.endsWith('.md')) : [];
    if (hosts.length < 3) add('GLOBAL_DATA_INCOMPLETE', hostDir, `宿主预置应为 3 个，实际 ${hosts.length}；运行 npx agent-agt init`);
  }

  // ---------- 能力档案 ----------
  const profileDir = path.join(dataDir, '能力档案');
  const profiles = isDir(profileDir) ? fs.readdirSync(profileDir).filter((n) => n.endsWith('.md')) : [];
  if (!profiles.length) {
    add('PROFILE_MISSING', profileDir, '缺少能力档案；运行 npx agent-agt profile init --host <宿主名>');
  } else if (host && !profiles.includes(`${host}.md`)) {
    add('PROFILE_MISSING', path.join(profileDir, `${host}.md`), `缺少 ${host} 的能力档案；运行 npx agent-agt profile init --host ${host}`);
  }
  for (const name of profiles) {
    const file = path.join(profileDir, name);
    const { meta } = splitFrontmatter(readText(file));
    if (!meta) {
      add('FRONTMATTER_MISSING', file, '能力档案缺少 frontmatter');
      continue;
    }
    if (!meta.confidence) add('FIELD_MISSING', file, '能力档案缺少 confidence');
    else if (meta.confidence !== '实测') warn('PROFILE_UNVERIFIED', file, `能力档案 ${name} 的 confidence=${meta.confidence}，L4 前必须实测确认`);
    if (!meta.max_mode) warn('FIELD_MISSING', file, '能力档案缺少 max_mode');
  }

  // ---------- 项目骨架 ----------
  const projectDir = path.join(root, DATA_DIR);
  if (!isDir(projectDir)) {
    add('PROJECT_MISSING', projectDir, '项目未初始化；运行 npx agent-agt project init');
    return finish();
  }
  for (const dir of projectSkeletonDirs(root)) {
    if (!isDir(dir)) add('PROJECT_INCOMPLETE', dir, '项目骨架不完整；运行 npx agent-agt project init');
  }

  if (!all) return finish();

  // ---------- 元文件全量校验 ----------
  const files = walk(projectDir, projectDir);
  const docs = [];
  for (const f of files) {
    const kind = classify(f.rel);
    if (kind === 'unknown') {
      warn('UNKNOWN_FILE', f.rel, '不在协议目录清单内的文件');
      continue;
    }
    if (kind === 'project-profile') continue;
    if (kind === 'ledger') {
      docs.push({ kind, rel: f.rel, abs: f.abs, meta: null, body: '', text: readText(f.abs) });
      continue;
    }
    const text = readText(f.abs);
    const { meta, body } = splitFrontmatter(text);
    docs.push({ kind, rel: f.rel, abs: f.abs, meta, body, text });
  }

  for (const doc of docs) {
    if (doc.kind === 'ledger') continue;
    if (!doc.meta) {
      add('FRONTMATTER_MISSING', doc.rel, '缺少 YAML frontmatter');
      continue;
    }
    const expected = EXPECTED_KIND[doc.kind];
    if (doc.meta.kind !== expected) {
      add('KIND_MISMATCH', doc.rel, `kind 应为「${expected}」，实际「${doc.meta.kind}」`);
    }
    checkNameAndFields(doc, add);
    const placeholders = findPlaceholders(doc.meta, doc.body);
    if (placeholders.length) add('PLACEHOLDER_LEFT', doc.rel, `仍有未填写占位符：${placeholders.slice(0, 8).join('、')}`);
  }

  checkIds(docs, add, warn);
  checkContracts(docs, root, add, warn);
  checkSnapshots(docs, root, add, warn);
  checkLedger(docs, root, add, warn);

  return finish();

  function finish() {
    return { ok: errors.length === 0, errors, warnings };
  }
}

function checkNameAndFields(doc, add) {
  const { kind, rel, meta } = doc;

  if (kind === 'card') {
    const m = /^分流卡\/(S-\d{8}-\d{3})\.md$/.exec(rel);
    if (!m) add('NAME_INVALID', rel, '分流卡命名应为 分流卡/S-YYYYMMDD-NNN.md');
    else if (!new RegExp(`#\\s*分流卡\\s*${m[1]}`).test(doc.body)) {
      add('NAME_INVALID', rel, `正文标题未包含 ID ${m[1]}`);
    }
    if (!MODES.includes(meta.mode)) add('FIELD_INVALID', rel, `mode 应为 L0-L4，实际「${meta.mode}」`);
    if (!meta.date) add('FIELD_MISSING', rel, '缺少 date');
  }

  if (kind === 'task') {
    const m = /^单轨\/任务卡\/([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/.exec(rel);
    if (!m) add('NAME_INVALID', rel, '任务卡命名应为 kebab-case.md');
    else if (meta.task_id !== m[1]) add('FIELD_INVALID', rel, `task_id 应与文件名一致（${m[1]}）`);
    if (!['L2', 'L3', 'L4'].includes(meta.mode)) add('FIELD_INVALID', rel, `mode 应为 L2/L3/L4，实际「${meta.mode}」`);
  }

  if (['contract', 'relay', 'receipt'].includes(kind)) {
    const m = /^(契约|转达|回执)\/第(\d+)轮\/(T-[A-Z])-(v\d+)\.md$/.exec(rel);
    if (!m) {
      add('NAME_INVALID', rel, '命名应为 <目录>/第N轮/T-X-vM.md');
    } else {
      if (Number(meta.round) !== Number(m[2])) add('FIELD_INVALID', rel, `round 应与路径一致（${m[2]}）`);
      if (meta.track !== m[3]) add('FIELD_INVALID', rel, `track 应与路径一致（${m[3]}）`);
      if (meta.contract_version !== m[4]) add('FIELD_INVALID', rel, `contract_version 应与路径一致（${m[4]}）`);
    }
    for (const f of ['track', 'round', 'contract_version']) if (!meta[f]) add('FIELD_MISSING', rel, `缺少 ${f}`);
  }

  if (kind === 'contract') {
    if (!Array.isArray(meta.scope) || !meta.scope.length) add('FIELD_INVALID', rel, 'scope 必须是非空数组');
    if (!meta.receipt) add('FIELD_MISSING', rel, '缺少 receipt');
    else if (isAbsolutePath(meta.receipt)) add('ABS_PATH', rel, `receipt 不能是绝对路径：${meta.receipt}`);
    for (const s of Array.isArray(meta.scope) ? meta.scope : []) {
      if (isAbsolutePath(s)) add('ABS_PATH', rel, `scope 不能是绝对路径：${s}`);
    }
  }

  if (kind === 'relay') {
    if (!Array.isArray(meta.pointers) || !meta.pointers.length) add('FIELD_INVALID', rel, 'pointers 必须是非空数组');
    for (const p of Array.isArray(meta.pointers) ? meta.pointers : []) {
      if (isAbsolutePath(p)) add('ABS_PATH', rel, `pointers 不能是绝对路径：${p}`);
    }
  }

  if (kind === 'receipt') {
    if (!RESULTS.includes(meta.result)) add('FIELD_INVALID', rel, `result 应为 ok/failed/blocked，实际「${meta.result}」`);
    if (!Array.isArray(meta.artifacts)) add('FIELD_INVALID', rel, 'artifacts 必须是数组');
    for (const a of Array.isArray(meta.artifacts) ? meta.artifacts : []) {
      if (typeof a !== 'string') continue;
      if (isAbsolutePath(a)) add('ABS_PATH', rel, `artifacts 不能是绝对路径：${a}`);
      if (a.startsWith(`${DATA_DIR}/`)) add('ARTIFACT_IS_META', rel, `artifacts 不能是元文件：${a}`);
      if (a === rel) add('ARTIFACT_IS_RECEIPT', rel, 'artifacts 不能包含回执自身');
    }
  }

  if (kind === 'snapshot') {
    if (!meta.round) add('FIELD_MISSING', rel, '缺少 round');
    if (!meta.batch) add('FIELD_MISSING', rel, '缺少 batch');
    if (!meta.handover_version) add('FIELD_MISSING', rel, '缺少 handover_version');
  }

  if (kind === 'handover') {
    const m = /^交接手册\/第(\d+)版-.+\.md$/.exec(rel);
    if (!m) add('NAME_INVALID', rel, '交接手册命名应为 第N版-<事件>.md');
    else if (Number(meta.version) !== Number(m[1])) add('FIELD_INVALID', rel, `version 应与文件名一致（${m[1]}）`);
    if (!STAGES.includes(meta.stage)) add('FIELD_INVALID', rel, `stage 应为 奠基/并行/收尾，实际「${meta.stage}」`);
  }
}

function docKey(rel) {
  const m = /^(?:契约|转达|回执)\/第(\d+)轮\/(T-[A-Z])-(v\d+)\.md$/.exec(rel);
  return m ? `${m[1]}/${m[2]}-${m[3]}` : null;
}

function projectPath(p) {
  return String(p).replace(/\\/g, '/').replace(/^\.\//, '');
}

function checkContracts(docs, root, add, warn) {
  const contracts = docs.filter((d) => d.kind === 'contract');
  const receipts = docs.filter((d) => d.kind === 'receipt');
  const relays = docs.filter((d) => d.kind === 'relay');
  const contractByKey = new Map(contracts.map((d) => [docKey(d.rel), d]));

  for (const c of contracts) {
    const expected = `${DATA_DIR}/` + c.rel.replace(/^契约\//, '回执/');
    if (c.meta.receipt && projectPath(c.meta.receipt) !== expected) {
      add('CONTRACT_RECEIPT_MISMATCH', c.rel, `receipt 应为 ${expected}，实际 ${c.meta.receipt}`);
    }
    if (c.meta.receipt && !isFile(path.join(root, projectPath(c.meta.receipt)))) {
      add('RECEIPT_MISSING', c.rel, `回执文件不存在：${c.meta.receipt}`);
    }
  }

  for (const r of receipts) {
    const key = docKey(r.rel);
    const c = contractByKey.get(key);
    if (!c) {
      add('CONTRACT_MISSING', r.rel, `找不到同键契约：${DATA_DIR}/${r.rel.replace(/^回执\//, '契约/')}`);
      continue;
    }
    if (r.meta.contract_version !== c.meta.contract_version) {
      add('CONTRACT_VERSION_MISMATCH', r.rel, `回执 ${r.meta.contract_version} ≠ 契约 ${c.meta.contract_version}`);
    }
    const scope = Array.isArray(c.meta.scope) ? c.meta.scope : [];
    for (const a of Array.isArray(r.meta.artifacts) ? r.meta.artifacts : []) {
      if (typeof a !== 'string' || a.startsWith('<')) continue;
      const artifact = projectPath(a);
      if (!scope.some((s) => matchesScope(artifact, s))) {
        add('ARTIFACT_OUTSIDE_SCOPE', r.rel, `产物不在 scope 内：${a}`);
      }
      if (r.meta.result === 'ok' && !isFile(path.join(root, artifact))) {
        add('ARTIFACT_MISSING', r.rel, `result=ok 但产物不存在：${a}`);
      } else if (r.meta.result !== 'ok' && !isFile(path.join(root, artifact))) {
        warn('ARTIFACT_MISSING', r.rel, `产物不存在（result=${r.meta.result}）：${a}`);
      }
    }
  }

  for (const r of relays) {
    const pointers = (Array.isArray(r.meta.pointers) ? r.meta.pointers : []).map(projectPath);
    const contractRel = `${DATA_DIR}/` + r.rel.replace(/^转达\//, '契约/');
    if (!pointers.includes(contractRel)) {
      add('POINTER_MISSING', r.rel, `pointers 未包含契约 ${contractRel}`);
    }
    for (const p of pointers) {
      if (typeof p === 'string' && !isFile(path.join(root, p))) {
        add('POINTER_MISSING', r.rel, `指针目标不存在：${p}`);
      }
    }
  }

  const byRound = new Map();
  for (const c of contracts) {
    const m = /第(\d+)轮/.exec(c.rel);
    if (!m) continue;
    if (!byRound.has(m[1])) byRound.set(m[1], []);
    byRound.get(m[1]).push(c);
  }
  for (const [round, list] of byRound) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const sa = Array.isArray(a.meta.scope) ? a.meta.scope : [];
        const sb = Array.isArray(b.meta.scope) ? b.meta.scope : [];
        for (const x of sa) {
          for (const y of sb) {
            if (scopesOverlap(x, y)) {
              add('SCOPE_OVERLAP', `第${round}轮`, `${a.meta.track} 的 ${x} 与 ${b.meta.track} 的 ${y} 相交`);
            }
          }
        }
      }
    }
  }
}

function checkSnapshots(docs, root, add, warn) {
  const contracts = docs.filter((d) => d.kind === 'contract');
  const snapshots = docs.filter((d) => d.kind === 'snapshot');
  const handovers = docs.filter((d) => d.kind === 'handover');
  const latest = latestHandoverVersion(root);

  if (contracts.length && !snapshots.length) {
    warn('SNAPSHOT_MISSING', `${DATA_DIR}/快照.md`, '存在契约但缺少快照');
  }

  for (const s of snapshots) {
    const v = Number(s.meta.handover_version);
    if (!latest) {
      add('HANDOVER_MISSING', s.rel, '快照要求 handover_version，但交接手册目录为空');
    } else if (v !== latest) {
      add('HANDOVER_VERSION_MISMATCH', s.rel, `handover_version=${v} ≠ 最新交接手册第 ${latest} 版`);
    }
  }

  if (handovers.length) {
    const versions = handovers.map((h) => Number(h.meta.version)).filter((n) => Number.isFinite(n));
    if (!versions.includes(latest)) {
      add('HANDOVER_VERSION_MISMATCH', '交接手册', `最新版 ${latest} 缺少对应文件`);
    }
  }
}

function checkLedger(docs, root, add, warn) {
  const ledgers = docs.filter((d) => d.kind === 'ledger');
  const isRepo = gitIsRepo(root);
  if (!isRepo) warn('GIT_MISSING', root, '当前目录不是 git 仓库，台账 commit 无法校验真实性');

  for (const l of ledgers) {
    const m = /^单轨\/台账\/(\d{4})-(\d{2})\.md$/.exec(l.rel);
    if (!m) {
      add('NAME_INVALID', l.rel, '台账命名应为 YYYY-MM.md');
      continue;
    }
    const entries = parseLedgerEntries(l.text);
    if (!entries.length) {
      warn('EMPTY_LEDGER', l.rel, '台账没有条目');
      continue;
    }
    for (const e of entries) {
      const need = ['需求', '改动', '证据', '结论', 'commit'];
      for (const key of need) {
        if (!e.fields[key]) add('FIELD_MISSING', l.rel, `${e.id} 缺少字段「${key}」`);
      }
      if (!e.fields['目标 / 非目标'] && !e.fields['目标'] && !e.fields['非目标']) {
        add('FIELD_MISSING', l.rel, `${e.id} 缺少字段「目标 / 非目标」`);
      }
      for (const [key, value] of Object.entries(e.fields)) {
        if (value.includes('<待补>') || value.includes('<hash>')) {
          add('PLACEHOLDER_LEFT', l.rel, `${e.id} 的「${key}」仍是占位符`);
        }
      }
      const commit = String(e.fields.commit || '').replace(/`/g, '').trim();
      const hash = (commit.match(/[0-9a-f]{7,40}/i) || [])[0];
      if (!hash) {
        add('LEDGER_COMMIT_MISSING', l.rel, `${e.id} 的 commit 不是有效 hash：${commit}`);
      } else if (isRepo && !gitHasCommit(root, hash)) {
        add('LEDGER_COMMIT_UNKNOWN', l.rel, `${e.id} 的 commit 在仓库中不存在：${hash}`);
      }
    }
  }
}

function checkIds(docs, add, warn) {
  const seen = new Map();
  const byStamp = new Map();

  // 协议：台账条目与分流卡共用同一当日序列，同号表示同一任务，
  // 只有同类型内重复才算错误（同一任务可有一张分流卡 + 一条台账）。
  const push = (id, rel, kind) => {
    const m = /^S-(\d{8})-(\d{3})$/.exec(id);
    if (!m) return;
    const key = `${kind}:${id}`;
    if (seen.has(key)) add('ID_DUPLICATE', rel, `ID 重复：${id}（另见 ${seen.get(key)}）`);
    else seen.set(key, rel);
    if (!byStamp.has(m[1])) byStamp.set(m[1], new Set());
    byStamp.get(m[1]).add(Number(m[2]));
  };

  for (const d of docs) {
    if (d.kind === 'card') {
      const m = /^分流卡\/(S-\d{8}-\d{3})\.md$/.exec(d.rel);
      if (m) push(m[1], d.rel, 'card');
    }
    if (d.kind === 'ledger') {
      for (const e of parseLedgerEntries(d.text)) push(e.id, d.rel, 'ledger');
    }
  }

  for (const [stamp, seqSet] of byStamp) {
    const sorted = [...seqSet].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] > sorted[i - 1] + 1) {
        warn('ID_GAP', '台账/分流卡', `${stamp} 序号不连续：${sorted[i - 1]} → ${sorted[i]}（可能被已删除的分流卡占用）`);
      }
    }
    if (sorted.length && sorted[0] !== 1) {
      warn('ID_GAP', '台账/分流卡', `${stamp} 起始序号不是 001：${sorted[0]}`);
    }
  }
}

module.exports = { verify, classify };
