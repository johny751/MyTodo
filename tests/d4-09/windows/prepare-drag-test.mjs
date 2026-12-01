// Create a hosted-only adapter for the frozen synchronous detail-button regression.
// The adapter dispatches only the deferred private detail-command message.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const env = process.env;
const [variant, outputArgument, ...extra] = process.argv.slice(2);
assert.ok(['d404', 'd409'].includes(variant), 'Select the exact D404 or D409 candidate identity');
assert.ok(outputArgument && !extra.length, 'Pass one fresh RUNNER_TEMP output directory');
assert.equal(env.GITHUB_ACTIONS, 'true', 'GitHub Actions only');
assert.equal(process.platform, 'win32', 'Windows Actions runner only');
assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted', 'Official GitHub-hosted runner only');
assert.ok(['D4-09 candidate UI and preserved regression', 'D4-09 candidate UI crash diagnostics'].includes(env.GITHUB_WORKFLOW),
  'Authorized D4-09 candidate or crash-diagnostics workflow required');
assert.equal(env.GITHUB_REF, 'refs/heads/d4/d4-09-design-candidate-1');
assert.match(env.GITHUB_RUN_ID ?? '', /^\d+$/);
assert.match(env.GITHUB_RUN_ATTEMPT ?? '', /^\d+$/);
assert.match(env.GITHUB_SHA ?? '', /^[a-f0-9]{40}$/);
assert.equal(env.EXPECTED_SOURCE_SHA, env.GITHUB_SHA);

const root = process.cwd();
const git = args => execFileSync('git', args, {cwd: root, encoding: 'utf8', windowsHide: true});
assert.equal(git(['rev-parse', 'HEAD']).trim(), env.GITHUB_SHA, 'Exact authorized checkout required');
assert.equal(git(['status', '--porcelain', '--untracked-files=no']).trim(), '', 'Tracked checkout must be clean');

const temp = fs.realpathSync(env.RUNNER_TEMP);
const output = path.resolve(outputArgument);
assert.equal(path.dirname(output).toLowerCase(), temp.toLowerCase(), 'Output must be a direct RUNNER_TEMP child');
assert.equal(path.basename(output), `d409-drag-test-${variant}-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`);
assert.equal(fs.existsSync(output), false, 'Adapter output must be fresh for this run attempt');
assert.equal(fs.realpathSync(path.dirname(output)).toLowerCase(), temp.toLowerCase(), 'Output parent must resolve to RUNNER_TEMP');

const baseline = '7c217d8779ccf21e13733b28868e015e9cfd693a';
const frozenSourceSha256 = 'efcc5f3beb60721349730e0675a998a2e42cdd19a62536400e501d80ab8e020b';
const sourcePath = path.join(root, 'windows/drag-test.c');
const source = fs.readFileSync(sourcePath);
const baselineSource = execFileSync('git', ['show', `${baseline}:windows/drag-test.c`], {cwd: root});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(hash(source), frozenSourceSha256, 'Frozen regression source must remain byte-identical');
assert.equal(hash(baselineSource), frozenSourceSha256, 'Adapter input must match the accepted baseline');

let adapted = source.toString('utf8');
const newline = source.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
const include = `#include "ui.h"${newline}`;
assert.equal(adapted.split(include).length - 1, 1, 'Unique regression adapter insertion point required');
adapted = adapted.replace(include,
  `${include}static void d409_pump_detail_commands(void){MSG message;while(PeekMessageW(&message,NULL,GX_DETAIL_COMMAND,GX_DETAIL_COMMAND,PM_REMOVE))DispatchMessageW(&message);}${newline}`);

const replacements = [
  ['SendMessageW(GetDlgItem(app.editor->hwnd,550),BM_CLICK,0,0);', 1, 'Back'],
  ['SendMessageW(GetDlgItem(app.editor->hwnd,552),BM_CLICK,0,0);', 2, 'Close']
];
const applied = [];
for (const [anchor, expectedCount, command] of replacements) {
  const count = adapted.split(anchor).length - 1;
  assert.equal(count, expectedCount, `Expected ${expectedCount} frozen ${command} activation sites`);
  adapted = adapted.replaceAll(anchor, `${anchor}d409_pump_detail_commands();`);
  applied.push({command, activationSites: count, operation: 'dispatch only GX_DETAIL_COMMAND after BM_CLICK returns'});
}

const adaptedBytes = Buffer.from(adapted, 'utf8');
const adaptedPath = path.join(output, 'drag-test.c');
const detailSourcePath = path.join(root, 'windows/detail.c');
const detailSource = fs.readFileSync(detailSourcePath);
const headDetailSource = execFileSync('git', ['show', 'HEAD:windows/detail.c'], {cwd: root});
assert.equal(hash(detailSource), hash(headDetailSource), 'Detail adapter input must match the exact Actions source');
let adaptedDetail = detailSource.toString('utf8');
const detailNewline = detailSource.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
const detailInclude = `#include "ui.h"${detailNewline}`;
assert.equal(adaptedDetail.split(detailInclude).length - 1, 1, 'Unique detail test adapter insertion point required');
adaptedDetail = adaptedDetail.replace(detailInclude,
  `${detailInclude}static void d409_pump_detail_commands(void){MSG message;while(PeekMessageW(&message,NULL,GX_DETAIL_COMMAND,GX_DETAIL_COMMAND,PM_REMOVE))DispatchMessageW(&message);}${detailNewline}`);
const detailClose = 'SendMessageW(GetDlgItem(d->hwnd,552),BM_CLICK,0,0);row=db_row(&app.db,noteKey);';
assert.equal(adaptedDetail.split(detailClose).length - 1, 1, 'Unique frozen detail-close assertion required');
adaptedDetail = adaptedDetail.replace(detailClose, detailClose.replace(';row=', ';d409_pump_detail_commands();row='));
const adaptedDetailBytes = Buffer.from(adaptedDetail, 'utf8');
const adaptedDetailPath = path.join(output, 'detail.c');
const receipt = {
  schemaVersion: 1,
  kind: 'd409-frozen-detail-button-test-adapter',
  variant,
  workflowName: env.GITHUB_WORKFLOW,
  sourceSha: env.GITHUB_SHA,
  runId: env.GITHUB_RUN_ID,
  runAttempt: env.GITHUB_RUN_ATTEMPT,
  baseline,
  frozenSourcePath: 'windows/drag-test.c',
  frozenSourceBytes: source.length,
  frozenSourceSha256,
  adaptedSourcePath: adaptedPath,
  adaptedSourceBytes: adaptedBytes.length,
  adaptedSourceSha256: hash(adaptedBytes),
  frozenDetailSourcePath: 'windows/detail.c',
  frozenDetailSourceBytes: detailSource.length,
  frozenDetailSourceSha256: hash(detailSource),
  adaptedDetailSourcePath: adaptedDetailPath,
  adaptedDetailSourceBytes: adaptedDetailBytes.length,
  adaptedDetailSourceSha256: hash(adaptedDetailBytes),
  replacements: applied,
  originalAssertionsPreserved: true,
  productLogicModified: false,
  originalSourceModified: false
};

fs.mkdirSync(output);
fs.writeFileSync(adaptedPath, adaptedBytes, {flag: 'wx'});
fs.writeFileSync(adaptedDetailPath, adaptedDetailBytes, {flag: 'wx'});
fs.writeFileSync(path.join(output, 'source-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(receipt, null, 2));
