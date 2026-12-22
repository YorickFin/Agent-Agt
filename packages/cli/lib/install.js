'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, walk, sha256File } = require('./util');

function resolveAssetRoot() {
  const bundled = path.join(__dirname, '..', 'assets');
  if (fs.existsSync(bundled)) return bundled;
  return path.resolve(__dirname, '..', '..', '..');
}

function readState(file) {
  if (!fs.existsSync(file)) return { files: {} };
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { files: {} };
  }
}

function copyWithGuard(src, dest, state, opts, report) {
  const prevHash = state.files[dest];
  const exists = fs.existsSync(dest);
  const srcHash = sha256File(src);

  if (exists && sha256File(dest) === srcHash) {
    state.files[dest] = srcHash;
    report.push({ action: 'same', dest });
    return;
  }

  const userModified = exists && prevHash && sha256File(dest) !== prevHash;

  if (opts.dryRun) {
    report.push({ action: 'copy', src, dest, userModified });
    return;
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (userModified && !opts.force) {
    fs.copyFileSync(src, dest + '.new');
    report.push({ action: 'conflict', dest, wrote: dest + '.new' });
  } else {
    fs.copyFileSync(src, dest);
    report.push({ action: 'copy', dest });
  }
  state.files[dest] = srcHash;
}

/**
 * 只安装共享数据：references / templates / hosts。
 * 不安装 Skill、不创建链接、不删除文件。
 */
function installShared(opts) {
  const home = path.resolve(opts.home);
  const dataDir = path.join(home, DATA_DIR);
  const stateFile = path.join(dataDir, 'install-state.json');
  const assetRoot = resolveAssetRoot();
  const state = readState(stateFile);
  const report = [];

  for (const category of ['references', 'templates', 'hosts']) {
    const src = path.join(assetRoot, category);
    if (!fs.existsSync(src)) continue;
    for (const f of walk(src, src)) {
      copyWithGuard(f.abs, path.join(dataDir, category, f.rel), state, opts, report);
    }
  }

  if (!opts.dryRun) {
    fs.mkdirSync(path.join(dataDir, '能力档案'), { recursive: true });
    const pkg = require(path.join(__dirname, '..', 'package.json'));
    const next = {
      version: pkg.version,
      dataDir,
      installedAt: new Date().toISOString(),
      files: state.files,
    };
    fs.writeFileSync(stateFile, JSON.stringify(next, null, 2) + '\n', 'utf8');
  }

  return { dataDir, assetRoot, report };
}

module.exports = { resolveAssetRoot, installShared };
