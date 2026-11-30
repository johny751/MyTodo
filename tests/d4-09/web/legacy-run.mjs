// Preserve the frozen 164-case runner and retry only one fully evidenced startup EBUSY.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const env=process.env;
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const appArgument=process.argv[2];
const runnerTemp=await fs.realpath(env.RUNNER_TEMP||'');
const app=await fs.realpath(appArgument||'');
const sourceSHA=env.GITHUB_SHA||'';
const runId=env.GITHUB_RUN_ID||'';
const runAttempt=env.GITHUB_RUN_ATTEMPT||'';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sha=bytes=>({bytes:bytes.length,sha256:hash(bytes)});
const json=bytes=>bytes?JSON.parse(bytes.toString('utf8')):null;
const parseOptional=bytes=>{
  if(!bytes)return {value:null,error:null};
  try{return {value:json(bytes),error:null};}
  catch(error){return {value:null,error:{name:error.name,message:error.message}};}
};
const readOptional=async file=>{
  try{return await fs.readFile(file);}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
};
const writeNew=async(file,bytes)=>fs.writeFile(file,bytes,{flag:'wx'});

assert.equal(env.GITHUB_ACTIONS,'true');
assert.equal(env.GITHUB_REF,'refs/heads/d4/d4-09-design-candidate-1');
assert.match(sourceSHA,/^[a-f0-9]{40}$/);
assert.equal(env.EXPECTED_SOURCE_SHA,sourceSHA);
assert.match(runId,/^\d+$/);
assert.match(runAttempt,/^\d+$/);
assert.ok(['win32','linux'].includes(process.platform));
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),sourceSHA);
assert.equal(path.dirname(app),runnerTemp);
assert.equal(path.basename(app),'d4-08-service-app');

const htmlName='mytodo-d4-01-demo.html';
const htmlPath=path.join(app,htmlName);
const buildReceiptBytes=await fs.readFile(path.join(app,'build-receipt.json'));
const buildReceipt=json(buildReceiptBytes);
const htmlBytes=await fs.readFile(htmlPath);
const htmlSha256=hash(htmlBytes);
assert.equal(buildReceipt.sourceSha,sourceSHA);
assert.equal(String(buildReceipt.runId),runId);
assert.equal(String(buildReceipt.runAttempt),runAttempt);
assert.equal(buildReceipt.artifact.sha256,htmlSha256);
assert.ok(buildReceipt.d408Composition);
for(const name of ['browser-results.json','d408-legacy-artifact-binding.json','legacy-runner-retry-summary.json','chrome-startup-diagnostics.json'])
  assert.equal(await exists(path.join(app,name)),false,`fresh Web app output required: ${name}`);

const legacyRunner=path.join(root,'tests/d4-08/web-legacy-run.mjs');
const frozenRunner=path.join(root,'tests/d4-ui/run-browser.mjs');
const legacyRunnerSha256=hash(await fs.readFile(legacyRunner));
const frozenRunnerSha256=hash(await fs.readFile(frozenRunner));
const attempts=[];

