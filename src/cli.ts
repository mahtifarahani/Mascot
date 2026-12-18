import { parseArgs } from 'node:util';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { HandoffDraft, Provider } from './protocol';
import { Store, DEFAULT_ROOT } from './core/store';
import { Service } from './core/service';
import { isolatedEnv } from './core/process';
import { findClaudeExecutable } from './core/claude';
import { findToolExecutable } from './core/tools';

const HELP = `Mascot — local account switcher for official Claude Code, Codex and Antigravity

  mascot accounts list
  mascot accounts add <name> [--provider claude|codex|antigravity]   (default: claude)
  mascot accounts rename <id> <name>
  mascot accounts remove <id>          Keep profile data; no logout
  mascot prepare <id>                 Create only this account's profile folder
  mascot login <id>                   Codex/Antigravity: run the official sign-in in this terminal
  mascot run <id> [absolute-folder]    Run the official tool (claude, codex or agy) in this terminal
  mascot status <id>                  Ask the official tool for sign-in status
  mascot handoff create <id> <folder> --draft /absolute/draft.json
  mascot handoff list
  mascot handoff open <handoff-id>     Print a reference to paste into the chosen tool

Options: --data-dir <absolute-path>, --claude|--codex|--agy <absolute-executable>, --help
Draft JSON: { "title": "...", "goal": "...", "summary": "...", "next": "..." }

Profiles: Claude uses CLAUDE_CONFIG_DIR, Codex uses CODEX_HOME and Antigravity uses GEMINI_HOME,
each pointing at ~/.mascot/accounts/<id>/<tool>. Sign-in always happens in the official tool.
In the extension, Use account selects the profile for official Claude in the same window.
The CLI never installs or opens an editor. No API keys, token copying or quota rotation.
`;

const runInteractive = async (executable: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, name: string): Promise<number> => {
  const child = spawn(executable, args, { cwd, env, stdio: 'inherit' });
  return new Promise<number>((resolve, reject) => { child.on('close', code => resolve(code ?? 1)); child.on('error', () => reject(new Error(`Could not start official ${name}.`))); });
};
const TOOL_NAME = { codex: 'Codex', antigravity: 'Antigravity' } as const;

try {
  const parsed = parseArgs({ allowPositionals: true, options: {
    'data-dir': { type: 'string' }, claude: { type: 'string' }, codex: { type: 'string' }, agy: { type: 'string' },
    provider: { type: 'string' }, draft: { type: 'string' }, help: { type: 'boolean' },
  } });
  const [command, action, value, ...rest] = parsed.positionals;
  if (parsed.values.help || !command) console.log(HELP);
  else {
    const store = new Store(parsed.values['data-dir'] ?? DEFAULT_ROOT);
    const service = new Service(store, resolve(dirname(fileURLToPath(import.meta.url)), '..'));
    const required = (v: string | undefined, name: string): string => { if (!v) throw new Error(`Missing ${name}. Run mascot --help.`); return v; };
    const toolExecutable = (tool: 'codex' | 'antigravity') => findToolExecutable(tool, tool === 'codex' ? parsed.values.codex : parsed.values.agy);
    let result: unknown;
    if (command === 'accounts') {
      if (action === 'list') result = await store.list();
      else if (action === 'add') {
        const provider = Provider.safeParse(parsed.values.provider ?? 'claude');
        if (!provider.success) throw new Error('--provider must be claude, codex or antigravity.');
        result = await store.add(required(value, 'account name'), provider.data);
      }
      else if (action === 'rename') { await store.rename(required(value, 'account ID'), required(rest[0], 'name')); result = { renamed: true }; }
      else if (action === 'remove') { await store.remove(required(value, 'account ID')); result = { removedFromList: true, profileDataKept: true }; }
      else throw new Error('Unknown accounts command.');
    } else if (command === 'prepare' || command === 'setup') {
      const account = await store.account(required(action, 'account ID'));
      result = account.provider === 'claude'
        ? { configDir: await service.prepareProfile(account.id), prepared: true }
        : { ...(await service.prepareToolProfile(account.id)), prepared: true };
    } else if (command === 'login') {
      const account = await store.account(required(action, 'account ID'));
      if (account.provider === 'claude') throw new Error('Claude accounts sign in inside official Claude. Run mascot run <id>.');
      const executable = await toolExecutable(account.provider);
      const { profileDir } = await service.prepareToolProfile(account.id);
      process.exitCode = await runInteractive(executable, ['login'], profileDir, service.toolEnvironment(account.id, account.provider), TOOL_NAME[account.provider]);
    } else if (command === 'run' || command === 'open') {
      const account = await store.account(required(action, 'account ID'));
      const cwd = value ? await service.validateWorkspace(value) : process.cwd();
      if (account.provider === 'claude') {
        const executable = await findClaudeExecutable(parsed.values.claude);
        const config = await service.prepareProfile(account.id);
        process.exitCode = await runInteractive(executable, [], cwd, isolatedEnv(config, store.root, account.id), 'Claude');
      } else {
        const executable = await toolExecutable(account.provider);
        await service.prepareToolProfile(account.id);
        process.exitCode = await runInteractive(executable, [], cwd, service.toolEnvironment(account.id, account.provider), TOOL_NAME[account.provider]);
      }
    } else if (command === 'status') {
      const account = await store.account(required(action, 'account ID'));
      result = account.provider === 'claude'
        ? await service.authForProfile(account.id, await findClaudeExecutable(parsed.values.claude))
        : await service.authForTool(account.id, await toolExecutable(account.provider));
    } else if (command === 'handoff') {
      if (action === 'list') result = await service.handoffs();
      else if (action === 'create') {
        let draft; try { draft = HandoffDraft.parse(JSON.parse(await readFile(required(parsed.values.draft, '--draft'), 'utf8'))); }
        catch { throw new Error('The handoff draft is missing or invalid.'); }
        result = await service.createHandoff(required(value, 'account ID'), required(rest[0], 'absolute folder'), draft);
      } else if (action === 'open') {
        const id = required(value, 'handoff ID');
        result = { path: await service.handoffPath(id), promptToCopy: await service.handoffText(id) };
      } else throw new Error('Unknown handoff command.');
    } else throw new Error('Unknown command. Run mascot --help.');
    if (result !== undefined) console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(`Mascot: ${error instanceof Error ? error.message : 'The action failed.'}`);
  process.exitCode = 1;
}
