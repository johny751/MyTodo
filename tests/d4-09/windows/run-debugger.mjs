// Supplementary fixed repetitions of the exact original --drag-regression command.
// The debugger observes exceptions; it never turns an exception into success.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const e=process.env,root=process.cwd();
const [exeArg,debuggerArg,originalArg,outputArg]=process.argv.slice(2);
const iterationText=e.D409_DEBUGGER_ITERATIONS??'20';
assert.match(iterationText,/^[1-9][0-9]?$/);
const requestedIterations=Number(iterationText);
assert.ok(requestedIterations<=20,'The fixed diagnostic repetition count must be between 1 and 20');
assert.ok(e.D409_PAGEHEAP_ACTIVE===undefined||e.D409_PAGEHEAP_ACTIVE==='1');
const pageHeapActive=e.D409_PAGEHEAP_ACTIVE==='1';
const productEnvironment={...e};
delete productEnvironment.D409_DEBUGGER_ITERATIONS;
delete productEnvironment.D409_PAGEHEAP_ACTIVE;
assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(process.platform,'win32');
assert.equal(e.GITHUB_WORKFLOW,'D4-09 candidate UI crash diagnostics');
assert.equal(e.GITHUB_REF,'refs/heads/d4/d4-09-design-candidate-1');
assert.equal(e.GITHUB_SHA,e.EXPECTED_SOURCE_SHA);
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),e.GITHUB_SHA);
assert.equal(execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim(),'');
const temp=fs.realpathSync(e.RUNNER_TEMP);
function existing(p){const full=fs.realpathSync(p);assert.ok(full.toLowerCase().startsWith(temp.toLowerCase()+path.sep));let cur=full;while(cur.toLowerCase()!==temp.toLowerCase()){assert.equal(fs.lstatSync(cur).isSymbolicLink(),false);cur=path.dirname(cur);}return full;}
const exe=existing(exeArg),debuggerExe=existing(debuggerArg),originalPath=existing(originalArg);
const output=path.resolve(outputArg);assert.equal(path.dirname(output).toLowerCase(),temp.toLowerCase());
assert.match(path.basename(output),/^d409-debugger-evidence-(?:(?:pageheap|heap-probe(?:-mouse)?|heap-assertion|direct-back|heap-crt(?:-always)?)-)?[0-9]+-[0-9]+$/);
assert.equal(fs.existsSync(output),false);fs.mkdirSync(output);
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const original=JSON.parse(fs.readFileSync(originalPath));
assert.equal(original.sourceSha,e.GITHUB_SHA);assert.equal(String(original.runId),e.GITHUB_RUN_ID);assert.equal(String(original.runAttempt),e.GITHUB_RUN_ATTEMPT);
assert.equal(original.executable.sha256,hash(exe));
assert.equal(original.suites.length,9);assert.ok(original.startupGuards.length>0&&original.startupGuards.every(row=>row.passed===true));
const pdb=existing(exe.replace(/\.exe$/i,'.pdb'));
const buildPath=existing(exe+'.build.json'),build=JSON.parse(fs.readFileSync(buildPath));
assert.equal(build.sourceSha,e.GITHUB_SHA);assert.equal(String(build.runId),e.GITHUB_RUN_ID);assert.equal(String(build.runAttempt),e.GITHUB_RUN_ATTEMPT);
assert.equal(build.executable.sha256,hash(exe));assert.equal(build.debugSymbols?.sha256,hash(pdb));
assert.equal(build.debugSymbols?.externalDebuggerOnly,true);
const diagnosticTestSource=build.diagnosticTestSource||null;
assert.equal(Boolean(diagnosticTestSource),e.D409_HEAP_TRACE==='1');
if(diagnosticTestSource){
  assert.ok(['d409-temporary-crt-heap-checkpoints','d409-temporary-debug-crt-checkpoints','d409-temporary-debug-crt-check-always'].includes(diagnosticTestSource.kind));
  assert.equal(Boolean(diagnosticTestSource.debugCrtChecks),e.D409_CRT_CHECKS==='1');
  assert.equal(Boolean(diagnosticTestSource.debugCrtCheckAlways),e.D409_CRT_CHECK_ALWAYS==='1');
  const expectedCrtCheckFlags=diagnosticTestSource.debugCrtChecks
    ? ['_CRTDBG_ALLOC_MEM_DF',...(diagnosticTestSource.debugCrtCheckAlways?['_CRTDBG_CHECK_ALWAYS_DF']:[])]
    : [];
  assert.deepEqual(diagnosticTestSource.crtCheckFlags,expectedCrtCheckFlags);
  assert.equal(diagnosticTestSource.sourceSha,e.GITHUB_SHA);
  assert.equal(diagnosticTestSource.originalSourceModified,false);
  assert.equal(diagnosticTestSource.frozenSourceSha256,hash(path.join(root,'windows/drag-test.c')));
  assert.equal(diagnosticTestSource.environmentGate,'D409_HEAP_TRACE=1');
  assert.equal(diagnosticTestSource.guiProbeArming,'D409_HEAP_TRACE=1 && D409_HEAP_PROBE_ARMED=1');
  assert.equal(diagnosticTestSource.frozenDetailSourceSha256,hash(path.join(root,'windows/detail.c')));
  if(diagnosticTestSource.debugCrtChecks){
    assert.equal(build.debugCrt?.runtimeLibrary,'/MTd');
    assert.equal(build.debugCrt?.allocationMapMacro,'_CRTDBG_MAP_ALLOC');
    assert.equal(build.debugCrt?.forcedInclude,'crtdbg.h');
    assert.equal(Boolean(build.debugCrt?.checkAlways),diagnosticTestSource.debugCrtCheckAlways);
  }
  assert.ok(['BM_CLICK','WM_LBUTTONDOWN+WM_LBUTTONUP','detail_save(0)+ui_back() direct call'].includes(diagnosticTestSource.backInputRoute));
  assert.ok(['fixed Back and reset boundaries','every verify after Back fixture arming','every CRT allocation/free and every verify after Back fixture arming'].includes(diagnosticTestSource.probeFrequency));
}
const report={schemaVersion:1,kind:'external-debugger-original-legacy-drag',sourceSha:e.GITHUB_SHA,runId:e.GITHUB_RUN_ID,runAttempt:e.GITHUB_RUN_ATTEMPT,
  startedAtUtc:new Date().toISOString(),completedAtUtc:null,requestedIterations,executedIterations:0,pageHeapActive,
  executable:{path:exe,bytes:fs.statSync(exe).size,sha256:hash(exe)},pdb:{path:pdb,bytes:fs.statSync(pdb).size,sha256:hash(pdb)},
  debugger:{path:debuggerExe,sha256:hash(debuggerExe)},productBuild:{path:buildPath,sha256:hash(buildPath)},originalReport:{path:originalPath,sha256:hash(originalPath),passed:original.passed},
  frozenDragSourceSha256:hash(path.join(root,'windows/drag-test.c')),productInstrumentation:false,diagnosticTestInstrumentation:Boolean(diagnosticTestSource),...(diagnosticTestSource?{diagnosticTestSource}:{}),productionAdmission:false,
  originalFailureResolved:false,notPhysicalOwnerAcceptance:true,runResults:[],fatalError:null,passed:false,
  limitations:['A debugger can change timing; zero reproductions do not prove a fix.','PDB symbols resolve only the exact product build; OS symbols are not downloaded.','Every original suite result remains authoritative and is separately uploaded.','Exception captures are bounded to eight per process; any overflow fails diagnostic integrity.']};
