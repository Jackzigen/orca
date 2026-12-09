import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { refreshManagedScriptIfPresent } from './managed-hook-script-refresh'
import { writeManagedScript } from './managed-hook-script-write'

const SCRIPT = '#!/bin/sh\necho orca-managed-hook\n'

describe.skipIf(process.platform === 'win32')('managed hook script write idempotence', () => {
  it('writeManagedScript leaves an up-to-date script untouched instead of chmod-bumping ctime', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-managed-hook-write-'))
    try {
      const scriptPath = join(dir, 'claude-hook.sh')
      writeManagedScript(scriptPath, SCRIPT)
      const before = statSync(scriptPath).ctimeMs
      writeManagedScript(scriptPath, SCRIPT)
      expect(statSync(scriptPath).mode & 0o777).toBe(0o755)
      expect(statSync(scriptPath).ctimeMs).toBe(before)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writeManagedScript still repairs a wrong mode without replacing the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-managed-hook-mode-'))
    try {
      const scriptPath = join(dir, 'claude-hook.sh')
      writeManagedScript(scriptPath, SCRIPT)
      chmodSync(scriptPath, 0o700)
      const inodeBefore = statSync(scriptPath).ino
      writeManagedScript(scriptPath, SCRIPT)
      expect(statSync(scriptPath).mode & 0o777).toBe(0o755)
      expect(statSync(scriptPath).ino).toBe(inodeBefore)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refreshManagedScriptIfPresent leaves an up-to-date script untouched instead of chmod-bumping ctime', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-managed-hook-refresh-'))
    try {
      const scriptPath = join(dir, 'claude-hook.sh')
      writeFileSync(scriptPath, SCRIPT, { mode: 0o755 })
      chmodSync(scriptPath, 0o755)
      const before = statSync(scriptPath).ctimeMs
      await expect(refreshManagedScriptIfPresent(scriptPath, SCRIPT)).resolves.toBe(true)
      expect(statSync(scriptPath).mode & 0o777).toBe(0o755)
      expect(statSync(scriptPath).ctimeMs).toBe(before)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
