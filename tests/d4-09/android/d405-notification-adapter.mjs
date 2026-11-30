import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const frozenSourceBlob='c35a5354ee2803ed2210b3ec9135b11144b28a49';
const originalRelativePath='tests/d4-05/android/NativeIntegrationInstrumentation.java';
const adapterFileName='NativeIntegrationInstrumentation.java';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

function replaceExact(source,anchor,replacement,name){
  if(source.split(anchor).length!==2)throw Error('D405 frozen instrumentation seam changed: '+name);
  return source.replace(anchor,replacement);
}

export async function prepareD405NotificationAdapter({root,outputDirectory,env=process.env}){
  if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REF!=='refs/heads/d4/d4-09-design-candidate-1'||
    env.EXPECTED_SOURCE_SHA!==env.GITHUB_SHA||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||'')||
    !/^\d+$/.test(env.GITHUB_RUN_ID||'')||!/^\d+$/.test(env.GITHUB_RUN_ATTEMPT||''))
    throw Error('Exact hosted D4-09 Android candidate identity required');
  if(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()!==env.GITHUB_SHA)
    throw Error('D405 adapter checkout differs from the requested source SHA');

  const runnerTemp=await fs.realpath(env.RUNNER_TEMP);
  const target=path.resolve(outputDirectory);
  const relative=path.relative(runnerTemp,target);
  if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||await exists(target))
    throw Error('D405 adapter output must be a fresh child of RUNNER_TEMP');

  const originalPath=path.join(root,...originalRelativePath.split('/'));
  const originalBytes=await fs.readFile(originalPath);
  const sourceBlob=execFileSync('git',['rev-parse',env.GITHUB_SHA+':'+originalRelativePath],{cwd:root,encoding:'utf8'}).trim();
  if(sourceBlob!==frozenSourceBlob)throw Error('Frozen D405 instrumentation blob changed');
  const checkoutBytes=execFileSync('git',['show',env.GITHUB_SHA+':'+originalRelativePath],{cwd:root});
  if(!originalBytes.equals(checkoutBytes))throw Error('D405 working tree differs from the exact checkout blob');

  let source=originalBytes.toString('utf8');
  const pauseAnchor='StatusBarNotification n=notice(8501);check(n!=null&&n.getNotification().actions.length==1,"pause control");';
  const pauseReplacement=[
    'until("pause control action",10000,()->{',
    '                StatusBarNotification current=notice(8501);',
    '                return current!=null&&current.getNotification().actions!=null&&current.getNotification().actions.length==1;',
    '            });',
    '            StatusBarNotification n=notice(8501);check(n!=null&&n.getNotification().actions.length==1,"pause control");'
  ].join('\n');
  source=replaceExact(source,pauseAnchor,pauseReplacement,'pause action readiness');

  const resumeAnchor='until("resume action",5000,()->notice(8501)!=null&&notice(8501).getNotification().actions[0].title.toString().contains("继续"));';
  const resumeReplacement=[
    'until("resume action",10000,()->{',
    '                StatusBarNotification current=notice(8501);',
    '                return current!=null&&current.getNotification().actions!=null&&current.getNotification().actions.length==1&&',
    '                    current.getNotification().actions[0].title!=null&&current.getNotification().actions[0].title.toString().contains("继续");',
    '            });'
  ].join('\n');
  source=replaceExact(source,resumeAnchor,resumeReplacement,'resume action readiness');

  const adaptedBytes=Buffer.from(source,'utf8');
  await fs.mkdir(target,{recursive:true});
  const adapterSourcePath=path.join(target,adapterFileName);
  await fs.writeFile(adapterSourcePath,adaptedBytes,{flag:'wx'});
  const receipt={
    kind:'d409-bounded-d405-notification-readiness-adapter',
    status:'prepared-for-hosted-compile',
    sourceSHA:env.GITHUB_SHA,
    runId:env.GITHUB_RUN_ID,
    runAttempt:env.GITHUB_RUN_ATTEMPT,
    originalSourceBlob:sourceBlob,
    originalSourcePath:originalRelativePath,
    originalSourceSha256:sha256(originalBytes),
    checkoutSourceSha256:sha256(checkoutBytes),
    adaptedSourcePath:adapterSourcePath,
    adaptedSourceSha256:sha256(adaptedBytes),
    adaptedSourceBytes:adaptedBytes.length,
    originalWorkingTreeBytesVerified:true,
    retryPolicy:{maxWaitMs:10000,pollInterval:'existing frozen instrumentation helper',scope:['D405-04 pause action','D405-04 resume action']},
    changes:[
      {name:'pause action readiness',anchorSha256:sha256(Buffer.from(pauseAnchor)),replacementSha256:sha256(Buffer.from(pauseReplacement)),reason:'Wait for the asynchronous notification update to expose its single action before preserving the frozen assertion.'},
      {name:'resume action readiness',anchorSha256:sha256(Buffer.from(resumeAnchor)),replacementSha256:sha256(Buffer.from(resumeReplacement)),reason:'Guard the action array and title while the resumed notification is asynchronously updated.'}
    ],
    originalTestFileModified:false,
    productionData:false,
    productionSync:false
  };
  return {adapterDirectory:target,adapterSourcePath,receipt};
}

async function exists(target){
  try{await fs.lstat(target);return true;}
  catch(error){if(error.code==='ENOENT')return false;throw error;}
}