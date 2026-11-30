// Additive D409 package: frozen D408 packager remains unchanged. No local runnable packaging. Every accepted suite binds this same HTML hash.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const e=process.env,root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..'),[app,features,services,work,out,ui]=process.argv.slice(2).map(x=>path.resolve(x)),temp=path.resolve(e.RUNNER_TEMP||'');
assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.EXPECTED_SOURCE_SHA,e.GITHUB_SHA);assert.match(e.GITHUB_SHA||'',/^[a-f0-9]{40}$/);assert.match(e.GITHUB_RUN_ID||'',/^\d+$/);assert.match(e.GITHUB_RUN_ATTEMPT||'',/^\d+$/);
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),e.GITHUB_SHA);
assert.equal(process.argv.slice(2).length,6);
for(const dir of [app,features,services,work,out,ui]){assert.equal(typeof dir,'string');assert.equal(path.dirname(dir),temp);assert.ok(path.basename(dir).startsWith('d4-')||dir===ui&&path.basename(dir)==='d409-web-service');}
assert.equal(new Set([app,features,services,work,out,ui]).size,6);
const sha=b=>createHash('sha256').update(b).digest('hex'),json=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const htmlName='mytodo-d4-01-demo.html';
const html=await fs.readFile(path.join(app,htmlName));
const htmlHash=sha(html);
const build=await json(path.join(app,'build-receipt.json'));
const legacy=await json(path.join(app,'browser-results.json'));
const binding=await json(path.join(app,'d408-legacy-artifact-binding.json'));
const retrySummary=await json(path.join(app,'legacy-runner-retry-summary.json'));
const startupDiagnostics=await json(path.join(app,'chrome-startup-diagnostics.json'));
const feature=await json(path.join(features,'d408-web-results.json'));
const service=await json(path.join(services,'d408-web-results.json'));
const workReport=await json(path.join(work,'d408-web-results.json'));
function identity(record,shaField,attemptField){assert.equal(record[shaField],e.GITHUB_SHA);assert.equal(record.runId,e.GITHUB_RUN_ID);assert.equal(String(record[attemptField]),e.GITHUB_RUN_ATTEMPT);assert.equal(record.status,'passed');}
assert.equal(build.sourceSha,e.GITHUB_SHA);assert.equal(build.runId,e.GITHUB_RUN_ID);assert.equal(build.runAttempt,e.GITHUB_RUN_ATTEMPT);assert.equal(build.artifact.sha256,htmlHash);assert.equal(build.artifact.bytes,html.length);assert.ok(build.d408Composition);assert.equal(build.d408Composition.productionAdmission,false);assert.equal(build.d408Composition.storageKey,'mytodo-d408-v2-isolated-v1');
identity(legacy,'sourceSHA','runAttempt');
identity(binding,'sourceSHA','runAttempt');
identity(retrySummary,'sourceSHA','runAttempt');
assert.equal(retrySummary.kind,'d409-legacy-164-bounded-retry');
assert.equal(retrySummary.htmlSha256,htmlHash);
assert.equal(retrySummary.maxAttempts,2);
assert.ok([1,2].includes(retrySummary.attemptCount));
assert.equal(retrySummary.attemptCount,retrySummary.attempts.length);
assert.equal(retrySummary.retryUsed,retrySummary.attemptCount===2);
assert.equal(retrySummary.finalAttempt,retrySummary.attemptCount);
assert.equal(retrySummary.decision,retrySummary.retryUsed?'retried-once-after-exact-ebusy-zero-execution-cleanup-verified':'first-attempt-passed');
assert.deepEqual(retrySummary.attempts.map(row=>row.index),Array.from({length:retrySummary.attemptCount},(_,index)=>index+1));
assert.equal(legacy.checks.length,164);
assert.equal(legacy.executedCount,164);
assert.equal(legacy.passed,164);
assert.equal(legacy.failed,0);
assert.ok(legacy.checks.every(row=>row.status==='passed'));
assert.equal(binding.htmlSha256Before,htmlHash);
assert.equal(binding.htmlSha256After,htmlHash);
assert.equal(binding.reportSha256,sha(await fs.readFile(path.join(app,'browser-results.json'))));
assert.equal(binding.runnerPath,'tests/d4-ui/run-browser.mjs');
assert.equal(binding.runnerSha256,sha(await fs.readFile(path.join(root,binding.runnerPath))));
const frozenRunnerSha256=binding.runnerSha256;
assert.equal(startupDiagnostics.sourceSHA,e.GITHUB_SHA);
assert.equal(startupDiagnostics.runId,e.GITHUB_RUN_ID);
assert.equal(String(startupDiagnostics.runAttempt),e.GITHUB_RUN_ATTEMPT);
assert.equal(startupDiagnostics.result,'passed');
assert.equal(startupDiagnostics.profile,path.join(temp,retrySummary.attempts.at(-1).directory,'chrome-synthetic-profile'));
const legacyWrapperSha256=sha(await fs.readFile(path.join(root,'tests/d4-08/web-legacy-run.mjs')));
async function readAttemptFile(directory,name,evidence){
  assert.ok(evidence&&Number.isSafeInteger(evidence.bytes));
  const bytes=await fs.readFile(path.join(directory,name));
  assert.deepEqual({bytes:bytes.length,sha256:sha(bytes)},evidence,`attempt evidence ${name}`);
  return bytes;
}
async function verifyLegacyAttempt(attempt,index){
  const directory=path.join(temp,attempt.directory);
  assert.equal(path.dirname(directory).toLowerCase(),temp.toLowerCase());
  assert.equal(path.basename(directory),`d4-legacy-retry-${e.GITHUB_RUN_ID}-${e.GITHUB_RUN_ATTEMPT}-${index+1}`);
  const directoryInfo=await fs.lstat(directory);
  assert.equal(directoryInfo.isDirectory(),true);
  assert.equal(directoryInfo.isSymbolicLink(),false);
  const reportBytes=await readAttemptFile(directory,'browser-results.json',attempt.report);
  const bindingBytes=await readAttemptFile(directory,'d408-legacy-artifact-binding.json',attempt.binding);
  const diagnosticsBytes=await readAttemptFile(directory,'chrome-startup-diagnostics.json',attempt.startupDiagnostics);
  await readAttemptFile(directory,'web-legacy-wrapper-stdout.txt',attempt.wrapperStdout);
  await readAttemptFile(directory,'web-legacy-wrapper-stderr.txt',attempt.wrapperStderr);
  const attemptReceipt=JSON.parse(await fs.readFile(path.join(directory,'attempt-runner-receipt.json'),'utf8'));
  const report=JSON.parse(reportBytes.toString('utf8'));
  const attemptBinding=JSON.parse(bindingBytes.toString('utf8'));
  const diagnostics=JSON.parse(diagnosticsBytes.toString('utf8'));
  assert.equal(attemptReceipt.kind,'d409-legacy-164-attempt');
  assert.equal(attemptReceipt.legacyRunnerPath,'tests/d4-08/web-legacy-run.mjs');
  assert.equal(attemptReceipt.legacyRunnerSha256,legacyWrapperSha256);
  assert.equal(attemptReceipt.frozenRunnerPath,'tests/d4-ui/run-browser.mjs');
  assert.equal(attemptReceipt.frozenRunnerSha256,frozenRunnerSha256);
  assert.equal(attemptReceipt.htmlSha256,htmlHash);
  assert.deepEqual(attemptReceipt.evidence,attempt);
  assert.equal(attempt.sourceSHA,e.GITHUB_SHA);
  assert.equal(attempt.runId,e.GITHUB_RUN_ID);
  assert.equal(String(attempt.runAttempt),e.GITHUB_RUN_ATTEMPT);
  assert.equal(attempt.htmlSha256Before,htmlHash);
  assert.equal(attempt.htmlSha256After,htmlHash);
  assert.equal(report.kind,'D4 synthetic real-browser validation');
  assert.equal(report.sourceSHA,e.GITHUB_SHA);
  assert.equal(report.runId,e.GITHUB_RUN_ID);
  assert.equal(String(report.runAttempt),e.GITHUB_RUN_ATTEMPT);
  assert.equal(report.platform,process.platform);
  assert.equal(diagnostics.sourceSHA,e.GITHUB_SHA);
  assert.equal(diagnostics.runId,e.GITHUB_RUN_ID);
  assert.equal(String(diagnostics.runAttempt),e.GITHUB_RUN_ATTEMPT);
  assert.equal(diagnostics.platform,process.platform);
  assert.equal(diagnostics.profile,path.join(directory,'chrome-synthetic-profile'));
  assert.equal(attemptBinding.sourceSHA,e.GITHUB_SHA);
  assert.equal(attemptBinding.runId,e.GITHUB_RUN_ID);
  assert.equal(String(attemptBinding.runAttempt),e.GITHUB_RUN_ATTEMPT);
  assert.equal(attemptBinding.htmlSha256Before,htmlHash);
  assert.equal(attemptBinding.htmlSha256After,htmlHash);
  assert.equal(attemptBinding.reportSha256,sha(reportBytes));
  assert.equal(attemptBinding.runnerPath,'tests/d4-ui/run-browser.mjs');
  assert.equal(attemptBinding.runnerSha256,frozenRunnerSha256);
  const cleanupEvents=diagnostics.events||[];
  const finalCleanup=(diagnostics.observations||[]).filter(row=>row.phase==='after-cleanup').at(-1);
  const cleanupVerified=Boolean(
    diagnostics.cleanupRequestedAt&&
    cleanupEvents.some(row=>row.type==='cleanup-request'&&row.signal==='SIGTERM')&&
    cleanupEvents.some(row=>row.type==='process-exit'&&row.cleanupRequested===true&&row.signal==='SIGTERM')&&
    cleanupEvents.some(row=>row.type==='process-close'&&row.cleanupRequested===true&&row.signal==='SIGTERM')&&
    finalCleanup?.pid&&finalCleanup.killed===true&&finalCleanup.signalCode==='SIGTERM'&&
    diagnostics.diagnosticErrors?.length===0
  );
  assert.equal(attempt.cleanupVerified,cleanupVerified);
  const portFile=path.join(directory,'chrome-synthetic-profile','DevToolsActivePort');
  const expectedBusyMessage=`Cannot inspect Chrome DevToolsActivePort: EBUSY: resource busy or locked, open '${portFile}'`;
  const exactBusyFailure=Boolean(
    attempt.runnerExitCode===1&&attempt.runnerSignal===null&&attempt.runnerError===null&&
    report.status==='failed'&&report.executedCount===0&&report.passed===0&&report.failed===0&&report.checks?.length===0&&
    report.failure?.name==='Error'&&report.failure.message===expectedBusyMessage&&
    diagnostics.stage==='debugger-endpoint-poll'&&diagnostics.result==='failed'&&
    diagnostics.firstFailure?.stage==='debugger-endpoint-poll'&&diagnostics.firstFailure.error?.message===expectedBusyMessage&&
    cleanupVerified
  );
  assert.equal(attempt.exactBusyFailure,exactBusyFailure);
  assert.equal(attempt.retryEligible,exactBusyFailure);
  const passed=Boolean(
    attempt.runnerExitCode===0&&attempt.runnerSignal===null&&attempt.runnerError===null&&
    report.status==='passed'&&report.executedCount===164&&report.passed===164&&report.failed===0&&
    report.checks?.length===164&&report.checks.every(row=>row.status==='passed')&&
    diagnostics.result==='passed'&&diagnostics.diagnosticErrors?.length===0&&attemptBinding.status==='passed'
  );
  assert.equal(attempt.passed,passed);
  assert.equal(attempt.status,passed?'passed':report.status);
}
for(let index=0;index<retrySummary.attempts.length;index++)await verifyLegacyAttempt(retrySummary.attempts[index],index);
if(retrySummary.retryUsed){
  assert.equal(retrySummary.attempts[0].retryEligible,true);
  assert.equal(retrySummary.attempts[0].passed,false);
  assert.equal(retrySummary.attempts[1].passed,true);
}else{
  assert.equal(retrySummary.attempts[0].passed,true);
}
const finalAttempt=retrySummary.attempts.at(-1);
assert.equal(finalAttempt.report.sha256,sha(await fs.readFile(path.join(app,'browser-results.json'))));
assert.equal(finalAttempt.binding.sha256,sha(await fs.readFile(path.join(app,'d408-legacy-artifact-binding.json'))));
assert.equal(finalAttempt.startupDiagnostics.sha256,sha(await fs.readFile(path.join(app,'chrome-startup-diagnostics.json'))));
for(const license of ['ofl','copyright'])assert.equal(sha(await fs.readFile(path.join(app,build.fontLicense[license].file))),build.fontLicense[license].sha256);
for(const [report,ids,kind] of [[feature,['T1','T2','T3','T4','F1','F2','F3','F4','F5','F6','F7','F8','F9','N1','N2','N3','N4','N5','K1','K2','K3'],'d408-web-independent-real-browser'],[service,['S1','S2','S3'],'d408-mounted-v2-service-independent-browser'],[workReport,['W01','W02'],'d408-work-preservation-independent-browser']]){identity(report,'suiteSourceSHA','attempt');assert.equal(report.appSourceSHA,e.GITHUB_SHA);assert.equal(report.kind,kind);assert.equal(report.htmlSha256,htmlHash);assert.deepEqual(report.counts,{planned:ids.length,executed:ids.length,passed:ids.length,failed:0,notExecuted:0});assert.equal(report.infrastructureErrors.length,0);assert.deepEqual(report.cases.map(c=>c.id).sort(),ids.slice().sort());assert.ok(report.cases.every(c=>c.status==='passed'));}
const uiReport=await json(path.join(ui,'d409-web-results.json'));
identity(uiReport,'suiteSourceSHA','attempt');assert.equal(uiReport.appSourceSHA,e.GITHUB_SHA);
assert.equal(uiReport.kind,'d409-candidate-ui-independent-real-browser');assert.equal(uiReport.variant,'service');
assert.equal(uiReport.htmlSha256,htmlHash);assert.equal(uiReport.buildReceiptSha256,sha(await fs.readFile(path.join(app,'build-receipt.json'))));
assert.deepEqual(uiReport.counts,{planned:15,executed:15,passed:15,failed:0,notExecuted:0});assert.deepEqual(uiReport.infrastructureErrors,[]);
const uiIds=[...Array.from({length:13},(_,i)=>'W409-U'+String(i+1).padStart(2,'0')),'W409-S01','W409-S02'];
assert.deepEqual(uiReport.cases.map(c=>c.id).sort(),uiIds.sort());assert.ok(uiReport.cases.every(c=>c.status==='passed'));
await fs.mkdir(out);const files=[];
async function write(name,bytes){await fs.writeFile(path.join(out,name),bytes,{flag:'wx'});files.push(name);}
async function copy(from,to){await write(to,await fs.readFile(from));}
await write(htmlName,html);
await copy(path.join(app,'build-receipt.json'),'build-receipt.json');
await copy(path.join(app,'browser-results.json'),'legacy-164-results.json');
await copy(path.join(app,'d408-legacy-artifact-binding.json'),'legacy-artifact-binding.json');
await copy(path.join(app,'legacy-runner-retry-summary.json'),'legacy-runner-retry-summary.json');
await copy(path.join(app,'chrome-startup-diagnostics.json'),'legacy-164-startup-diagnostics.json');
await copy(path.join(features,'d408-web-results.json'),'feature-21-results.json');
await copy(path.join(services,'d408-web-results.json'),'service-3-results.json');
await copy(path.join(app,'OFL.txt'),'OFL.txt');
await copy(path.join(app,'COPYRIGHT.txt'),'COPYRIGHT.txt');
await copy(path.join(root,'tests/d4-08/WEB-SERVICE-README.md'),'SERVICE-BOUNDARY.md');
await copy(path.join(work,'d408-web-results.json'),'work-2-results.json');
await copy(path.join(ui,'d409-web-results.json'),'ui-15-results.json');
const launcher=await fs.readFile(path.join(root,'prototypes/d4-03-platforms/windows/open-isolated-preview.cmd'),'utf8');assert.equal(launcher.split('mytodo-d4-03-demo.html').length,3);await write('open-isolated-preview.cmd',launcher.replaceAll('mytodo-d4-03-demo.html',htmlName));
const readme=`# MyTodo D4-09 Web UI 隔离候选

解压后在 Windows 运行 open-isolated-preview.cmd，使用已安装的 Edge/Chrome 独立浏览器配置打开；也可直接打开 ${htmlName}。无需本地编译，字体和页面资源已内嵌。此包是 Web 页面，不是 Win32 原生程序。

四象限、个人工具和工作管理合成体验使用 mytodo-d4-03-demo-v1。设置页的“现有模型隔离工作区”由用户主动打开，使用独立键 mytodo-d408-v2-isolated-v1，并通过现有 V2 service 保存项目、任务、子任务和便签。两个空间分别保存；浏览器配置或文件位置变化可能导致看不到此前数据，请先导出各空间需要保留的内容。反馈图片保留原始内容，保存失败时保留编辑器并支持重试。浏览器限制 localStorage 时不得把内存提示当作持久成功。

同一 HTML SHA-256：${htmlHash}
源码：${e.GITHUB_SHA}
Actions run：${e.GITHUB_RUN_ID}，attempt：${e.GITHUB_RUN_ATTEMPT}

五套报告独立列示。D4-09 新界面 15/15，旧浏览器回归 164/164，D4-08 新 Web 功能 21/21，实际挂载的隔离 V2 service 3/3，工作关系和模板保全专项 2/2。旧 runner 绑定记录证明测试前后 HTML 哈希一致，三套新 runner 均记录同一 HTML 哈希，打包门禁核对精确 case ID。旧浏览器尝试摘要和最终启动诊断随包保留。首轮只有在执行数为 0、错误精确指向本轮 DevToolsActivePort 的 EBUSY 且浏览器退出证据完整时才重试一次。原始截图、输入轨迹、存储快照与 Actions 日志随本次 CI 证据归档保留。

仅使用隔离合成数据。没有生产数据库迁移、真实用户数据、生产同步、LAN/WebDAV 或 D2 接入。服务面板证明浏览器专用存储链；旧 SQLite 服务测试是另一条证据链。Android 原生生命周期、系统导航与 Win32 能力以各自报告为准。D4 和 issue #1 的生产阻断未解除。

SIL OFL 1.1 字体许可与版权见 OFL.txt、COPYRIGHT.txt。候选验收不能视为生产准入或签名升级批准。
`;
await write('README.md',readme);
const manifest={kind:'d409-web-candidate-package-content',sourceSHA:e.GITHUB_SHA,runId:e.GITHUB_RUN_ID,runAttempt:e.GITHUB_RUN_ATTEMPT,htmlSha256:htmlHash,storageKeys:['mytodo-d4-03-demo-v1','mytodo-d408-v2-isolated-v1'],legacyRetry:{attempts:retrySummary.attemptCount,retried:retrySummary.retryUsed},suites:[{name:'d409-ui',passed:15,planned:15},{name:'legacy',passed:164,planned:164},{name:'features',passed:21,planned:21},{name:'mounted-service',passed:3,planned:3},{name:'work-preservation',passed:2,planned:2}],productionAdmission:false,files:[]};
for(const file of files){const b=await fs.readFile(path.join(out,file));manifest.files.push({file,bytes:b.length,sha256:sha(b)});}
await write('MANIFEST.json',JSON.stringify(manifest,null,2)+'\n');
const sums=[];for(const file of files)sums.push(sha(await fs.readFile(path.join(out,file)))+'  '+file);await write('SHA256SUMS.txt',sums.join('\n')+'\n');
const expected=[];for(const file of files){const b=await fs.readFile(path.join(out,file));expected.push({file,bytes:b.length,sha256:sha(b)});}
const archive='Web-D409-Candidate.zip',options={cwd:out,windowsHide:true,maxBuffer:128*1024*1024};let observed;
if(process.platform==='win32'){
 const powershell=path.join(e.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const helper=String.raw`param([string]$PackageRoot,[string]$FilesBase64)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$names=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($FilesBase64)))
$archive=Join-Path $PackageRoot 'Web-D409-Candidate.zip'
$zip=[IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
try {foreach($name in $names){[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $PackageRoot $name),$name,[IO.Compression.CompressionLevel]::Optimal)|Out-Null}} finally {$zip.Dispose()}
$zip=[IO.Compression.ZipFile]::OpenRead($archive)
try {$rows=@(foreach($entry in $zip.Entries){$stream=$entry.Open();$hash=[Security.Cryptography.SHA256]::Create();try {[pscustomobject]@{file=$entry.FullName;bytes=$entry.Length;sha256=[BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}} finally {$hash.Dispose();$stream.Dispose()}});ConvertTo-Json -InputObject $rows -Compress} finally {$zip.Dispose()}
`;
 const helperFile=path.join(temp,'d4-09-web-package-'+e.GITHUB_RUN_ID+'-'+e.GITHUB_RUN_ATTEMPT+'.ps1');await fs.writeFile(helperFile,helper,{flag:'wx'});
 observed=JSON.parse(execFileSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helperFile,'-PackageRoot',out,'-FilesBase64',Buffer.from(JSON.stringify(files)).toString('base64')],{...options,encoding:'utf8'}).replace(/^\uFEFF/,''));
}else{
 execFileSync('zip',['-q',archive,...files],options);const names=execFileSync('unzip',['-Z1',archive],{...options,encoding:'utf8'}).trimEnd().split(/\r?\n/);
 observed=names.map(file=>{assert.ok(files.includes(file));const bytes=execFileSync('unzip',['-p',archive,file],options);return {file,bytes:bytes.length,sha256:sha(bytes)};});
}
assert.equal(observed.length,expected.length);assert.equal(new Set(observed.map(x=>x.file)).size,expected.length);for(const wanted of expected)assert.deepEqual(observed.find(x=>x.file===wanted.file),wanted);
const archiveBytes=await fs.readFile(path.join(out,archive));assert.equal(archiveBytes.readUInt32LE(0),0x04034b50);
const receipt={kind:'d409-verified-web-candidate-archive',status:'packaged-and-read-back',sourceSHA:e.GITHUB_SHA,runId:e.GITHUB_RUN_ID,runAttempt:e.GITHUB_RUN_ATTEMPT,htmlSha256:htmlHash,archive:{file:archive,bytes:archiveBytes.length,sha256:sha(archiveBytes)},files:expected,verification:{sameHTMLAcrossFiveSuites:true,suiteCount:5,legacyRetryEvidenceValidated:true,legacyRetryLimitedToOne:true,exactFileList:true,everyMemberReadBack:true,everyMemberHashMatched:true},suites:manifest.suites,productionAdmission:false};
await fs.writeFile(path.join(out,'package-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(receipt));
