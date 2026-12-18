import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/core/store';
import { Service } from '../src/core/service';
import { Binding, type SettingsPort } from '../src/core/binding';
import { toolEnv, type Runner } from '../src/core/process';
import { findToolExecutable } from '../src/core/tools';
import { Request } from '../src/protocol';

let fixture: string;
let store: Store;
beforeEach(async () => { fixture = await mkdtemp('/tmp/mt-'); store = new Store(join(fixture, 'private')); });
afterEach(async () => { await rm(fixture, { recursive: true, force: true }); });

type Call = { file: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv };
function recorder(code = 0, stdout = '') {
  const calls: Call[] = [];
  const runner: Runner = async (file, args, options) => { calls.push({ file, args, cwd: options.cwd, env: options.env }); return { code, stdout }; };
  return { calls, runner };
}

describe('account providers', () => {
  it('treats registry entries written before providers existed as Claude accounts', async () => {
    await store.owned(true);
    const id = '11111111-1111-4111-8111-111111111111';
    await store.write(store.path('accounts.json'), { version: 1, accounts: [{ id, name: 'Legacy', createdAt: new Date().toISOString() }] });
    expect((await store.account(id)).provider).toBe('claude');
    expect(new Service(store, '/unused').profilePath(id)).toBe(store.path('accounts', id, 'claude'));
  });
  it('keeps labels unique per official tool only', async () => {
    await store.add('Personal');
    const codex = await store.add('Personal', 'codex');
    const agy = await store.add('Personal', 'antigravity');
    expect([codex.provider, agy.provider]).toEqual(['codex', 'antigravity']);
    await expect(store.add('personal', 'codex')).rejects.toThrow('already exists');
    await store.add('Work', 'codex');
    await expect(store.rename(codex.id, 'Work')).rejects.toThrow('already exists');
  });
  it('validates the provider in panel requests', () => {
    expect(Request.parse({ type: 'add', name: 'Work' })).toMatchObject({ provider: 'claude' });
    expect(Request.parse({ type: 'add', name: 'Work', provider: 'codex' })).toMatchObject({ provider: 'codex' });
    expect(Request.safeParse({ type: 'add', name: 'Work', provider: 'openai-api' }).success).toBe(false);
  });
  it('refuses data roots inside the default Codex, Gemini and Antigravity folders', () => {
    for (const folder of ['.codex', '.gemini', '.antigravity']) expect(() => new Store(join(homedir(), folder, 'mascot'))).toThrow('existing apps');
  });
});