async function runOneAttempt(index){
  const directoryName=`d4-legacy-retry-${runId}-${runAttempt}-${index}`;
  const directory=path.join(runnerTemp,directoryName);
  assert.equal(await exists(directory),false,`fresh retry output required: ${directoryName}`);
  await fs.mkdir(directory);
  await writeNew(path.join(directory,htmlName),htmlBytes);
  await writeNew(path.join(directory,'build-receipt.json'),buildReceiptBytes);

  const startedAt=new Date().toISOString();
  const child=spawnSync(process.execPath,[legacyRunner,directory],{
    cwd:root,
    env,
    encoding:'buffer',
    windowsHide:true,
    maxBuffer:64*1024*1024
  });
  const stdout=child.stdout||Buffer.alloc(0);
  const stderr=child.stderr||Buffer.alloc(0);
  await writeNew(path.join(directory,'web-legacy-wrapper-stdout.txt'),stdout);
  await writeNew(path.join(directory,'web-legacy-wrapper-stderr.txt'),stderr);
  if(stdout.length)process.stdout.write(stdout);
  if(stderr.length)process.stderr.write(stderr);

  const reportBytes=await readOptional(path.join(directory,'browser-results.json'));
  const bindingBytes=await readOptional(path.join(directory,'d408-legacy-artifact-binding.json'));
  const diagnosticsBytes=await readOptional(path.join(directory,'chrome-startup-diagnostics.json'));
  const reportParsed=parseOptional(reportBytes);
  const bindingParsed=parseOptional(bindingBytes);
  const diagnosticsParsed=parseOptional(diagnosticsBytes);
  const report=reportParsed.value;
  const binding=bindingParsed.value;
  const diagnostics=diagnosticsParsed.value;
  const htmlAfter=hash(await fs.readFile(path.join(directory,htmlName)));
  const expectedPortPath=path.join(directory,'chrome-synthetic-profile','DevToolsActivePort');
  const expectedBusyMessage=`Cannot inspect Chrome DevToolsActivePort: EBUSY: resource busy or locked, open '${expectedPortPath}'`;
  const cleanupEvents=diagnostics?.events||[];
  const cleanupObservations=(diagnostics?.observations||[]).filter(row=>row.phase==='after-cleanup');
  const finalCleanup=cleanupObservations.at(-1);
  const cleanupVerified=Boolean(
    diagnostics?.cleanupRequestedAt&&
    cleanupEvents.some(row=>row.type==='cleanup-request'&&row.signal==='SIGTERM')&&
    cleanupEvents.some(row=>row.type==='process-exit'&&row.cleanupRequested===true&&row.signal==='SIGTERM')&&
    cleanupEvents.some(row=>row.type==='process-close'&&row.cleanupRequested===true&&row.signal==='SIGTERM')&&
    finalCleanup?.pid&&finalCleanup.killed===true&&finalCleanup.signalCode==='SIGTERM'&&
    diagnostics.diagnosticErrors?.length===0
  );
  const exactBusyFailure=Boolean(
    child.status===1&&child.signal===null&&!child.error&&htmlAfter===htmlSha256&&
    report?.kind==='D4 synthetic real-browser validation'&&
    report.sourceSHA===sourceSHA&&String(report.runId)===runId&&String(report.runAttempt)===runAttempt&&
    report.platform===process.platform&&report.status==='failed'&&
    report.executedCount===0&&report.passed===0&&report.failed===0&&report.checks?.length===0&&
    report.failure?.name==='Error'&&report.failure.message===expectedBusyMessage&&
    diagnostics?.sourceSHA===sourceSHA&&String(diagnostics.runId)===runId&&String(diagnostics.runAttempt)===runAttempt&&
    diagnostics.platform===process.platform&&diagnostics.profile===path.join(directory,'chrome-synthetic-profile')&&
    diagnostics.stage==='debugger-endpoint-poll'&&diagnostics.result==='failed'&&
    diagnostics.firstFailure?.stage==='debugger-endpoint-poll'&&
    diagnostics.firstFailure.error?.message===expectedBusyMessage&&cleanupVerified&&
    binding?.status==='failed'&&binding.sourceSHA===sourceSHA&&String(binding.runId)===runId&&String(binding.runAttempt)===runAttempt&&
    binding.htmlSha256Before===htmlSha256&&binding.htmlSha256After===htmlSha256&&
    binding.reportSha256===hash(reportBytes||Buffer.alloc(0))&&
    binding.runnerPath==='tests/d4-ui/run-browser.mjs'&&binding.runnerSha256===frozenRunnerSha256
  );
  const passed=Boolean(
    child.status===0&&child.signal===null&&!child.error&&htmlAfter===htmlSha256&&
    report?.kind==='D4 synthetic real-browser validation'&&
    report.sourceSHA===sourceSHA&&String(report.runId)===runId&&String(report.runAttempt)===runAttempt&&
    report.platform===process.platform&&report.status==='passed'&&
    report.executedCount===164&&report.passed===164&&report.failed===0&&report.checks?.length===164&&
    report.checks.every(row=>row.status==='passed')&&
    diagnostics?.sourceSHA===sourceSHA&&String(diagnostics.runId)===runId&&String(diagnostics.runAttempt)===runAttempt&&
    diagnostics.result==='passed'&&diagnostics.diagnosticErrors?.length===0&&
    binding?.status==='passed'&&binding.sourceSHA===sourceSHA&&String(binding.runId)===runId&&String(binding.runAttempt)===runAttempt&&
    binding.htmlSha256Before===htmlSha256&&binding.htmlSha256After===htmlSha256&&
    binding.reportSha256===hash(reportBytes||Buffer.alloc(0))&&
    binding.runnerPath==='tests/d4-ui/run-browser.mjs'&&binding.runnerSha256===frozenRunnerSha256
  );
  const error=child.error?{name:child.error.name,code:child.error.code||null,message:child.error.message}:null;
  const evidence={
    index,
    directory:directoryName,
    sourceSHA,runId,runAttempt,
    status:passed?'passed':report?.status||'missing',
    runnerExitCode:child.status,
    runnerSignal:child.signal,
    runnerError:error,
    startedAt,
    finishedAt:new Date().toISOString(),
    htmlSha256Before:htmlSha256,
    htmlSha256After:htmlAfter,
    report:reportBytes?sha(reportBytes):null,
    binding:bindingBytes?sha(bindingBytes):null,
    startupDiagnostics:diagnosticsBytes?sha(diagnosticsBytes):null,
    wrapperStdout:sha(stdout),
    wrapperStderr:sha(stderr),
    reportCounts:report?{executed:report.executedCount,passed:report.passed,failed:report.failed}:null,
    parseErrors:{report:reportParsed.error,binding:bindingParsed.error,startupDiagnostics:diagnosticsParsed.error},
    failureMessage:report?.failure?.message||null,
    cleanupVerified,
    exactBusyFailure,
    retryEligible:exactBusyFailure,
    passed
  };
  await writeNew(path.join(directory,'attempt-runner-receipt.json'),Buffer.from(JSON.stringify({
    kind:'d409-legacy-164-attempt',
    legacyRunnerPath:'tests/d4-08/web-legacy-run.mjs',
    legacyRunnerSha256,
    frozenRunnerPath:'tests/d4-ui/run-browser.mjs',
    frozenRunnerSha256,
    htmlSha256,
    evidence
  },null,2)+'\n'));
  attempts.push(evidence);
  return {directory,reportBytes,bindingBytes,diagnosticsBytes,passed,evidence};
}

