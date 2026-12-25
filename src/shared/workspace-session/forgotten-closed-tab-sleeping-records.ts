import {
  CLOSED_TERMINAL_TAB_TOMBSTONE_TTL_MS,
  type ClosedTerminalTabTombstonesByTabId
} from '../workspace-layout/terminal-surfaces/closed-terminal-tab-tombstones'
import type { WorkspaceSessionState } from './workspace-session-state-types'
import { getSleepingRecordTabIdShared } from './sleeping-record-tab-id'

/**
 * A close we no longer remember (tombstone evicted by the 500 cap or expired by TTL) cannot keep a
 * closed tab closed, so the resume sweep reopens the tab's stranded sleeping record on every open
 * (stablyai/orca#82337). A record with no tombstone left, whose tab exists in no workspace and that
 * predates the oldest close we still remember, belongs to such a forgotten close; anything newer is
 * an interrupted session without evidence of a close and stays resumable. Tab ids are global: a
 * record's worktreeId can be stale, so "listed" is checked across every workspace.
 */
export function dropForgottenClosedTabSleepingRecords(
  session: WorkspaceSessionState,
  now = Date.now()
): WorkspaceSessionState {
  const tombstones: ClosedTerminalTabTombstonesByTabId | undefined =
    session.closedTerminalTabTombstonesByTabId
  const records = session.sleepingAgentSessionsByPaneKey
  if (!records) {
    return session
  }
  const rememberedCloses: number[] = []
  for (const tombstone of Object.values(tombstones ?? {})) {
    if (now - tombstone.closedAt <= CLOSED_TERMINAL_TAB_TOMBSTONE_TTL_MS) {
      rememberedCloses.push(tombstone.closedAt)
    }
  }
  const oldestRememberedClose = rememberedCloses.length
    ? Math.min(...rememberedCloses)
    : now - CLOSED_TERMINAL_TAB_TOMBSTONE_TTL_MS
  const listedTabIds = new Set<string>()
  for (const tabs of Object.values(session.tabsByWorktree ?? {})) {
    for (const tab of tabs) {
      listedTabIds.add(tab.id)
    }
  }
  for (const tabs of Object.values(session.unifiedTabs ?? {})) {
    for (const tab of tabs) {
      if (tab.contentType === 'terminal') {
        listedTabIds.add(tab.id)
        if (tab.entityId) {
          listedTabIds.add(tab.entityId)
        }
      }
    }
  }
  let next: Record<string, (typeof records)[string]> | undefined
  for (const [paneKey, record] of Object.entries(records)) {
    const tabId = getSleepingRecordTabIdShared(record)
    if (
      tabId === null ||
      listedTabIds.has(tabId) ||
      // A tombstone still remembers this tab's close; the normal close/sweep paths govern it.
      Object.hasOwn(tombstones ?? {}, tabId) ||
      record.capturedAt >= oldestRememberedClose
    ) {
      continue
    }
    next ??= { ...records }
    delete next[paneKey]
  }
  return next ? { ...session, sleepingAgentSessionsByPaneKey: next } : session
}