describe('Codex and Antigravity profiles', () => {
  it('creates separate profile folders per account and seeds only a fresh Codex profile', async () => {
    const service = new Service(store, '/unused');
    const a = await store.add('Personal', 'codex');
    const b = await store.add('Work', 'codex');
    const g = await store.add('Personal', 'antigravity');
    const pa = await service.prepareToolProfile(a.id);
    const pb = await service.prepareToolProfile(b.id);
    const pg = await service.prepareToolProfile(g.id);
    expect(pa.profileDir).toBe(store.path('accounts', a.id, 'codex'));
    expect(pg.profileDir).toBe(store.path('accounts', g.id, 'antigravity'));
    expect(pa.profileDir).not.toBe(pb.profileDir);
    const config = await readFile(join(pa.profileDir, 'config.toml'), 'utf8');
    expect(config).toContain('forced_login_method = "chatgpt"');
    expect(config).toContain('cli_auth_credentials_store = "file"');
    expect(await readdir(pg.profileDir)).toEqual([]);
    expect(await service.toolProfilePrepared(a.id)).toBe(true);
    // Preparing again never rewrites the user's later edits.
    await writeFile(join(pa.profileDir, 'config.toml'), 'model = "user-choice"\n');
    await service.prepareToolProfile(a.id);
    expect(await readFile(join(pa.profileDir, 'config.toml'), 'utf8')).toBe('model = "user-choice"\n');
  });
  it('never adopts unrecognized files in a profile folder', async () => {
    const service = new Service(store, '/unused');
    const account = await store.add('Personal', 'codex');
    const folder = await store.directory('accounts', account.id, 'codex');
    await writeFile(join(folder, 'auth.json'), 'not-ours');
    await expect(service.prepareToolProfile(account.id)).rejects.toThrow('left unchanged');
    expect(await readdir(folder)).toEqual(['auth.json']);
  });
  it('keeps Claude-only actions away from other tools and vice versa', async () => {
    const service = new Service(store, '/unused');
    const claude = await store.add('Personal');
    const codex = await store.add('Personal', 'codex');
    await expect(service.prepareProfile(codex.id)).rejects.toThrow('Codex account');
    await expect(service.prepareToolProfile(claude.id)).rejects.toThrow('Claude account');
    expect(await service.profilePrepared(codex.id)).toBe(false);
    const port: SettingsPort = { read: () => ({ effectiveVariables: [], effectiveContinue: false, inheritedAuthOverride: false }), variables: async () => { throw new Error('must not write'); }, continueAfterReload: async () => { throw new Error('must not write'); } };
    await expect(new Binding(store, port, 'scope').use(codex.id)).rejects.toThrow('Only Claude accounts');
  });
  it('builds a strict environment with only the selected profile pointer', () => {
    const source = { HOME: '/home', PATH: '/usr/bin', OPENAI_API_KEY: 'secret', CODEX_API_KEY: 'secret', CODEX_HOME: '/original-codex', GEMINI_API_KEY: 'secret', GEMINI_HOME: '/original-gemini', GOOGLE_API_KEY: 'secret', ANTHROPIC_API_KEY: 'secret', CLAUDE_CONFIG_DIR: '/original', NODE_OPTIONS: '--require /x' };
    const codex = toolEnv('codex', '/p/codex', '/p', 'id', source);
    expect(codex.CODEX_HOME).toBe('/p/codex');
    expect(codex.HOME).toBe('/home');
    const agy = toolEnv('antigravity', '/p/antigravity', '/p', 'id', source);
    expect(agy).toMatchObject({ GEMINI_HOME: '/p/antigravity', AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });
    for (const env of [codex, agy]) {
      for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR', 'NODE_OPTIONS']) expect(env[key]).toBeUndefined();
    }
    expect(agy.CODEX_HOME).toBeUndefined();
    expect(codex.GEMINI_HOME).toBeUndefined();
    expect(source.CODEX_HOME).toBe('/original-codex');
  });
  it('checks sign-in only on request, through the official status command and exit code', async () => {
    const codex = await store.add('Personal', 'codex');
    const agy = await store.add('Personal', 'antigravity');
    const signedIn = recorder(0, 'Signed in as person@example.test token=must-never-be-returned');
    const service = new Service(store, '/unused', signedIn.runner);
    expect(await service.authForTool(codex.id, '/fake/codex')).toMatchObject({ state: 'unknown' });
    expect(signedIn.calls).toEqual([]);
    await service.prepareToolProfile(codex.id); await service.prepareToolProfile(agy.id);
    const result = await service.authForTool(codex.id, '/fake/codex');
    expect(result).toMatchObject({ state: 'signed-in', method: 'Codex' });
    expect(JSON.stringify(result)).not.toContain('must-never-be-returned');
    expect(JSON.stringify(result)).not.toContain('person@example.test');
    expect(signedIn.calls[0]).toMatchObject({ file: '/fake/codex', args: ['login', 'status'], cwd: store.path('accounts', codex.id, 'codex') });
    expect(signedIn.calls[0].env.CODEX_HOME).toBe(store.path('accounts', codex.id, 'codex'));
    await service.authForTool(agy.id, '/fake/agy');
    expect(signedIn.calls[1]).toMatchObject({ args: ['login', '--status'], cwd: store.path('accounts', agy.id, 'antigravity') });
    expect(signedIn.calls[1].env.GEMINI_HOME).toBe(store.path('accounts', agy.id, 'antigravity'));
    expect(signedIn.calls.some(c => c.args.some(a => /logout|revoke|token/.test(a)))).toBe(false);
    expect((await new Service(store, '/unused', recorder(1).runner).authForTool(agy.id, '/fake/agy')).state).toBe('signed-out');
    const failed = await new Service(store, '/unused', recorder(2, 'secret diagnostic').runner).authForTool(agy.id, '/fake/agy');
    expect(failed.state).toBe('unavailable');
    expect(JSON.stringify(failed)).not.toContain('secret diagnostic');
  });
});

describe('official executable lookup', () => {
  it('finds installed binaries read-only and validates explicit paths', async () => {
    const home = join(fixture, 'home'); const bin = join(home, '.local', 'bin');
    await mkdir(bin, { recursive: true });
    const agy = join(bin, 'agy'); await writeFile(agy, '#!/bin/sh\nexit 0\n'); await chmod(agy, 0o700);
    expect(await findToolExecutable('antigravity', undefined, home, '')).toBe(agy);
    expect(await findToolExecutable('antigravity', agy)).toBe(agy);
    await expect(findToolExecutable('codex', 'codex')).rejects.toThrow('--codex must name');
  });
});
