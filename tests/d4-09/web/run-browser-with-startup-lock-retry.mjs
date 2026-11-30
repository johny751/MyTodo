import {spawnSync} from 'node:child_process';
import {appendFile, copyFile, mkdir, readFile, rename, stat} from 'node:fs/promises';
import path from 'node:path';

const [outputArgument] = process.argv.slice(2);
if (!outputArgument || process.argv.length !== 3) {
  throw new Error('Usage: run-browser-with-startup-lock-retry.mjs <build-output-directory>');
}

const environment = process.env;
if (environment.GITHUB_ACTIONS !== 'true'
  || environment.GITHUB_REF !== 'refs/heads/d4/d4-09-design-candidate-1'
  || environment.EXPECTED_SOURCE_SHA !== environment.GITHUB_SHA
  || !environment.RUNNER_TEMP
  || !/^\d+$/.test(environment.GITHUB_RUN_ID ?? '')
  || !/^\d+$/.test(environment.GITHUB_RUN_ATTEMPT ?? '')) {
  throw new Error('Exact D4-09 candidate Actions identity required');
}

const temporaryRoot = await stat(environment.RUNNER_TEMP);
if (!temporaryRoot.isDirectory()) throw new Error('RUNNER_TEMP must be a directory');
const buildOutput = path.resolve(outputArgument);
if (path.dirname(buildOutput) !== path.resolve(environment.RUNNER_TEMP)
  || path.basename(buildOutput) !== `d4-ui-${environment.GITHUB_RUN_ID}`) {
  throw new Error('Build output must be the exact run-scoped directory under RUNNER_TEMP');
}

const runner = path.resolve('tests/d4-ui/run-browser.mjs');
const run = directory => {
  const result = spawnSync(process.execPath, [runner, directory], {
    env: environment,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
};
const setPackageDirectory = async directory => {
  if (!environment.GITHUB_OUTPUT) return;
  await appendFile(environment.GITHUB_OUTPUT, `packageDir=${directory}\n`, 'utf8');
};

const firstExitCode = run(buildOutput);
if (firstExitCode === 0) {
  await setPackageDirectory(buildOutput);
  process.exitCode = 0;
} else {
  const resultPath = path.join(buildOutput, 'browser-results.json');
  let report;
  try {
    report = JSON.parse(await readFile(resultPath, 'utf8'));
  } catch {
    process.exitCode = firstExitCode;
  }

  const retryable = process.platform === 'win32'
    && report?.sourceSHA === environment.GITHUB_SHA
    && String(report?.runId) === environment.GITHUB_RUN_ID
    && String(report?.runAttempt) === environment.GITHUB_RUN_ATTEMPT
    && report?.status === 'failed'
    && report?.executedCount === 0
    && report?.passed === 0
    && report?.failed === 0
    && /^Cannot inspect Chrome DevToolsActivePort: EBUSY:/.test(report?.failure?.message ?? '');

  if (!retryable) {
    process.exitCode ??= firstExitCode;
  } else {
    const retainedAttempt = path.join(buildOutput, 'browser-attempt-01');
    await mkdir(retainedAttempt, {recursive: false});
    for (const name of [
      'browser-results.json',
      'chrome-startup-diagnostics.json',
      'chrome-startup-stdout.txt',
      'chrome-startup-stderr.txt',
      'chrome-synthetic-profile',
      'screenshots',
    ]) {
      const source = path.join(buildOutput, name);
      try {
        await rename(source, path.join(retainedAttempt, name));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }

    const retryOutput = path.join(path.dirname(buildOutput), `${path.basename(buildOutput)}-retry`);
    await mkdir(retryOutput, {recursive: false});
    for (const name of ['mytodo-d4-01-demo.html', 'build-receipt.json']) {
      await copyFile(path.join(buildOutput, name), path.join(retryOutput, name));
    }

    console.log('Retrying the frozen browser suite once after preserving the zero-check EBUSY startup failure.');
    const retryExitCode = run(retryOutput);
    if (retryExitCode === 0) await setPackageDirectory(retryOutput);
    process.exitCode = retryExitCode;
  }
}
