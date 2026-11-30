// Create a hosted-only diagnostic copy of the frozen legacy drag test source.
// The checked-out baseline test file is never modified.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const e = process.env;
const root = process.cwd();
const output = path.resolve(process.argv[2] || '');
const expectedSourceHash = 'efcc5f3beb60721349730e0675a998a2e42cdd19a62536400e501d80ab8e020b';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

assert.equal(e.GITHUB_ACTIONS, 'true');
assert.equal(process.platform, 'win32');
assert.equal(e.GITHUB_WORKFLOW, 'D4-09 candidate UI crash diagnostics');
assert.equal(e.GITHUB_REF, 'refs/heads/d4/d4-09-design-candidate-1');
assert.equal(e.GITHUB_SHA, e.EXPECTED_SOURCE_SHA);
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), e.GITHUB_SHA);

const temp = fs.realpathSync(e.RUNNER_TEMP);
assert.ok(output.toLowerCase().startsWith(temp.toLowerCase() + path.sep));
assert.equal(path.dirname(output).toLowerCase(), temp.toLowerCase());
assert.equal(fs.existsSync(output), false, 'Keep each diagnostic source in a fresh runner directory');

const sourcePath = path.join(root, 'windows/drag-test.c');
const original = fs.readFileSync(sourcePath);
const baseline = execFileSync('git', ['show', '7c217d8779ccf21e13733b28868e015e9cfd693a:windows/drag-test.c']);
assert.equal(hash(original), expectedSourceHash, 'The frozen original drag test source must stay exact');
assert.equal(hash(baseline), expectedSourceHash, 'The adapter input must match the frozen D4-08 baseline');

let adapted = original.toString('utf8');
const newline = original.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
function replaceOnce(needle, replacement, label) {
  assert.equal(adapted.split(needle).length - 1, 1, `Unique diagnostic adapter anchor: ${label}`);
  adapted = adapted.replace(needle, replacement);
}

replaceOnce(`#include "ui.h"${newline}`, `#include "ui.h"${newline}#include <malloc.h>${newline}`, 'CRT heap declaration');
replaceOnce(
  'static void reset_board(void){',
  `static int d409HeapProbeActive;${newline}static void d409_heap_probe(const char*stage){char enabled[8]={0};if(GetEnvironmentVariableA("D409_HEAP_TRACE",enabled,sizeof(enabled))!=1||enabled[0]!='1')return;HANDLE heap=(HANDLE)_get_heap_handle();BOOL valid=HeapValidate(heap,0,0);char line[256];int length=_snprintf_s(line,sizeof(line),_TRUNCATE,"[DEBUG-D409-HEAP] %s %s\\r\\n",stage,valid?"valid":"corrupt");DWORD written=0;HANDLE output=GetStdHandle(STD_OUTPUT_HANDLE);if(length>0&&output&&output!=INVALID_HANDLE_VALUE)WriteFile(output,line,(DWORD)length,&written,0);if(!valid&&!TerminateProcess(GetCurrentProcess(),0xD4090001))RaiseFailFastException(0,0,0);}${newline}static void reset_board(void){`,
  'heap checkpoint helper'
);
replaceOnce(
  'SendMessageW(app.sort,CB_SETCURSEL,1,0);ui_refresh(1);UpdateWindow(app.window);}',
  'SendMessageW(app.sort,CB_SETCURSEL,1,0);if(d409HeapProbeActive)d409_heap_probe("reset-before-refresh");ui_refresh(1);if(d409HeapProbeActive)d409_heap_probe("reset-after-refresh");UpdateWindow(app.window);if(d409HeapProbeActive)d409_heap_probe("reset-after-update");}',
  'board refresh boundaries'
);
replaceOnce(
  'ui_open(a,0,0,0);ui_open(child,0,0,0);verify(app.editor',
  'd409HeapProbeActive=1;d409_heap_probe("before-parent-open");ui_open(a,0,0,0);d409_heap_probe("after-parent-open");ui_open(child,0,0,0);d409_heap_probe("after-parent-replaced-by-child");verify(app.editor',
  'parent and child open sequence'
);
replaceOnce(
  'if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,550),BM_CLICK,0,0);verify(app.editor',
  'if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,550),BM_CLICK,0,0);d409_heap_probe("after-child-back");verify(app.editor',
  'child Back boundary'
);
replaceOnce(
  'ui_open(child,0,0,0);if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,552),BM_CLICK,0,0);verify(!app.editor',
  'ui_open(child,0,0,0);d409_heap_probe("after-child-reopen");if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,552),BM_CLICK,0,0);d409_heap_probe("after-child-close");verify(!app.editor',
  'child Close boundary'
);
replaceOnce(
  '"Close dismisses child and parent return path in one click");reset_board();',
  '"Close dismisses child and parent return path in one click");reset_board();d409_heap_probe("after-reset-board");d409HeapProbeActive=0;',
  'post-close board reset'
);

const adaptedBytes = Buffer.from(adapted, 'utf8');
const adapterPath = path.join(output, 'drag-test.c');
fs.mkdirSync(output);
fs.writeFileSync(adapterPath, adaptedBytes, {flag: 'wx'});
const receipt = {
  schemaVersion: 1,
  kind: 'd409-temporary-crt-heap-checkpoints',
  sourceSha: e.GITHUB_SHA,
  frozenSourcePath: 'windows/drag-test.c',
  frozenSourceBytes: original.length,
  frozenSourceSha256: hash(original),
  adaptedSourcePath: adapterPath,
  adaptedSourceBytes: adaptedBytes.length,
  adaptedSourceSha256: hash(adaptedBytes),
  originalSourceModified: false,
  productLogicModified: false,
  environmentGate: 'D409_HEAP_TRACE=1',
  failFastExitCode: '0xD4090001',
  checkpoints: [
    'before-parent-open', 'after-parent-open', 'after-parent-replaced-by-child',
    'after-child-back', 'after-child-reopen', 'after-child-close',
    'reset-before-refresh', 'reset-after-refresh', 'reset-after-update', 'after-reset-board'
  ]
};
fs.writeFileSync(path.join(output, 'source-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({receipt: path.join(output, 'source-receipt.json'), ...receipt}, null, 2));
