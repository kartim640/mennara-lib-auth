export const DEFAULT_SESSION_CHECK_INTERVAL_MS = 60_000

export interface SessionLivenessOptions {
  // Asks the app's server whether this tab's session is still signed in.
  // Resolve true while it is, false once it has ended. A rejection (network
  // error, outage) is not an answer: the tab stays as it is until the next check.
  check: () => Promise<boolean>
  // Runs once when the session has ended: stop requests, clear the account's
  // cached data and show a sign-in-required state (rule SO-17).
  onEnded: () => void
  // How often to check while the tab is visible. Default 60 seconds.
  intervalMs?: number
}

/**
 * Re-checks a tab's session when the tab becomes visible, when it gains focus,
 * and every `intervalMs` while it stays visible (rule SO-17). Never runs two
 * checks at once and never retries in a loop. Returns a function that stops
 * watching; watching also stops after `onEnded`.
 */
export function watchSessionLiveness(options: SessionLivenessOptions): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {}

  let stopped = false
  let running = false

  const run = () => {
    if (stopped || running || document.visibilityState !== "visible") return
    running = true
    options.check().then(
      (signedIn) => {
        running = false
        if (!signedIn && !stopped) {
          stop()
          options.onEnded()
        }
      },
      () => {
        running = false
      },
    )
  }
  const onVisibility = () => {
    if (document.visibilityState === "visible") run()
  }

  const timer = window.setInterval(run, options.intervalMs ?? DEFAULT_SESSION_CHECK_INTERVAL_MS)
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("focus", run)
  window.addEventListener("pageshow", run)

  function stop() {
    if (stopped) return
    stopped = true
    window.clearInterval(timer)
    document.removeEventListener("visibilitychange", onVisibility)
    window.removeEventListener("focus", run)
    window.removeEventListener("pageshow", run)
  }
  return stop
}
