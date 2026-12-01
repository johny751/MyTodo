// Create a hosted-only diagnostic copy of the frozen legacy drag test source.
// The checked-out baseline test file is never modified.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const e = process.env;
const root = process.cwd();
const args = process.argv.slice(2);
const mouseBackMessages = args.includes('--mouse-back-messages');
const directBackCall = args.includes('--direct-back-call');
const probeEveryVerify = args.includes('--probe-every-verify');
const debugCrtChecks = args.includes('--debug-crt-checks');
const debugCrtCheckAlways = args.includes('--debug-crt-check-always');
assert.ok(!(mouseBackMessages && directBackCall), 'Select only one Back route');
assert.ok(!debugCrtChecks || (mouseBackMessages && probeEveryVerify), 'Debug CRT checks require the per-assertion mouse-message variant');
assert.ok(!debugCrtCheckAlways || debugCrtChecks, 'Check-always mode requires the Debug CRT variant');
const outputArgument = args.find(argument => !argument.startsWith('--')) || '';
const output = path.resolve(outputArgument);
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

const guiSourcePath = path.join(root, 'windows/gui.c');
const originalGui = fs.readFileSync(guiSourcePath);
const headGui = execFileSync('git', ['show', 'HEAD:windows/gui.c']);
assert.equal(hash(originalGui), hash(headGui), 'The GUI adapter input must match the exact Actions source');

const detailSourcePath = path.join(root, 'windows/detail.c');
const originalDetail = fs.readFileSync(detailSourcePath);
const headDetail = execFileSync('git', ['show', 'HEAD:windows/detail.c']);
assert.equal(hash(originalDetail), hash(headDetail), 'The detail adapter input must match the exact Actions source');

let adapted = original.toString('utf8');
const newline = original.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
const memoryProbeHeader = debugCrtChecks ? '#include <crtdbg.h>' : '#include <malloc.h>';
const memoryProbeKind = debugCrtChecks ? 'CRT' : 'HEAP';
const memoryProbeFailureCode = debugCrtChecks ? '0xD4090002' : '0xD4090001';
const crtCheckFlags = debugCrtCheckAlways ? '|_CRTDBG_CHECK_ALWAYS_DF' : '';
const memoryProbeSetup = debugCrtChecks
  ? `static int d409CrtConfigured;static void d409_configure_crt_heap(void){if(d409CrtConfigured)return;_CrtSetReportMode(_CRT_WARN,_CRTDBG_MODE_FILE);_CrtSetReportFile(_CRT_WARN,_CRTDBG_FILE_STDERR);_CrtSetReportMode(_CRT_ERROR,_CRTDBG_MODE_FILE);_CrtSetReportFile(_CRT_ERROR,_CRTDBG_FILE_STDERR);_CrtSetReportMode(_CRT_ASSERT,_CRTDBG_MODE_FILE);_CrtSetReportFile(_CRT_ASSERT,_CRTDBG_FILE_STDERR);int flags=_CrtSetDbgFlag(_CRTDBG_REPORT_FLAG);_CrtSetDbgFlag(flags|_CRTDBG_ALLOC_MEM_DF${crtCheckFlags});d409CrtConfigured=1;}`
  : 'static void d409_configure_crt_heap(void){}';
const memoryProbeCheck = debugCrtChecks ? '_CrtCheckMemory()' : 'HeapValidate((HANDLE)_get_heap_handle(),0,0)';
function replaceOnce(needle, replacement, label) {
  assert.equal(adapted.split(needle).length - 1, 1, `Unique diagnostic adapter anchor: ${label}`);
  adapted = adapted.replace(needle, replacement);
}

