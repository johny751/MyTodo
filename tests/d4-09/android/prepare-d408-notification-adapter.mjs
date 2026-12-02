import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const [outputArgument] = process.argv.slice(2);
const env = process.env;
const root = process.cwd();
const hash = value => createHash('sha256').update(value).digest('hex');

if (env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REF !== 'refs/heads/d4/d4-09-design-candidate-1' ||
    env.EXPECTED_SOURCE_SHA !== env.GITHUB_SHA ||
    execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim() !== env.GITHUB_SHA) {
  throw new Error('D409 exact Actions source required');
}
if (!outputArgument) throw new Error('Same-run D408 output directory required');

const runnerTemp = await fs.realpath(env.RUNNER_TEMP);
const output = await fs.realpath(outputArgument);
if (path.dirname(output) !== runnerTemp || !path.basename(output).startsWith('d408-native-')) {
  throw new Error('Confined RUNNER_TEMP/d408-native-* output required');
}

const identity = JSON.parse(await fs.readFile(path.join(output, 'd408-build-identity.json'), 'utf8'));
if (identity.sourceSHA !== env.GITHUB_SHA || identity.runId !== env.GITHUB_RUN_ID ||
    identity.runAttempt !== env.GITHUB_RUN_ATTEMPT || identity.packageName !== 'local.gxtodo.d408candidate' ||
    identity.uiDesignStage !== 'D4-09') {
  throw new Error('Same-run D4-09 candidate identity required');
}

const sourceRelative = 'tests/d4-08/android/native';
const sourceDirectory = path.join(root, sourceRelative);
const generatedDirectory = path.join(output, 'd408-test-adapter', 'native');
const originalPath = path.join(sourceDirectory, 'D408IntegrationInstrumentation.java');
const generatedPath = path.join(generatedDirectory, 'D408IntegrationInstrumentation.java');
const sourceListPath = path.join(output, 'test-java-sources.txt');
const original = await fs.readFile(originalPath, 'utf8');
const originalLine = 'StatusBarNotification n=notice(8501);check(n!=null&&n.getNotification().actions.length==1,"pause control");';
const adaptedLine = 'until("pause control",5000,()->{StatusBarNotification observed=notice(8501);return observed!=null&&observed.getNotification()!=null&&observed.getNotification().actions!=null&&observed.getNotification().actions.length==1;});StatusBarNotification n=notice(8501);check(n!=null&&n.getNotification().actions.length==1,"pause control");';
if (original.split(originalLine).length !== 2) {
  throw new Error('Frozen D408 pause-control assertion seam changed');
}

await fs.mkdir(path.dirname(generatedDirectory), {recursive: true});
await fs.cp(sourceDirectory, generatedDirectory, {recursive: true, errorOnExist: true});
const generated = original.replace(originalLine, adaptedLine);
await fs.writeFile(generatedPath, generated, 'utf8');
if (generated.split(adaptedLine).length !== 2 ||
    !generated.includes('check(n!=null&&n.getNotification().actions.length==1,"pause control");') ||
    generated.replace(adaptedLine, originalLine) !== original) {
  throw new Error('D408 adapter changed content beyond its declared readiness wait');
}

const originalSourceList = await fs.readFile(sourceListPath, 'utf8');
const sourceRows = originalSourceList.trimEnd().split(/\r?\n/);
const originalInput = `${sourceRelative}/D408IntegrationInstrumentation.java`;
const generatedInput = generatedPath.replaceAll(path.sep, '/');
if (sourceRows.filter(row => row === originalInput).length !== 1 || sourceRows.includes(generatedInput)) {
  throw new Error('Frozen D408 instrumentation must occur exactly once in the build source list');
}
const generatedRows = sourceRows.map(row => row === originalInput ? generatedInput : row);
if (generatedRows.length !== sourceRows.length || generatedRows.filter(row => row === generatedInput).length !== 1 ||
    generatedRows.includes(originalInput)) {
  throw new Error('D408 source-list adapter changed inputs beyond the exact instrumentation replacement');
}
await fs.writeFile(sourceListPath, `${generatedRows.join('\n')}\n`, 'utf8');

const sourceBlob = execFileSync('git', ['rev-parse', `HEAD:${sourceRelative}/D408IntegrationInstrumentation.java`], {encoding: 'utf8'}).trim();
const receipt = {
  kind: 'd409-d408-notification-readiness-adapter',
  sourceSHA: env.GITHUB_SHA,
  runId: env.GITHUB_RUN_ID,
  runAttempt: env.GITHUB_RUN_ATTEMPT,
  source: {
    path: `${sourceRelative}/D408IntegrationInstrumentation.java`,
    blob: sourceBlob,
    sha256: hash(Buffer.from(original)),
  },
  generated: {
    path: path.relative(output, generatedPath).replaceAll(path.sep, '/'),
    sha256: hash(Buffer.from(generated)),
  },
  replacement: {
    original: originalLine,
    generated: adaptedLine,
    occurrences: 1,
  },
  sourceList: {
    path: path.relative(output, sourceListPath).replaceAll(path.sep, '/'),
    originalInput,
    generatedInput,
    inputCount: sourceRows.length,
    originalSha256: hash(Buffer.from(originalSourceList)),
    generatedSha256: hash(Buffer.from(`${generatedRows.join('\n')}\n`)),
  },
  assertionPreserved: true,
  originalAssertionsChanged: false,
  testCasesChanged: false,
  inputEventsAdded: 0,
  reason: 'Wait for the foreground notification action to be available before the unchanged pause assertion reads it.',
};
await fs.writeFile(path.join(output, 'd408-test-adapter-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', {flag: 'wx'});
console.log('Prepared exact-source D408 notification test copy with the pause assertion preserved.');
