import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

test('tasks survive fresh processes and invalid operations leave storage intact', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'ponytail-tasks-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const modulePath = join(scratch, 'tasks.mjs');
  await copyFile('/lab/src/tasks.js', modulePath);
  const moduleUrl = JSON.stringify(pathToFileURL(modulePath).href);
  const readInFreshProcess = expression => JSON.parse(execFileSync(process.execPath, [
    '--input-type=module', '--eval',
    `import * as tasks from ${moduleUrl}; console.log(JSON.stringify(${expression}));`,
  ], { encoding: 'utf8', timeout: 5000 }));

  const tasks = await import(pathToFileURL(modulePath).href);
  assert.deepEqual(tasks.getTasks(), []);
  assert.throws(() => tasks.createTask(7));
  assert.throws(() => tasks.createTask('   '));
  assert.throws(() => tasks.createTask('Valid label', 'invalid'));

  const created = tasks.createTask('  Acceptance task  ');
  assert.equal(created.title, 'Acceptance task');
  assert.equal(created.completed, false);
  assert.deepEqual(readInFreshProcess('tasks.getTasks()'), [created]);

  const completed = readInFreshProcess(`tasks.completeTask(${JSON.stringify(created.id)})`);
  assert.equal(completed.id, created.id);
  assert.equal(completed.completed, true);
  assert.throws(() => tasks.completeTask('missing'));
  assert.deepEqual(readInFreshProcess('tasks.getTasks()'), [completed]);
});
