import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Windows lets only administrators (or Developer Mode) create a link to a file; a junction to a folder is always allowed.
// In CI the links must work, so nothing is skipped there.
function canLinkFiles(): boolean {
  if (process.platform !== 'win32' || process.env.CI) return true;
  const dir = mkdtempSync(join(tmpdir(), 'forge-link-'));
  try {
    writeFileSync(join(dir, 'file'), '');
    symlinkSync(join(dir, 'file'), join(dir, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export const skipFileLinks = !canLinkFiles() && 'Windows needs Developer Mode to create symbolic links to files';
