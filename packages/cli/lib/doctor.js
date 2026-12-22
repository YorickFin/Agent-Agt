'use strict';

const fs = require('fs');
const path = require('path');
const {
  DATA_DIR,
  isDir,
  isFile,
  readText,
  splitFrontmatter,
  gitIsRepo,
  gitHead,
  projectSkeletonDirs,
} = require('./util');
const { verify } = require('./verify');

function countMd(dir) {
  if (!isDir(dir)) return 0;
  return fs.readdirSync(dir).filter((n) => n.endsWith('.md')).length;
}

function doctor({ root, home }) {
  const dataDir = path.join(home, DATA_DIR);
  const profileDir = path.join(dataDir, '能力档案');
  const profiles = isDir(profileDir)
    ? fs.readdirSync(profileDir).filter((n) => n.endsWith('.md')).map((name) => {
        const { meta } = splitFrontmatter(readText(path.join(profileDir, name)));
        return { name, confidence: meta && meta.confidence, maxMode: meta && meta.max_mode, hostVersion: meta && meta.host_version };
      })
    : [];

  const projectDir = path.join(root, DATA_DIR);
  const dirs = {};
  for (const dir of projectSkeletonDirs(root)) {
    dirs[path.relative(projectDir, dir) || '.'] = isDir(dir);
  }

  return {
    verify: verify({ root, home, all: true }),
    global: {
      dataDir,
      references: countMd(path.join(dataDir, 'references')),
      templates: countMd(path.join(dataDir, 'templates')),
      hosts: countMd(path.join(dataDir, 'hosts')),
      profiles,
    },
    project: { dir: projectDir, exists: isDir(projectDir), dirs },
    git: { repo: gitIsRepo(root), head: gitHead(root) },
    extras: {
      snapshot: isFile(path.join(projectDir, '快照.md')),
      projectProfile: isFile(path.join(projectDir, '能力档案.md')),
    },
  };
}

module.exports = { doctor };
