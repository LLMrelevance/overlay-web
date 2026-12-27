/** Waits before each new try, in milliseconds. */
const WAITS = [700, 2_500]

/** No answer came back, so the server may or may not have got it. */
export function isConnectionLoss(reason: unknown): boolean {
  if (!(reason instanceof Error)) return false
  return reason.name === 'AbortError' || /network request failed|network connection was lost|aborted|timed out/i.test(reason.message)
}

/**
 * Sends a message, and again if the connection drops before the answer. Only for sends that carry a nonce: the server
 * saves a message with the same nonce once and starts one reply to it, however often it arrives.
 */
export async function sendAgain<T>(send: () => Promise<T>, wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })): Promise<T> {
  for (const ms of WAITS) {
    try {
      return await send()
    } catch (reason) {
      if (!isConnectionLoss(reason)) throw reason
      await wait(ms)
    }
  }
  return send()
}
