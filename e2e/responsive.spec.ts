import { expect, test } from "@playwright/test";
import { seedAccount } from "./helpers";

// Every screen at phone, tablet and desktop widths, with a realistic account:
// some training in the past, a long break and one recent session. Fails when a
// page scrolls sideways or something sticks out of the screen.
// SCREENSHOTS_DIR=... also saves an image of each one.
const dir = process.env.SCREENSHOTS_DIR;

const WIDTHS = [320, 360, 390, 768, 1024, 1440];
// Three groups that run at the same time, each with its own account.
const GROUPS = [
  ["/", "/entrenar", "/semana", "/planes", "/rutinas", "/ejercicios"],
  ["/progreso", "/progreso?v=fuerza", "/progreso?v=cuerpo", "/progreso?v=historial", "/actividad", "/marcas"],
  ["/nutricion", "/coach", "/ajustes", "/bienvenida", "/privacidad", "sesión en curso"],
];

/** Things a person would see as broken at this width. */
function problems() {
  const vw = document.documentElement.clientWidth;
  const out: string[] = [];
  const name = (e: Element) => `<${e.tagName.toLowerCase()}> "${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50)}"`;
  if (document.documentElement.scrollWidth > vw + 1) out.push(`página ${document.documentElement.scrollWidth}px en ${vw}px`);
  const scrolls = (e: Element | null): boolean => !!e && e !== document.body && (/(auto|scroll|hidden|clip)/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
  for (const e of document.querySelectorAll("body *")) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || e.closest("svg, nextjs-portal, .sr-only, dialog:not([open])")) continue;
    const st = getComputedStyle(e);
    if (st.visibility === "hidden") continue;
    if ((r.right > vw + 1 || r.left < -1) && !scrolls(e.parentElement)) out.push(`se sale: ${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    if (e.matches("button, a, input:not([type=checkbox]):not([type=radio]), select") && r.height < 36 && !e.closest("p, li p") && st.position !== "absolute" && !(e.className + "").includes("sr-only") && !e.closest("label, figcaption")) out.push(`toque pequeño ${Math.round(r.width)}x${Math.round(r.height)}: ${name(e)}`);
    if (e.matches(".truncate") && e.scrollWidth > e.clientWidth + 1) out.push(`cortado: ${name(e)}`);
    if (e.matches("button, a") && !e.matches(".truncate") && e.scrollWidth > e.clientWidth + 2 && st.overflowX === "visible") out.push(`texto desborda botón: ${name(e)}`);
    if (e.children.length === 0 && e.textContent?.trim() && !scrolls(e)) {
      const range = document.createRange();
      range.selectNodeContents(e);
      const t = range.getBoundingClientRect();
      const box = e.closest(".glass, dialog, main")?.getBoundingClientRect();
      if (box && t.right > box.right + 1) out.push(`texto fuera de su tarjeta: ${name(e)}`);
    }
  }
  return [...new Set(out)];
}

const HARD = /^(página|se sale|texto)/;

test.describe.configure({ mode: "parallel" });

for (const [i, pages] of GROUPS.entries())
  test(`las pantallas caben en todos los anchos (${i + 1} de ${GROUPS.length})`, async ({ page }) => {
    await seedAccount(page);
    const all: string[] = [];
    for (const path of pages) {
      await page.setViewportSize({ width: 390, height: 844 });
      if (path.startsWith("/")) await page.goto(path);
      else {
        await page.goto("/entrenar");
        await page.getByRole("button", { name: /Iniciar Torso/ }).first().click();
        await page.getByLabel("Marcar serie 1 como hecha").first().click();
      }
      await expect(page.locator("h1").first()).toBeVisible();
      await page.waitForTimeout(500);
      await expect(page.getByText(/INFORME VIEJO|NOTA VIEJA/)).toHaveCount(0);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width < 700 ? 780 : 900 });
        await page.waitForTimeout(150);
        for (const p of await page.evaluate(problems)) all.push(`${path} @${width}: ${p}`);
        if (dir && [320, 390, 768, 1440].includes(width)) await page.screenshot({ path: `${dir}/${path.replace(/\W+/g, "-").replace(/^-/, "") || "hoy"}-${width}.png`, fullPage: true });
      }
    }
    if (all.length) console.log(all.join("\n"));
    expect(all.filter((p) => HARD.test(p.split(": ").slice(1).join(": ")))).toEqual([]);
  });

test("salir de una pantalla con una ventana abierta no bloquea la app", async ({ page }) => {
  await seedAccount(page);
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await page.getByRole("button", { name: "Añadir bloque el jueves" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Registrar peso" }).click();
  await expect(page.getByRole("heading", { name: "Registrar peso" })).toBeVisible();
});

test("lo viejo no se presenta como actual", async ({ page }) => {
  await seedAccount(page);
  await expect(page.getByText(/Volviste después de/)).toBeVisible();
  await page.goto("/coach");
  await expect(page.getByRole("button", { name: "¿Cómo retomo después de la pausa?" })).toBeVisible();
  await page.getByRole("tab", { name: "Informe" }).click();
  await expect(page.getByText("Sin informe reciente")).toBeVisible();
  await expect(page.getByText(/INFORME VIEJO/)).toBeHidden();
  await page.getByText("Informes anteriores").click();
  await expect(page.getByText(/INFORME VIEJO/)).toBeVisible();
});
