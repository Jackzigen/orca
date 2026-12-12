// Real Git: deleting a workspace after its registered repo moved must not fail with spawn ENOENT (#65849).
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installRealWorkerThreadChildProcesses } from '../../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { GitWorktreeInfo } from '../../../../shared/worktree/types'
import type * as WorktreeListing from '../../../git/worktrees/catalog/worktree-listing'
import type { WorktreeRemovalRoute } from '../../../workspaces/removal/worktree-removal-execution-host-route'
import { areWorktreePathsEqual } from '../../../git/worktrees/catalog/worktree-path-comparison'
import { listWorktreesOnRemovalRoute } from './worktree-removal-route-listing'

const execFileAsync = promisify(execFile)
installRealWorkerThreadChildProcesses()

let strictListingOverride: (() => Promise<GitWorktreeInfo[]>) | undefined
vi.mock('../../../git/worktrees/catalog/worktree-listing', async (importOriginal) => {
  const actual = await importOriginal<typeof WorktreeListing>()
  return {
    ...actual,
    listWorktreesStrict: (...args: Parameters<typeof actual.listWorktreesStrict>) =>
      strictListingOverride ? strictListingOverride() : actual.listWorktreesStrict(...args)
  }
})

let scratchDir = ''
let repoPath = ''
let repoMovedPath = ''
let worktreePath = ''

const localRoute: WorktreeRemovalRoute = { kind: 'local', hostId: LOCAL_EXECUTION_HOST_ID }

async function git(args: string[], cwd: string): Promise<void> {
  await execFileAsync('git', args, { cwd })
}

function makeRepo(path: string): Repo {
  return {
    id: 'repo',
    path,
    displayName: 'repo',
    badgeColor: '',
    addedAt: 0
  }
}

beforeEach(async () => {
  scratchDir = await realpath(await mkdtemp(join(tmpdir(), 'orca-removal-route-listing-')))
  repoPath = join(scratchDir, 'repo')
  repoMovedPath = join(scratchDir, 'repo-moved')
  worktreePath = join(scratchDir, 'feature')
  await mkdir(repoPath, { recursive: true })
  await git(['init', '-q'], repoPath)
  await git(['config', 'user.email', 'removal@example.invalid'], repoPath)
  await git(['config', 'user.name', 'Worktree Removal'], repoPath)
  await git(['config', 'maintenance.auto', 'false'], repoPath)
  await writeFile(join(repoPath, 'seed.txt'), 'seed\n')
  await git(['add', '-A'], repoPath)
  await git(['commit', '-qm', 'seed'], repoPath)
  await git(['worktree', 'add', '-q', worktreePath, '-b', 'feature'], repoPath)
})

afterEach(async () => {
  strictListingOverride = undefined
  await removeTree(scratchDir)
})

it('re-lists with an actionable error when the registered repo path is gone', async () => {
  await rename(repoPath, repoMovedPath)

  try {
    await listWorktreesOnRemovalRoute(localRoute, makeRepo(repoPath), {})
    expect.unreachable('Expected missing registered repo path to throw')
  } catch (error) {
    expect(error).toBeInstanceOf(Error)
    expect(error).toHaveProperty('message', `Project path no longer exists: ${repoPath}`)
  }
})

it('still surfaces non-missing listing failures', async () => {
  strictListingOverride = () => Promise.reject(new Error('worktree list exploded'))

  await expect(listWorktreesOnRemovalRoute(localRoute, makeRepo(repoPath), {})).rejects.toThrow(
    new Error('worktree list exploded')
  )
})

it('returns registered worktrees when the registered repo path is intact', async () => {
  const result = await listWorktreesOnRemovalRoute(localRoute, makeRepo(repoPath), {})

  expect(
    result.registeredWorktrees.some((worktree) =>
      areWorktreePathsEqual(worktree.path, worktreePath)
    )
  ).toBe(true)
})
