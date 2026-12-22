'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.resolve(__dirname, '..', 'index.js');

function run(args, cwd) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function json(args, cwd) {
  const r = run([...args, '--json'], cwd);
  assert.ok(r.out.trim(), `无输出：${r.err}`);
  return JSON.parse(r.out);
}

function tempBase() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agt33-'));
}

function setup() {
  const base = tempBase();
  const home = path.join(base, 'home');
  const proj = path.join(base, 'proj');
  fs.mkdirSync(proj, { recursive: true });
  assert.strictEqual(run(['init', '--root', home]).code, 0);
  assert.strictEqual(run(['profile', 'init', '--home', home, '--host', 'trae-cn']).code, 0);
  assert.strictEqual(run(['project', 'init', '--root', proj]).code, 0);
  return { base, home, proj };
}

function w(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

function cleanProject({ home, proj }) {
  w(proj, '.agent-agt/分流卡/S-20261118-001.md', `---
kind: 分流卡
mode: L3
date: 2026-11-18
---

# 分流卡 S-20261118-001

- 需求原话：实现 sum
- 模式：L3
- 依据：先定验收再动码
- 未知项：无
- 必产：任务卡、台账
- 下一步：写任务卡
`);

  w(proj, '.agent-agt/单轨/任务卡/clean-task.md', `---
kind: 任务卡
task_id: clean-task
mode: L3
---

# 任务卡：clean-task

## 目标

实现 sum。

## 非目标

无。

## 未知项

无。

## 假设

无。

## 候选方案

无。

## 验收

- 运行 node --test test/a/sum.test.js，退出码 0。

## 文件边界

| 轨 | scope.paths | 产物 |
|---|---|---|
| T-A | src/a/** | src/a/sum.js |
`);

  w(proj, 'src/a/sum.js', 'module.exports = (a, b) => a + b;\n');

  w(proj, '.agent-agt/契约/第1轮/T-A-v1.md', `---
kind: 契约
track: T-A
round: 1
contract_version: v1
scope: ["src/a/**"]
receipt: .agent-agt/回执/第1轮/T-A-v1.md
created_at: 2026-11-18T00:00:00.000Z
---

# 契约 T-A（第 1 轮 / v1）

## 目标

实现 sum。

## 非目标

无。

## 产物

- src/a/sum.js

## 验收

- 运行 node --test test/a/sum.test.js，退出码 0。

## 红线

- 不越界。

## 执行步骤

1. 写 src/a/sum.js。
2. 写回执 .agent-agt/回执/第1轮/T-A-v1.md。
`);

  w(proj, '.agent-agt/转达/第1轮/T-A-v1.md', `---
kind: 转达
track: T-A
round: 1
contract_version: v1
pointers: [".agent-agt/契约/第1轮/T-A-v1.md"]
---

# 转达 T-A（第 1 轮）

- 契约：.agent-agt/契约/第1轮/T-A-v1.md
`);

  w(proj, '.agent-agt/回执/第1轮/T-A-v1.md', `---
kind: 回执
track: T-A
round: 1
contract_version: v1
result: ok
artifacts: ["src/a/sum.js"]
---

# 回执 T-A（第 1 轮 / v1）

## 依据

- 契约：.agent-agt/契约/第1轮/T-A-v1.md
- 版本：v1

## 产物

- src/a/sum.js

## 自检

- 未越界。

## 未决

无。
`);

  w(proj, '.agent-agt/交接手册/第1版-收尾.md', `---
kind: 交接手册
version: 1
stage: 收尾
---

# 交接手册 第 1 版（收尾）

## 当前状态

- 阶段：收尾
- 当前 contract_version：v1

## 轨道状态

| 轨 | 状态 |
|---|---|
| T-A | 已完成 |

## 欠账清单

- 无。

## 重跑方式

- 无。

## 冷启动首条消息

读取本手册。
`);

  w(proj, '.agent-agt/快照.md', `---
kind: 快照
round: 1
batch: 1
handover_version: 1
---

# 快照（第 1 轮）

## 轨道状态

| 轨 | 结果 |
|---|---|
| T-A | ok |

## 越界扫描

- 命中：无

## 实检

- node --test test/a/sum.test.js → 0

## 提交

- 产物提交：abc1234

## 待处理

- 无
`);

  return { home, proj };
}

test('init 只安装 14 个共享文件，不创建 .agents/skills', () => {
  const base = tempBase();
  const home = path.join(base, 'home');
  const r = run(['init', '--root', home]);
  assert.strictEqual(r.code, 0, r.err);
  const data = path.join(home, '.agent-agt');
  assert.strictEqual(fs.readdirSync(path.join(data, 'references')).filter((n) => n.endsWith('.md')).length, 3);
  assert.strictEqual(fs.readdirSync(path.join(data, 'templates')).filter((n) => n.endsWith('.md')).length, 8);
  assert.strictEqual(fs.readdirSync(path.join(data, 'hosts')).filter((n) => n.endsWith('.md')).length, 3);
  assert.ok(fs.existsSync(path.join(data, 'install-state.json')));
  assert.ok(!fs.existsSync(path.join(home, '.agents', 'skills')));
});

test('project init 幂等且骨架完整', () => {
  const { proj } = setup();
  const dirs = ['分流卡', '单轨/任务卡', '单轨/台账', '契约', '转达', '回执', '交接手册'];
  for (const d of dirs) assert.ok(fs.existsSync(path.join(proj, '.agent-agt', d)), d);
  const again = run(['project', 'init', '--root', proj]);
  assert.strictEqual(again.code, 0);
  assert.match(again.out, /新建 0 个目录，已存在 7 个/);
});

test('profile init 生成未验证档案且不覆盖已有文件', () => {
  const { home } = setup();
  const file = path.join(home, '.agent-agt', '能力档案', 'trae-cn.md');
  assert.ok(fs.existsSync(file));
  assert.match(fs.readFileSync(file, 'utf8'), /confidence: 未验证/);
  fs.writeFileSync(file, 'SENTINEL', 'utf8');
  const r = run(['profile', 'init', '--home', home, '--host', 'trae-cn']);
  assert.strictEqual(r.code, 0);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'SENTINEL');
  assert.strictEqual(run(['profile', 'init', '--home', home, '--host', 'trae-cn', '--force']).code, 0);
  assert.ok(fs.existsSync(file + '.bak'));
  assert.notStrictEqual(fs.readFileSync(file, 'utf8'), 'SENTINEL');
});

