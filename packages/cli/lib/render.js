'use strict';

const path = require('path');
const { readText } = require('./util');
const { resolveAssetRoot } = require('./install');

const TEMPLATES = {
  card: '分流卡.md',
  task: '任务卡.md',
  contract: '契约.md',
  relay: '转达.md',
  receipt: '回执.md',
  snapshot: '快照.md',
  handover: '交接手册.md',
};

function replaceAll(text, from, to) {
  return text.split(from).join(to);
}

function render(kind, vars) {
  const file = path.join(resolveAssetRoot(), 'templates', TEMPLATES[kind]);
  let text = readText(file);

  if (kind === 'card') {
    text = replaceAll(text, 'mode: L0|L1|L2|L3|L4', `mode: ${vars.mode}`);
    text = replaceAll(text, 'date: <ISO 日期>', `date: ${vars.date}`);
    text = replaceAll(text, '# 分流卡 S-YYYYMMDD-NNN', `# 分流卡 ${vars.id}`);
  }

  if (kind === 'task') {
    text = replaceAll(text, 'task_id: <kebab-slug>', `task_id: ${vars.taskId}`);
    text = replaceAll(text, 'mode: L2|L3|L4', `mode: ${vars.mode}`);
    text = replaceAll(text, '# 任务卡：<标题>', `# 任务卡：${vars.title}`);
  }

  if (kind === 'contract') {
    text = replaceAll(text, 'track: T-A', `track: ${vars.track}`);
    text = replaceAll(text, 'round: 1', `round: ${vars.round}`);
    text = replaceAll(text, 'contract_version: v1', `contract_version: ${vars.version}`);
    text = replaceAll(text, 'scope: ["<目录或文件 glob>"]', `scope: ${JSON.stringify(vars.scope)}`);
    text = replaceAll(text, 'receipt: .agent-agt/回执/第1轮/T-A-v1.md', `receipt: ${vars.receiptRel}`);
    text = replaceAll(text, 'created_at: <ISO 时间>', `created_at: ${vars.createdAt}`);
    text = replaceAll(text, '# 契约 T-A（第 1 轮 / v1）', `# 契约 ${vars.track}（第 ${vars.round} 轮 / ${vars.version}）`);
    text = replaceAll(text, '.agent-agt/契约/第1轮/T-A-v1.md', vars.contractRel);
    text = replaceAll(text, '.agent-agt/回执/第1轮/T-A-v1.md', vars.receiptRel);
    text = replaceAll(text, 'T-A ok <产物路径>', `${vars.track} ok <产物路径>`);
  }

  if (kind === 'relay') {
    text = replaceAll(text, 'track: T-A', `track: ${vars.track}`);
    text = replaceAll(text, 'round: 1', `round: ${vars.round}`);
    text = replaceAll(text, 'contract_version: v1', `contract_version: ${vars.version}`);
    text = replaceAll(text, 'pointers: [".agent-agt/契约/第1轮/T-A-v1.md"]', `pointers: ${JSON.stringify(vars.pointers)}`);
    text = replaceAll(text, '# 转达 T-A（第 1 轮）', `# 转达 ${vars.track}（第 ${vars.round} 轮）`);
    text = replaceAll(text, '.agent-agt/契约/第1轮/T-A-v1.md', vars.contractRel);
    text = replaceAll(text, '.agent-agt/回执/第1轮/T-A-v1.md', vars.receiptRel);
  }

  if (kind === 'receipt') {
    text = replaceAll(text, 'track: T-A', `track: ${vars.track}`);
    text = replaceAll(text, 'round: 1', `round: ${vars.round}`);
    text = replaceAll(text, 'contract_version: v1', `contract_version: ${vars.version}`);
    text = replaceAll(text, 'artifacts: ["<交付产物路径>"]', `artifacts: ${JSON.stringify(vars.artifacts)}`);
    text = replaceAll(text, '# 回执 T-A（第 1 轮 / v1）', `# 回执 ${vars.track}（第 ${vars.round} 轮 / ${vars.version}）`);
    text = replaceAll(text, '.agent-agt/契约/第1轮/T-A-v1.md', vars.contractRel);
    text = replaceAll(text, '- 版本：v1', `- 版本：${vars.version}`);
  }

  if (kind === 'snapshot') {
    text = replaceAll(text, 'round: 1', `round: ${vars.round}`);
    text = replaceAll(text, 'batch: 3', `batch: ${vars.batch}`);
    text = replaceAll(text, 'handover_version: 1', `handover_version: ${vars.handoverVersion}`);
    text = replaceAll(text, '# 快照（第 1 轮）', `# 快照（第 ${vars.round} 轮）`);
    text = replaceAll(
      text,
      '| T-A | v1 | `.agent-agt/回执/第1轮/T-A-v1.md` | done |\n| T-B | v1 |  |  |',
      '|  |  |  |  |'
    );
  }

  if (kind === 'handover') {
    text = replaceAll(text, 'version: 1', `version: ${vars.version}`);
    text = replaceAll(text, 'stage: 奠基|并行|收尾', `stage: ${vars.stage}`);
    text = replaceAll(text, '# 交接手册 第 1 版（<事件>）', `# 交接手册 第 ${vars.version} 版（${vars.event}）`);
    text = replaceAll(
      text,
      '第1版-<事件>.md',
      `第${vars.version}版-${vars.event}.md`
    );
    text = replaceAll(text, '- 阶段：奠基 / 并行 / 收尾', `- 阶段：${vars.stage}`);
    text = replaceAll(text, '- 当前 contract_version：<vN>', `- 当前 contract_version：${vars.contractVersion}`);
    text = replaceAll(text, '第N轮', `第${vars.round}轮`);
    if (vars.taskRel) text = replaceAll(text, '.agent-agt/单轨/任务卡/<slug>.md', vars.taskRel);
  }

  return text;
}

module.exports = { render, TEMPLATES };
