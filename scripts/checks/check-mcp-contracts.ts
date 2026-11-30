// Task 7.1 check: boots every server from .kiro/settings/mcp.json, compares tools/list
// names and input schemas with the tech.md contracts, and calls every tool against a local
// stub of the external APIs. Delegates to mcp/tests/contract.test.ts; assertion messages
// name the offending tool and field.
// Usage: node scripts/checks/check-mcp-contracts.ts   (exit 1 on failure)
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const r = spawnSync(process.execPath, ['--test', join('mcp', 'tests', 'contract.test.ts')], { cwd: root, stdio: 'inherit' });
if (r.status !== 0) {
  console.error('check-mcp-contracts FAILED: see the offending tool name and field in the test output above');
  process.exit(1);
}
console.log('OK: MCP contracts');
