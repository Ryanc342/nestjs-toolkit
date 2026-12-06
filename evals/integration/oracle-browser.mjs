import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

async function startNext(root, require, api) {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "web",
    "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ORDERS_API_URL: api, NEXT_TELEMETRY_DISABLED: "1" }
  });
  let diagnostics = "";
  const capture = chunk => { diagnostics = (diagnostics + chunk).slice(-8000); };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  const done = once(child, "exit");
  const url = `http://127.0.0.1:${port}/dispatch`;
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    const killed = new AbortController();
    try {
      await Promise.race([done, delay(6000, undefined, { signal: killed.signal }).then(() => child.kill("SIGKILL"))]);
      await done;
    } finally { killed.abort(); }
  };
  try {
    for (let i = 0; i < 40; i++) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (response) {
        await response.body?.cancel();
        if (response.ok) return { url, stop };
        throw new Error(`Next returned HTTP ${response.status}\n${diagnostics}`);
      }
      await delay(300);
    }
    throw new Error(`Next failed to become ready\n${diagnostics}`);
  } catch (error) { await stop(); throw error; }
}

export async function runBrowserChecks({ root, require, api, playwright, chrome, variant }) {
  const server = await startNext(root, require, api);
  let browser;
  try {
    browser = await playwright.chromium.launch({ executablePath: chrome, headless: true });
    const page = await browser.newPage({ viewport: { width: 320, height: 740 } });
    await page.goto(server.url);
    const list = page.getByRole("list", { name: "Dispatch orders" });
    const ids = list.getByRole("link");
    const count = page.getByRole("status").filter({ hasText: "visible" });
    const filter = page.getByText("Scheduled only", { exact: true });
    await filter.waitFor();
    assert.deepEqual(await ids.allTextContents(), ["q1", "s1", "c1"]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false);
    // Pointer activation first ensures that the client view hydrated before probing keyboard input.
    await filter.click();
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent === "1 visible");
    assert.deepEqual(await ids.allTextContents(), ["s1"]);
    await filter.click();
    await count.filter({ hasText: "3 visible" }).waitFor();

    // A new document resets the browser's sequential focus starting point.
    await page.goto(server.url + "?interaction=keyboard");
    await filter.waitFor();
    let reachable = false;
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press("Tab");
      reachable = await filter.evaluate(el => el === document.activeElement);
      if (reachable) break;
    }
    assert.equal(reachable, variant === "clean");
    if (reachable) {
      await page.keyboard.press("Enter");
      await count.filter({ hasText: "1 visible" }).waitFor();
      assert.deepEqual(await ids.allTextContents(), ["s1"]);
      assert.equal(await filter.getAttribute("aria-pressed"), "true");
      assert.equal(await filter.evaluate(el => el === document.activeElement), true);
      await page.keyboard.press("Space");
      await count.filter({ hasText: "3 visible" }).waitFor();
      assert.equal(await filter.getAttribute("aria-pressed"), "false");
      assert.equal(await filter.evaluate(el => el === document.activeElement), true);
    }
    return { chromium: browser.version(), width: 320, horizontalOverflow: overflow,
      pointerFilter: true, keyboardReachable: reachable,
      keyboardEnterAndSpace: reachable ? "passed" : "unreachable", focusRetained: reachable ? true : null };
  } finally {
    try { await browser?.close(); } finally { await server.stop(); }
  }
}
