import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./helpers";

// "Mi semana": extra blocks by hand and through the coach (fake AI running the
// real propose_week_block tool against the real database). Set SCREENSHOTS_DIR to
// also save screenshots of each step.
const dir = process.env.SCREENSHOTS_DIR;

async function signUpWithPlan(page: Page) {
  await signInAs(page, "Juan");
  await page.getByLabel("Entiendo y acepto el aviso de salud.").check();
  await page.getByRole("checkbox", { name: /política de privacidad/ }).check();
  const next = () => page.getByRole("button", { name: /Siguiente|Ver rutinas recomendadas/ }).click();
  await next();
  await page.getByLabel("Fecha de nacimiento").fill("1996-04-12");
  await page.getByRole("button", { name: "Hombre" }).click();
  await page.getByLabel("Estatura (cm)").fill("175");
  await page.getByLabel("Peso (kg)").fill("88");
  await next();
  await page.getByRole("button", { name: /^Crecer/ }).click();
  await page.getByRole("button", { name: "Principiante" }).click();
  for (const d of ["lunes", "miércoles", "viernes"]) await page.getByRole("button", { name: d, exact: true }).click();
  await next();
  await next(); // gym
  await next(); // food
  await page.getByLabel("Acepto usar el coach de IA con mis datos").check({ force: true });
  await next();
  await page.locator("section", { hasText: "Recomendadas para ti" }).getByRole("button", { name: "Usar esta rutina" }).first().click();
  await page.getByRole("button", { name: "Crear mi plan" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
}

test("mi semana: bloque a mano y bloque propuesto por el coach", async ({ page }) => {
  const shot = async (name: string) => {
    if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  };
  await signUpWithPlan(page);

  await page.goto("/semana");
  const day = (name: string) => page.getByRole("listitem", { name, exact: true });
  await expect(day("lunes").getByText("Torso A + pierna")).toBeVisible();
  await expect(day("martes").getByText("Descanso")).toBeVisible();
  await page.waitForTimeout(800);
  // No sideways scrolling on a phone (a wide page also pushes sheets off-screen).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await shot("semana-01");

  // 1) By hand: core at home on Tuesday from a preset.
  await page.getByRole("button", { name: "Añadir bloque el martes" }).click();
  await page.getByRole("button", { name: /Core en casa/ }).click();
  await expect(page.getByRole("heading", { name: "Nuevo bloque" })).toBeVisible();
  await shot("semana-02-editor");
  await page.getByRole("button", { name: "Añadir al plan" }).click();
  await expect(day("martes").getByText("Core en casa")).toBeVisible();
  await expect(day("martes").getByText(/^Extra/)).toBeVisible();

  // 2) Through the coach: ask about Thursday, approve the proposal.
  await page.getByRole("button", { name: "Añadir bloque el jueves" }).click();
  await page.getByRole("link", { name: /Preguntarle al coach/ }).click();
  const input = page.getByLabel("Mensaje para el coach");
  await expect(page.getByText("Hablando del jueves")).toBeVisible();
  const send = page.getByRole("button", { name: "Enviar" });
  // In dev the page may reload once while it compiles and drop what was typed.
  await expect(async () => {
    await input.fill("Para el jueves: quiero bajar la barriga, ¿me conviene hacer abdomen en casa?");
    await expect(send).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await send.click();
  await expect(page.getByText(/te propuse un bloque de core en casa/)).toBeVisible();
  const proposal = page.locator("#propuestas");
  await expect(proposal.getByText("Core en casa para complementar tu plan")).toBeVisible();
  await expect(proposal.getByText(/jueves/)).toBeVisible();
  await shot("semana-03-propuesta");
  await proposal.getByRole("button", { name: "Aplicar" }).click();
  await expect(proposal).toHaveCount(0);
  await page.goto("/semana");
  await expect(day("jueves").getByText("Core en casa")).toBeVisible();

  await shot("semana-04-final");

  // 3) Extra blocks don't change the sessions planned for the week.
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Días de esta semana" }).getByRole("listitem")).toHaveCount(7);
  await shot("semana-05-hoy");
  await page.goto("/semana");

  // 4) Edit and remove a block.
  await day("martes")
    .getByRole("button", { name: /Core en casa/ })
    .click();
  await page.getByRole("button", { name: "Quitar" }).last().click();
  await page.getByRole("button", { name: "¿Seguro?" }).click();
  await expect(day("martes").getByText("Descanso")).toBeVisible();
});
