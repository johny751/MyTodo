import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const env = process.env;
const root = await fs.realpath(process.cwd());
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
const builderPath = 'android/d408/build-android-d408.sh';
const expectedBuilderBlob = '3e8494778e46a762d14f2f7dc0e597fae26ef68a';
const builderBytes = await fs.readFile(path.join(root, builderPath));
const builderSource = builderBytes.toString('utf8');
const expectedRoot = await fs.realpath(env.GITHUB_WORKSPACE);

if (env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REF !== 'refs/heads/d4/d4-09-design-candidate-1' ||
    env.EXPECTED_SOURCE_SHA !== env.GITHUB_SHA ||
    git('rev-parse', 'HEAD') !== env.GITHUB_SHA ||
    root !== expectedRoot ||
    git('rev-parse', `HEAD:${builderPath}`) !== expectedBuilderBlob ||
    git('hash-object', builderPath) !== expectedBuilderBlob) {
  throw new Error('D409 exact Actions source and frozen D408 builder required');
}
if (!/^[1-9]\d*$/.test(env.GITHUB_RUN_ID || '') || !/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT || '')) {
  throw new Error('Valid Actions run identity required');
}

const [demoArgument, outputArgument] = process.argv.slice(2);
if (!demoArgument || !outputArgument) {
  throw new Error('Usage: build-d408-candidate.mjs SAME_RUN_HTML RUNNER_TEMP_OUTPUT');
}

const runnerTemp = await fs.realpath(env.RUNNER_TEMP);
const expectedDemo = path.join(runnerTemp, `d4-d408-ui-${env.GITHUB_RUN_ID}`, 'mytodo-d4-01-demo.html');
const demo = await fs.realpath(demoArgument);
const output = path.resolve(outputArgument);
const expectedOutput = path.join(runnerTemp, `d408-native-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`);
if (demo !== await fs.realpath(expectedDemo) || output !== expectedOutput || path.dirname(output) !== runnerTemp) {
  throw new Error('Same-run verified HTML and confined D408 output required');
}
try {
  await fs.access(output);
  throw new Error('Fresh D408 output directory required');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const adapterDirectory = path.join(runnerTemp, `d409-d408-builder-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`);
await fs.mkdir(adapterDirectory);
const sourceListAnchor = `find tests/d4-08/android/native -name '*.java' -print > "$out/test-java-sources.txt"`;
const adapterCall = 'node tests/d4-09/android/prepare-d408-notification-adapter.mjs "$out"';
if (builderSource.split(sourceListAnchor).length !== 2) {
  throw new Error('Frozen D408 test source-list anchor changed');
}
const adaptedBuilder = builderSource.replace(sourceListAnchor, `${sourceListAnchor}\n${adapterCall}`);
if (adaptedBuilder.split(adapterCall).length !== 2 || adaptedBuilder.replace(`\n${adapterCall}`, '') !== builderSource) {
  throw new Error('Generated D408 builder differs beyond the single D409 adapter call');
}

const generatedBuilderPath = path.join(adapterDirectory, 'build-android-d408-d409.sh');
const generatedBuilderBytes = Buffer.from(adaptedBuilder, 'utf8');
await fs.writeFile(generatedBuilderPath, generatedBuilderBytes, {mode: 0o700, flag: 'wx'});
const receipt = {
  kind: 'd409-d408-temporary-builder-adapter',
  sourceSHA: env.GITHUB_SHA,
  runId: env.GITHUB_RUN_ID,
  runAttempt: env.GITHUB_RUN_ATTEMPT,
  original: {
    path: builderPath,
    gitBlob: expectedBuilderBlob,
    sha256: hash(builderBytes),
  },
  generated: {
    path: path.basename(generatedBuilderPath),
    sha256: hash(generatedBuilderBytes),
  },
  insertion: {
    anchor: sourceListAnchor,
    addedLine: adapterCall,
    occurrences: 1,
  },
  originalBuilderModified: false,
  originalTestAssertionsChanged: false,
};
await fs.writeFile(path.join(adapterDirectory, 'builder-adapter-receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`, {flag: 'wx'});
console.log(`Running the pinned D408 build through ${generatedBuilderPath}`);

const exitCode = await new Promise((resolve, reject) => {
  const child = spawn('bash', [generatedBuilderPath, demo, output], {
    cwd: root,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  child.once('error', reject);
  child.once('exit', code => resolve(code ?? 1));
});
if (exitCode !== 0) process.exitCode = exitCode;
