// A matched request/cancel timeout pair proves one stalled request, not a dead daemon (#78227):
// respawning on that evidence alone drops the connection every other session is using, so the
// wedged error must first lose a cheap probe on the same connection.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { DaemonPtyAdapter } from './daemon-pty-adapter'
import {
  DAEMON_UNAVAILABLE_RECONNECT_MESSAGE,
  DaemonRequestTimeoutError
} from '../../protocol/daemon-errors'

const wedgedError = () => new DaemonRequestTimeoutError(DAEMON_UNAVAILABLE_RECONNECT_MESSAGE)

function wedgeAdapter(probe: () => Promise<unknown>): {
  adapter: DaemonPtyAdapter
  respawns: string[]
  run: (fn: () => Promise<unknown>) => Promise<unknown>
} {
  const respawns: string[] = []
  const adapter = new DaemonPtyAdapter({
    socketPath: '/nonexistent',
    tokenPath: '/nonexistent',
    runtimeDir: '/nonexistent-runtime',
    packagedAppVersion: null,
    respawn: async (reason) => {
      respawns.push(reason)
    }
  })
  Object.assign(adapter, {
    ensureConnected: async () => {},
    client: {
      ensureConnected: async () => {},
      disconnect: () => {},
      isConnected: () => true,
      hasObservedAuthenticatedDisconnect: () => false,
      request: async (method: string) => {
        if (method !== 'listSessions') {
          throw wedgedError()
        }
        return probe()
      }
    }
  })
  const retryable = adapter as unknown as {
    withDaemonRetry: (fn: () => Promise<unknown>) => Promise<unknown>
  }
  return { adapter, respawns, run: (fn: () => Promise<unknown>) => retryable.withDaemonRetry(fn) }
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

it('keeps the shared connection when a wedged daemon still answers a cheap probe', async () => {
  const { respawns, run } = wedgeAdapter(async () => ({ sessions: [], liveRelays: 0 }))
  await expect(
    run(async () => {
      throw wedgedError()
    })
  ).rejects.toThrow(DAEMON_UNAVAILABLE_RECONNECT_MESSAGE)
  expect(respawns).toEqual([])
  expect(warn).not.toHaveBeenCalled()
})

it('respawns when the daemon cannot answer the probe either', async () => {
  const { respawns, run } = wedgeAdapter(async () => {
    throw new DaemonRequestTimeoutError('listSessions timed out')
  })
  await expect(
    run(async () => {
      throw wedgedError()
    })
  ).rejects.toThrow(DAEMON_UNAVAILABLE_RECONNECT_MESSAGE)
  expect(respawns).toEqual(['daemon_died'])
})

it('respawns a connection that is truly gone without probing', async () => {
  const { respawns, run } = wedgeAdapter(async () => {
    throw new Error('unreachable: probe must not run for a lost connection')
  })
  await expect(
    run(async () => {
      throw new DaemonRequestTimeoutError('Hello response timed out')
    })
  ).rejects.toThrow('Hello response timed out')
  expect(respawns).toEqual(['daemon_died'])
})
