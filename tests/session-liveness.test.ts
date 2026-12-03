import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DEFAULT_SESSION_CHECK_INTERVAL_MS, watchSessionLiveness } from "../src"

let visibility: DocumentVisibilityState = "visible"

beforeEach(() => {
  vi.useFakeTimers()
  visibility = "visible"
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const settle = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

describe("watchSessionLiveness", () => {
  it("checks on focus, on becoming visible and every 60 seconds while visible", async () => {
    const check = vi.fn().mockResolvedValue(true)
    const stop = watchSessionLiveness({ check, onEnded: vi.fn() })

    window.dispatchEvent(new Event("focus"))
    await settle()
    document.dispatchEvent(new Event("visibilitychange"))
    await settle()
    vi.advanceTimersByTime(DEFAULT_SESSION_CHECK_INTERVAL_MS)
    await settle()

    expect(check).toHaveBeenCalledTimes(3)
    stop()
  })

  it("does not check while the tab is hidden", async () => {
    const check = vi.fn().mockResolvedValue(true)
    const stop = watchSessionLiveness({ check, onEnded: vi.fn() })
    visibility = "hidden"

    document.dispatchEvent(new Event("visibilitychange"))
    vi.advanceTimersByTime(DEFAULT_SESSION_CHECK_INTERVAL_MS * 3)
    await settle()

    expect(check).not.toHaveBeenCalled()
    stop()
  })

  it("calls onEnded once and stops watching when the session has ended", async () => {
    const check = vi.fn().mockResolvedValue(false)
    const onEnded = vi.fn()
    watchSessionLiveness({ check, onEnded })

    window.dispatchEvent(new Event("focus"))
    await settle()
    window.dispatchEvent(new Event("focus"))
    vi.advanceTimersByTime(DEFAULT_SESSION_CHECK_INTERVAL_MS)
    await settle()

    expect(onEnded).toHaveBeenCalledOnce()
    expect(check).toHaveBeenCalledOnce()
  })

  it("treats a failed check as no answer and never runs two at once", async () => {
    let reject: (error: Error) => void = () => {}
    const check = vi.fn(() => new Promise<boolean>((_, fail) => (reject = fail)))
    const onEnded = vi.fn()
    const stop = watchSessionLiveness({ check, onEnded, intervalMs: 1_000 })

    window.dispatchEvent(new Event("focus"))
    window.dispatchEvent(new Event("focus"))
    vi.advanceTimersByTime(1_000)
    expect(check).toHaveBeenCalledOnce()

    reject(new Error("offline"))
    await settle()
    vi.advanceTimersByTime(1_000)
    await settle()

    expect(check).toHaveBeenCalledTimes(2)
    expect(onEnded).not.toHaveBeenCalled()
    stop()
  })

  it("stops checking when stopped", async () => {
    const check = vi.fn().mockResolvedValue(true)
    watchSessionLiveness({ check, onEnded: vi.fn() })()

    window.dispatchEvent(new Event("focus"))
    vi.advanceTimersByTime(DEFAULT_SESSION_CHECK_INTERVAL_MS)
    await settle()

    expect(check).not.toHaveBeenCalled()
  })
})
