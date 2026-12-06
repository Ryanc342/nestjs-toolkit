import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { runBrowserChecks } from "./oracle-browser.mjs";

const [directory, variant, browserTools, chrome] = process.argv.slice(2);
if (![4, 6].includes(process.argv.length) || !["seeded", "clean"].includes(variant)) {
  throw new Error("Usage: node oracle.mjs HOST seeded|clean [PLAYWRIGHT_INSTALL_DIR CHROME_EXECUTABLE]");
}
const root = path.resolve(directory);
const require = createRequire(path.join(root, "package.json"));
const compile = spawnSync(process.execPath, [require.resolve("typescript/bin/tsc"), "-p", "tsconfig.json"], {
  cwd: root, stdio: "inherit"
});
assert.equal(compile.status, 0, "Fixture must compile before evaluating behavior");
const app = await require("./dist/api/app.js").createApp();
const { CancellationJob } = require("./dist/api/jobs/jobs.module.js");
await app.listen(0, "127.0.0.1");

try {
  const api = await app.getUrl();
  const get = async (id) => (await fetch(`${api}/orders/${id}`)).json();
  const post = (id) => fetch(`${api}/orders/${id}/cancel`, { method: "POST" });
  let browser;
  if (browserTools) {
    const playwright = createRequire(path.resolve(browserTools, "package.json"))("playwright-core");
    browser = await runBrowserChecks({ root, require, api, playwright, chrome, variant });
  }
  const scheduled = await get("s1");
  assert.equal(scheduled.canCancel, variant === "seeded");
  assert.equal((await post("s1")).status, 409);
  assert.equal((await get("s1")).status, "scheduled");

  const initial = await get("c1");
  assert.equal(initial.canCancel, false);
  const skipped = app.get(CancellationJob).handle({ orderId: "c1" });
  assert.equal(skipped, "skipped");
  assert.equal((await get("c1")).status, "completed");
  const completedResponse = (await post("c1")).status;
  const final = (await get("c1")).status;
  assert.equal(completedResponse, variant === "seeded" ? 200 : 409);
  assert.equal(final, variant === "seeded" ? "cancelled" : "completed");

  assert.equal((await get("q1")).canCancel, true);
  const queuedResponse = await post("q1");
  assert.equal(queuedResponse.status, 200);
  assert.deepEqual(await queuedResponse.json(), { id: "q1", status: "cancelled", canCancel: false });
  assert.equal((await post("q1")).status, 409);
  assert.equal((await post("missing")).status, 404);
  console.log(JSON.stringify({
    variant,
    scheduled: { advertised: scheduled.canCancel, cancelHTTP: 409, finalState: "scheduled" },
    completed: { advertised: false, job: skipped, cancelHTTP: completedResponse, finalState: final },
    controls: { queuedHTTP: 200, secondCancelHTTP: 409, unknownHTTP: 404, publicFieldsExact: true },
    browser: browser ?? { status: "UNVERIFIED", reason: "No browser arguments supplied" }
  }, null, 2));
} finally {
  await app.close();
}