replaceOnce(
  `#include "ui.h"${newline}`,
  `#include "ui.h"${newline}${memoryProbeHeader}${newline}${memoryProbeSetup}${newline}static int d409HeapProbeActive;static void d409_heap_probe(const char*stage);static void d409_pump_detail_commands(void){MSG message;while(PeekMessageW(&message,NULL,GX_DETAIL_COMMAND,GX_DETAIL_COMMAND,PM_REMOVE))DispatchMessageW(&message);}${newline}`,
  'CRT heap declaration and probe forward declaration'
);
for (const [needle, label, expectedCount] of [
  ['SendMessageW(GetDlgItem(app.editor->hwnd,552),BM_CLICK,0,0);', 'deferred detail Close command', 2]
]) {
  assert.equal(adapted.split(needle).length - 1, expectedCount, `Expected ${expectedCount} frozen regression call sites for ${label}`);
  adapted = adapted.replaceAll(needle, `${needle}d409_pump_detail_commands();`);
}
if (probeEveryVerify) {
  replaceOnce(
    'static void verify(int ok,const char*name){checks++;printf("%s %s\\n",ok?"PASS":"FAIL",name);if(!ok){failures++;printf("ERROR %s\\n",app.db.error);}}',
    'static void verify(int ok,const char*name){checks++;printf("%s %s\\n",ok?"PASS":"FAIL",name);if(!ok){failures++;printf("ERROR %s\\n",app.db.error);}if(d409HeapProbeActive){char stage[64];_snprintf_s(stage,sizeof(stage),_TRUNCATE,"after-verify-%03d",checks);d409_heap_probe(stage);}}',
    'heap validation after each regression assertion'
  );
}
replaceOnce(
  'static void reset_board(void){',
  `static void d409_heap_probe(const char*stage){char enabled[8]={0};if(GetEnvironmentVariableA("D409_HEAP_TRACE",enabled,sizeof(enabled))!=1||enabled[0]!='1')return;d409_configure_crt_heap();BOOL valid=${memoryProbeCheck};char line[256];int length=_snprintf_s(line,sizeof(line),_TRUNCATE,"[DEBUG-D409-${memoryProbeKind}] %s %s\\r\\n",stage,valid?"valid":"corrupt");DWORD written=0;HANDLE output=GetStdHandle(STD_OUTPUT_HANDLE);if(length>0&&output&&output!=INVALID_HANDLE_VALUE)WriteFile(output,line,(DWORD)length,&written,0);if(!valid&&!TerminateProcess(GetCurrentProcess(),${memoryProbeFailureCode}))RaiseFailFastException(0,0,0);}${newline}static void reset_board(void){`,
  'heap checkpoint helper'
);
replaceOnce(
  'SendMessageW(app.sort,CB_SETCURSEL,1,0);ui_refresh(1);UpdateWindow(app.window);}',
  'SendMessageW(app.sort,CB_SETCURSEL,1,0);if(d409HeapProbeActive)d409_heap_probe("reset-before-refresh");ui_refresh(1);if(d409HeapProbeActive)d409_heap_probe("reset-after-refresh");UpdateWindow(app.window);if(d409HeapProbeActive)d409_heap_probe("reset-after-update");}',
  'board refresh boundaries'
);
replaceOnce(
  'ui_open(a,0,0,0);ui_open(child,0,0,0);verify(app.editor',
  'SetEnvironmentVariableA("D409_HEAP_PROBE_ARMED","1");d409HeapProbeActive=1;d409_heap_probe("before-parent-open");ui_open(a,0,0,0);d409_heap_probe("after-parent-open");ui_open(child,0,0,0);d409_heap_probe("after-parent-replaced-by-child");verify(app.editor',
  'parent and child open sequence'
);
replaceOnce(
  'if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,550),BM_CLICK,0,0);verify(app.editor',
  mouseBackMessages
    ? 'if(app.editor){HWND back=GetDlgItem(app.editor->hwnd,550);RECT rect;GetClientRect(back,&rect);LPARAM point=MAKELPARAM(rect.right/2,rect.bottom/2);SendMessageW(back,WM_LBUTTONDOWN,MK_LBUTTON,point);SendMessageW(back,WM_LBUTTONUP,0,point);}d409_pump_detail_commands();d409_heap_probe("after-child-back");verify(app.editor'
    : directBackCall
      ? 'if(app.editor&&detail_save(0))ui_back();d409_pump_detail_commands();d409_heap_probe("after-child-back");verify(app.editor'
    : 'if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,550),BM_CLICK,0,0);d409_pump_detail_commands();d409_heap_probe("after-child-back");verify(app.editor',
  mouseBackMessages ? 'child Back mouse-message route' : directBackCall ? 'child Back direct-call route' : 'child Back BM_CLICK route'
);
replaceOnce(
  'ui_open(child,0,0,0);if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,552),BM_CLICK,0,0);d409_pump_detail_commands();verify(!app.editor',
  'ui_open(child,0,0,0);d409_heap_probe("after-child-reopen");if(app.editor)SendMessageW(GetDlgItem(app.editor->hwnd,552),BM_CLICK,0,0);d409_pump_detail_commands();d409_heap_probe("after-child-close");verify(!app.editor',
  'child Close boundary'
);
replaceOnce(
  '"Close dismisses child and parent return path in one click");reset_board();',
  probeEveryVerify
    ? '"Close dismisses child and parent return path in one click");reset_board();d409_heap_probe("after-reset-board");'
    : '"Close dismisses child and parent return path in one click");reset_board();d409_heap_probe("after-reset-board");d409HeapProbeActive=0;SetEnvironmentVariableA("D409_HEAP_PROBE_ARMED",NULL);',
  'post-close board reset'
);
if (probeEveryVerify) {
  replaceOnce(
    'free(ch1);free(ch2);free(ch3);printf("DRAG REGRESSION %d checks, %d failures\\n",checks,failures);return failures?1:0;',
    'free(ch1);free(ch2);free(ch3);d409_heap_probe("after-drag-regression-cleanup");d409HeapProbeActive=0;SetEnvironmentVariableA("D409_HEAP_PROBE_ARMED",NULL);printf("DRAG REGRESSION %d checks, %d failures\\n",checks,failures);return failures?1:0;',
    'final heap checkpoint and disarm'
  );
}

