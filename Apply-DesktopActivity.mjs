import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { copyFileSync, constants, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function activityLabel(part, now) {
  if (!part) return 'Waiting for model';
  if (part.type === 'reasoning') return 'Thinking';
  if (part.type === 'text') return 'Writing response';
  if (part.type !== 'tool') return 'Waiting for model';

  const { name, state, time } = part;
  if (state.status === 'streaming') return 'Preparing ' + name;
  if (state.status !== 'running') return 'Waiting for model after ' + name;

  const input = state.input ?? {};
  let action = name;
  if (name === 'shell') {
    const command = String(input.command ?? '').replace(/^cd\s+[^&\r\n]+&&\s*/i, '');
    const program = command.match(/^[\w.-]+/)?.[0];
    action = /^docker compose\b[^\r\n;&|]*\sbuild\b/i.test(command)
      ? 'Waiting for Docker Compose build'
      : 'Waiting for shell' + (program ? ' · ' + program : '');
  } else if (['read', 'edit', 'write'].includes(name) && input.filePath) {
    action += ' · ' + input.filePath.split(/[\\/]/).pop().slice(0, 35);
  }
  const seconds = Math.max(0, Math.floor((now - (time.ran ?? time.created)) / 1000));
  return action + ' · ' + Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's';
}

// Inject inside the Solid timeline component, sharing its active turn and lifecycle.
function timelineActivity(p, c) {
  const current = H(() => {
    const parts = p.assistantMessagesByParent().get(p.activeMessageID())?.at(-1)?.content;
    return parts?.findLast(part => part.type === 'tool' &&
      ['running', 'streaming'].includes(part.state.status)) ?? parts?.at(-1);
  });
  const [now, update] = Q(Date.now());
  U(() => {
    if (c().type !== 'busy' || current()?.state?.status !== 'running') return;
    update(Date.now());
    const timer = setInterval(() => update(Date.now()), 1000);
    G(() => clearInterval(timer));
  });
  return () => activityLabel(current(), now());
}

const archive = join(process.env.LOCALAPPDATA, 'Programs/ai.opencode.desktop/resources/app.asar');
const bytes = readFileSync(archive);
const start = 8 + bytes.readUInt32LE(4);
const length = bytes.readUInt32LE(12);
const header = JSON.parse(bytes.toString('utf8', 16, 16 + length));
const route = header.files.out.files.renderer.files.assets.files['route-D4j7qKjs.js'];
assert(route, 'Expected OpenCode Desktop 2.5.1');
const offset = start + Number(route.offset);
const original = bytes.subarray(offset, offset + route.size);
assert.equal(hash('sha256', original), 'b3b93fc3902f44dad50e7bc5bc1b43a716030786e0312f574c22c7a468b5fef5',
  'Expected the original 2.5.1 renderer');

let source = original.toString();
function replaceOnce(before, after) {
  assert(source.includes(before) && source.indexOf(before) === source.lastIndexOf(before));
  source = source.replace(before, () => after);
}
replaceOnce('function QE(e){', activityLabel + '\n' + timelineActivity + '\nfunction QE(e){');
replaceOnce(',oe=H(()=>{let t=s();if(!t||c().type!==`busy`',
  ',activity=timelineActivity(p,c),oe=H(()=>{let t=s();if(!t||c().type!==`busy`');
replaceOnce('return t.t(`session.timeline.working`)', 'return activity()');
replaceOnce('t.t(`session.timeline.status.${j()??`working`}`)',
  '([`waitingApproval`,`waitingAnswer`].includes(j())?t.t(`session.timeline.status.${j()}`):activity())');

if (process.argv.includes('--check')) {
  process.stdout.write(source);
} else {
  // Append the replacement so every other packed file keeps its original offset.
  const body = Buffer.from(source);
  assert(body.length < route.integrity.blockSize);
  route.offset = String(bytes.length - start);
  route.size = body.length;
  route.integrity.hash = hash('sha256', body);
  route.integrity.blocks = [route.integrity.hash];
  const json = Buffer.from(JSON.stringify(header));
  assert.equal(json.length, length);
  json.copy(bytes, 16);

  const backup = archive + '.original-2.5.1';
  if (existsSync(backup)) assert(readFileSync(archive).equals(readFileSync(backup)));
  else copyFileSync(archive, backup, constants.COPYFILE_EXCL);
  const staged = archive + '.activity';
  const patched = Buffer.concat([bytes, body]);
  if (existsSync(staged)) assert(readFileSync(staged).equals(patched));
  else writeFileSync(staged, patched, { flag: 'wx' });
  renameSync(staged, archive);
}