test('new 自动生成 ID 与路径，record 只追加', () => {
  const { proj } = setup();
  assert.strictEqual(run(['new', 'card', '--mode', 'L2', '--root', proj]).code, 0);
  assert.strictEqual(run(['new', 'card', '--mode', 'L2', '--root', proj]).code, 0);
  const cards = fs.readdirSync(path.join(proj, '.agent-agt', '分流卡')).sort();
  assert.strictEqual(cards.length, 2);
  assert.match(cards[0], /^S-\d{8}-001\.md$/);
  assert.match(cards[1], /^S-\d{8}-002\.md$/);

  const r1 = run(['record', '--mode', 'L0', '--need', '第一条', '--root', proj]);
  assert.strictEqual(r1.code, 0, r1.err);
  const ledger = fs.readdirSync(path.join(proj, '.agent-agt', '单轨', '台账'))[0];
  const file = path.join(proj, '.agent-agt', '单轨', '台账', ledger);
  const before = fs.readFileSync(file, 'utf8');
  const r2 = run(['record', '--mode', 'L0', '--need', '第二条', '--root', proj]);
  assert.strictEqual(r2.code, 0, r2.err);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.startsWith(before), '历史内容被改写');
  assert.match(after, /## S-\d{8}-003 · .*L0[\s\S]*- 需求：第一条/);
  assert.match(after, /## S-\d{8}-004 · .*L0[\s\S]*- 需求：第二条/);
});

test('干净样例 verify --all 通过', () => {
  const s = setup();
  cleanProject(s);
  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  assert.deepStrictEqual(v.errors, []);
});

test('坏样例：缺 kind、版本错配、越界产物、绝对路径', () => {
  const s = setup();
  cleanProject(s);
  w(s.proj, '.agent-agt/回执/第1轮/T-A-v1.md', `---
track: T-A
round: 1
contract_version: v2
result: ok
artifacts: ["C:\\tmp\\x.js"]
---

# 回执 T-A
`);
  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  const codes = v.errors.map((e) => e.code);
  assert.ok(codes.includes('KIND_MISMATCH'), codes.join(','));
  assert.ok(codes.includes('CONTRACT_VERSION_MISMATCH'), codes.join(','));
  assert.ok(codes.includes('ABS_PATH'), codes.join(','));
  assert.ok(codes.includes('ARTIFACT_OUTSIDE_SCOPE'), codes.join(','));
});

test('坏样例：台账无 commit、占位符残留', () => {
  const s = setup();
  cleanProject(s);
  w(s.proj, '.agent-agt/单轨/台账/2026-11.md', `## S-20261118-004 · 2026-11-18 10:00 · L0

- 需求：测试
- 目标 / 非目标：无；无
- 改动：无
- 证据：无
- 结论：完成
- commit：
`);
  w(s.proj, '.agent-agt/分流卡/S-20261118-005.md', `---
kind: 分流卡
mode: L2
date: 2026-11-18
---

# 分流卡 S-20261118-005

- 需求原话：<用户原话>
`);
  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  const codes = v.errors.map((e) => e.code);
  assert.ok(codes.includes('LEDGER_COMMIT_MISSING'), codes.join(','));
  assert.ok(codes.includes('PLACEHOLDER_LEFT'), codes.join(','));
});

test('同一任务的分流卡与台账同号不算重复', () => {
  const s = setup();
  cleanProject(s);
  w(s.proj, '.agent-agt/单轨/台账/2026-11.md', `## S-20261118-001 · 2026-11-18 10:00 · L3

- 需求：实现 sum
- 目标 / 非目标：实现 sum；不改其他文件
- 改动：src/a/sum.js
- 证据：node --test test/a/sum.test.js → 退出码 0
- 结论：完成
- commit：\`358b5f5\`
`);
  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  const codes = v.errors.map((e) => e.code);
  assert.ok(!codes.includes('ID_DUPLICATE'), codes.join(','));
});

test('坏样例：同一台账内 ID 重复', () => {
  const s = setup();
  cleanProject(s);
  const entry = `## S-20261118-006 · 2026-11-18 10:00 · L0

- 需求：测试
- 目标 / 非目标：无；无
- 改动：无
- 证据：无
- 结论：完成
- commit：\`358b5f5\`
`;
  w(s.proj, '.agent-agt/单轨/台账/2026-11.md', entry + '\n' + entry);
  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  const codes = v.errors.map((e) => e.code);
  assert.ok(codes.includes('ID_DUPLICATE'), codes.join(','));
});

test('坏样例：交接手册版本错配与 scope 相交', () => {
  const s = setup();
  cleanProject(s);
  const snapshot = path.join(s.proj, '.agent-agt', '快照.md');
  fs.writeFileSync(snapshot, fs.readFileSync(snapshot, 'utf8').replace('handover_version: 1', 'handover_version: 2'));

  w(s.proj, '.agent-agt/契约/第1轮/T-B-v1.md', `---
kind: 契约
track: T-B
round: 1
contract_version: v1
scope: ["src/a/b/**"]
receipt: .agent-agt/回执/第1轮/T-B-v1.md
created_at: 2026-11-18T00:00:00.000Z
---

# 契约 T-B（第 1 轮 / v1）

## 目标

覆盖子目录。

## 非目标

无。

## 产物

- src/a/b/x.js

## 验收

- 退出码 0。

## 红线

- 不越界。

## 执行步骤

1. 写文件。
`);

  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  const codes = v.errors.map((e) => e.code);
  assert.ok(codes.includes('HANDOVER_VERSION_MISMATCH'), codes.join(','));
  assert.ok(codes.includes('SCOPE_OVERLAP'), codes.join(','));
  assert.ok(codes.includes('RECEIPT_MISSING'), codes.join(','));
});

test('坏样例：全局通配 ** 与子目录 scope 相交', () => {
  const s = setup();
  cleanProject(s);
  w(s.proj, '.agent-agt/契约/第1轮/T-B-v1.md', `---
kind: 契约
track: T-B
round: 1
contract_version: v1
scope: ["**"]
receipt: .agent-agt/回执/第1轮/T-B-v1.md
created_at: 2026-11-18T00:00:00.000Z
---

# 契约 T-B（第 1 轮 / v1）

## 目标

覆盖全仓库。

## 非目标

无。

## 产物

- 无。

## 验收

- 退出码 0。

## 红线

- 不越界。

## 执行步骤

1. 写文件。
`);
  const v = json(['verify', '--all', '--root', s.proj, '--home', s.home], s.proj);
  assert.ok(v.errors.some((e) => e.code === 'SCOPE_OVERLAP'), JSON.stringify(v.errors));
});

test('new 生成的元文件 frontmatter 符合协议', () => {
  const { splitFrontmatter } = require('../lib/util');
  const { proj } = setup();
  assert.strictEqual(run(['new', 'card', '--mode', 'L3', '--root', proj]).code, 0);
  const cardName = fs.readdirSync(path.join(proj, '.agent-agt', '分流卡'))[0];
  const card = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '分流卡', cardName), 'utf8'));
  assert.strictEqual(card.meta.kind, '分流卡');
  assert.strictEqual(card.meta.mode, 'L3');
  assert.match(card.meta.date, /^\d{4}-\d{2}-\d{2}$/);

  assert.strictEqual(run(['new', 'task', '--mode', 'L3', '--task', 'field-task', '--root', proj]).code, 0);
  const task = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '单轨', '任务卡', 'field-task.md'), 'utf8'));
  assert.strictEqual(task.meta.kind, '任务卡');
  assert.strictEqual(task.meta.task_id, 'field-task');
  assert.strictEqual(task.meta.mode, 'L3');

  assert.strictEqual(run(['new', 'contract', '--track', 'T-A', '--round', '2', '--version', 'v3', '--scope', 'src/a/**', '--root', proj]).code, 0);
  const contract = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '契约', '第2轮', 'T-A-v3.md'), 'utf8'));
  assert.strictEqual(contract.meta.kind, '契约');
  assert.strictEqual(contract.meta.track, 'T-A');
  assert.strictEqual(contract.meta.round, 2);
  assert.strictEqual(contract.meta.contract_version, 'v3');
  assert.deepStrictEqual(contract.meta.scope, ['src/a/**']);
  assert.strictEqual(contract.meta.receipt, '.agent-agt/回执/第2轮/T-A-v3.md');

  assert.strictEqual(run(['new', 'relay', '--contract', '.agent-agt/契约/第2轮/T-A-v3.md', '--root', proj]).code, 0);
  const relay = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '转达', '第2轮', 'T-A-v3.md'), 'utf8'));
  assert.strictEqual(relay.meta.kind, '转达');
  assert.deepStrictEqual(relay.meta.pointers, ['.agent-agt/契约/第2轮/T-A-v3.md']);

  assert.strictEqual(run(['new', 'receipt', '--contract', '.agent-agt/契约/第2轮/T-A-v3.md', '--root', proj]).code, 0);
  const receipt = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '回执', '第2轮', 'T-A-v3.md'), 'utf8'));
  assert.strictEqual(receipt.meta.kind, '回执');
  assert.strictEqual(receipt.meta.contract_version, 'v3');

  assert.strictEqual(run(['new', 'handover', '--stage', '并行', '--event', '并行', '--round', '2', '--contract-version', 'v3', '--root', proj]).code, 0);
  const handoverName = fs.readdirSync(path.join(proj, '.agent-agt', '交接手册'))[0];
  const handover = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '交接手册', handoverName), 'utf8'));
  assert.strictEqual(handover.meta.kind, '交接手册');
  assert.strictEqual(handover.meta.stage, '并行');

  assert.strictEqual(run(['new', 'snapshot', '--round', '2', '--batch', '4', '--root', proj]).code, 0);
  const snapshot = splitFrontmatter(fs.readFileSync(path.join(proj, '.agent-agt', '快照.md'), 'utf8'));
  assert.strictEqual(snapshot.meta.kind, '快照');
  assert.strictEqual(snapshot.meta.round, 2);
  assert.strictEqual(snapshot.meta.batch, 4);
  assert.strictEqual(snapshot.meta.handover_version, 1);
});

