import { afterEach, describe, expect, it, vi } from "vitest"

import { loadRememberedAccounts, otherRememberedAccounts, switchAppAccount, type BrowserAccountsResponse } from "../src"

const state: BrowserAccountsResponse = {
  selection_version: 3,
  csrf_token: null,
  current_account: {
    public_account_id: "acct-a",
    display_name: "Asha",
    email_hint: "a***@example.com",
    state: "authenticated",
    current: true,
  },
  accounts: [
    { public_account_id: "acct-a", display_name: "Asha", email_hint: "a***@example.com", state: "authenticated", current: true },
    { public_account_id: "acct-b", display_name: "Bala", email_hint: "b***@example.com", state: "authenticated", current: false },
    { public_account_id: "acct-c", display_name: null, email_hint: "c***@example.com", state: "sign_in_required", current: false },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ""
})

describe("otherRememberedAccounts", () => {
  it("lists every account except the current one, for the profile menu", () => {
    expect(otherRememberedAccounts(state)).toEqual([
      { id: "acct-b", name: "Bala", email: "b***@example.com", signInRequired: false },
      { id: "acct-c", name: null, email: "c***@example.com", signInRequired: true },
    ])
  })

  it("ID-15: hides the account Identity marks for this app, not the portal's", () => {
    const forApp: BrowserAccountsResponse = {
      ...state,
      accounts: state.accounts.map((account) => ({ ...account, app_current: account.public_account_id === "acct-b" })),
    }
    expect(otherRememberedAccounts(forApp).map((option) => option.id)).toEqual(["acct-a", "acct-c"])
  })

  it("lists nothing when the list is not loaded", () => {
    expect(otherRememberedAccounts(null)).toEqual([])
  })
})

describe("loadRememberedAccounts", () => {
  it("reads Identity's list with the browser's Identity cookie", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(state), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(loadRememberedAccounts({ identityUrl: "https://identity.example.test" })).resolves.toEqual(state)
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(url.toString()).toBe("https://identity.example.test/api/v1/auth/browser-accounts")
    expect(init.credentials).toBe("include")
    expect(init.cache).toBe("no-store")
  })

  it("ID-15: asks Identity to mark this app's account", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(state), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await loadRememberedAccounts({ identityUrl: "https://identity.example.test", clientId: "mennara-space" })
    const [url] = fetchMock.mock.calls[0] as [URL]
    expect(url.toString()).toBe("https://identity.example.test/api/v1/auth/browser-accounts?client_id=mennara-space")
  })

  it("rejects an error status and a malformed body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })))
    await expect(loadRememberedAccounts({ identityUrl: "https://identity.example.test" })).rejects.toThrow("401")

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ accounts: "x" }), { status: 200 })))
    await expect(loadRememberedAccounts({ identityUrl: "https://identity.example.test" })).rejects.toThrow("not valid")
  })
})

describe("switchAppAccount", () => {
  it("posts to the app's own switch route with the chosen account", () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {})

    switchAppAccount({ accountId: "acct-b", returnTo: "/files?x=1" })

    const form = document.querySelector("form")
    expect(form?.method).toBe("post")
    expect(form?.getAttribute("action")).toBe("/api/auth/switch-account?account=acct-b&return_to=%2Ffiles%3Fx%3D1")
    expect(submit).toHaveBeenCalledOnce()
  })

  it("refuses a switch route on another origin", () => {
    expect(() => switchAppAccount({ accountId: "acct-b", action: "https://evil.example.test/switch" })).toThrow("origin")
    expect(document.querySelector("form")).toBeNull()
  })
})

describe("Manage Accounts opened from an app (RA-23 to RA-25)", () => {
  // A fresh module is a fresh page: openChosenAccount remembers that this page is leaving.
  async function loadPage(path: string) {
    vi.resetModules()
    window.history.replaceState(null, "", path)
    document.body.innerHTML = ""
    return import("../src")
  }

  async function openFromThisTab() {
    const { openManageAccounts } = await loadPage("/")
    const assign = vi.fn()
    vi.stubGlobal("location", { origin: window.location.origin, assign })
    openManageAccounts({ accountUrl: "https://account.example.test", clientId: "expense", returnTo: "/bills" })
    vi.unstubAllGlobals()
    return new URL(assign.mock.calls[0]?.[0] as string)
  }

  const submitted = () => vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(() => {})

  afterEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState(null, "", "/")
  })

  it("sends the app's client and its own address", async () => {
    const url = await openFromThisTab()
    expect(url.origin + url.pathname).toBe("https://account.example.test/accounts")
    expect(url.searchParams.get("client_id")).toBe("expense")
    expect(url.searchParams.get("return_to")).toBe(`${window.location.origin}/bills`)
  })

  it("starts one sign-in for the chosen account and cleans the address", async () => {
    const submit = submitted()
    await openFromThisTab()
    const { openChosenAccount } = await loadPage("/bills?tab=due&mennara_account=acct-b")

    expect(openChosenAccount({ returnTo: "/" })).toBe(true)
    expect(openChosenAccount({ returnTo: "/" })).toBe(true)

    expect(submit).toHaveBeenCalledOnce()
    expect(document.querySelector("form")?.getAttribute("action")).toBe(
      "/api/auth/switch-account?account=acct-b&return_to=%2F",
    )
    expect(window.location.pathname + window.location.search).toBe("/bills?tab=due")
  })

  it("ignores a choice in a tab that did not open Manage Accounts", async () => {
    const submit = submitted()
    const { openChosenAccount } = await loadPage("/?mennara_account=acct-b")

    expect(openChosenAccount()).toBe(false)
    expect(submit).not.toHaveBeenCalled()
    expect(window.location.search).toBe("")
  })

  it("forgets that it opened Manage Accounts once the person is back", async () => {
    const submit = submitted()
    await openFromThisTab()
    expect((await loadPage("/")).openChosenAccount()).toBe(false)
    expect((await loadPage("/?mennara_account=acct-b")).openChosenAccount()).toBe(false)
    expect(submit).not.toHaveBeenCalled()
  })
})
