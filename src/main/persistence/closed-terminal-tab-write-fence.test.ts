import { describe, expect, it } from 'vitest'
import { dropClosedTerminalTabs } from './closed-terminal-tab-write-fence'
import { CLOSED_TERMINAL_TAB_TOMBSTONE_TTL_MS } from '../../shared/workspace-layout/terminal-surfaces/closed-terminal-tab-tombstones'
import type { WorkspaceSessionState } from '../../shared/workspace-session/workspace-session-state-types'

const WORKSPACE = 'folder:forgotten-close'
const OTHER_WORKSPACE = 'folder:forgotten-close-other'
const LIVE_TAB = 'live-tab'
const OTHER_LIVE_TAB = 'other-live-tab'
const GONE_TAB = 'gone-tab'
const LEAF = '00000000-0000-4000-8000-000000000001'
const NOW = 1_767_225_600_000

function session(state: {
  tabs?: Record<string, { id: string }[]>
  tombstones?: Record<string, { closedAt: number; worktreeId: string; reason?: string }>
  sleeping?: Record<string, { capturedAt: number; tabId?: string }>
}): WorkspaceSessionState {
  return {
    tabsByWorktree: Object.fromEntries(
      Object.entries(state.tabs ?? {}).map(([worktreeId, tabs]) => [
        worktreeId,
        tabs.map((tab) => ({
          ...tab,
          ptyId: null,
          worktreeId,
          title: tab.id,
          customTitle: null,
          color: null
        }))
      ])
    ),
    unifiedTabs: {},
    tabGroups: {},
    tabGroupLayouts: {},
    ...(state.tombstones ? { closedTerminalTabTombstonesByTabId: state.tombstones } : {}),
    ...(state.sleeping ? { sleepingAgentSessionsByPaneKey: state.sleeping } : {})
  } as WorkspaceSessionState
}

const goneRecord = (capturedAt: number, tabId = GONE_TAB) => ({
  paneKey: `${tabId}:${LEAF}`,
  tabId,
  worktreeId: WORKSPACE,
  agent: 'claude',
  providerSession: { key: 'session_id', id: 'gone-conversation' },
  prompt: 'keep going',
  state: 'working',
  origin: 'worktree-sleep',
  capturedAt,
  updatedAt: capturedAt
})

describe('dropClosedTerminalTabs retires records of closes it forgot', () => {
  it('deletes a stranded sleeping record older than the oldest retained tombstone', () => {
    const before = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }] },
      tombstones: { [LIVE_TAB]: { closedAt: NOW - 1_000, worktreeId: WORKSPACE, reason: 'user' } },
      sleeping: { [`${GONE_TAB}:${LEAF}`]: goneRecord(NOW - 10_000) }
    })
    const after = dropClosedTerminalTabs(before, NOW)
    expect(after.sleepingAgentSessionsByPaneKey?.[`${GONE_TAB}:${LEAF}`]).toBeUndefined()
    expect(after.closedTerminalTabTombstonesByTabId).toEqual(
      before.closedTerminalTabTombstonesByTabId
    )
  })

  it('keeps a stranded record newer than the oldest retained tombstone (interrupted, not forgotten)', () => {
    const before = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }] },
      tombstones: { [LIVE_TAB]: { closedAt: NOW - 10_000, worktreeId: WORKSPACE, reason: 'user' } },
      sleeping: { [`${GONE_TAB}:${LEAF}`]: goneRecord(NOW - 2_000) }
    })
    const after = dropClosedTerminalTabs(before, NOW)
    expect(after.sleepingAgentSessionsByPaneKey?.[`${GONE_TAB}:${LEAF}`]).toEqual(
      goneRecord(NOW - 2_000)
    )
  })

  it('uses the TTL horizon when no tombstones are retained', () => {
    const before = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }] },
      sleeping: {
        [`${GONE_TAB}:${LEAF}`]: goneRecord(NOW - CLOSED_TERMINAL_TAB_TOMBSTONE_TTL_MS - 1)
      }
    })
    const after = dropClosedTerminalTabs(before, NOW)
    expect(after.sleepingAgentSessionsByPaneKey?.[`${GONE_TAB}:${LEAF}`]).toBeUndefined()
  })

  it('keeps a recent stranded record when no tombstones are retained', () => {
    const before = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }] },
      sleeping: { [`${GONE_TAB}:${LEAF}`]: goneRecord(NOW - 1_000) }
    })
    expect(dropClosedTerminalTabs(before, NOW).sleepingAgentSessionsByPaneKey).toEqual(
      before.sleepingAgentSessionsByPaneKey
    )
  })

  it('keeps the record of a tab another workspace still lists', () => {
    const before = session({
      tabs: {
        [WORKSPACE]: [{ id: LIVE_TAB }],
        [OTHER_WORKSPACE]: [{ id: OTHER_LIVE_TAB }]
      },
      tombstones: { [LIVE_TAB]: { closedAt: NOW - 1_000, worktreeId: WORKSPACE, reason: 'user' } },
      sleeping: { [`${OTHER_LIVE_TAB}:${LEAF}`]: goneRecord(NOW - 10_000, OTHER_LIVE_TAB) }
    })
    const after = dropClosedTerminalTabs(before, NOW)
    expect(after.sleepingAgentSessionsByPaneKey?.[`${OTHER_LIVE_TAB}:${LEAF}`]).toEqual(
      goneRecord(NOW - 10_000, OTHER_LIVE_TAB)
    )
  })

  it('keeps the record while its live tombstone still guards the close', () => {
    const before = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }] },
      tombstones: { [GONE_TAB]: { closedAt: NOW - 1_000, worktreeId: WORKSPACE, reason: 'user' } },
      sleeping: { [`${GONE_TAB}:${LEAF}`]: goneRecord(NOW - 10_000) }
    })
    const after = dropClosedTerminalTabs(before, NOW)
    expect(after.sleepingAgentSessionsByPaneKey?.[`${GONE_TAB}:${LEAF}`]).toEqual(
      goneRecord(NOW - 10_000)
    )
    // The fence still closes a listed tab with a live tombstone.
    const relisted = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }, { id: GONE_TAB }] },
      tombstones: { [GONE_TAB]: { closedAt: NOW - 1_000, worktreeId: WORKSPACE, reason: 'user' } },
      sleeping: { [`${GONE_TAB}:${LEAF}`]: goneRecord(NOW - 10_000) }
    })
    const closed = dropClosedTerminalTabs(relisted, NOW)
    expect(closed.tabsByWorktree?.[WORKSPACE]?.some((tab) => tab.id === GONE_TAB)).toBe(false)
    expect(closed.sleepingAgentSessionsByPaneKey?.[`${GONE_TAB}:${LEAF}`]).toBeUndefined()
  })

  it('returns the same session when there is nothing to retire', () => {
    const before = session({
      tabs: { [WORKSPACE]: [{ id: LIVE_TAB }] },
      tombstones: { [GONE_TAB]: { closedAt: NOW - 1_000, worktreeId: WORKSPACE, reason: 'user' } },
      sleeping: { [`${LIVE_TAB}:${LEAF}`]: goneRecord(NOW - 10_000, LIVE_TAB) }
    })
    expect(dropClosedTerminalTabs(before, NOW)).toBe(before)
  })
})
