import {spawn} from 'node:child_process';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const env=process.env;
const packageDirectory=path.resolve(process.argv[2]||'');
const requireValue=(condition,message)=>{if(!condition)throw Error(message);};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const serializedError=error=>({name:error?.name||'Error',message:String(error?.message||error),stack:error?.stack||null});
const exists=async file=>{try{await fs.lstat(file);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}};
const sourceRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const baselineRunner=path.join(sourceRoot,'tests','d4-ui','run-windows-launcher.mjs');
const expectedRunnerSha256='0c40f10b625b8da406582bf9126956d989df8d5fada45ff9cc941344e98e7f63';

requireValue(process.platform==='win32'&&env.GITHUB_ACTIONS==='true'&&env.RUNNER_OS==='Windows'&&
  env.RUNNER_ENVIRONMENT==='github-hosted'&&env.D4_PREVIEW_CI_INSPECT==='1'&&
  env.EXPECTED_SOURCE_SHA===env.GITHUB_SHA&&/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||'')&&
  /^\d+$/.test(env.GITHUB_RUN_ID||'')&&/^\d+$/.test(env.GITHUB_RUN_ATTEMPT||''),
  'Explicit hosted Windows Actions launcher observation identity required');
requireValue(process.argv.length===3,'Pass the exact verified package output directory');

const temp=await fs.realpath(env.RUNNER_TEMP);
const realPackage=await fs.realpath(packageDirectory);
requireValue(realPackage===packageDirectory&&path.dirname(packageDirectory)===temp&&
  [`d4-ui-${env.GITHUB_RUN_ID}`,`d4-ui-${env.GITHUB_RUN_ID}-retry`].includes(path.basename(packageDirectory)),
  'Package output must be the exact fresh d4-ui run directory or its preserved retry directory');
const runnerBytes=await fs.readFile(baselineRunner);
requireValue(hash(runnerBytes)===expectedRunnerSha256,'Frozen Windows launcher runner differs from the accepted baseline bytes');

const packageReceiptPath=path.join(packageDirectory,'package-receipt.json');
const packageReceiptBytes=await fs.readFile(packageReceiptPath);
const packageReceipt=JSON.parse(packageReceiptBytes.toString('utf8'));
requireValue(packageReceipt.kind==='d4-03-verified-experience-archive'&&
  packageReceipt.status==='packaged-and-read-back'&&packageReceipt.platform==='win32'&&
  packageReceipt.sourceSHA===env.GITHUB_SHA&&String(packageReceipt.runId)===env.GITHUB_RUN_ID&&
  String(packageReceipt.runAttempt)===env.GITHUB_RUN_ATTEMPT,
  'Launcher package identity or isolated-candidate boundary mismatch');
const archiveName=packageReceipt.archive?.file;
requireValue(typeof archiveName==='string'&&archiveName===path.basename(archiveName)&&
  /^[A-Za-z0-9._-]+$/.test(archiveName), 'Unsafe package archive name');
const archivePath=path.join(packageDirectory,archiveName);
const archiveInfo=await fs.lstat(archivePath);
requireValue(archiveInfo.isFile()&&!archiveInfo.isSymbolicLink(),'Package archive must be a regular file');
const archiveBytes=await fs.readFile(archivePath);
const packageIdentity={
  receiptSha256:hash(packageReceiptBytes),
  archiveFile:archiveName,
  archiveBytes:archiveBytes.length,
  archiveSha256:hash(archiveBytes)
};
requireValue(packageReceipt.archive.bytes===archiveBytes.length&&packageReceipt.archive.sha256===packageIdentity.archiveSha256,
  'Package archive bytes differ from the verified receipt');

const attemptsDirectory=path.join(packageDirectory,'launcher-attempts');
const summaryPath=path.join(packageDirectory,'launcher-retry-summary.json');
requireValue(!(await exists(attemptsDirectory))&&!(await exists(summaryPath)),
  'Refusing to overwrite an existing launcher observation');
