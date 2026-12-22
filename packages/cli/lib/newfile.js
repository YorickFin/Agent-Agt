'use strict';

const fs = require('fs');
const path = require('path');
const {
  DATA_DIR,
  exists,
  ensureDir,
  isDir,
  isFile,
  nextDailyId,
  isoDate,
  isoInstant,
  projectDir,
  projectSkeletonDirs,
  writeText,
} = require('./util');
const { projectInit } = require('./project');
const { render } = require('./render');

function ensureProject(root) {
  if (!isDir(projectDir(root))) projectInit({ root });
  for (const dir of projectSkeletonDirs(root)) ensureDir(dir);
}

function parseContractPath(input) {
  const p = String(input).replace(/\\/g, '/').replace(/^\.\//, '');
  const m = /(?:^|\/)契约\/(第(\d+)轮)\/(T-[A-Z])-(v\d+)\.md$/.exec(p);
  if (!m) throw new Error(`--contract 需形如 .agent-agt/契约/第1轮/T-A-v1.md，收到：${input}`);
  return { rel: p.startsWith('.agent-agt/') ? p : `${DATA_DIR}/${m[1]}/${m[3]}-${m[4]}.md`, round: Number(m[2]), track: m[3], version: m[4] };
}

function latestRound(root) {
  const dir = path.join(root, DATA_DIR, '契约');
  if (!isDir(dir)) return 1;
  const rounds = fs
    .readdirSync(dir)
    .map((n) => /^第(\d+)轮$/.exec(n))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  return rounds.length ? Math.max(...rounds) : 1;
}

function latestHandoverVersion(root) {
  const dir = path.join(root, DATA_DIR, '交接手册');
  if (!isDir(dir)) return 0;
  const versions = fs
    .readdirSync(dir)
    .map((n) => /^第(\d+)版-.+\.md$/.exec(n))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  return versions.length ? Math.max(...versions) : 0;
}

function writeNew(file, text, force) {
  if (isFile(file) && !force) {
    throw new Error(`文件已存在：${file}（如需覆盖加 --force）`);
  }
  writeText(file, text);
}

function newFile({ root, kind, opts }) {
  ensureProject(root);
  const dataDir = path.join(root, DATA_DIR);

  if (kind === 'card') {
    if (!opts.mode) throw new Error('new card 需要 --mode L0|L1|L2|L3|L4');
    const id = opts.id || nextDailyId(root).id;
    const rel = `${DATA_DIR}/分流卡/${id}.md`;
    const text = render('card', { mode: opts.mode, date: isoDate(), id });
    writeNew(path.join(root, rel), text, opts.force);
    return { rel, path: path.join(root, rel) };
  }

  if (kind === 'task') {
    if (!opts.task) throw new Error('new task 需要 --task <kebab-slug>');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(opts.task)) {
      throw new Error('--task 必须是 kebab-case，例如 script-enforced-governance');
    }
    if (!opts.mode) throw new Error('new task 需要 --mode L2|L3|L4');
    const rel = `${DATA_DIR}/单轨/任务卡/${opts.task}.md`;
    const text = render('task', { taskId: opts.task, mode: opts.mode, title: opts.title || opts.task });
    writeNew(path.join(root, rel), text, opts.force);
    return { rel, path: path.join(root, rel) };
  }

  if (kind === 'contract') {
    if (!opts.track) throw new Error('new contract 需要 --track T-A');
    const round = Number(opts.round || latestRound(root));
    const version = opts.version || 'v1';
    const scope = (opts.scope || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!scope.length) throw new Error('new contract 需要 --scope "src/a/**,test/a/**"');
    const contractRel = `${DATA_DIR}/契约/第${round}轮/${opts.track}-${version}.md`;
    const receiptRel = `${DATA_DIR}/回执/第${round}轮/${opts.track}-${version}.md`;
    const text = render('contract', {
      track: opts.track,
      round,
      version,
      scope,
      receiptRel,
      contractRel,
      createdAt: isoInstant(),
    });
    writeNew(path.join(root, contractRel), text, opts.force);
    return { rel: contractRel, path: path.join(root, contractRel) };
  }

  if (kind === 'relay') {
    let { round, track, version, rel: contractRel } = opts.contract
      ? parseContractPath(opts.contract)
      : { round: Number(opts.round || latestRound(root)), track: opts.track, version: opts.version || 'v1' };
    if (!track) throw new Error('new relay 需要 --contract 或 --track');
    if (!opts.contract) contractRel = `${DATA_DIR}/契约/第${round}轮/${track}-${version}.md`;
    const receiptRel = `${DATA_DIR}/回执/第${round}轮/${track}-${version}.md`;
    const rel = `${DATA_DIR}/转达/第${round}轮/${track}-${version}.md`;
    const pointers = opts.pointers
      ? opts.pointers.split(',').map((s) => s.trim()).filter(Boolean)
      : [contractRel];
    const text = render('relay', { track, round, version, pointers, contractRel, receiptRel });
    writeNew(path.join(root, rel), text, opts.force);
    return { rel, path: path.join(root, rel) };
  }

  if (kind === 'receipt') {
    const parsed = opts.contract
      ? parseContractPath(opts.contract)
      : { round: Number(opts.round || latestRound(root)), track: opts.track, version: opts.version || 'v1' };
    if (!parsed.track) throw new Error('new receipt 需要 --contract 或 --track');
    const { round, track, version } = parsed;
    const contractRel = opts.contract ? parsed.rel : `${DATA_DIR}/契约/第${round}轮/${track}-${version}.md`;
    const artifacts = opts.artifacts
      ? opts.artifacts.split(',').map((s) => s.trim()).filter(Boolean)
      : ['<交付产物路径>'];
    const rel = `${DATA_DIR}/回执/第${round}轮/${track}-${version}.md`;
    const text = render('receipt', { track, round, version, artifacts, contractRel });
    writeNew(path.join(root, rel), text, opts.force);
    return { rel, path: path.join(root, rel) };
  }

  if (kind === 'snapshot') {
    const round = Number(opts.round || latestRound(root));
    const batch = Number(opts.batch || 1);
    const latest = latestHandoverVersion(root);
    const handoverVersion = Number(opts['handover-version'] || latest || 1);
    const rel = `${DATA_DIR}/快照.md`;
    const text = render('snapshot', { round, batch, handoverVersion });
    writeNew(path.join(root, rel), text, opts.force);
    return { rel, path: path.join(root, rel) };
  }

  if (kind === 'handover') {
    if (!opts.stage) throw new Error('new handover 需要 --stage 奠基|并行|收尾');
    if (!opts.event) throw new Error('new handover 需要 --event <事件>');
    const version = Number(opts.version || latestHandoverVersion(root) + 1);
    const round = Number(opts.round || latestRound(root));
    const rel = `${DATA_DIR}/交接手册/第${version}版-${opts.event}.md`;
    const text = render('handover', {
      version,
      stage: opts.stage,
      event: opts.event,
      round,
      contractVersion: opts['contract-version'] || 'v1',
      taskRel: opts.task ? `${DATA_DIR}/单轨/任务卡/${opts.task}.md` : '',
    });
    writeNew(path.join(root, rel), text, opts.force);
    return { rel, path: path.join(root, rel) };
  }

  throw new Error(`未知类型：${kind}（可用：card/task/contract/relay/receipt/snapshot/handover）`);
}

module.exports = { newFile, parseContractPath, latestRound, latestHandoverVersion };
