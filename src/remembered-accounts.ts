import { isBrowserAccountsResponse, type BrowserAccountsResponse } from "./identity/browser-accounts"
import { getSafeReturnPath } from "./login-redirect"

// Identity's read-only list of the accounts remembered in this browser (AS-14, RA-16).
export const BROWSER_ACCOUNTS_PATH = "/api/v1/auth/browser-accounts"
// The app backend's account switch route (Mennara app-auth SDK).
export const DEFAULT_SWITCH_ACCOUNT_PATH = "/api/auth/switch-account"
// Added to the return address by Manage Accounts: the public_account_id chosen there (RA-24).
export const CHOSEN_ACCOUNT_PARAM = "mennara_account"
const MANAGE_ACCOUNTS_OPENED_KEY = "mennara.auth.manageAccountsOpened"

// One entry for the shared profile menu's "Other accounts" list.
export interface RememberedAccountOption {
  id: string
  name: string | null
  email: string | null
  signInRequired: boolean
}

export interface LoadRememberedAccountsOptions {
  // Identity's public origin, e.g. https://identity.mennara.com.
  identityUrl: string
  // The app's OAuth client ID: Identity then marks the account this app uses (ID-15).
  clientId?: string
  signal?: AbortSignal
}

/**
 * Reads the remembered-account list from Identity with the browser's Identity
 * cookie. The response holds no token; the page keeps it only while open.
 * The app's origin must be in Identity's CORS list.
 */
export async function loadRememberedAccounts(
  options: LoadRememberedAccountsOptions,
): Promise<BrowserAccountsResponse> {
  const url = new URL(BROWSER_ACCOUNTS_PATH, options.identityUrl)
  if (options.clientId) url.searchParams.set("client_id", options.clientId)
  const response = await fetch(url, {
    credentials: "include",
    cache: "no-store",
    headers: { accept: "application/json" },
    ...(options.signal ? { signal: options.signal } : {}),
  })
  if (!response.ok) throw new Error(`Remembered accounts unavailable (${response.status})`)
  const body: unknown = await response.json()
  if (!isBrowserAccountsResponse(body)) throw new Error("Remembered accounts response is not valid")
  return body
}

/**
 * The remembered accounts other than the one this app uses, shaped for the
 * shared profile menu. The app's account is never listed. It is the account
 * Identity marks for the app (ID-15, loaded with clientId); when none is
 * marked, the portal's current account.
 */
export function otherRememberedAccounts(
  state: BrowserAccountsResponse | null | undefined,
): RememberedAccountOption[] {
  if (!state) return []
  const appAccount = state.accounts.find((account) => account.app_current === true)
  const currentId = (appAccount ?? state.current_account)?.public_account_id ?? null
  return state.accounts
    .filter((account) => account.public_account_id !== currentId)
    .map((account) => ({
      id: account.public_account_id,
      name: account.display_name,
      email: account.email_hint,
      signInRequired: account.state !== "authenticated",
    }))
}

export interface SwitchAppAccountOptions {
  // public_account_id of the chosen account.
  accountId: string
  // Same-origin path to open after sign-in. Default "/".
  returnTo?: string
  // The app backend's switch route. Default DEFAULT_SWITCH_ACCOUNT_PATH.
  action?: string
}

/**
 * Starts the app's own sign-in for the chosen account (AS-15). Submits a
 * same-origin form POST, so the browser follows the redirect to Identity and
 * the app's session is replaced only after Identity returns that account.
 */
export function switchAppAccount(options: SwitchAppAccountOptions): void {
  const url = new URL(options.action ?? DEFAULT_SWITCH_ACCOUNT_PATH, window.location.origin)
  if (url.origin !== window.location.origin) throw new Error("The switch route must be on this app's origin")
  url.searchParams.set("account", options.accountId)
  url.searchParams.set("return_to", options.returnTo ?? "/")

  const form = document.createElement("form")
  form.method = "post"
  form.action = url.pathname + url.search
  form.hidden = true
  document.body.appendChild(form)
  form.submit()
}

export interface OpenManageAccountsOptions {
  // The Account portal's origin, e.g. https://account.mennara.com.
  accountUrl: string
  // The app's OAuth client ID. Identity checks the return address against it (RA-25).
  clientId: string
  // Same-origin path to come back to. Default "/".
  returnTo?: string
}

/** Opens Manage Accounts with a way back to this app (RA-23). */
export function openManageAccounts(options: OpenManageAccountsOptions): void {
  const returnTo = new URL(getSafeReturnPath(options.returnTo), window.location.origin)
  const url = new URL("/accounts", options.accountUrl)
  url.searchParams.set("client_id", options.clientId)
  url.searchParams.set("return_to", returnTo.toString())
  try {
    window.sessionStorage.setItem(MANAGE_ACCOUNTS_OPENED_KEY, "1")
  } catch {
    // Without storage the app opens unchanged after an account is chosen.
  }
  window.location.assign(url.toString())
}

function takeManageAccountsOpened(): boolean {
  try {
    const opened = window.sessionStorage.getItem(MANAGE_ACCOUNTS_OPENED_KEY) === "1"
    window.sessionStorage.removeItem(MANAGE_ACCOUNTS_OPENED_KEY)
    return opened
  } catch {
    return false
  }
}

// This page is leaving for the chosen account's sign-in. It lasts as long as the page, so a
// second call (React runs effects twice in development) does not start another sign-in.
let openingChosenAccount = false

/**
 * Call before the app checks its session. When the person chose an account in
 * Manage Accounts, starts the app's sign-in for it and returns true: the page
 * is leaving and must do nothing else. The choice counts only in the tab that
 * opened Manage Accounts, and only once (RA-25). Otherwise returns false.
 */
export function openChosenAccount(options: Omit<SwitchAppAccountOptions, "accountId"> = {}): boolean {
  if (openingChosenAccount) return true
  const opened = takeManageAccountsOpened()
  const url = new URL(window.location.href)
  const accountId = url.searchParams.get(CHOSEN_ACCOUNT_PARAM)
  if (accountId === null) return false

  url.searchParams.delete(CHOSEN_ACCOUNT_PARAM)
  window.history.replaceState(window.history.state, "", url)
  if (!opened || !accountId) return false

  openingChosenAccount = true
  // The browser's Back button may show this page again as it was left.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload()
  })
  switchAppAccount({ ...options, accountId })
  return true
}
