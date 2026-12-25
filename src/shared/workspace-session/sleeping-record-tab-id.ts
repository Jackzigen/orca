import type { SleepingAgentSessionRecord } from '../agent-session/lifecycle/agent-session-resume'
import { parseLegacyNumericPaneKey, parsePaneKey } from '../workspace-layout/stable-pane-id'

/** The record's tab: explicit, stable pane prefix, or legacy numeric prefix; null when unkeyed. */
export function getSleepingRecordTabIdShared(record: SleepingAgentSessionRecord): string | null {
  return (
    record.tabId ??
    parsePaneKey(record.paneKey)?.tabId ??
    parseLegacyNumericPaneKey(record.paneKey)?.tabId ??
    null
  )
}
