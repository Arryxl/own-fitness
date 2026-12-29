// While an account is being deleted (and afterwards, until its token expires)
// the profile looks "missing" to every open tab. This mark, shared by all tabs
// of the browser, keeps onboarding from creating a new empty profile for it.
const KEY = "ironlog:deleted-account";

export function markAccountDeleted(uid: string): void {
  try {
    localStorage.setItem(KEY, uid);
  } catch {
    /* storage unavailable */
  }
}

export function unmarkAccountDeleted(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

export function isAccountDeleted(uid: string): boolean {
  try {
    return localStorage.getItem(KEY) === uid;
  } catch {
    return false;
  }
}
