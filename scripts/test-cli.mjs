import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const temp = await mkdtemp(join(tmpdir(), 'mascot-cli-smoke-'));
const root = join(temp, 'data');
const executable = resolve('dist/mascot.mjs');
const invoke = args => JSON.parse(execFileSync(process.execPath, [executable, '--data-dir', root, ...args], { encoding: 'utf8' }));
try {
  assert.deepEqual(invoke(['accounts', 'list']), []);
  assert.deepEqual(await readdir(temp), []);
  const account = invoke(['accounts', 'add', 'Personal']);
  assert.equal(account.name, 'Personal');
  invoke(['accounts', 'rename', account.id, 'Studio']);
  assert.equal(invoke(['accounts', 'list'])[0].name, 'Studio');
  const draft = join(temp, 'draft.json');
  await writeFile(draft, JSON.stringify({ title: 'CLI handoff', goal: 'Test local context', summary: 'No model calls', next: 'Review' }));
  const handoff = invoke(['handoff', 'create', account.id, temp, '--draft', draft]);
  assert.equal(handoff.title, 'CLI handoff');
  assert.equal(invoke(['handoff', 'list'])[0].id, handoff.id);
  const fake = join(temp, 'offline-claude');
  await writeFile(fake, '#!' + process.execPath + '\nconsole.log(JSON.stringify({directory:process.env.CLAUDE_CONFIG_DIR, leaked:!!process.env.ANTHROPIC_API_KEY, args:process.argv.slice(2)}));\n');
  await chmod(fake, 0o700);
  const launched = JSON.parse(execFileSync(process.execPath, [executable, '--data-dir', root, '--claude', fake, 'run', account.id, temp], { encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: 'synthetic-test-only' } }));
  assert.equal(launched.directory, join(root, 'accounts', account.id, 'claude'));
  assert.equal(launched.leaked, false);
  assert.deepEqual(launched.args, []);
  assert.equal(invoke(['accounts', 'remove', account.id]).profileDataKept, true);
  assert.deepEqual(invoke(['accounts', 'list']), []);

  // Codex and Antigravity accounts: each run/login/status gets only its own profile folder.
  const secrets = { OPENAI_API_KEY: 'synthetic-test-only', GEMINI_API_KEY: 'synthetic-test-only', CODEX_HOME: '/original-codex', GEMINI_HOME: '/original-gemini' };
  for (const [provider, flag, variable] of [['codex', '--codex', 'CODEX_HOME'], ['antigravity', '--agy', 'GEMINI_HOME']]) {
    const tool = invoke(['accounts', 'add', 'Personal', '--provider', provider]);
    assert.equal(tool.provider, provider);
    const fakeTool = join(temp, `offline-${provider}`);
    await writeFile(fakeTool, '#!' + process.execPath + `\nconst a=process.argv.slice(2); if (a[0]==='login' && a.length>1) process.exit(1); console.log(JSON.stringify({directory:process.env.${variable}, other:process.env.CLAUDE_CONFIG_DIR ?? process.env.${variable === 'CODEX_HOME' ? 'GEMINI_HOME' : 'CODEX_HOME'} ?? null, leaked:!!(process.env.OPENAI_API_KEY||process.env.GEMINI_API_KEY), fileTokens:process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE ?? null, args:a}));\n`);
    await chmod(fakeTool, 0o700);
    const profile = join(root, 'accounts', tool.id, provider);
    const opts = { encoding: 'utf8', env: { ...process.env, ...secrets } };
    const ran = JSON.parse(execFileSync(process.execPath, [executable, '--data-dir', root, flag, fakeTool, 'run', tool.id, temp], opts));
    assert.equal(ran.directory, profile);
    assert.equal(ran.other, null);
    assert.equal(ran.leaked, false);
    assert.deepEqual(ran.args, []);
    assert.equal(ran.fileTokens, provider === 'antigravity' ? '1' : null);
    const login = JSON.parse(execFileSync(process.execPath, [executable, '--data-dir', root, flag, fakeTool, 'login', tool.id], opts));
    assert.deepEqual(login.args, ['login']);
    assert.equal(login.directory, profile);
    assert.equal(invoke([flag, fakeTool, 'status', tool.id]).state, 'signed-out');
  }
  const claudeAgain = invoke(['accounts', 'add', 'Personal']);
  assert.equal(claudeAgain.provider, 'claude');
  assert.equal(invoke(['accounts', 'list']).length, 3);
  console.log('CLI smoke passed: registry, handoffs and direct Claude/Codex/Antigravity terminal routing with offline fake executables; no login or model request.');
} finally { await rm(temp, { recursive: true, force: true }); }