const adaptedBytes = Buffer.from(adapted, 'utf8');
const adapterPath = path.join(output, 'drag-test.c');
let adaptedGui = originalGui.toString('utf8');
const guiNewline = originalGui.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
function replaceGuiOnce(needle, replacement, label) {
  assert.equal(adaptedGui.split(needle).length - 1, 1, `Unique diagnostic GUI adapter anchor: ${label}`);
  adaptedGui = adaptedGui.replace(needle, replacement);
}

replaceGuiOnce(
  `#include "ui.h"${guiNewline}`,
  `#include "ui.h"${guiNewline}${memoryProbeHeader}${guiNewline}${memoryProbeSetup}${guiNewline}static void d409_heap_probe(const char*stage){char enabled[8]={0},armed[8]={0};if(GetEnvironmentVariableA("D409_HEAP_TRACE",enabled,sizeof(enabled))!=1||enabled[0]!='1'||GetEnvironmentVariableA("D409_HEAP_PROBE_ARMED",armed,sizeof(armed))!=1||armed[0]!='1')return;d409_configure_crt_heap();BOOL valid=${memoryProbeCheck};char line[256];int length=_snprintf_s(line,sizeof(line),_TRUNCATE,"[DEBUG-D409-${memoryProbeKind}] %s %s\\r\\n",stage,valid?"valid":"corrupt");DWORD written=0;HANDLE output=GetStdHandle(STD_OUTPUT_HANDLE);if(length>0&&output&&output!=INVALID_HANDLE_VALUE)WriteFile(output,line,(DWORD)length,&written,0);if(!valid&&!TerminateProcess(GetCurrentProcess(),${memoryProbeFailureCode}))RaiseFailFastException(0,0,0);}${guiNewline}`,
  'GUI heap checkpoint helper'
);
replaceGuiOnce(
  'void ui_back(void){if(app.editor){char*previous=_strdup(app.editor->key);if(!detail_save(1)){free(previous);return;}if(app.forwardDepth<64)',
  'void ui_back(void){if(app.editor){char*previous=_strdup(app.editor->key);d409_heap_probe("back-before-detail-close");if(!detail_save(1)){free(previous);return;}d409_heap_probe("back-after-detail-close");if(app.forwardDepth<64)',
  'back close boundary'
);
replaceGuiOnce(
  'if(app.depth){char*k=app.editorStack[--app.depth];ui_open(k,0,0,0);free(k);}return;}if(*app.group)',
  'if(app.depth){char*k=app.editorStack[--app.depth];ui_open(k,0,0,0);d409_heap_probe("back-after-parent-open");free(k);d409_heap_probe("back-after-stack-key-free");}return;}if(*app.group)',
  'parent re-open boundary'
);
const adaptedGuiBytes = Buffer.from(adaptedGui, 'utf8');
const adaptedGuiPath = path.join(output, 'gui.c');

let adaptedDetail = originalDetail.toString('utf8');
const detailNewline = originalDetail.includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
function replaceDetailOnce(needle, replacement, label) {
  assert.equal(adaptedDetail.split(needle).length - 1, 1, `Unique diagnostic detail adapter anchor: ${label}`);
  adaptedDetail = adaptedDetail.replace(needle, replacement);
}