const first=await runOneAttempt(1);
let final=first;
let decision='first-attempt-passed';
if(!first.passed){
  if(first.evidence.retryEligible){
    decision='retried-once-after-exact-ebusy-zero-execution-cleanup-verified';
    final=await runOneAttempt(2);
  }else{
    decision='stopped-after-first-attempt-because-retry-predicate-did-not-match';
  }
}

for(const [name,bytes] of [
  ['browser-results.json',final.reportBytes],
  ['d408-legacy-artifact-binding.json',final.bindingBytes],
  ['chrome-startup-diagnostics.json',final.diagnosticsBytes]
]) if(bytes)await writeNew(path.join(app,name),bytes);

const summary={
  kind:'d409-legacy-164-bounded-retry',
  status:final.passed?'passed':'failed',
  sourceSHA,runId,runAttempt,platform:process.platform,
  htmlSha256:htmlSha256,
  maxAttempts:2,
  attemptCount:attempts.length,
  retryUsed:attempts.length===2,
  decision,
  frozenLegacyRunner:{path:'tests/d4-08/web-legacy-run.mjs',sha256:legacyRunnerSha256},
  frozenBrowserRunner:{path:'tests/d4-ui/run-browser.mjs',sha256:frozenRunnerSha256},
  finalAttempt:final.evidence.index,
  attempts
};
await writeNew(path.join(app,'legacy-runner-retry-summary.json'),Buffer.from(JSON.stringify(summary,null,2)+'\n'));
console.log(JSON.stringify({kind:summary.kind,status:summary.status,attemptCount:summary.attemptCount,retryUsed:summary.retryUsed,decision:summary.decision,sourceSHA,runId,runAttempt}));
if(!final.passed)process.exitCode=1;

async function exists(file){
  try{await fs.lstat(file);return true;}
  catch(error){if(error.code==='ENOENT')return false;throw error;}
}