test('verify --quick 在缺少项目骨架与能力档案时失败', () => {
  const s = setup();
  const empty = path.join(s.base, 'empty');
  fs.mkdirSync(empty, { recursive: true });
  const noProject = json(['verify', '--quick', '--root', empty, '--home', s.home], empty);
  assert.ok(noProject.errors.some((e) => e.code === 'PROJECT_MISSING'));

  const noProfileHome = path.join(s.base, 'nohome');
  fs.mkdirSync(noProfileHome, { recursive: true });
  run(['init', '--root', noProfileHome]);
  const noProfile = json(['verify', '--quick', '--root', s.proj, '--home', noProfileHome], s.proj);
  assert.ok(noProfile.errors.some((e) => e.code === 'PROFILE_MISSING'));
});

test('doctor 输出全局数据、能力档案与项目骨架', () => {
  const s = setup();
  const d = json(['doctor', '--root', s.proj, '--home', s.home], s.proj);
  assert.strictEqual(d.global.references, 3);
  assert.strictEqual(d.global.templates, 8);
  assert.strictEqual(d.global.hosts, 3);
  assert.strictEqual(d.global.profiles.length, 1);
  assert.strictEqual(d.project.exists, true);
  assert.strictEqual(d.project.dirs['分流卡'], true);
});

test('CLI 包声明包含 lib 目录', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.files.includes('lib'));
  assert.strictEqual(pkg.version.split('.')[0], '3');
});
