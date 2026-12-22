'use strict';

const fs = require('fs');
const path = require('path');
const {
  DATA_DIR,
  ensureDir,
  isDir,
  isFile,
  readText,
  writeText,
  isoInstant,
  projectSkeletonDirs,
} = require('./util');
const { resolveAssetRoot } = require('./install');

function projectInit({ root }) {
  const created = [];
  const skipped = [];
  for (const dir of projectSkeletonDirs(root)) {
    if (isDir(dir)) {
      skipped.push(dir);
      continue;
    }
    ensureDir(dir);
    created.push(dir);
  }
  return { created, skipped, dataDir: path.join(root, DATA_DIR) };
}

function pickProfileSource({ home, host }) {
  const installed = path.join(home, DATA_DIR, 'hosts', `${host}.md`);
  if (isFile(installed)) return installed;
  const bundled = path.join(resolveAssetRoot(), 'hosts', `${host}.md`);
  if (isFile(bundled)) return bundled;
  const template = path.join(resolveAssetRoot(), 'hosts', '能力档案-模板.md');
  if (isFile(template)) return template;
  throw new Error(`找不到 ${host} 的能力档案来源，请先运行 agent-agt init`);
}

function rewriteProfile(text, { host }) {
  let out = text;
  const note = '由 profile init 自动生成，未在本机实测；L4 前须按 P1-P6 重测并把 confidence 改为 实测。';

  const setLine = (src, key, value) => {
    const re = new RegExp(`^${key}:.*$`, 'm');
    if (re.test(src)) return src.replace(re, `${key}: ${value}`);
    return `${src.replace(/^---\r?\n/, `---\n${key}: ${value}\n`)}`;
  };

  const currentHost = (/^host:\s*(.*)$/m.exec(out) || [])[1] || '';
  if (!currentHost.trim() || currentHost.includes('<')) out = setLine(out, 'host', host);

  const currentVersion = (/^host_version:\s*(.*)$/m.exec(out) || [])[1] || '';
  if (!currentVersion.trim() || currentVersion.includes('<')) out = setLine(out, 'host_version', 'unknown');

  out = setLine(out, 'probed_at', isoInstant());
  out = setLine(out, 'probe_cost', '0');
  out = setLine(out, 'confidence', '未验证');
  out = setLine(out, 'notes', note);
  return out;
}

function profileInit({ home, host = 'agents', force = false }) {
  const source = pickProfileSource({ home, host });
  const dir = path.join(home, DATA_DIR, '能力档案');
  ensureDir(dir);
  const dest = path.join(dir, `${host}.md`);
  if (isFile(dest) && !force) {
    return { path: dest, exists: true, source };
  }
  if (isFile(dest) && force) {
    fs.copyFileSync(dest, dest + '.bak');
  }
  const text = rewriteProfile(readText(source), { host });
  writeText(dest, text);
  return { path: dest, exists: false, source };
}

module.exports = { projectInit, profileInit, pickProfileSource };
