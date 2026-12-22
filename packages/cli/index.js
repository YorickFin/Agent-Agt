#!/usr/bin/env node
'use strict';

/**
 * Agent-Agt v3 CLI
 *
 * 两类职责：
 * 1. 全局共享数据安装（init）：references / templates / hosts
 * 2. 项目级护栏：project init / profile init / new / record / verify / doctor
 *
 * 只读写文件，不安装 Skill、不创建链接、不删除文件。
 */

const os = require('os');
const path = require('path');
const PKG = require('./package.json');

const { installShared } = require('./lib/install');
const { projectInit, profileInit } = require('./lib/project');
const { newFile } = require('./lib/newfile');
const { record } = require('./lib/record');
const { verify } = require('./lib/verify');
const { doctor } = require('./lib/doctor');

const SKILLS_REPO = 'YorickFin/Agent-Agt';

const VALUE_OPTS = new Set([
  'root', 'home', 'host', 'id', 'mode', 'task', 'title', 'track', 'round', 'version',
  'scope', 'contract', 'pointers', 'artifacts', 'batch', 'handover-version', 'stage',
  'event', 'contract-version', 'need', 'goal', 'non-goal', 'changes', 'evidence',
  'conclusion', 'pending', 'rollback', 'commit',
]);

const BOOL_OPTS = new Set(['dry-run', 'force', 'json', 'quick', 'all']);

function usage() {
  console.log(`Agent-Agt v3.3 CLI ${PKG.version}

用法：
  agent-agt <命令> [选项]

全局数据：
  init                         安装共享数据到 ~/.agent-agt（references / templates / hosts）
    --root <目录>              安装根目录（默认用户主目录）
    --dry-run                  只打印动作，不写文件
    --force                    覆盖用户改过的共享文件

项目护栏：
  project init                 创建项目 .agent-agt/ 骨架
  profile init                 生成 ~/.agent-agt/能力档案/<host>.md（confidence: 未验证）
    --host <名称>              默认 agents；Trae CN 用 trae-cn
    --force                    覆盖已有档案（先写 .bak）
  new <kind>                   按模板生成元文件
    kind: card | task | contract | relay | receipt | snapshot | handover
    --mode L0-L4               card / task 必填
    --task <kebab-slug>        task 必填
    --track T-A                contract / relay / receipt
    --round <N>                默认当前最大轮次
    --version vN               默认 v1
    --scope "a/**,b/**"        contract 必填
    --contract <路径>          relay / receipt 可直接从契约派生
    --artifacts "a,b"          receipt 产物列表
    --stage 奠基|并行|收尾      handover 必填
    --event <事件>             handover 必填
    --batch <N>                snapshot 默认 1
    --handover-version <N>     snapshot 默认最新交接手册
  record                       追加台账条目（只追加，不改历史）
    --mode L0-L4 --need "..."  必填
    --goal --non-goal --changes --evidence --conclusion --pending --rollback --commit
  verify [--quick|--all]       校验协议；默认 --quick
    --quick                    只查能否开工
    --all                      全量校验元文件
    --json                     机器可读输出
  doctor                       输出全局数据、能力档案、项目骨架与修复命令

通用：
  --root <目录>                项目根目录（默认当前目录）
  --home <目录>                全局数据根（默认用户主目录）
  --json                       机器可读输出
  --help                       显示帮助

Skill 由上游安装器管理：
  npx skills add ${SKILLS_REPO} -g -a trae-cn
  gh skill install ${SKILLS_REPO} --scope user --agent trae-cn
`);
}

function parseArgs(argv) {
  const out = { cmd: 'help', sub: '', opts: {}, positionals: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      out.positionals.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const name = a.slice(2);
      if (name === 'help') {
        out.opts.help = true;
        continue;
      }
      if (BOOL_OPTS.has(name)) {
        out.opts[name] = true;
        continue;
      }
      if (VALUE_OPTS.has(name)) {
        const v = argv[++i];
        if (v === undefined) throw new Error(`--${name} 缺少值`);
        out.opts[name] = v;
        continue;
      }
      throw new Error(`未知参数：${a}`);
    }
    if (a.startsWith('-') && a !== '-') throw new Error(`未知参数：${a}`);
    out.positionals.push(a);
  }
  const [cmd, ...rest] = out.positionals;
  out.cmd = cmd || 'help';
  out.sub = rest[0] || '';
  out.args = rest;
  if (out.opts.help) out.cmd = 'help';
  return out;
}

function resolveRoot(opts) {
  return path.resolve(opts.root || process.cwd());
}

function resolveHome(opts) {
  return path.resolve(opts.home || os.homedir());
}

function remediation(code) {
  if (code.startsWith('GLOBAL_DATA')) return 'npx agent-agt init';
  if (code === 'PROFILE_MISSING') return 'npx agent-agt profile init --host <宿主名>';
  if (code.startsWith('PROJECT_')) return 'npx agent-agt project init';
  if (code === 'GIT_MISSING') return '在该目录初始化 git 后重试';
  return '按提示修改对应文件后重跑 npx agent-agt verify --all';
}

function printVerify(result, json) {
  if (json) {
    console.log(JSON.stringify({ ok: result.ok, errors: result.errors, warnings: result.warnings }, null, 2));
    return;
  }
  for (const e of result.errors) {
    console.log(`[FAIL] ${e.code} ${e.file ? e.file + '：' : ''}${e.message}`);
  }
  for (const w of result.warnings) {
    console.log(`[WARN] ${w.code} ${w.file ? w.file + '：' : ''}${w.message}`);
  }
  if (result.ok) {
    console.log(`通过：0 个错误，${result.warnings.length} 个警告`);
  } else {
    const codes = [...new Set(result.errors.map((e) => e.code))];
    console.log(`失败：${result.errors.length} 个错误，${result.warnings.length} 个警告`);
    for (const code of codes) console.log(`  修复 ${code}：${remediation(code)}`);
  }
}

