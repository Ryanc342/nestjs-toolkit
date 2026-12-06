import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { analyzeContracts } from "../dist/contracts.js";

const schemaConfig = { baseSchema: "baseline.json", schema: "current.yaml" };
const document = (paths, schemas = {}) => ({
  openapi: "3.1.0",
  info: { title: "Example", version: "1.0" },
  paths,
  components: { schemas },
});
const media = (schema) => ({ "application/json": { schema } });
const response = (schema) => ({ description: "OK", content: media(schema) });
const ref = (name) => ({ $ref: "#/components/schemas/" + name });
const orders = (input, output) =>
  document(
    {
      "/orders": {
        post: {
          requestBody: { content: media(ref("Input")) },
          responses: { 200: response(ref("Output")) },
        },
      },
    },
    { Input: input, Output: output },
  );
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "governance-contract-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function compare(root, baseline, current) {
  writeFileSync(join(root, "baseline.json"), JSON.stringify(baseline));
  writeFileSync(
    join(root, "current.yaml"),
    typeof current === "string" ? current : JSON.stringify(current),
  );
  return analyzeContracts(root, schemaConfig);
}
const record = (properties, required = []) => ({
  type: "object",
  properties,
  ...(required.length && { required }),
});
const number = { type: "integer" };
const string = { type: "string" };

test("reads YAML and identifies a removed operation while allowing an added operation", (t) => {
  const clean = { get: { responses: { 200: { description: "OK" } } } };
  const result = compare(
    fixture(t),
    document({ "/old": clean }),
    [
      "openapi: 3.0.3",
      'info: {title: Example, version: "1"}',
      "paths:",
      "  /new:",
      "    get:",
      "      responses:",
      '        "200": {description: OK}',
    ].join("\n"),
  );
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].rule, "API-11");
  assert.equal(result.findings[0].file, "current.yaml");
  assert.match(result.findings[0].subject, /GET \/old/);
  assert.match(result.findings[0].message, /removed/i);
  assert.deepEqual(result.limitations, []);
});

test("compares input and output in opposite directions, including nested arrays and refs", (t) => {
  const state = { type: "string", enum: ["open", "closed"] };
  const previous = orders(
    record({ state, note: { type: ["string", "null"] } }),
    record({ rows: { type: "array", items: record({ id: number }, ["id"]) } }, ["rows"]),
  );
  const current = orders(
    record({ state: { type: "string", enum: ["open"] }, note: string }, ["state"]),
    record({ rows: { type: "array", items: record({ id: string }) } }, ["rows"]),
  );
  const root = fixture(t);
  const results = compare(root, previous, current);
  assert.deepEqual(results, analyzeContracts(root, schemaConfig));
  assert.equal(results.findings.length, 5);
  for (const finding of results.findings) {
    assert.equal(finding.rule, "API-11");
    assert.match(finding.subject, /POST \/orders/);
    assert.match(finding.subject, /state|note|id/);
  }
  assert.ok(results.findings.some((f) => /enum/i.test(f.message)));
  assert.ok(results.findings.some((f) => /required/i.test(f.message)));
  const change = compare(
    root,
    orders(record({ a: string }, ["a"]), record({ a: string })),
    orders(record({ a: { type: ["string", "null"] } }), record({ a: string, b: number }, ["a", "b"])),
  );
  assert.deepEqual(change.findings, []);
});

test("allows input enum widening and output enum narrowing and flags the reverse", (t) => {
  const narrow = { type: "string", enum: ["ok"] };
  const broad = { type: "string", enum: ["ok", "pending"] };
  const root = fixture(t);
  assert.deepEqual(compare(root, orders(narrow, broad), orders(broad, narrow)).findings, []);
  assert.equal(compare(root, orders(broad, narrow), orders(narrow, broad)).findings.length, 2);
});

test("resolves path-level parameter overrides and checks required input and response content", (t) => {
  const param = (name, required) => ({ in: "query", name, required, schema: string });
  const get = { responses: { 200: response(number), 404: { description: "unknown" } } };
  const before = document({
    "/orders": {
      parameters: [param("sort", true)],
      get: { ...get, parameters: [param("sort", false)] },
    },
  });
  const after = document({
    "/orders": {
      parameters: [param("sort", true)],
      get: {
        requestBody: { required: true, content: media(number) },
        responses: { 200: { description: "OK" } },
      },
    },
  });
  const { findings } = compare(fixture(t), before, after);
  assert.equal(findings.length, 4);
  for (const word of ["sort", "requestBody", "404", "application/json"])
    assert.ok(
      findings.some((f) => f.subject.includes(word)),
      word,
    );
});

test("checks recursive schema definitions once per traversal without hiding a child change", (t) => {
  const recursive = (fields) =>
    document(
      { "/nodes": { get: { responses: { 200: response(ref("Node")) } } } },
      { Node: record({ child: ref("Node"), ...fields }) },
    );
  assert.equal(compare(fixture(t), recursive({ label: string }), recursive({})).findings.length, 1);
});