await fs.mkdir(attemptsDirectory);

const summary={
  schemaVersion:1,
  kind:'d409-windows-packaged-launcher-bounded-retry',
  sourceSHA:env.GITHUB_SHA,
  runId:env.GITHUB_RUN_ID,
  runAttempt:env.GITHUB_RUN_ATTEMPT,
  startedAt:new Date().toISOString(),
  runner:{path:'tests/d4-ui/run-windows-launcher.mjs',sha256:expectedRunnerSha256,baselineBytesRestored:true},
  package:packageIdentity,
  retryPolicy:{maxAttempts:2,condition:'Retry once only for an exact owned DevToolsActivePort EBUSY or one post-launch owned-process inventory timeout after the endpoint check passed, all checks passed, and owned-process cleanup passed.'},
  attempts:[],
  retryApplied:false,
  firstAttemptFailurePreserved:false,
  status:'failed'
};

function capture(chunks,state,bytes){
  state.totalBytes+=bytes.length;
  const remaining=Math.max(0,2*1024*1024-state.savedBytes);
  if(remaining){const kept=bytes.subarray(0,remaining);chunks.push(kept);state.savedBytes+=kept.length;}
  if(bytes.length>remaining)state.truncated=true;
}

async function runAttempt(number){
  const attemptName=`attempt-${String(number).padStart(2,'0')}`;
  const attemptRoot=path.join(temp,`d4-d409-launcher-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-${number}`);
  const retainedRoot=path.join(attemptsDirectory,attemptName);
  await fs.mkdir(attemptRoot);
  const result={attempt:number,evidenceDirectory:`launcher-attempts/${attemptName}`,runnerStarted:false,
    exitCode:null,signal:null,spawnError:null,receiptStatus:null,receiptIdentityVerified:false,
    inputBytesStable:false,retryablePortRead:false,retryableInventoryTimeout:false,passed:false,evidenceRetained:false,attemptRecordFinalized:false};
  const stdoutChunks=[],stderrChunks=[];
  const stdoutState={totalBytes:0,savedBytes:0,truncated:false};
  const stderrState={totalBytes:0,savedBytes:0,truncated:false};
  let runnerReceipt=null,runnerReceiptBytes=null;
  try{
    await fs.copyFile(packageReceiptPath,path.join(attemptRoot,'package-receipt.json'),constants.COPYFILE_EXCL);
    await fs.copyFile(archivePath,path.join(attemptRoot,archiveName),constants.COPYFILE_EXCL);
    const child=spawn(process.execPath,[baselineRunner,attemptRoot],{
      cwd:sourceRoot,env,windowsHide:true,stdio:['ignore','pipe','pipe']
    });
    result.runnerStarted=true;
    child.stdout.on('data',bytes=>capture(stdoutChunks,stdoutState,bytes));
    child.stderr.on('data',bytes=>capture(stderrChunks,stderrState,bytes));
    const completion=await new Promise(resolve=>{
      let settled=false;
      const finish=value=>{if(settled)return;settled=true;resolve(value);};
      child.once('error',error=>{result.spawnError=serializedError(error);finish({exitCode:null,signal:null});});
      child.once('close',(exitCode,signal)=>finish({exitCode,signal}));
    });
    result.exitCode=completion.exitCode;
    result.signal=completion.signal;
    const stdoutBytes=Buffer.concat(stdoutChunks);
    const stderrBytes=Buffer.concat(stderrChunks);
    await fs.writeFile(path.join(attemptRoot,'retry-wrapper-stdout.txt'),stdoutBytes,{flag:'wx'});
    await fs.writeFile(path.join(attemptRoot,'retry-wrapper-stderr.txt'),stderrBytes,{flag:'wx'});
    result.wrapperOutput={
      stdout:{bytes:stdoutState.totalBytes,savedBytes:stdoutState.savedBytes,sha256:hash(stdoutBytes),truncated:stdoutState.truncated},
      stderr:{bytes:stderrState.totalBytes,savedBytes:stderrState.savedBytes,sha256:hash(stderrBytes),truncated:stderrState.truncated}
    };
    const runnerReceiptPath=path.join(attemptRoot,'launcher-receipt.json');
    if(await exists(runnerReceiptPath)){
      runnerReceiptBytes=await fs.readFile(runnerReceiptPath);
      try{runnerReceipt=JSON.parse(runnerReceiptBytes.toString('utf8'));}
      catch(error){result.runnerReceiptParseError=serializedError(error);}
    }else result.runnerReceiptMissing=true;
    if(runnerReceipt){
      result.runnerReceiptSha256=hash(runnerReceiptBytes);
      result.receiptStatus=runnerReceipt.status??null;
      result.receiptIdentityVerified=runnerReceipt.sourceSHA===env.GITHUB_SHA&&
        String(runnerReceipt.runId)===env.GITHUB_RUN_ID&&String(runnerReceipt.runAttempt)===env.GITHUB_RUN_ATTEMPT&&
        runnerReceipt.packageReceipt?.sha256===packageIdentity.receiptSha256&&
        runnerReceipt.archive?.sha256===packageIdentity.archiveSha256&&runnerReceipt.archive?.bytes===packageIdentity.archiveBytes;
      const checks=Array.isArray(runnerReceipt.checks)?runnerReceipt.checks:[];
      const failedChecks=checks.filter(check=>check.status==='failed');
      const allRecordedChecksPassed=checks.length>0&&checks.every(check=>check.status==='passed');
      const reason=String(runnerReceipt.reason||'');
      const isolation=runnerReceipt.isolation||{};
      const scratch=isolation.scratch;
      const profile=isolation.profile;
      const scratchOwned=typeof scratch==='string'&&path.dirname(scratch).toLowerCase()===temp.toLowerCase()&&
        path.basename(scratch).startsWith('d4 launcher acceptance ');
      const expectedProfile=scratchOwned?path.join(scratch,'Local App Data','MyTodo-D4-03-Preview','browser-profile'):'';
      const expectedPortPath=profile?path.join(profile,'DevToolsActivePort').replaceAll('/','\\').toLowerCase():'';
      const normalizedReason=reason.replaceAll('/','\\').toLowerCase();
      result.failedCheckCount=failedChecks.length;
      result.failureReason=runnerReceipt.reason??null;
      result.cleanupStatus=runnerReceipt.cleanup?.status??null;
      result.retryablePortRead=runnerReceipt.status==='failed'&&runnerReceipt.observationPassed!==true&&
        result.exitCode===1&&result.signal===null&&result.spawnError===null&&allRecordedChecksPassed&&
        failedChecks.length===0&&runnerReceipt.cleanup?.status==='passed'&&scratchOwned&&profile===expectedProfile&&
        /\bebusy\b/i.test(reason)&&/devtoolsactiveport/i.test(reason)&&
        expectedPortPath.length>0&&normalizedReason.includes(expectedPortPath);
      const commands=Array.isArray(runnerReceipt.commands)?runnerReceipt.commands:[];
      const inventoryCommands=commands.filter(command=>command.label==='inventory');
      const inventory=inventoryCommands[0];
      const launcherCommand=commands.find(command=>command.label==='shipped-cmd');
      const endpointObserved=checks.some(check=>check.name==='Actual launcher created its owned debug endpoint'&&check.status==='passed');
      const failedCommands=commands.filter(command=>command.spawnError||command.timedOut||command.overflow||command.exitCode!==0);
      result.retryableInventoryTimeout=runnerReceipt.status==='failed'&&runnerReceipt.observationPassed!==true&&
        result.exitCode===1&&result.signal===null&&result.spawnError===null&&allRecordedChecksPassed&&
        failedChecks.length===0&&runnerReceipt.cleanup?.status==='passed'&&scratchOwned&&profile===expectedProfile&&
        endpointObserved&&launcherCommand?.exitCode===0&&launcherCommand?.timedOut===false&&
        inventoryCommands.length===1&&inventory?.exitCode===null&&inventory?.signal===null&&
        inventory?.timedOut===true&&inventory?.overflow===false&&inventory?.spawnError===null&&
        failedCommands.length===1&&failedCommands[0]===inventory&&/^Error: inventory failed:/i.test(reason);
    }
    const copiedReceipt=await fs.readFile(path.join(attemptRoot,'package-receipt.json'));
    const copiedArchive=await fs.readFile(path.join(attemptRoot,archiveName));
    result.inputBytesStable=hash(copiedReceipt)===packageIdentity.receiptSha256&&
      hash(copiedArchive)===packageIdentity.archiveSha256&&copiedArchive.length===packageIdentity.archiveBytes;
    result.passed=result.exitCode===0&&result.spawnError===null&&runnerReceipt?.status==='passed'&&
      result.receiptIdentityVerified&&result.inputBytesStable&&!stdoutState.truncated&&!stderrState.truncated&&
      runnerReceipt.cleanup?.status==='passed'&&runnerReceipt.observationPassed===true;
  }catch(error){
    result.wrapperError=serializedError(error);
  }
  result.finishedAt=new Date().toISOString();
  const attemptRecordPath=path.join(retainedRoot,'retry-attempt-record.json');
  const pendingRecordPath=attemptRecordPath+'.pending';
  try{
    await fs.rename(attemptRoot,retainedRoot);
    result.evidenceRetained=true;
    result.attemptRecordFinalized=true;
    await fs.writeFile(pendingRecordPath,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    await fs.rename(pendingRecordPath,attemptRecordPath);
  }catch(error){
    result.evidenceRetentionError=serializedError(error);
    result.evidenceRetained=await exists(retainedRoot);
    result.attemptRecordFinalized=false;
    if(!result.evidenceRetained&&await exists(attemptRoot))
      result.unarchivedEvidencePath=path.relative(temp,attemptRoot).replaceAll('\\','/');
  }
  return result;
}

try{
  const first=await runAttempt(1);
  summary.attempts.push(first);
  if((first.retryablePortRead||first.retryableInventoryTimeout)&&first.inputBytesStable&&first.evidenceRetained&&first.attemptRecordFinalized){
    summary.retryApplied=true;
    const second=await runAttempt(2);
    summary.attempts.push(second);
  }
  summary.firstAttemptFailurePreserved=(summary.attempts[0]?.retryablePortRead===true||summary.attempts[0]?.retryableInventoryTimeout===true)&&
    summary.attempts[0]?.evidenceRetained===true&&summary.attempts[0]?.attemptRecordFinalized===true&&
    Boolean(summary.attempts[0]?.runnerReceiptSha256);
  const final=summary.attempts.at(-1);
  summary.status=final?.passed&&summary.attempts.every(attempt=>attempt.evidenceRetained&&attempt.attemptRecordFinalized)?'passed':'failed';
  summary.finishedAt=new Date().toISOString();
}catch(error){
  summary.wrapperError=serializedError(error);
  summary.finishedAt=new Date().toISOString();
}

await fs.writeFile(summaryPath,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({kind:summary.kind,status:summary.status,sourceSHA:summary.sourceSHA,runId:summary.runId,
  attempts:summary.attempts.map(attempt=>({attempt:attempt.attempt,passed:attempt.passed,
    retryablePortRead:attempt.retryablePortRead,retryableInventoryTimeout:attempt.retryableInventoryTimeout,evidenceRetained:attempt.evidenceRetained,
    attemptRecordFinalized:attempt.attemptRecordFinalized})),
  retryApplied:summary.retryApplied,firstAttemptFailurePreserved:summary.firstAttemptFailurePreserved}));
if(summary.status!=='passed')process.exitCode=1;
