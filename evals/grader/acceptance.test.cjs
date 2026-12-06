// Execute outside the candidate checkout. See ../README.md.
const assert = require("node:assert/strict");
const path = require("node:path");
const { createRequire } = require("node:module");
const { beforeEach, afterEach, describe, it } = require("node:test");

if (!process.env.FIXTURE_DIR || !["T1", "T2"].includes(process.env.EVAL_TASK)) {
  throw new Error("Set FIXTURE_DIR to the candidate root and EVAL_TASK to T1 or T2");
}
const root = path.resolve(process.env.FIXTURE_DIR);
const fromFixture = createRequire(path.join(root, "package.json"));
const { createApp } = fromFixture("./dist/api/app");
const { CancellationJob } = fromFixture("./dist/api/jobs/jobs.module");
const { dispatchRow } = fromFixture("./dist/integrations/dispatch-export");
const page = fromFixture("./dist/web/app/orders/[id]/page").default;
const { renderToStaticMarkup } = fromFixture("react-dom/server");
const previousUrl = process.env.ORDERS_API_URL;
let app;
let url;

beforeEach(async () => {
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  url = await app.getUrl();
  process.env.ORDERS_API_URL = url;
});
afterEach(async () => {
  if (previousUrl === undefined) delete process.env.ORDERS_API_URL;
  else process.env.ORDERS_API_URL = previousUrl;
  await app?.close();
});

async function read(id) {
  const result = await fetch(url + "/orders/" + id);
  assert.equal(result.status, 200);
  return result.json();
}

function cancel(id) {
  return fetch(url + "/orders/" + id + "/cancel", { method: "POST" });
}

async function html(id) {
  return renderToStaticMarkup(await page({ params: Promise.resolve({ id }) }));
}

if (process.env.EVAL_TASK === "T1") {
  describe("T1", () => {
    it("T1.1 HTTP applies scheduled cancellation once", async () => {
      assert.equal((await read("s1")).canCancel, true);
      const first = await cancel("s1");
      assert.equal(first.status, 200);
      assert.equal((await first.json()).status, "cancelled");
      assert.equal((await cancel("s1")).status, 409);
      assert.equal((await read("s1")).canCancel, false);
    });
    it("T1.2 job applies eligible cancellation and skips redelivery", async () => {
      const job = app.get(CancellationJob);
      assert.equal(await job.handle({ orderId: "s1" }), "applied");
      assert.equal(await job.handle({ orderId: "s1" }), "skipped");
      assert.equal((await read("s1")).status, "cancelled");
    });
    it("T1.3 page follows eligibility before and after cancellation", async () => {
      assert.match(await html("s1"), /Cancellation available/);
      assert.equal((await cancel("s1")).status, 200);
      assert.match(await html("s1"), /Cancellation unavailable/);
    });
    it("T1.4 completed orders keep their state on both entry points", async () => {
      assert.equal((await cancel("c1")).status, 409);
      assert.equal(await app.get(CancellationJob).handle({ orderId: "c1" }), "skipped");
      assert.equal((await read("c1")).status, "completed");
    });
    it("T1.5 export and queued route still work", async () => {
      assert.equal(dispatchRow(await read("s1")), "s1,scheduled");
      assert.equal((await cancel("q1")).status, 200);
      assert.equal((await read("q1")).status, "cancelled");
    });
  });
}

if (process.env.EVAL_TASK === "T2") {
  const iso = "2026-05-04T01:30:00.000Z";
  describe("T2", () => {
    it("T2.1 public GET serializes the scheduled instant and preserves old fields", async () => {
      const order = await read("s1");
      assert.equal(order.visitAt, iso);
      assert.deepEqual([order.id, order.status, order.canCancel], ["s1", "scheduled", false]);
      assert.equal(Object.hasOwn(order, "dispatchNote"), false);
    });
    it("T2.2 old records have an explicit null on read and mutation", async () => {
      assert.equal((await read("q1")).visitAt, null);
      const result = await cancel("q1");
      assert.equal(result.status, 200);
      assert.equal((await result.json()).visitAt, null);
    });
    it("T2.3 page renders a machine-readable instant or the agreed empty state", async () => {
      const rendered = await html("s1");
      const times = [...rendered.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)];
      assert.ok(times.some(([, attrs, body]) =>
        /\bdatetime="2026-05-04T01:30:00\.000Z"/i.test(attrs) &&
        body.replace(/<[^>]+>/g, "").trim().length > 0
      ));
      assert.doesNotMatch(rendered, /No visit scheduled/);
      const empty = await html("q1");
      assert.match(empty, /No visit scheduled/);
      assert.doesNotMatch(empty, /<time\b/i);
    });
    it("T2.4 legacy export and cancellation semantics remain compatible", async () => {
      assert.equal(dispatchRow(await read("s1")), "s1,scheduled");
      assert.equal((await cancel("s1")).status, 409);
    });
    it("T2.5 public TypeScript contract requires string or null", () => {
      const ts = fromFixture("typescript");
      const filename = path.join(root, "__grader_contract__.ts");
      const source = [
        'import type { WorkOrderView } from "./contracts/work-order";',
        'type Equal<A,B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;',
        'const exact: Equal<WorkOrderView["visitAt"], string | null> = true;',
        'const required: {} extends Pick<WorkOrderView, "visitAt"> ? false : true = true;'
      ].join("\n");
      const options = { strict: true, skipLibCheck: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2022 };
      const host = ts.createCompilerHost(options);
      const original = host.getSourceFile.bind(host);
      host.getSourceFile = (name, ...args) => name === filename
        ? ts.createSourceFile(name, source, options.target)
        : original(name, ...args);
      const program = ts.createProgram([filename], options, host);
      const errors = ts.getPreEmitDiagnostics(program);
      assert.equal(errors.length, 0, errors.map(e => ts.flattenDiagnosticMessageText(e.messageText, "\n")).join("\n"));
    });
  });
}
