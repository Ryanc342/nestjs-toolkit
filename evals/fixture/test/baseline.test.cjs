const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createApp } = require("../dist/api/app");
const { CancellationJob } = require("../dist/api/jobs/jobs.module");
const { dispatchRow } = require("../dist/integrations/dispatch-export");

test("queued order can be cancelled over HTTP, with existing public fields", async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const url = (await app.getUrl()) + "/orders/q1";
  const before = await (await fetch(url)).json();
  assert.equal(before.canCancel, true);
  assert.equal(dispatchRow(before), "q1,queued");
  const response = await fetch(url + "/cancel", { method: "POST" });
  assert.equal(response.status, 200);
  const after = await response.json();
  assert.equal(after.status, "cancelled");
  assert.equal(after.canCancel, false);
  assert.equal(Object.hasOwn(after, "dispatchNote"), false);
});

test("job skips a completed order", async (t) => {
  const app = await createApp();
  t.after(() => app.close());
  await app.init();
  assert.equal(app.get(CancellationJob).handle({ orderId: "c1" }), "skipped");
});