function printDoctor(d) {
  const { verify: v, global: g, project: p, git } = d;
  console.log(`全局数据：${g.dataDir}`);
  console.log(`  references=${g.references} templates=${g.templates} hosts=${g.hosts}`);
  if (!g.profiles.length) {
    console.log('  [FAIL] 能力档案：无；修复：npx agent-agt profile init --host <宿主名>');
  } else {
    for (const prof of g.profiles) {
      const tag = prof.confidence === '实测' ? 'OK' : 'WARN';
      console.log(`  [${tag}] 能力档案 ${prof.name}：confidence=${prof.confidence || '缺失'} max_mode=${prof.maxMode || '缺失'} host_version=${prof.hostVersion || '缺失'}`);
    }
  }
  if (g.profiles.some((x) => x.confidence !== '实测')) {
    console.log('  修复未实测档案：按 P1-P6 探测后把 confidence 改为 实测');
  }

  console.log(`项目骨架：${p.dir}`);
  console.log(`  ${p.exists ? '[OK] 已初始化' : '[FAIL] 未初始化；修复：npx agent-agt project init'}`);
  for (const [name, ok] of Object.entries(p.dirs)) {
    console.log(`  ${ok ? '[OK]' : '[FAIL]'} ${name}`);
  }
  console.log(`git：${git.repo ? `[OK] HEAD ${git.head || '(无提交)'}` : '[WARN] 非 git 仓库，commit 无法校验'}`);

  if (v.errors.length || v.warnings.length) {
    console.log('');
    printVerify(v, false);
  } else {
    console.log('校验：通过（0 个错误，0 个警告）');
  }
}

function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    usage();
    process.exit(2);
  }

  const { cmd, sub, opts } = parsed;

  try {
    if (cmd === 'help') {
      usage();
      return;
    }

    if (cmd === 'init') {
      const home = path.resolve(opts.root || opts.home || os.homedir());
      console.log(`数据目录：${path.join(home, '.agent-agt')}`);
      const { assetRoot, report } = installShared({ home, dryRun: !!opts['dry-run'], force: !!opts.force });
      console.log(`资产来源：${assetRoot}`);
      const copied = report.filter((r) => r.action === 'copy').length;
      const same = report.filter((r) => r.action === 'same').length;
      const conflicts = report.filter((r) => r.action === 'conflict');
      if (opts['dry-run']) console.log(`\n将复制/覆盖 ${copied} 个文件，跳过未变更 ${same} 个（未写入任何文件）`);
      else console.log(`\n完成：复制/覆盖 ${copied} 个文件，跳过未变更 ${same} 个`);
      for (const c of conflicts) console.log(`注意：${c.dest} 被本地修改过，已写入 ${c.wrote}，未覆盖`);
      console.log(`
下一步：
  npx agent-agt profile init --host <宿主名>   # 生成能力档案（未验证）
  npx agent-agt project init                  # 在项目根创建 .agent-agt/ 骨架
  npx agent-agt verify --quick               # 写代码前自检`);
      return;
    }

    if (cmd === 'project' && sub === 'init') {
      const root = resolveRoot(opts);
      const r = projectInit({ root });
      console.log(`项目骨架：${r.dataDir}`);
      console.log(`新建 ${r.created.length} 个目录，已存在 ${r.skipped.length} 个`);
      for (const d of r.created) console.log(`  + ${path.relative(root, d)}`);
      return;
    }

    if (cmd === 'profile' && sub === 'init') {
      const home = resolveHome(opts);
      const r = profileInit({ home, host: opts.host || 'agents', force: !!opts.force });
      if (r.exists) {
        console.log(`能力档案已存在，未覆盖：${r.path}`);
        console.log('如需覆盖：npx agent-agt profile init --host ' + (opts.host || 'agents') + ' --force');
      } else {
        console.log(`已生成能力档案：${r.path}`);
        console.log('confidence=未验证；L4 前须按 P1-P6 探测并改为 实测');
      }
      return;
    }

    if (cmd === 'new') {
      if (!sub) throw new Error('new 缺少类型：card/task/contract/relay/receipt/snapshot/handover');
      const root = resolveRoot(opts);
      const r = newFile({ root, kind: sub, opts });
      console.log(`已生成：${r.rel}`);
      return;
    }

    if (cmd === 'record') {
      const root = resolveRoot(opts);
      const r = record({ root, opts });
      console.log(`已追加台账条目：${r.id}`);
      console.log(`文件：${path.relative(root, r.file)}`);
      return;
    }

    if (cmd === 'verify') {
      const root = resolveRoot(opts);
      const home = resolveHome(opts);
      const all = !!opts.all;
      const result = verify({ root, home, all, host: opts.host });
      printVerify(result, !!opts.json);
      if (!result.ok) process.exitCode = 1;
      return;
    }

    if (cmd === 'doctor') {
      const root = resolveRoot(opts);
      const home = resolveHome(opts);
      const d = doctor({ root, home });
      if (opts.json) console.log(JSON.stringify(d, null, 2));
      else printDoctor(d);
      if (!d.verify.ok) process.exitCode = 1;
      return;
    }

    throw new Error(`未知命令：${cmd}${sub ? ' ' + sub : ''}`);
  } catch (e) {
    console.error(`失败：${e.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { parseArgs, main };
