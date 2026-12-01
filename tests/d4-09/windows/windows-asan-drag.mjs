/** DRAFT. GitHub-hosted Windows diagnostic only. Never run or parse-test locally.
 * Separate instrumented EXE; never replaces standard builds or original suites.
 * Invocation: node windows-asan-drag.mjs <source-root> <d404|d409> <original.exe> <native-regression.json> <new-output-dir>
 */
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const env = process.env;
const need = (ok, message) => { if (!ok) throw Error(message); };
need(env.GITHUB_ACTIONS === 'true' && process.platform === 'win32' && process.arch === 'x64', 'GitHub Actions Windows x64 only');
need(env.RUNNER_ENVIRONMENT === 'github-hosted', 'Official GitHub-hosted runner only');
need(env.GITHUB_WORKFLOW === 'D4-09 candidate UI and preserved regression' && env.GITHUB_REF === 'refs/heads/d4/d4-09-design-candidate-1', 'Exact candidate workflow and branch only');
need(/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') && env.EXPECTED_SOURCE_SHA === env.GITHUB_SHA, 'Exact authorized source SHA required');
need(/^\d+$/.test(env.GITHUB_RUN_ID ?? '') && /^\d+$/.test(env.GITHUB_RUN_ATTEMPT ?? ''), 'Actions run/attempt required');
const [sourceArg, variant, originalExeArg, originalReportArg, outputArg, ...extra] = process.argv.slice(2);
need(sourceArg && ['d404', 'd409'].includes(variant) && originalExeArg && originalReportArg && outputArg && !extra.length, 'Five explicit arguments required');
const temp = await fs.realpath(env.RUNNER_TEMP), output = path.resolve(outputArg);
need(path.dirname(output).toLowerCase() === temp.toLowerCase() && path.basename(output) === `d409-asan-${variant}-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`, 'New isolated direct output directory required');
async function noLinks(file, stop) { let cursor = file; for (;;) { need(!(await fs.lstat(cursor)).isSymbolicLink(), 'Link/reparse output boundary: ' + cursor); if (cursor.toLowerCase() === stop.toLowerCase()) return; const next = path.dirname(cursor); need(next !== cursor, 'Path did not reach boundary'); cursor = next; } }
await noLinks(temp, temp);
await fs.mkdir(output); // Refuse existing outputs and retain evidence for later preflight failures.
const writePreflight = value => fs.writeFile(path.join(output, 'preflight.json'), JSON.stringify(value, null, 2) + '\n');
await writePreflight({kind: 'instrumented-asan-preflight', variant, sourceSha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, status: 'started', startedAtUtc: new Date().toISOString()});
const root = await fs.realpath(sourceArg), native = path.join(root, 'windows');
const originalExe = await fs.realpath(originalExeArg), originalReportPath = await fs.realpath(originalReportArg);
const within = (child, parent) => { const r = path.relative(parent, child); return r !== '' && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
need(within(originalExe, temp) && within(originalReportPath, temp), 'Original build and evidence must be under RUNNER_TEMP');
await noLinks(originalExe, temp); await noLinks(originalReportPath, temp);
const git = args => execFileSync('git', args, {cwd: root, encoding: 'utf8', windowsHide: true});
need(git(['rev-parse', 'HEAD']).trim() === env.GITHUB_SHA && git(['status', '--porcelain', '--untracked-files=no']).trim() === '', 'Clean exact tracked checkout required');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = async file => { const digest = createHash('sha256'); for await (const chunk of createReadStream(file)) digest.update(chunk); return digest.digest('hex'); };
const dragTestDirectory = path.join(temp, `d409-drag-test-${variant}-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`);
const dragTestSource = await fs.realpath(path.join(dragTestDirectory, 'drag-test.c'));
const detailTestSource = await fs.realpath(path.join(dragTestDirectory, 'detail.c'));
const dragTestReceiptPath = await fs.realpath(path.join(dragTestDirectory, 'source-receipt.json'));
await noLinks(dragTestSource, temp);
await noLinks(detailTestSource, temp);
await noLinks(dragTestReceiptPath, temp);
const dragTestBytes = await fs.readFile(dragTestSource), detailTestBytes = await fs.readFile(detailTestSource);
const dragTestReceiptBytes = await fs.readFile(dragTestReceiptPath);
const dragTestReceipt = JSON.parse(dragTestReceiptBytes.toString('utf8'));
const frozenDragTestSha256 = 'efcc5f3beb60721349730e0675a998a2e42cdd19a62536400e501d80ab8e020b';
const frozenDragTest = await fs.readFile(path.join(native, 'drag-test.c'));
need(sha(frozenDragTest) === frozenDragTestSha256, 'Frozen original drag-test source changed');
need(sha(execFileSync('git', ['show', '7c217d8779ccf21e13733b28868e015e9cfd693a:windows/drag-test.c'], {cwd: root})) === frozenDragTestSha256,
  'Generated adapter must use the accepted frozen drag-test blob');
const frozenDetailTest = await fs.readFile(path.join(native, 'detail.c'));
need(sha(execFileSync('git', ['show', 'HEAD:windows/detail.c'], {cwd: root})) === sha(frozenDetailTest)
  && dragTestReceipt.frozenDetailSourceSha256 === sha(frozenDetailTest),
  'Generated adapter must use the exact Actions detail-test source');
need(dragTestReceipt.kind === 'd409-frozen-detail-button-test-adapter' && dragTestReceipt.variant === variant
  && dragTestReceipt.workflowName === env.GITHUB_WORKFLOW && dragTestReceipt.sourceSha === env.GITHUB_SHA
  && String(dragTestReceipt.runId) === env.GITHUB_RUN_ID && String(dragTestReceipt.runAttempt) === env.GITHUB_RUN_ATTEMPT
  && dragTestReceipt.frozenSourceSha256 === frozenDragTestSha256
  && path.resolve(dragTestReceipt.adaptedSourcePath).toLowerCase() === dragTestSource.toLowerCase()
  && dragTestReceipt.adaptedSourceSha256 === sha(dragTestBytes)
  && path.resolve(dragTestReceipt.adaptedDetailSourcePath).toLowerCase() === detailTestSource.toLowerCase()
  && dragTestReceipt.adaptedDetailSourceSha256 === sha(detailTestBytes)
  && dragTestReceipt.originalAssertionsPreserved === true && dragTestReceipt.productLogicModified === false
  && dragTestReceipt.originalSourceModified === false,
  'Generated test adapter receipt does not match the exact source and Actions run');
const dragTestAdapter = {variant, sourceSha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
  frozenSourceSha256: frozenDragTestSha256, adaptedSourcePath: dragTestSource, adaptedSourceSha256: sha(dragTestBytes),
  frozenDetailSourceSha256: dragTestReceipt.frozenDetailSourceSha256,
  adaptedDetailSourcePath: detailTestSource, adaptedDetailSourceSha256: sha(detailTestBytes),
  sourceReceiptPath: dragTestReceiptPath, sourceReceiptSha256: sha(dragTestReceiptBytes)};
const builderFile = path.join(root, 'scripts/build-windows.mjs');
const builderHash = await hash(builderFile);
// A changed standard builder invalidates this mirrored input/flag contract; review, never auto-adapt.
need(builderHash === 'b3e2bc0a78df41b7c7f52f2fa0f4ca3cba99e531f196b017651db40e9314939f', 'Reviewed Windows builder source hash required before diagnostics');
const originalExeHash = await hash(originalExe), originalReportRaw = await fs.readFile(originalReportPath), original = JSON.parse(originalReportRaw);
const originalBuildReceiptPath = await fs.realpath(originalExe + (variant === 'd409' ? '.build.json' : '.drag-test-adapter.json'));
await noLinks(originalBuildReceiptPath, temp);
const originalBuildReceiptRaw = await fs.readFile(originalBuildReceiptPath);
const originalBuildReceipt = JSON.parse(originalBuildReceiptRaw.toString('utf8'));
need(originalBuildReceipt.sourceSha === env.GITHUB_SHA && String(originalBuildReceipt.runId) === env.GITHUB_RUN_ID
  && String(originalBuildReceipt.runAttempt) === env.GITHUB_RUN_ATTEMPT
  && originalBuildReceipt.executable?.sha256 === originalExeHash
  && originalBuildReceipt.dragTestAdapter?.adaptedSourceSha256 === dragTestAdapter.adaptedSourceSha256
  && originalBuildReceipt.dragTestAdapter?.adaptedDetailSourceSha256 === dragTestAdapter.adaptedDetailSourceSha256
  && originalBuildReceipt.dragTestAdapter?.sourceReceiptSha256 === dragTestAdapter.sourceReceiptSha256,
  'Standard executable receipt does not bind the exact generated drag/detail test adapters');
const fixedIterations = 20;
need(original.schema === 1 && original.suite === 'D4-04 native candidate' && original.productionAdmission === false && original.executedOn === 'GitHub Actions windows runner', 'Original isolated nine-suite schema required');
need(original.sourceSha === env.GITHUB_SHA && String(original.runId) === env.GITHUB_RUN_ID && String(original.runAttempt) === env.GITHUB_RUN_ATTEMPT, 'Original report source/run/attempt mismatch');
need(original.executable?.sha256 === originalExeHash && original.executable?.name === path.basename(originalExe), 'Original executable/report binding');
const suiteIds = ['workspace-96','workspace-144','legacy-self-test','legacy-advanced','legacy-catalog','legacy-detail','legacy-repaint','legacy-drag','legacy-feedback'];
need(original.suites?.length === 9 && suiteIds.every(id => original.suites.filter(s => s.id === id).length === 1), 'Complete original nine suites required; original failures are preserved');
const guardIds = ['bare-executable-rejected','existing-unmarked-database-rejected','invalid-marker-rejected','fresh-empty-directory-admitted','matching-marker-admitted','marker-bound-to-original-root','duplicate-directory-rejected','remote-sync-command-rejected','external-config-command-rejected','linked-directory-rejected'];
need(original.startupGuards?.length === 10 && guardIds.every(id => original.startupGuards.filter(g => g.id === id).length === 1)
  && original.startupGuards.every(g => g.passed === true && g.killed === false && g.signal === null && g.exitCode === g.expectedExitCode), 'All exact original isolation guards required');
need(path.basename(originalExe) === (variant === 'd404' ? 'MyTodo-Native-Candidate.exe' : 'MyTodo-D408-Candidate.exe'), 'Original container/variant mismatch');
await writePreflight({kind: 'instrumented-asan-preflight', variant, sourceSha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, status: 'passed', originalExecutableSha256: originalExeHash, originalReportSha256: sha(originalReportRaw), completedAtUtc: new Date().toISOString()});
const write = (name, value) => fs.writeFile(path.join(output, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
const receipt = {schemaVersion: 1, kind: 'instrumented-asan-legacy-drag-diagnostic', variant,
  sourceSha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
  startedAtUtc: new Date().toISOString(), completedAtUtc: null,
  script: {path: fileURLToPath(import.meta.url), sha256: await hash(fileURLToPath(import.meta.url))},
  standardBuilder: {path: 'scripts/build-windows.mjs', sha256: builderHash},
  dragTestAdapter,
  original: {executable: {path: originalExe, sha256: originalExeHash},
    buildReceipt: {path: originalBuildReceiptPath, sha256: sha(originalBuildReceiptRaw)},
    report: {path: originalReportPath, sha256: sha(originalReportRaw), passed: original.passed},
    legacyDrag: original.suites.find(s => s.id === 'legacy-drag')},
  fixedIterations, processTimeoutMs: 180000, originalFailureResolved: false, replacesOriginalSuites: false,
  productionAdmission: false, standardExecutableModified: false, registryChanged: false, downloads: false,
  environmentOverrides: {}, inputs: [], tools: [], commands: [], iterations: [], errors: [],
  limitations: ['Instrumented allocation/timing/layout differs from the standard EXE; do not treat it as the same binary.',
    'An ASan memory error is diagnostic evidence, not a passing regression; no report does not prove no defect.',
    'Fixed twenty runs, no retry-until-green; no suppression or continue-on-error.',
    'Source/PDB may permit allocation/free/use stacks; symbols or ASan dump availability are not guaranteed.',
    'Existing original suites and their failures remain authoritative; no production or owner acceptance.']};
await write('diagnostic-manifest.json', receipt);
let activeChild = null;
async function command(label, executable, args, cwd, commandEnv, timeoutMs, gui = false) {
  const dir = path.join(output, label); await fs.mkdir(dir, {recursive: false});
  const stdoutFile = path.join(dir, 'stdout.log'), stderrFile = path.join(dir, 'stderr.log');
  const out = await fs.open(stdoutFile, 'wx'), err = await fs.open(stderrFile, 'wx');
  const row = {label, executable, args, cwd, startedAtUtc: new Date().toISOString(), endedAtUtc: null,
    timeoutMs, gui, exitCode: null, signal: null, timedOut: false, killAttempted: false,
    processStillRunning: false, spawnError: null, cleanupError: null, outputComplete: false};
  receipt.commands.push(row); await write('diagnostic-manifest.json', receipt);
  try {
    const child = spawn(executable, args, {cwd, env: commandEnv, windowsHide: !gui, shell: false, stdio: ['ignore', out.fd, err.fd]});
    activeChild = child; row.pid = child.pid ?? null;
    await new Promise(resolve => {
      let settled = false, cleanupTimer;
      const finish = () => { if (settled) return; settled = true; clearTimeout(timer); clearTimeout(cleanupTimer); resolve(); };
      child.on('error', error => { row.spawnError = String(error); finish(); });
      child.on('close', (code, signal) => { row.exitCode = code; row.signal = signal; row.outputComplete = true; finish(); });
      const timer = setTimeout(() => {
        row.timedOut = true; row.killAttempted = true;
        try { execFileSync(path.join(env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, timeout: 10000}); }
        catch (error) { row.cleanupError = String(error); }
        cleanupTimer = setTimeout(() => { row.processStillRunning = child.exitCode === null && child.signalCode === null; finish(); }, 5000);
      }, timeoutMs);
    });
  } finally {
    await out.close(); await err.close(); activeChild = null; row.endedAtUtc = new Date().toISOString();
    row.stdoutSha256 = await hash(stdoutFile); row.stderrSha256 = await hash(stderrFile);
    await fs.writeFile(path.join(dir, 'execution.json'), JSON.stringify(row, null, 2) + '\n');
    await write('diagnostic-manifest.json', receipt);
  }
  return row;
}
const succeeded = row => row.exitCode === 0 && row.signal === null && !row.timedOut && !row.processStillRunning && row.spawnError === null && row.outputComplete;
try {
  for (const entry of git(['ls-files', '-z', '--', 'windows', 'scripts/build-windows.mjs', 'scripts/d4-04-native-regression.mjs']).split('\0').filter(Boolean)) {
    const bytes = await fs.readFile(path.join(root, entry)); receipt.inputs.push({path: entry, bytes: bytes.length, sha256: sha(bytes)});
  }
  const vswhere = 'C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe';
  const discovery = execFileSync(vswhere, ['-all','-products','*','-format','json'], {encoding: 'utf8', windowsHide: true});
  await write('vswhere.json', discovery); const vs = JSON.parse(discovery).find(x => x.isComplete); need(vs, 'Installed complete Visual Studio required; no installation fallback');
  const toolRoot = path.join(vs.installationPath, 'VC/Tools/MSVC');
  const vc = path.join(toolRoot, (await fs.readdir(toolRoot)).sort().reverse()[0]);
  const sdk = 'C:/Program Files (x86)/Windows Kits/10';
  const sv = (await fs.readdir(path.join(sdk, 'Include'))).filter(x => /^10./.test(x)).sort((a,b) => a.localeCompare(b, undefined, {numeric: true})).reverse()[0];
  const bin = path.join(vc, 'bin/Hostx64/x64'), cl = path.join(bin, 'cl.exe'), link = path.join(bin, 'link.exe'), rc = path.join(sdk, 'bin', sv, 'x64/rc.exe');
  const runtime = path.join(bin, 'clang_rt.asan_dynamic-x86_64.dll');
  const runtimeLib = path.join(vc, 'lib/x64/clang_rt.asan_dynamic-x86_64.lib');
  const thunk = path.join(vc, 'lib/x64/clang_rt.asan_static_runtime_thunk-x86_64.lib');
  const symbolizerCandidates = [path.join(bin, 'llvm-symbolizer.exe'), path.join(vs.installationPath, 'VC/Tools/Llvm/x64/bin/llvm-symbolizer.exe')];
  let symbolizer;
  for (const candidate of symbolizerCandidates) { try { await fs.access(candidate); symbolizer = candidate; break; } catch {} }
  need(symbolizer, 'Installed official LLVM symbolizer required; no download or unsymbolized fallback');
  for (const tool of [cl, link, rc, runtime, runtimeLib, thunk, symbolizer]) receipt.tools.push({path: tool, bytes: (await fs.stat(tool)).size, sha256: await hash(tool)});
  receipt.toolchain = {visualStudio: vs, msvcDirectory: vc, sdkVersion: sv, symbolizer, imageOS: env.ImageOS ?? null, imageVersion: env.ImageVersion ?? null};
  const build = path.join(output, 'build'); await fs.mkdir(build); await fs.mkdir(path.join(build, 'objects'));
  const exe = path.join(build, `MyTodo-${variant.toUpperCase()}-ASan-Diagnostic.exe`), resource = path.join(build, 'GxTodo.res');
  await fs.copyFile(runtime, path.join(build, path.basename(runtime)));
  const d408 = variant === 'd409';
  const sources = ['main.c','util.c','database.c','tasks.c','sync.c','gui.c','workspace.c','workspace-test.c',
    ...(d408 ? ['d408-form.c','d408-store.c','d408-timer.c','d408-feedback.c','d408-work.c','d408-input.c','d408-shell.c','d408-test.c'] : []),
    'theme.c','task-menu.c','storage.c','storage-test.c','query.c','operations.c','detail.c','dialogs.c','feedback.c','dashboard.c','catalog.c','selftest.c','advanced-test.c','profile.c','visual-test.c','repaint-test.c','drag-test.c','vendor/cJSON.c','vendor/sqlite3.c',
    ...['zutil.c','adler32.c','crc32.c','deflate.c','trees.c','inflate.c','inftrees.c','inffast.c','compress.c'].map(x => 'vendor/zlib/' + x)];
  const compileArgs = ['/nologo','/DGX_D404_CANDIDATE=1', ...(d408 ? ['/DGX_D408_CANDIDATE=1','/DGX_D409_UI=1'] : []),
    '/TC','/O1','/MT','/utf-8','/W3','/D_CRT_SECURE_NO_WARNINGS','/DSQLITE_ENABLE_JSON1','/DSQLITE_THREADSAFE=1','/DSQLITE_DEFAULT_CACHE_SIZE=-1024','/DSQLITE_OMIT_LOAD_EXTENSION',
    '/I' + path.join(vc, 'include'), ...['ucrt','shared','um'].map(x => '/I' + path.join(sdk, 'Include', sv, x)), '/I' + native, '/I' + path.join(native, 'vendor/zlib'),
    '/fsanitize=address','/Zi','/Fd:' + path.join(build, 'compiler.pdb'), '/Fo:' + path.join(build, 'objects') + '/', '/Fe:' + exe,
    ...sources.map(x => x === 'drag-test.c' ? dragTestSource : x === 'detail.c' ? detailTestSource : path.join(native, x)), '/link', resource, '/SUBSYSTEM:WINDOWS','/DYNAMICBASE','/NXCOMPAT','/OPT:REF','/OPT:ICF',
    '/DEBUG','/INCREMENTAL:NO','/PDB:' + path.join(build, 'diagnostic.pdb'),
    '/LIBPATH:' + path.join(vc, 'lib/x64'), '/LIBPATH:' + path.join(sdk, 'Lib', sv, 'ucrt/x64'), '/LIBPATH:' + path.join(sdk, 'Lib', sv, 'um/x64'),
    'user32.lib','gdi32.lib','comctl32.lib','comdlg32.lib','shell32.lib','ole32.lib','winhttp.lib','crypt32.lib','advapi32.lib','psapi.lib','uxtheme.lib','normaliz.lib','uuid.lib', ...(d408 ? ['gdiplus.lib'] : [])];
  const childEnv = {...env, PATH: bin + path.delimiter + path.dirname(symbolizer) + path.delimiter + env.PATH};
  for (const key of ['CL','_CL_','LINK','ASAN_OPTIONS','ASAN_SAVE_DUMPS','ASAN_SYMBOLIZER_PATH','ASAN_WIN_CONTINUE_ON_INTERCEPTION_FAILURE','_NT_SYMBOL_PATH','_NT_ALT_SYMBOL_PATH']) delete childEnv[key];
  receipt.environmentOverrides = {PATHPrepended: [bin, path.dirname(symbolizer)], removed: ['CL','_CL_','LINK','ASAN_OPTIONS','ASAN_SAVE_DUMPS','ASAN_SYMBOLIZER_PATH','ASAN_WIN_CONTINUE_ON_INTERCEPTION_FAILURE','_NT_SYMBOL_PATH','_NT_ALT_SYMBOL_PATH'], processOnly: true};
  receipt.buildContract = {sources, standardOptimization: '/O1', standardCRT: '/MT', standardBuilderSha256: builderHash,
    dragTestSourceSha256: dragTestAdapter.adaptedSourceSha256, detailTestSourceSha256: dragTestAdapter.adaptedDetailSourceSha256,
    differences: ['/fsanitize=address','/Zi','/DEBUG','/INCREMENTAL:NO (required by ASan)','isolated /Fo /Fe /Fd /PDB resource and runtime locations'], additionalProductDefines: false};
  need(succeeded(await command('resource-build', rc, ['/nologo','/fo',resource,path.join(native, 'GxTodo.rc')], native, childEnv, 120000)), 'Resource build failed');
  need(succeeded(await command('asan-build', cl, compileArgs, native, childEnv, 600000)), 'ASan compilation/link failed');
  for (const file of [exe, path.join(build, 'diagnostic.pdb'), path.join(build, 'compiler.pdb'), path.join(build, path.basename(runtime))]) {
    receipt.tools.push({role: 'diagnostic-output', path: file, bytes: (await fs.stat(file)).size, sha256: await hash(file)});
  }
  receipt.diagnosticExecutable = {path: exe, sha256: await hash(exe), bytes: (await fs.stat(exe)).size};
  const runEnv = {...childEnv, ASAN_OPTIONS: 'symbolize=1:continue_on_error=0'};
  receipt.runtimeOptions = {ASAN_OPTIONS: runEnv.ASAN_OPTIONS, symbolizerDiscovery: 'Installed official symbolizer directory prepended to child PATH', ASAN_SAVE_DUMPS: 'Separate absolute iteration/asan.dmp, only on each diagnostic process'};
  const bare = await command('isolated-entry-guard', exe, ['--inspect'], root, runEnv, 30000, false);
  need(bare.exitCode === 64 && !bare.timedOut && bare.outputComplete && bare.signal === null, 'Instrumented bare-executable isolation guard failed');
  for (let i = 1; i <= receipt.fixedIterations; i++) {
    need(await hash(exe) === receipt.diagnosticExecutable.sha256, 'Instrumented EXE changed');
    const name = 'iteration-' + String(i).padStart(2, '0');
    const data = path.join(output, name + '-synthetic-data'), render = path.join(output, name + '-render');
    await fs.mkdir(data); await fs.mkdir(render);
    const row = await command(name, exe, ['--data-dir',data,'--drag-regression','--drag-render',render], root,
      {...runEnv, ASAN_SAVE_DUMPS: path.join(output, name, 'asan.dmp')}, 180000, true);
    const stdout = await fs.readFile(path.join(output, name, 'stdout.log'), 'utf8'), stderr = await fs.readFile(path.join(output, name, 'stderr.log'), 'utf8');
    const summaries = [...stdout.matchAll(/^DRAG REGRESSION (\d+) checks, (\d+) failures\r?$/gm)];
    const observation = {iteration: i, command: name, diagnosticExecutableSha256: receipt.diagnosticExecutable.sha256,
      summary101ZeroFailures: summaries.length === 1 && summaries[0][1] === '101' && summaries[0][2] === '0',
      failLines: stdout.split(/\r?\n/).filter(x => /^FAIL\b/.test(x)),
      asanErrorLines: (stdout + '\n' + stderr).split(/\r?\n/).filter(x => /ERROR: AddressSanitizer|SUMMARY: AddressSanitizer|AddressSanitizer:|Sanitizer CHECK failed/i.test(x)),
      detectedHeapUseAfterFree: /heap-use-after-free/.test(stdout + '\n' + stderr),
      exitCode: row.exitCode, timedOut: row.timedOut, outputComplete: row.outputComplete, processStillRunning: row.processStillRunning};
    observation.observedClean = succeeded(row) && observation.summary101ZeroFailures && !observation.failLines.length && !observation.asanErrorLines.length;
    receipt.iterations.push(observation); await write('diagnostic-manifest.json', receipt);
    need(!row.processStillRunning, 'Prior process survived cleanup; remaining repetitions blocked, not inferred passed');
  }
} catch (error) { receipt.errors.push(String(error.stack ?? error)); }
finally {
  try { need(await hash(originalExe) === originalExeHash && await hash(originalReportPath) === sha(originalReportRaw)
      && await hash(originalBuildReceiptPath) === sha(originalBuildReceiptRaw), 'Original EXE/report/build receipt changed');
    need(git(['status','--porcelain','--untracked-files=no']).trim() === '' && git(['rev-parse','HEAD']).trim() === env.GITHUB_SHA, 'Tracked source changed');
    need(await hash(builderFile) === builderHash, 'Standard builder changed');
    need(await hash(dragTestSource) === dragTestAdapter.adaptedSourceSha256
      && await hash(detailTestSource) === dragTestAdapter.adaptedDetailSourceSha256
      && await hash(dragTestReceiptPath) === dragTestAdapter.sourceReceiptSha256, 'Generated test adapter changed');
    for (const input of receipt.inputs) need(await hash(path.join(root, input.path)) === input.sha256, 'Source bytes changed: ' + input.path);
  } catch (error) { receipt.errors.push(String(error)); }
  receipt.completedAtUtc = new Date().toISOString(); receipt.completedIterations = receipt.iterations.length;
  receipt.diagnosticObservedClean = !receipt.errors.length && receipt.iterations.length === receipt.fixedIterations && receipt.iterations.every(x => x.observedClean);
  receipt.originalFailureResolved = false; receipt.replacesOriginalSuites = false;
  receipt.status = receipt.errors.length ? 'incomplete-or-infrastructure-failure' : receipt.diagnosticObservedClean ? 'twenty-instrumented-observations-clean' : 'diagnostic-finding-or-process-failure';
  await write('diagnostic-manifest.json', receipt);
  const lines = [];
  async function inventory(dir) { for (const item of await fs.readdir(dir, {withFileTypes: true})) { const file = path.join(dir, item.name); need(!item.isSymbolicLink(), 'Unexpected diagnostic link'); if (item.isDirectory()) await inventory(file); else if (item.name !== 'SHA256SUMS.txt') lines.push((await hash(file)) + '  ' + path.relative(output, file).replaceAll('\\','/')); } }
  await inventory(output); await write('SHA256SUMS.txt', lines.sort().join('\n') + '\n');
}
console.log(JSON.stringify({status: receipt.status, variant, completedIterations: receipt.completedIterations, originalFailureResolved: false}));
process.exitCode = receipt.errors.length ? 2 : receipt.diagnosticObservedClean ? 0 : 1;
