'use strict';

const fs = require('fs');
const path = require('path');
const {
  DATA_DIR,
  ensureDir,
  isDir,
  isFile,
  readText,
  nextDailyId,
  isoDateTime,
  gitHead,
  gitIsRepo,
  dateStamp,
  projectDir,
  projectSkeletonDirs,
} = require('./util');
const { projectInit } = require('./project');

const TBD = '<待补>';

function record({ root, opts }) {
  if (!opts.mode || !/^L[0-4]$/.test(opts.mode)) throw new Error('record 需要 --mode L0|L1|L2|L3|L4');
  if (!opts.need) throw new Error('record 需要 --need "<需求原话或概括>"');

  if (!isDir(projectDir(root))) projectInit({ root });
  for (const dir of projectSkeletonDirs(root)) ensureDir(dir);

  const dir = path.join(root, DATA_DIR, '单轨', '台账');
  ensureDir(dir);
  const now = new Date();
  const stamp = dateStamp(now);
  const file = path.join(dir, `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}.md`);
  const { id } = nextDailyId(root, now);

  const commit = opts.commit || (gitIsRepo(root) ? gitHead(root) : '') || TBD;
  const goal = opts.goal || TBD;
  const nonGoal = opts['non-goal'] || TBD;
  const entry = [
    `## ${id} · ${isoDateTime(now)} · ${opts.mode}`,
    '',
    `- 需求：${opts.need}`,
    `- 目标 / 非目标：${goal}；${nonGoal}`,
    `- 改动：${opts.changes || TBD}`,
    `- 证据：${opts.evidence || TBD}`,
    `- 结论：${opts.conclusion || TBD}`,
    `- 未决：${opts.pending || '无'}`,
    `- 回滚：${opts.rollback || TBD}`,
    `- commit：\`${commit}\``,
    '',
  ].join('\n');

  let prefix = '';
  if (isFile(file)) {
    prefix = readText(file);
    if (prefix && !prefix.endsWith('\n')) prefix += '\n';
    if (prefix && !prefix.endsWith('\n\n')) prefix += '\n';
  }
  fs.writeFileSync(file, prefix + entry, 'utf8');
  return { id, file };
}

module.exports = { record };