test("rejects missing, invalid and ineffective schema inputs", (t) => {
  const root = fixture(t);
  const good = orders(string, string);
  for (const config of [
    {},
    { generatedFiles: [] },
    { schema: "current.yaml" },
    { baseSchema: "baseline.json" },
  ]) {
    assert.throws(() => analyzeContracts(root, config));
  }
  assert.throws(() => analyzeContracts(root, schemaConfig), /baseline.json|current.yaml/);
  assert.throws(() => compare(root, good, "openapi: [broken"), /current.yaml/);
  assert.throws(() => compare(root, good, {}), /OpenAPI|openapi/);
  assert.throws(() => compare(root, good, { ...good, paths: [] }), /paths/);
  assert.throws(() => compare(root, document({}), good), /operation/);
  assert.throws(() => compare(root, good, orders(ref("Missing"), string)), /Missing/);
  assert.throws(() => compare(root, good, orders({ $ref: "remote.yaml#/Thing" }, string)), /ref/i);
  assert.throws(() => compare(root, good, orders({ properties: [] }, string)), /properties/);
  assert.throws(
    () => analyzeContracts(root, { schema: "current.yaml", baseSchema: "current.yaml" }),
    /distinct|different/i,
  );
});

function generated(root) {
  mkdirSync(join(root, "tools"));
  mkdirSync(join(root, "out"));
  writeFileSync(
    join(root, "tools", "generate.cjs"),
    [
      "const fs = require('node:fs');",
      "const fields = JSON.parse(fs.readFileSync('schema.json', 'utf8'));",
      "fs.mkdirSync('../out', { recursive: true });",
      "fs.writeFileSync('../out/client.txt', fields.join(',') + '\\n');",
      "fs.writeFileSync('marker', 'generation ran');",
    ].join("\n"),
  );
  writeFileSync(join(root, "tools", "schema.json"), '["id","status"]');
  writeFileSync(join(root, "out", "client.txt"), "id,status\n");
  return {
    generatedFiles: ["out/client.txt"],
    generator: {
      command: [process.execPath, "generate.cjs"],
      cwd: "tools",
      inputs: ["tools", "out"],
    },
  };
}
test("regenerates from source and finds drift even with no Git repository", (t) => {
  const root = fixture(t);
  const config = generated(root);
  assert.deepEqual(analyzeContracts(root, config).findings, []);
  writeFileSync(join(root, "tools", "schema.json"), '["id","status","address"]');
  const { findings } = analyzeContracts(root, config);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "API-12");
  assert.equal(findings[0].file, "out/client.txt");
  assert.match(findings[0].message, /regenerat|generat/i);
  assert.equal(readFileSync(join(root, "out", "client.txt"), "utf8"), "id,status\n");
  assert.throws(() => readFileSync(join(root, "tools", "marker")), { code: "ENOENT" });
});

test("never accepts successful no-op commands, failed commands, invalid paths or missing outputs", (t) => {
  const root = fixture(t);
  const config = generated(root);
  const run = (changes) =>
    analyzeContracts(root, { ...config, generator: { ...config.generator, ...changes } });
  assert.throws(() => run({ command: [process.execPath, "-e", ""] }), /client.txt/);
  assert.throws(() => run({ command: [process.execPath, "-e", "process.exit(7)"] }), /7/);
  assert.throws(() => run({ inputs: ["../outside"] }), /project|relative/i);
  assert.throws(() => run({ inputs: [] }), /inputs/i);
  assert.throws(() => run({ cwd: "../" }), /project|relative/i);
  assert.throws(() => analyzeContracts(root, { generatedFiles: ["out/client.txt"] }), /generator/);
  assert.throws(() => analyzeContracts(root, { generator: config.generator }), /generatedFiles/);
  const outside = fixture(t);
  symlinkSync(outside, join(root, "external"));
  assert.throws(() => run({ inputs: ["external"] }), /symlink|project/i);
  rmSync(join(root, "out", "client.txt"));
  assert.throws(() => run({}), /client.txt/);
});

test("records the exact unsupported assertions on reachable schemas as unverified", (t) => {
  const root = fixture(t);
  const complex = { oneOf: [number, string], additionalProperties: false };
  const result = compare(root, orders(number, string), orders(complex, string));
  assert.ok(result.limitations.some((issue) => /current.yaml/.test(issue) && /oneOf/.test(issue)));
  assert.ok(result.limitations.some((issue) => /additionalProperties/.test(issue)));
  assert.deepEqual(compare(root, orders(string, number), orders(string, number)).limitations, []);
});

test("reports renamed public operation IDs and required input visibility changes", (t) => {
  const baseline = orders(record({ stamp: { ...string, readOnly: true } }, ["stamp"]), string);
  const current = orders(record({ stamp: string }, ["stamp"]), string);
  baseline.paths["/orders"].post.operationId = "createOrder";
  current.paths["/orders"].post.operationId = "submitOrder";
  const { findings } = compare(fixture(t), baseline, current);
  assert.equal(findings.length, 2);
  assert.ok(findings.some((f) => /operationId/.test(f.subject)));
  assert.ok(findings.some((f) => /stamp/.test(f.subject) && /required/i.test(f.message)));
});

