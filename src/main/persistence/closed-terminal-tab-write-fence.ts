import { hasClosedTerminalTabRecord } from '../../shared/workspace-layout/terminal-surfaces/closed-terminal-tab-tombstones'
import {
  closeTerminalTabInWorkspaceSession,
  workspaceSessionListsTerminalTab
} from '../../shared/workspace-session/workspace-session-terminal-tab-close'
import { dropForgottenClosedTabSleepingRecords } from '../../shared/workspace-session/forgotten-closed-tab-sleeping-records'
import type { WorkspaceSessionState } from '../../shared/workspace-session/workspace-session-state-types'

/** Suppress recorded closes across all writers until TTL expiry; failed-close rollback bypasses the fence. `closedIn` collects the workspaces it closed a tab in. */
export function dropClosedTerminalTabs(
  session: WorkspaceSessionState,
  now = Date.now(),
  closedIn?: Set<string>
): WorkspaceSessionState {
  const records = session.closedTerminalTabTombstonesByTabId
  const withMaps = {
    ...session,
    tabsByWorktree: session.tabsByWorktree ?? {},
    terminalLayoutsByTabId: session.terminalLayoutsByTabId ?? {}
  }
  if (!records) {
    // Empty host slices may omit terminal maps; restore them only when a forgotten close left stale resume records behind (#82337).
    const pruned = dropForgottenClosedTabSleepingRecords(withMaps, now)
    return pruned === withMaps ? session : pruned
  }
  let next: WorkspaceSessionState = withMaps
  for (const [tabId, { worktreeId }] of Object.entries(records)) {
    if (
      hasClosedTerminalTabRecord(records, tabId, undefined, now) &&
      workspaceSessionListsTerminalTab(next, worktreeId, tabId)
    ) {
      next = closeTerminalTabInWorkspaceSession(next, worktreeId, tabId, { force: true }).session
      closedIn?.add(worktreeId)
    }
  }
  // A close the cap/TTL forgot cannot hold a tab closed forever; retire its stale resume records too (#82337).
  next = dropForgottenClosedTabSleepingRecords(next, now)
  // Keep sparse slices sparse when no tabs were dropped.
  return next === withMaps ? session : next
}
