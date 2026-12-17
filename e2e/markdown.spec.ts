import { test, expect } from "@playwright/test";

function todayKey(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

test("a bare URL with underscores renders as one intact link", async ({ page }) => {
  const date = todayKey();
  const url = `https://example.com/e2e_${Date.now()}_file_name.pdf`;
  const res = await page.request.post(`/api/todos/day/${date}`, {
    data: { text: `Read ${url} and _note_ it` },
  });
  const { id } = (await res.json()) as { id: string };

  try {
    await page.goto("/");
    const row = page.locator(`[data-todo-id="${id}"]`).filter({ visible: true }).first();
    const link = row.getByRole("link");

    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", url);
    await expect(link).toHaveText(url);
    await expect(row.locator("em")).toHaveText("note");
  } finally {
    await page.request.delete(`/api/todos/${id}`, { data: { source: `day:${date}` } });
  }
});

test("emphasis around a bare URL wraps the link and hides its delimiters", async ({ page }) => {
  const date = todayKey();
  const url = `https://example.com/e2e_${Date.now()}_plan.pdf`;
  const res = await page.request.post(`/api/todos/day/${date}`, {
    data: { text: `Read **${url}** now` },
  });
  const { id } = (await res.json()) as { id: string };

  try {
    await page.goto("/");
    const row = page.locator(`[data-todo-id="${id}"]`).filter({ visible: true }).first();
    const link = row.locator("strong > a");

    await expect(link).toHaveAttribute("href", url);
    await expect(link).toHaveText(url);
    await expect(row).toContainText(`Read ${url} now`);
    await expect(row).not.toContainText("**");
  } finally {
    await page.request.delete(`/api/todos/${id}`, { data: { source: `day:${date}` } });
  }
});
