import { describe, expect, it } from 'vitest'
import { OrchestrationDb } from '../orchestration-db'
import { toSqliteUtcTimestamp } from '../utc-timestamp'
import { WORKER_AUTO_CLOSE_GRACE_MS } from '../../../../../shared/orchestration/workers/worker-auto-close'

const PANE = 'tab-recheck:11111111-1111-4111-8111-111111111111'

function seedSettledArmedWorker(db: OrchestrationDb, dispatchId: string): void {
  db.db
    .prepare(`INSERT INTO worker_dispatches (dispatch_id, state) VALUES (?, 'succeeded')`)
    .run(dispatchId)
  db.createWorkerTerminalResourceStatement({
    dispatchId,
    worktreeId: 'wt-1',
    terminalHandle: `term-${dispatchId}`,
    paneKey: PANE,
    processIncarnation: `pty-${dispatchId}:inc`,
    ownership: 'owned'
  })
  db.armWorkerTerminalAutoReleaseStatement(dispatchId, 1_000_000)
}

/** A turn signal that outlives its worker must never park the automatic close past every check. */
describe('suspended auto-release re-check', () => {
  it('slides the deadline of a due worker still seen in turn instead of clearing it', () => {
    const db = new OrchestrationDb(':memory:')
    try {
      seedSettledArmedWorker(db, 'ctx-slide')
      const claimed = db.claimDueWorkerTerminalAutoReleases(1_000_000_000, () => true)
      expect(claimed).toBe(0)
      const row = db.getWorkerTerminalResourceByOwner('ctx-slide')
      expect(row?.auto_release_at).toBe(
        toSqliteUtcTimestamp(1_000_000_000 + WORKER_AUTO_CLOSE_GRACE_MS)
      )
      expect(row?.release_state).toBe('not_requested')
    } finally {
      db.close()
    }
  })

  it('re-arms a suspended worker whose turn signal is gone and claims it in the same pass', () => {
    const db = new OrchestrationDb(':memory:')
    try {
      seedSettledArmedWorker(db, 'ctx-rearm')
      db.suspendWorkerTerminalAutoRelease(PANE)
      expect(db.getWorkerTerminalResourceByOwner('ctx-rearm')?.auto_release_at).toBeNull()

      expect(db.restartSuspendedWorkerTerminalAutoReleases(2_000_000_000, () => false)).toBe(1)
      expect(db.getWorkerTerminalResourceByOwner('ctx-rearm')?.auto_release_at).toBe(
        toSqliteUtcTimestamp(2_000_000_000)
      )
      expect(db.claimDueWorkerTerminalAutoReleases(2_000_000_000, () => false)).toBe(1)
      expect(db.getWorkerTerminalResourceByOwner('ctx-rearm')?.release_state).toBe('requested')
    } finally {
      db.close()
    }
  })

  it('leaves a suspended worker parked while its signal still says in turn', () => {
    const db = new OrchestrationDb(':memory:')
    try {
      seedSettledArmedWorker(db, 'ctx-hold')
      db.suspendWorkerTerminalAutoRelease(PANE)
      expect(db.restartSuspendedWorkerTerminalAutoReleases(2_000_000_000, () => true)).toBe(0)
      expect(db.getWorkerTerminalResourceByOwner('ctx-hold')?.auto_release_at).toBeNull()
      expect(db.getWorkerTerminalResourceByOwner('ctx-hold')?.release_state).toBe('not_requested')
    } finally {
      db.close()
    }
  })
})