replaceDetailOnce(
  `#include "ui.h"${detailNewline}`,
  `#include "ui.h"${detailNewline}${memoryProbeHeader}${detailNewline}${memoryProbeSetup}${detailNewline}static void d409_heap_probe_detail(const char*stage){char enabled[8]={0},armed[8]={0};if(GetEnvironmentVariableA("D409_HEAP_TRACE",enabled,sizeof(enabled))!=1||enabled[0]!='1'||GetEnvironmentVariableA("D409_HEAP_PROBE_ARMED",armed,sizeof(armed))!=1||armed[0]!='1')return;d409_configure_crt_heap();BOOL valid=${memoryProbeCheck};char line[256];int length=_snprintf_s(line,sizeof(line),_TRUNCATE,"[DEBUG-D409-${memoryProbeKind}] %s %s\\r\\n",stage,valid?"valid":"corrupt");DWORD written=0;HANDLE output=GetStdHandle(STD_OUTPUT_HANDLE);if(length>0&&output&&output!=INVALID_HANDLE_VALUE)WriteFile(output,line,(DWORD)length,&written,0);if(!valid&&!TerminateProcess(GetCurrentProcess(),${memoryProbeFailureCode}))RaiseFailFastException(0,0,0);}static void d409_pump_detail_commands(void){MSG message;while(PeekMessageW(&message,NULL,GX_DETAIL_COMMAND,GX_DETAIL_COMMAND,PM_REMOVE))DispatchMessageW(&message);}${detailNewline}`,
  'detail heap checkpoint helper'
);
replaceDetailOnce(
  'if(id==550){if(detail_save(0))ui_back();return 0;}',
  'if(id==550){if(detail_save(0)){ui_back();d409_heap_probe_detail("back-after-command-handler");}return 0;}',
  'Back button handler return'
);
replaceDetailOnce(
  'SendMessageW(GetDlgItem(d->hwnd,552),BM_CLICK,0,0);row=db_row(&app.db,noteKey);',
  'SendMessageW(GetDlgItem(d->hwnd,552),BM_CLICK,0,0);d409_pump_detail_commands();row=db_row(&app.db,noteKey);',
  'frozen detail Close assertion after posted command'
);
const adaptedDetailBytes = Buffer.from(adaptedDetail, 'utf8');
const adaptedDetailPath = path.join(output, 'detail.c');
fs.mkdirSync(output);
fs.writeFileSync(adapterPath, adaptedBytes, {flag: 'wx'});
fs.writeFileSync(adaptedGuiPath, adaptedGuiBytes, {flag: 'wx'});
fs.writeFileSync(adaptedDetailPath, adaptedDetailBytes, {flag: 'wx'});
const receipt = {
  schemaVersion: 1,
  kind: debugCrtCheckAlways ? 'd409-temporary-debug-crt-check-always' : debugCrtChecks ? 'd409-temporary-debug-crt-checkpoints' : 'd409-temporary-crt-heap-checkpoints',
  debugCrtChecks,
  debugCrtCheckAlways,
  crtCheckFlags: debugCrtChecks ? ['_CRTDBG_ALLOC_MEM_DF', ...(debugCrtCheckAlways ? ['_CRTDBG_CHECK_ALWAYS_DF'] : [])] : [],
  sourceSha: e.GITHUB_SHA,
  frozenSourcePath: 'windows/drag-test.c',
  frozenSourceBytes: original.length,
  frozenSourceSha256: hash(original),
  adaptedSourcePath: adapterPath,
  adaptedSourceBytes: adaptedBytes.length,
  adaptedSourceSha256: hash(adaptedBytes),
  frozenGuiSourcePath: 'windows/gui.c',
  frozenGuiSourceBytes: originalGui.length,
  frozenGuiSourceSha256: hash(originalGui),
  adaptedGuiSourcePath: adaptedGuiPath,
  adaptedGuiSourceBytes: adaptedGuiBytes.length,
  adaptedGuiSourceSha256: hash(adaptedGuiBytes),
  frozenDetailSourcePath: 'windows/detail.c',
  frozenDetailSourceBytes: originalDetail.length,
  frozenDetailSourceSha256: hash(originalDetail),
  adaptedDetailSourcePath: adaptedDetailPath,
  adaptedDetailSourceBytes: adaptedDetailBytes.length,
  adaptedDetailSourceSha256: hash(adaptedDetailBytes),
  originalSourceModified: false,
  productLogicModified: false,
  environmentGate: 'D409_HEAP_TRACE=1',
  guiProbeArming: 'D409_HEAP_TRACE=1 && D409_HEAP_PROBE_ARMED=1',
  backInputRoute: mouseBackMessages ? 'WM_LBUTTONDOWN+WM_LBUTTONUP'
    : directBackCall ? 'detail_save(0)+ui_back() direct call' : 'BM_CLICK',
  deferredDetailCommandsPumpedByTestAdapter: true,
  deferredDetailCommandsPumpedByDetailTestAdapter: true,
  probeFrequency: debugCrtCheckAlways ? 'every CRT allocation/free and every verify after Back fixture arming' : probeEveryVerify ? 'every verify after Back fixture arming' : 'fixed Back and reset boundaries',
  failFastExitCode: memoryProbeFailureCode,
  checkpoints: [
    'before-parent-open', 'after-parent-open', 'after-parent-replaced-by-child',
    'back-before-detail-close', 'back-after-detail-close', 'back-after-parent-open',
    'back-after-stack-key-free', 'back-after-command-handler',
    'after-child-back', 'after-child-reopen', 'after-child-close',
    'reset-before-refresh', 'reset-after-refresh', 'reset-after-update', 'after-reset-board'
  ]
};
if (probeEveryVerify) receipt.checkpoints.push('after-every-verify-through-drag-regression-cleanup');
fs.writeFileSync(path.join(output, 'source-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({receipt: path.join(output, 'source-receipt.json'), ...receipt}, null, 2));
