import { access, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

export type Tool = 'codex' | 'antigravity';
const BINARY: Record<Tool, string> = { codex: 'codex', antigravity: 'agy' };
const NAME: Record<Tool, string> = { codex: 'Official Codex CLI', antigravity: 'Official Antigravity CLI (agy)' };
const FLAG: Record<Tool, string> = { codex: '--codex', antigravity: '--agy' };

const executable = async (path: string) => { try { await access(path, constants.X_OK); return true; } catch { return false; } };

/** Read-only executable lookup for the official Codex or Antigravity CLI. It never installs, updates or runs anything. */
export async function findToolExecutable(tool: Tool, explicit?: string, home = homedir(), path = process.env.PATH ?? ''): Promise<string> {
  if (explicit) {
    if (!isAbsolute(explicit) || !(await executable(explicit))) throw new Error(`${FLAG[tool]} must name an executable at an absolute path.`);
    return explicit;
  }
  const folders = [...path.split(delimiter), join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  for (const folder of [...new Set(folders)].filter(isAbsolute)) {
    const candidate = join(folder, BINARY[tool]);
    if (await executable(candidate)) return candidate;
  }
  if (tool === 'codex') {
    // Binaries bundled with official OpenAI apps and the official editor extension.
    for (const candidate of ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', '/Applications/Codex.app/Contents/Resources/codex']) {
      if (await executable(candidate)) return candidate;
    }
    for (const root of [join(home, '.cursor/extensions'), join(home, '.vscode/extensions')]) {
      let entries: string[]; try { entries = await readdir(root); } catch { continue; }
      for (const name of entries.filter(n => n.toLowerCase().startsWith('openai.chatgpt-')).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
        const candidate = join(root, name, 'bin', process.arch === 'arm64' ? 'macos-aarch64' : 'macos-x86_64', 'codex');
        if (await executable(candidate)) return candidate;
      }
    }
  }
  throw new Error(`${NAME[tool]} was not found. Install it yourself or pass ${FLAG[tool]} /absolute/path/to/${BINARY[tool]}.`);
}

export async function toolAvailable(tool: Tool): Promise<boolean> {
  try { await findToolExecutable(tool); return true; } catch { return false; }
}