const reportFile=path.join(output,'debugger-report.json');
const save=()=>fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n');save();
try {
  for(let iteration=1;iteration<=report.requestedIterations;iteration++) {
    assert.equal(hash(exe),report.executable.sha256);assert.equal(hash(debuggerExe),report.debugger.sha256);
    const dir=path.join(output,`iteration-${String(iteration).padStart(2,'0')}`);fs.mkdirSync(dir);fs.mkdirSync(path.join(dir,'synthetic-data'));fs.mkdirSync(path.join(dir,'render'));
    const start=Date.now();
    const execution=spawnSync(debuggerExe,[exe,dir],{cwd:root,env:productEnvironment,windowsHide:false,encoding:'utf8',maxBuffer:4*1024*1024,timeout:205000});
    fs.writeFileSync(path.join(dir,'wrapper-stdout.log'),execution.stdout||'');fs.writeFileSync(path.join(dir,'wrapper-stderr.log'),execution.stderr||'');
    const eventFile=path.join(dir,'debug-events.jsonl');
    let events=[],parseError=null;try{events=fs.readFileSync(eventFile,'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}catch(error){parseError=String(error);}
    const exits=events.filter(row=>row.type==='exit'),exit=exits.length===1?exits[0]:null;
    const stdoutFile=path.join(dir,'stdout.log'),stdout=fs.existsSync(stdoutFile)?fs.readFileSync(stdoutFile,'utf8'):'';
    const failLines=stdout.split(/\r?\n/).filter(line=>/^FAIL\b/.test(line));
    const passes=stdout.split(/\r?\n/).filter(line=>/^PASS\b/.test(line));
    const heapProbeStages=stdout.split(/\r?\n/).map(line=>line.match(/^\[DEBUG-D409-HEAP\] ([^ ]+) (valid|corrupt)$/)).filter(Boolean).map(match=>({stage:match[1],status:match[2]}));
    const heapCorruptionStage=heapProbeStages.find(row=>row.status==='corrupt')?.stage||null;
    const crtProbeStages=stdout.split(/\r?\n/).map(line=>line.match(/^\[DEBUG-D409-CRT\] ([^ ]+) (valid|corrupt)$/)).filter(Boolean).map(match=>({stage:match[1],status:match[2]}));
    const crtCorruptionStage=crtProbeStages.find(row=>row.status==='corrupt')?.stage||null;
    const checksComplete=/DRAG REGRESSION 101 checks, 0 failures\s*$/.test(stdout.trim())&&passes.length===101&&failLines.length===0;
    const productSymbols=events.filter(row=>row.type==='product-symbols');
    const stackFrames=events.filter(row=>row.type==='frame');
    const stackEnds=events.filter(row=>row.type==='stack-end');
    const symbolsMatched=productSymbols.length===1&&productSymbols[0].matchedPdbLoaded===true&&productSymbols[0].pdbUnmatched===false;
    const integrity=parseError===null&&exit!==null&&exit.exitEventObserved&&!exit.diagnosticFatal&&!exit.processStillRunning&&!exit.timedOut&&exit.captureErrors===0&&execution.error===undefined&&symbolsMatched;
    const observedPass=integrity&&execution.status===0&&exit.childExitCode===0&&checksComplete;
    const files=[];function inventory(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);assert.equal(fs.lstatSync(file).isSymbolicLink(),false);if(entry.isDirectory())inventory(file);else files.push({path:path.relative(dir,file).replaceAll('\\','/'),bytes:fs.statSync(file).size,sha256:hash(file)});}}inventory(dir);
    report.runResults.push({iteration,durationMs:Date.now()-start,wrapperExitCode:execution.status,wrapperSignal:execution.signal,error:execution.error?String(execution.error):null,
      childExit:exit,parseError,checksComplete,passLines:passes.length,failLines,...(diagnosticTestSource?{heapProbeStages,heapCorruptionStage}:{}),...(diagnosticTestSource?.debugCrtChecks?{crtProbeStages,crtCorruptionStage}:{}),productSymbols,symbolsMatched,integrity,observedPass,
      exceptions:events.filter(row=>row.type==='exception'),captures:events.filter(row=>row.type==='dump'),stackFrames,stackEnds,files});
    report.executedIterations=iteration;save();console.log(`${observedPass?'PASS':'FAIL'} debugger iteration ${iteration}: child ${exit?.childExitHex??'unknown'}, ${passes.length} PASS lines${heapCorruptionStage?`, heap corrupt at ${heapCorruptionStage}`:''}${crtCorruptionStage?`, Debug CRT check failed at ${crtCorruptionStage}`:''}`);
    // Never continue after an unknown/live process or broken debugger ownership boundary.
    if(!exit||exit.processStillRunning||exit.diagnosticFatal||execution.error)throw Error('Debugger ownership/integrity failed; remaining fixed iterations were not executed.');
  }
}catch(error){report.fatalError=String(error);}
report.completedAtUtc=new Date().toISOString();
report.passed=report.fatalError===null&&report.executedIterations===report.requestedIterations&&report.runResults.every(row=>row.observedPass);
save();if(!report.passed)process.exitCode=1;
