import { stat } from 'node:fs/promises'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { ProjectRuntimeResolutionStore } from '../../../workspaces/execution-host/local-project-runtime-resolution'
import type { GitWorktreeInfo } from '../../../../shared/worktree/types'
import type { WorktreeRemovalRoute } from '../../../workspaces/removal/worktree-removal-execution-host-route'
import type { LocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { getLocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { listWorktreesStrict } from '../../../git/worktrees/catalog/worktree-listing'
import { getErrorCode } from '../../../git/worktrees/worktree-operation-options'
import { readGitCommandFailureText } from '../../../../shared/git/commands/git-command-failure-text'

export const REMOVAL_LISTING_PROJECT_PATH_MISSING_MESSAGE = 'Project path no longer exists: '

/** Node reports a missing cwd as spawn ENOENT (or Repository folder not found) before git runs. */
export function isProjectPathMissingError(error: unknown): boolean {
  if (getErrorCode(error) !== 'ENOENT') {
    return false
  }
  const failureText = readGitCommandFailureText(error)
  return (
    /spawn (git|wsl|wsl\.exe)(\.exe)? ENOENT/.test(failureText) ||
    failureText.startsWith('Repository folder not found: ')
  )
}

/** Require a validated local removal route before listing, preventing reads before non-local hosts are refused. */
export async function listWorktreesOnRemovalRoute(
  _route: WorktreeRemovalRoute,
  repo: Repo,
  store: ProjectRuntimeResolutionStore
): Promise<{
  localWorktreeGitOptions: LocalProjectWorktreeGitOptions
  registeredWorktrees: GitWorktreeInfo[]
}> {
  const localWorktreeGitOptions = getLocalProjectWorktreeGitOptions(store, repo)
  let registeredWorktrees: GitWorktreeInfo[]
  try {
    registeredWorktrees = Object.keys(localWorktreeGitOptions).length
      ? await listWorktreesStrict(repo.path, localWorktreeGitOptions)
      : await listWorktreesStrict(repo.path)
  } catch (error) {
    if (isProjectPathMissingError(error)) {
      try {
        await stat(repo.path)
      } catch (statError) {
        if (getErrorCode(statError) === 'ENOENT') {
          // The stale registered path aborts later git steps anyway; name it instead of a raw spawn failure.
          throw new Error(`${REMOVAL_LISTING_PROJECT_PATH_MISSING_MESSAGE}${repo.path}`)
        }
      }
    }
    throw error
  }
  return {
    localWorktreeGitOptions,
    registeredWorktrees
  }
}
