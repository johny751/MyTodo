import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const env=process.env,output=path.resolve(process.argv[2]||''),root=process.cwd();
const frozenSourceBlob='c35a5354ee2803ed2210b3ec9135b11144b28a49';
const originalRelativePath='tests/d4-05/android/NativeIntegrationInstrumentation.java';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(env.GITHUB_ACTIONS,'true');
assert.equal(env.GITHUB_REF,'refs/heads/d4/d4-09-design-candidate-1');
assert.equal(env.EXPECTED_SOURCE_SHA,env.GITHUB_SHA);
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),env.GITHUB_SHA);
assert.equal(path.dirname(output),path.resolve(env.RUNNER_TEMP));
assert.ok(path.basename(output).startsWith('d405-native-'));

const receipt=JSON.parse(await fs.readFile(path.join(output,'d405-test-adapter-receipt.json'),'utf8'));
for(const [key,value] of Object.entries({kind:'d409-bounded-d405-notification-readiness-adapter',status:'compiled',sourceSHA:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,runAttempt:env.GITHUB_RUN_ATTEMPT,originalSourceBlob:frozenSourceBlob}))
  assert.equal(receipt[key],value,'adapter receipt '+key);
assert.equal(receipt.originalTestFileModified,false);
assert.equal(receipt.productionData,false);
assert.equal(receipt.productionSync,false);

const originalBytes=await fs.readFile(path.join(root,...originalRelativePath.split('/')));
const sourceBlob=execFileSync('git',['rev-parse',env.GITHUB_SHA+':'+originalRelativePath],{cwd:root,encoding:'utf8'}).trim();
assert.equal(sourceBlob,frozenSourceBlob,'frozen D405 source Git blob remains byte-identical');
const checkoutBytes=execFileSync('git',['show',env.GITHUB_SHA+':'+originalRelativePath],{cwd:root});
assert.ok(originalBytes.equals(checkoutBytes),'frozen D405 working tree source matches the exact checkout blob');
assert.equal(sha256(originalBytes),receipt.originalSourceSha256);
assert.equal(sha256(checkoutBytes),receipt.checkoutSourceSha256);

const adapterPath=path.resolve(receipt.adaptedSourcePath);
const relativeAdapter=path.relative(path.resolve(env.RUNNER_TEMP),adapterPath);
assert.ok(relativeAdapter&&!relativeAdapter.startsWith('..')&&!path.isAbsolute(relativeAdapter));
assert.equal(path.basename(adapterPath),'NativeIntegrationInstrumentation.java');
assert.ok(path.dirname(adapterPath).endsWith(path.join('d405-test-adapter')));
const adapterBytes=await fs.readFile(adapterPath);
assert.equal(sha256(adapterBytes),receipt.adaptedSourceSha256);
const adapterText=adapterBytes.toString('utf8');
assert.match(adapterText,/until\("pause control action",10000/);
assert.match(adapterText,/getNotification\(\)\.actions!=null&&current\.getNotification\(\)\.actions\.length==1/);
assert.match(adapterText,/until\("resume action",10000/);

const compiledSources=(await fs.readFile(path.join(output,'test-java-sources.txt'),'utf8')).trim().split(/\r?\n/).filter(Boolean);
assert.deepEqual(compiledSources,[adapterPath],'only the D409 adapter replaces the frozen D405 instrumentation source');
const testApk=path.join(output,'mytodo-d4-05-native-tests.apk');
const testApkBytes=await fs.readFile(testApk);
assert.equal(testApkBytes.length,receipt.testApkBytes);
assert.equal(sha256(testApkBytes),receipt.testApkSha256);
const sums=(await fs.readFile(path.join(output,'SHA256SUMS.txt'),'utf8')).trim().split(/\r?\n/);
const apkRows=sums.filter(line=>line.slice(66)==='mytodo-d4-05-native-tests.apk');
assert.equal(apkRows.length,1);
assert.equal(apkRows[0].slice(0,64),receipt.testApkSha256);

const verification={
  kind:'d409-d405-adapter-verification',
  status:'passed',
  sourceSHA:env.GITHUB_SHA,
  runId:env.GITHUB_RUN_ID,
  runAttempt:env.GITHUB_RUN_ATTEMPT,
  originalSourceSha256:receipt.originalSourceSha256,
  adaptedSourceSha256:receipt.adaptedSourceSha256,
  testApk:{file:'mytodo-d4-05-native-tests.apk',bytes:testApkBytes.length,sha256:sha256(testApkBytes)},
  compiledTestSourcePaths:compiledSources,
  originalTestFileModified:false,
  verifiedBeforeEmulatorExecution:true,
  productionData:false,
  productionSync:false
};
await fs.writeFile(path.join(output,'d405-test-adapter-verification.json'),JSON.stringify(verification,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(verification));