test("pairs equivalent path templates and compares renamed path parameter schemas", (t) => {
  const route = (name, shape) =>
    document({
      ["/orders/{" + name + "}"]: {
        parameters: [{ name, in: "path", required: true, schema: shape }],
        get: { responses: { 200: response(number) } },
      },
    });
  const { findings } = compare(fixture(t), route("id", string), route("orderId", number));
  assert.equal(findings.length, 2);
  assert.ok(findings.some((f) => /renamed/i.test(f.message) && /orderId/.test(f.message)));
  assert.ok(findings.some((f) => /type/i.test(f.message)));
  assert.ok(findings.every((f) => !/Operation removed/.test(f.message)));
});

test("rejects missing, stray and duplicate-template path parameter declarations", (t) => {
  const route = { get: { responses: { 200: response(string) } } };
  const root = fixture(t);
  const good = document({ "/ping": route });
  assert.throws(
    () => compare(root, good, document({ "/orders/{id}": route })),
    /parameter.*id|id.*parameter/i,
  );
  const parameterized = (name) => ({
    ...route,
    parameters: [{ in: "path", name, required: true, schema: string }],
  });
  assert.throws(
    () => compare(root, good, document({ "/orders": parameterized("id") })),
    /parameter.*id|id.*parameter/i,
  );
  assert.throws(
    () =>
      compare(
        root,
        good,
        document({
          "/orders/{id}": parameterized("id"),
          "/orders/{other}": parameterized("other"),
        }),
      ),
    /equivalent|ambiguous|duplicate/i,
  );
});

test("uses OpenAPI 3.0 nullable and JSON Schema 3.1 type unions according to the document version", (t) => {
  const root = fixture(t);
  const as30 = (spec) => ({ ...spec, openapi: "3.0.3" });
  assert.equal(
    compare(root, as30(orders({ ...string, nullable: true }, string)), as30(orders(string, string)))
      .findings.length,
    1,
  );
  const result = compare(root, orders({ ...string, nullable: true }, string), orders(string, string));
  assert.deepEqual(result.findings, []);
  assert.ok(result.limitations.some((issue) => /nullable/.test(issue)));
  const onlyOk = { type: "string", enum: ["ok"] };
  assert.deepEqual(
    compare(root, as30(orders({ ...onlyOk, nullable: true }, string)), as30(orders(onlyOk, string)))
      .findings,
    [],
  );
});

test("changed reference names and escaped JSON Pointer keys still compare their effective schemas", (t) => {
  const pointed = (key, pointer, output) => ({
    ...document({
      "/status": { get: { responses: { 200: { $ref: "#/components/responses/" + pointer } } } },
    }),
    components: { responses: { [key]: response(output) } },
  });
  const base = pointed("old/name", "old~1name", string);
  const root = fixture(t);
  assert.deepEqual(compare(root, base, pointed("tag~name", "tag~0name", string)).findings, []);
  assert.equal(compare(root, base, pointed("tag~name", "tag~0name", number)).findings.length, 1);
});

test("marks composed schemas for review without inventing a type break from ignored branches", (t) => {
  const composed = { oneOf: [string] };
  const result = compare(fixture(t), orders(composed, string), orders(string, composed));
  assert.ok(result.limitations.some((issue) => /oneOf/.test(issue)));
  assert.deepEqual(result.findings, []);
});

test("servers and security: empty or identical are not flagged, changes are", (t) => {
  const root = fixture(t);
  const withTop = (extra) => ({ ...orders(string, string), ...extra });
  assert.deepEqual(compare(root, withTop({ servers: [] }), withTop({ servers: [] })).limitations, []);
  assert.deepEqual(compare(root, withTop({ security: [] }), withTop({})).limitations, []);
  const same = { servers: [{ url: "https://a.example" }], security: [{ bearer: [] }] };
  assert.deepEqual(compare(root, withTop(same), withTop(same)).limitations, []);
  const changed = compare(root, withTop(same), withTop({ servers: [{ url: "https://b.example" }], security: [{ bearer: [] }] }));
  assert.equal(changed.limitations.length, 1);
  assert.match(changed.limitations[0], /document\.servers requires separate review/);
  const added = compare(root, withTop({}), withTop({ security: [{ bearer: [] }] }));
  assert.match(added.limitations[0], /document\.security requires separate review/);
});

test("operation-level security: [] is compared; removed servers are flagged", (t) => {
  const root = fixture(t);
  const base = { ...orders(string, string), security: [{ bearer: [] }] };
  const current = structuredClone(base);
  current.paths["/orders"].post.security = [];
  const opened = compare(root, base, current);
  assert.equal(opened.limitations.length, 1);
  assert.match(opened.limitations[0], /POST \/orders\.security requires separate review/);
  const withServers = { ...orders(string, string), servers: [{ url: "https://a.example" }] };
  const removed = compare(root, withServers, orders(string, string));
  assert.equal(removed.limitations.length, 1);
  assert.match(removed.limitations[0], /document\.servers requires separate review/);
});
