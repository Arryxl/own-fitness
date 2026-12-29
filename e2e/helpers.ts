import { expect, type Page } from "@playwright/test";

/** Signs in a brand-new test account (the server only allows this with AUTH_DEV=1). Returns its uid. */
export async function signInAs(page: Page, name: string): Promise<string> {
  await page.goto("/login");
  const uid = await page.evaluate(
    async ([email, name]) => {
      const res = await fetch("/api/auth/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, name }) });
      return ((await res.json()) as { uid: string }).uid;
    },
    [`${name.toLowerCase()}-${Date.now()}@example.com`, name],
  );
  expect(uid).toBeTruthy();
  await page.goto("/");
  await expect(page.getByText(/Paso 1 de 6/)).toBeVisible();
  return uid;
}

/** What the server still stores about an account. */
export async function remains(page: Page, uid: string): Promise<{ users: number; docs: number; sessions: number }> {
  return (await (await page.request.get(`/api/auth/dev?uid=${uid}`)).json()) as { users: number; docs: number; sessions: number };
}
