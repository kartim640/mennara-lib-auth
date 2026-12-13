import { isBrowserAccountsResponse, type BrowserAccountsResponse } from "./identity/browser-accounts"

// Identity's read-only list of the accounts remembered in this browser (AS-14, RA-16).
export const BROWSER_ACCOUNTS_PATH = "/api/v1/auth/browser-accounts"
// The app backend's account switch route (Mennara app-auth SDK).
export const DEFAULT_SWITCH_ACCOUNT_PATH = "/api/auth/switch-account"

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
