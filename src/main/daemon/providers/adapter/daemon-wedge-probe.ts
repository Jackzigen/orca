import { DAEMON_UNAVAILABLE_RECONNECT_MESSAGE } from '../../protocol/daemon-errors'
import { isDaemonGoneError } from '../../endpoint/identity/daemon-endpoint-errors'

// A probe timeout well under the 30s request timeout still proves the daemon is answering.
const WEDGE_PROBE_TIMEOUT_MS = 2000

type ProbeClient = {
  isConnected: () => boolean
  request: (type: string, payload: unknown, timeoutMs?: number) => Promise<unknown>
}

/**
 * Whether `err` must be surfaced without a respawn attempt. Errors that do not name a lost
 * daemon never respawn. A matched request/cancel timeout pair names the connection gone while
 * one request stalls, so a cheap probe on the same connection must first go unanswered before
 * the connection every other session shares may be dropped (#78227); a truly wedged daemon
 * (#38645) loses the probe too and is still replaced.
 */
export async function errorForbidsRespawn(
  client: ProbeClient,
  err: unknown,
  respawnAdoptionClosed: boolean,
  hasRespawnFn: boolean
): Promise<boolean> {
  if (respawnAdoptionClosed || !hasRespawnFn || !isDaemonGoneError(err)) {
    return true
  }
  if (!(err instanceof Error) || err.message !== DAEMON_UNAVAILABLE_RECONNECT_MESSAGE) {
    return false
  }
  if (!client.isConnected()) {
    return false
  }
  try {
    await client.request('listSessions', undefined, WEDGE_PROBE_TIMEOUT_MS)
    return true
  } catch {
    return false
  }
}
