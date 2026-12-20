/**
 * Summary: Install policy into the existing RTK shim.
 * Description: Operator installation uses installed rtk.ts to produce updated local shim.
 * Name: install-rtk-policy.mjs
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Windows host
 * Trigger: Operator installation
 * Parameters: No required CLI parameters
 * Dependencies: Node.js
 * Permissions: Current user with access to the managed profile
 * Inputs: Installed rtk.ts
 * Outputs: Updated local shim
 * Logging: Caller diagnostics and errors
 * ExitCodes: Check host or child process status on failure
 * SideEffects: Updated local shim
 * Recovery: Restore the shim from the runtime backup.
 * Example: Inspect install-rtk-policy.mjs before invoking through Operator installation
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Insert into the installed shim so its own PATH, permission and agent checks still apply.
const file = join('D:/AI/OpenCode/Runtime/config/opencode/plugins/rtk.ts');
const source = readFileSync(file, 'utf8');
const call = 'return await runHookOpencode(rtkBin, command, agent)';
const guarded = `const rewritten = await runHookOpencode(rtkBin, command, agent)
    if (!rewritten || /(?:^|[|;&\\n])\\s*(?:rtk\\s+)?grep(?:\\.exe)?(?=\\s|$)/i.test(command)) return null
    // PowerShell functions and aliases cannot be spawned by RTK.
    for (const match of rewritten.matchAll(/(?:^|[|;&\\n])\\s*rtk\\s+([^\\s|;&]+)/gi)) {
      const name = match[1]
      if (!/^[\\w.-]+$/.test(name) || /^grep(?:\\.exe)?$/i.test(name)) return null
      const exe = /\\.exe$/i.test(name) ? name : name + ".exe"
      if (!(process.env.PATH ?? "").split(delimiter).some(dir =>
        isAbsolute(dir) && statSync(join(dir, exe), { throwIfNoEntry: false })?.isFile())) return null
    }
    return rewritten`;
if (!source.includes(guarded)) {
  if (!source.includes(call)) throw Error('Unrecognized RTK shim. No changes made.');
  writeFileSync(file, source.replace(call, () => guarded));
}
