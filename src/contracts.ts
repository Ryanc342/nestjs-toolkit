import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse } from "yaml";
import type { Analysis, Contracts, Finding } from "./types.js";

type Dict = Record<string, unknown>;
type Report = (subject: string, message: string) => void;
const methods = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
const allTypes = ["array", "boolean", "integer", "null", "number", "object", "string"];

function object(value: unknown, at: string): Dict {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${at} must be an object`);
  }
  return value as Dict;
}
function strings(value: unknown, at: string): string[] {
  if (!Array.isArray(value) || !value.length || !value.every((v) => typeof v === "string" && v.trim())) {
    throw new Error(`${at} must contain one or more nonempty strings`);
  }
  return value;
}
function boolean(value: unknown, at: string): boolean {
  if (value !== undefined && typeof value !== "boolean") throw new Error(`${at} must be boolean`);
  return value === true;
}
function inside(root: string, path: string): boolean {
  const name = relative(root, path);
  return !isAbsolute(name) && name !== ".." && !name.startsWith(".." + sep);
}
function localPath(root: string, path: unknown, interior = true): string {
  if (typeof path !== "string" || !path.trim() || isAbsolute(path) || path.includes("\0")) {
    throw new Error(`Expected a project-relative path, got ${JSON.stringify(path)}`);
  }
  const full = resolve(root, path);
  if (!inside(root, full) || (interior && full === root))
    throw new Error(`Path must be inside the project: ${path}`);
  return full;
}
function existingFile(root: string, path: string): string {
  const file = localPath(root, path);
  if (!existsSync(file) || !inside(root, realpathSync(file)) || !statSync(file).isFile()) {
    throw new Error(`Expected a regular file inside the project at ${path}`);
  }
  return file;
}

// Each document has its own cache. Placeholders preserve recursive schemas by identity.
type Shape = {
  complete: boolean;
  types: string[];
  format?: string;
  values?: unknown[];
  required: Set<string>;
  properties: Map<string, Shape>;
  items?: Shape;
  readOnly: boolean;
  writeOnly: boolean;
};
type Parameter = { label: string; required: boolean; schema: Shape };
type Media = Map<string, Shape>;
type Operation = {
  subject: string;
  id?: string;
  parameters: Map<string, Parameter>;
  body?: { required: boolean; media: Media };
  responses: Map<string, Media>;
};

const COMPARED_FIELDS = new Set(["servers", "security"]);

function readOperations(
  root: string,
  name: string,
  limitations: Set<string>,
  declared: Map<string, string>,
): Map<string, Operation> {
  const filename = existingFile(root, name);
  try {
    const content = readFileSync(filename, "utf8");
    let parsed: unknown;
    switch (extname(name).toLowerCase()) {
      case ".json":
        parsed = JSON.parse(content);
        break;
      case ".yaml":
      case ".yml":
        parsed = parse(content);
        break;
      default:
        throw new Error("Expected a .json, .yaml, or .yml OpenAPI document");
    }
    return operations(object(parsed, "OpenAPI document"), (at, field, value) => {
      if (COMPARED_FIELDS.has(field)) {
        // Empty `servers` (any level) and empty document-level `security` mean "undeclared".
        // An empty operation-level `security` makes the operation public, so it is compared.
        const undeclaredWhenEmpty = field === "servers" || at === "document";
        if (undeclaredWhenEmpty && Array.isArray(value) && value.length === 0) return;
        declared.set(`${at}.${field}`, JSON.stringify(value));
        return;
      }
      limitations.add(`${name}: ${at}.${field} requires separate review`);
    });
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function operations(
  doc: Dict,
  limit: (at: string, field: string, value?: unknown) => void,
): Map<string, Operation> {
  if (typeof doc.openapi !== "string" || !/^3\.[01]\.\d+$/.test(doc.openapi)) {
    throw new Error("Expected an OpenAPI 3.0.x or 3.1.x document");
  }

  const is30 = doc.openapi.startsWith("3.0.");
  function noteFields(value: Dict, at: string, fields: string[]) {
    for (const field of fields) if (Object.hasOwn(value, field)) limit(at, field, value[field]);
  }
  noteFields(doc, "document", ["security", "servers", "webhooks", "jsonSchemaDialect"]);
  const info = object(doc.info, "info");
  if (typeof info.title !== "string" || typeof info.version !== "string")
    throw new Error("Expected info.title and info.version strings");

  function deref(raw: unknown, at: string): Dict {
    let obj = object(raw, at);
    const visited = new Set<Dict>();
    while ("$ref" in obj) {
      const ref = obj.$ref;
      if (typeof ref !== "string" || !ref.startsWith("#/"))
        throw new Error(`${at}: expected a same-document $ref, got ${ref}`);
      if (visited.has(obj)) throw new Error(`${at}: circular reference chain at ${ref}`);
      visited.add(obj);
      // Adjacent schema assertions in 3.1 must not be discarded by following the reference.
      if (Object.keys(obj).some((key) => !["$ref", "summary", "description"].includes(key))) {
        throw new Error(`${at}: unsupported $ref siblings on ${ref}`);
      }
      let item: unknown = doc;
      const pointer = decodeURIComponent(ref.slice(1));
      for (const rawKey of pointer.slice(1).split("/")) {
        const key = rawKey.replaceAll("~1", "/").replaceAll("~0", "~");
        if (item === null || typeof item !== "object" || !Object.hasOwn(item, key))
          throw new Error(`${at}: unresolved $ref ${ref}`);
        item = (item as Dict)[key];
      }
      obj = object(item, ref);
    }
    return obj;
  }

  const shapes = new WeakMap<Dict, Shape>();
  function schema(raw: unknown, at: string): Shape {
    const value = deref(raw, at);
    const cached = shapes.get(value);
    if (cached) return cached;
    const supported = [
      "type",
      "format",
      "enum",
      "required",
      "properties",
      "items",
      "nullable",
      "readOnly",
      "writeOnly",
      "title",
      "description",
      "example",
      "examples",
      "deprecated",
      "$comment",
      "externalDocs",
      "$defs",
      "definitions",
    ];
    const unsupported = Object.keys(value).filter(
      (field) => !supported.includes(field) && !field.startsWith("x-"),
    );
    for (const field of unsupported) limit(at, field);
    const types =
      value.type === undefined
        ? [...allTypes]
        : typeof value.type === "string"
          ? [value.type]
          : strings(value.type, at + ".type");
    if (types.some((type) => !allTypes.includes(type)))
      throw new Error(`${at}: invalid schema type ${types.join(", ")}`);
    if (is30 && value.type !== undefined && (Array.isArray(value.type) || value.type === "null")) {
      throw new Error(`${at}: OpenAPI 3.0 expects a single non-null type and optional nullable`);
    }
    if (is30 && boolean(value.nullable, at + ".nullable") && value.type !== undefined)
      types.push("null");
    if (!is30 && value.nullable !== undefined) limit(at, "nullable");
    if (value.format !== undefined && typeof value.format !== "string")
      throw new Error(`${at}.format must be a string`);
    if (
      value.enum !== undefined &&
      (!Array.isArray(value.enum) ||
        !value.enum.length ||
        value.enum.some((v) => v !== null && typeof v === "object"))
    )
      throw new Error(`${at}: expected a nonempty scalar enum`);
    const required =
      value.required === undefined || (Array.isArray(value.required) && !value.required.length)
        ? []
        : strings(value.required, at + ".required");
    const result: Shape = {
      complete: unsupported.length === 0,
      types,
      format: value.format,
      values: value.enum as unknown[] | undefined,
      required: new Set(required),
      properties: new Map(),
      readOnly: boolean(value.readOnly, at + ".readOnly"),
      writeOnly: boolean(value.writeOnly, at + ".writeOnly"),
    };
    shapes.set(value, result);
    for (const [key, prop] of Object.entries(
      value.properties === undefined ? {} : object(value.properties, at + ".properties"),
    )) {
      result.properties.set(key, schema(prop, at + ".properties." + key));
    }
    if (value.items !== undefined) result.items = schema(value.items, at + ".items");
    return result;
  }
  function media(raw: unknown, at: string): Media {
    const result: Media = new Map();
    for (const [type, rawMedia] of Object.entries(object(raw, at))) {
      const entry = object(rawMedia, at + "." + type);
      noteFields(entry, at + "." + type, ["encoding"]);
      result.set(
        type,
        schema(entry.schema === undefined ? {} : entry.schema, at + "." + type + ".schema"),
      );
    }
    return result;
  }
  function parameters(raw: unknown, at: string): Map<string, Parameter> {
    const result = new Map<string, Parameter>();
    if (raw === undefined) return result;
    if (!Array.isArray(raw)) throw new Error(`${at}.parameters must be an array`);
    for (const item of raw) {
      const param = deref(item, at + ".parameters");
      const location = param.in;
      if (
        typeof param.name !== "string" ||
        !param.name ||
        typeof location !== "string" ||
        !["query", "cookie", "header", "path"].includes(location)
      )
        throw new Error(`${at}: invalid parameter name or location`);
      const key = location + "." + (location === "header" ? param.name.toLowerCase() : param.name);
      noteFields(param, at + "." + key, ["style", "explode", "allowEmptyValue", "allowReserved"]);
      if (result.has(key)) throw new Error(`${at}: duplicate parameter ${key}`);
      if (param.content !== undefined)
        throw new Error(`${at}: parameter content is unsupported (${key})`);
      const required = boolean(param.required, at + "." + key + ".required");
      if (location === "path" && !required)
        throw new Error(`${at}: path parameter ${key} must be required`);
      result.set(key, {
        label: key,
        required,
        schema: schema(param.schema, at + "." + key + ".schema"),
      });
    }
    return result;
  }

  const result = new Map<string, Operation>();
  const templatePaths = new Set<string>();
  for (const [path, entry] of Object.entries(object(doc.paths, "paths"))) {
    if (path.startsWith("x-")) continue;
    if (!path.startsWith("/")) throw new Error(`Invalid paths entry: ${path}`);
    const template = /\{([^{}]+)\}/g;
    const names = [...path.matchAll(template)].map((match) => match[1]);
    if (/[{}]/.test(path.replace(template, ""))) throw new Error(`Malformed path template: ${path}`);
    const structure = path.replace(template, "{}");
    if (templatePaths.has(structure)) throw new Error(`Duplicate equivalent path template: ${path}`);
    templatePaths.add(structure);
    const item = deref(entry, path);
    noteFields(item, path, ["servers"]);
    const shared = parameters(item.parameters, path);
    for (const method of methods) {
      if (!Object.hasOwn(item, method)) continue;
      const at = method.toUpperCase() + " " + path;
      const op = object(item[method], at);
      noteFields(op, at, ["security", "servers", "callbacks"]);
      if (op.operationId !== undefined && typeof op.operationId !== "string")
        throw new Error(`${at}.operationId must be a string`);
      const params = new Map([...shared, ...parameters(op.parameters, at)]);
      for (const name of names) {
        if (!params.has("path." + name)) throw new Error(`${at}: missing path parameter ${name}`);
      }
      // Use the template position as the identity across renamed placeholder variables.
      const indexed = new Map<string, Parameter>();
      for (const [key, param] of params) {
        if (!key.startsWith("path.")) {
          indexed.set(key, param);
          continue;
        }
        const index = names.indexOf(key.slice(5));
        if (index < 0) throw new Error(`${at}: parameter ${key} has no path placeholder`);
        indexed.set("path." + index, param);
      }
      const responses = new Map<string, Media>();
      for (const [code, entry] of Object.entries(object(op.responses, at + ".responses"))) {
        if (code.startsWith("x-")) continue;
        if (!/^(default|[1-5](\d\d|XX))$/.test(code))
          throw new Error(`${at}: invalid response status ${code}`);
        const resp = deref(entry, at + ".responses." + code);
        noteFields(resp, at + ".responses." + code, ["headers", "links"]);
        responses.set(
          code,
          resp.content === undefined ? new Map() : media(resp.content, at + ".responses." + code),
        );
      }
      if (!responses.size) throw new Error(`${at}: expected at least one response`);
      const operation: Operation = { subject: at, id: op.operationId, parameters: indexed, responses };
      if (op.requestBody !== undefined) {
        const body = deref(op.requestBody, at + ".requestBody");
        operation.body = {
          required: boolean(body.required, at + ".requestBody.required"),
          media: media(body.content, at + ".requestBody.content"),
        };
        if (!operation.body.media.size) throw new Error(`${at}: expected requestBody content`);
      }
      result.set(method + " " + structure, operation);
    }
  }
  return result;
}

function compareShapes(
  before: Shape,
  after: Shape,
  input: boolean,
  subject: string,
  report: Report,
  ancestors: [Shape, Shape][] = [],
) {
  if (!before.complete || !after.complete || ancestors.some(([a, b]) => a === before && b === after))
    return;
  const next = [...ancestors, [before, after] as [Shape, Shape]];
  // Old request producers must still be accepted. New responses must fit old consumers.
  const [produced, accepted] = input ? [before, after] : [after, before];
  const acceptsType = (shape: Shape, type: string) =>
    shape.types.includes(type) || (type === "integer" && shape.types.includes("number"));
  const enumType = (v: unknown) =>
    v === null ? "null" : typeof v === "number" && Number.isInteger(v) ? "integer" : typeof v;
  const producedValues = produced.values?.filter((value) => acceptsType(produced, enumType(value)));
  const producedTypes = producedValues?.map(enumType) ?? produced.types;
  if (!producedTypes.every((type) => acceptsType(accepted, type))) {
    report(subject, `Incompatible type change: ${before.types.join("|")} → ${after.types.join("|")}`);
  }
  if (accepted.format !== undefined && produced.format !== accepted.format) {
    report(
      subject,
      `Format changed: ${before.format ?? "(unspecified)"} → ${after.format ?? "(unspecified)"}`,
    );
  }
  if (
    accepted.values &&
    (!producedValues || !producedValues.every((v) => accepted.values!.includes(v)))
  ) {
    report(
      subject,
      `Incompatible enum change: ${JSON.stringify(before.values ?? "(unrestricted)")} → ${JSON.stringify(after.values ?? "(unrestricted)")}`,
    );
  }
  const visible = (prop: Shape | undefined) => (input ? !prop?.readOnly : !prop?.writeOnly);
  for (const key of accepted.required) {
    if (
      visible(accepted.properties.get(key)) &&
      (!produced.required.has(key) || !visible(produced.properties.get(key)))
    ) {
      report(
        subject + "." + key,
        input ? "Request property became required" : "Response property is no longer required",
      );
    }
  }
  for (const [key, prev] of before.properties) {
    if (!visible(prev)) continue;
    const current = after.properties.get(key);
    if (!current || !visible(current)) {
      report(subject + "." + key, `Declared ${input ? "request" : "response"} property removed`);
    } else {
      compareShapes(prev, current, input, subject + "." + key, report, next);
    }
  }
  if (before.items && after.items)
    compareShapes(before.items, after.items, input, subject + "[]", report, next);
  else if (accepted.items && !produced.items)
    report(subject + "[]", "Array item schema became incompatible");
}

function compareMedia(before: Media, after: Media, input: boolean, at: string, report: Report) {
  for (const [key, previous] of before) {
    const subject = at + " " + key;
    const current = after.get(key);
    if (!current) report(subject, "Declared media type removed");
    else compareShapes(previous, current, input, subject, report);
  }
}
function compareOperations(
  before: Map<string, Operation>,
  after: Map<string, Operation>,
  report: Report,
) {
  if (!before.size) throw new Error("The baseline has no supported HTTP operations to compare");
  for (const [routeKey, previous] of before) {
    const at = previous.subject;
    const current = after.get(routeKey);
    if (!current) {
      report(at, "Operation removed");
      continue;
    }
    if (previous.id !== undefined && previous.id !== current.id) {
      report(
        at + " operationId",
        `Public operationId changed: ${previous.id} → ${current.id ?? "(removed)"}`,
      );
    }
    for (const [key, param] of previous.parameters) {
      const target = current.parameters.get(key);
      const subject = at + " " + param.label;
      if (!target) report(subject, "Declared request parameter removed");
      else {
        if (param.label !== target.label)
          report(subject, `Declared path parameter renamed: ${param.label} → ${target.label}`);
        compareShapes(param.schema, target.schema, true, subject, report);
      }
    }
    for (const [key, param] of current.parameters) {
      if (param.required && !previous.parameters.get(key)?.required)
        report(at + " " + param.label, "Request parameter became required");
    }
    const body = at + " requestBody";
    if (current.body?.required && !previous.body?.required) report(body, "Request body became required");
    if (previous.body && !current.body) report(body, "Declared request body removed");
    if (previous.body && current.body)
      compareMedia(previous.body.media, current.body.media, true, body, report);
    for (const [code, prevMedia] of previous.responses) {
      const subject = at + " response " + code;
      const currentMedia = current.responses.get(code);
      if (!currentMedia) report(subject, "Declared response status removed");
      else compareMedia(prevMedia, currentMedia, false, subject, report);
    }
  }
}

function checkGeneration(root: string, config: Contracts, findings: Finding[]) {
  const generator = object(config.generator, "generator");
  const files = strings(config.generatedFiles, "generatedFiles");
  const outputs = new Map(files.map((name) => [existingFile(root, name), name]));
  if (outputs.size !== files.length) throw new Error("generatedFiles contains duplicate paths");
  const inputs = strings(generator.inputs, "generator.inputs").map((name) => localPath(root, name));
  if (
    !Array.isArray(generator.command) ||
    !generator.command.length ||
    !generator.command.every((arg) => typeof arg === "string") ||
    !generator.command[0].trim()
  ) {
    throw new Error("generator.command must be an executable and arguments supplied as a string array");
  }
  const workdir = generator.cwd === undefined ? "." : generator.cwd;
  const cwd = localPath(root, workdir, false);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory() || !inside(root, realpathSync(cwd))) {
    throw new Error(`Expected a directory inside the project for generator.cwd: ${workdir}`);
  }
  const stage = realpathSync(mkdtempSync(join(tmpdir(), "governance-generate-")));
  try {
    for (const input of inputs) {
      if (!existsSync(input) || !inside(root, realpathSync(input)))
        throw new Error(`Generator input missing or outside project: ${input}`);
      const target = join(stage, relative(root, input));
      mkdirSync(dirname(target), { recursive: true });
      cpSync(input, target, {
        recursive: true,
        filter: (source) => {
          if (outputs.has(source)) return false;
          if (lstatSync(source).isSymbolicLink())
            throw new Error(`Symlinked generator input unsupported: ${source}`);
          return true;
        },
      });
    }
    const stageCwd = join(stage, relative(root, cwd));
    mkdirSync(stageCwd, { recursive: true });
    const [executable, ...args] = generator.command as string[];
    const execution = spawnSync(executable, args, {
      cwd: stageCwd,
      shell: false,
      encoding: "utf8",
      timeout: 120000,
    });
    if (execution.error) throw new Error(`Generator could not complete: ${execution.error.message}`);
    if (execution.status !== 0) {
      throw new Error(
        `Generator exited with ${execution.status ?? execution.signal}: ${(execution.stderr || execution.stdout || "").trim().slice(-2000)}`,
      );
    }
    for (const [original, name] of outputs) {
      const regenerated = readFileSync(existingFile(stage, name));
      const checkedIn = readFileSync(original);
      if (!checkedIn.equals(regenerated)) {
        const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
        findings.push({
          rule: "API-12",
          file: name,
          subject: name,
          message: `Generated bytes differ. Current SHA-256 ${hash(checkedIn)}, regenerated SHA-256 ${hash(regenerated)}`,
        });
      }
    }
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function analyzeContracts(project: string, config: Contracts): Analysis {
  const root = realpathSync(project);
  const result: Analysis = { findings: [], limitations: [] };
  const keys = Object.keys(object(config, "contracts"));
  if (
    !keys.length ||
    keys.some((key) => !["schema", "baseSchema", "generatedFiles", "generator"].includes(key))
  ) {
    throw new Error("Expected contracts.schema and baseSchema, or generatedFiles and generator");
  }
  if ("schema" in config || "baseSchema" in config) {
    if (!config.schema || !config.baseSchema) throw new Error("Both schema and baseSchema are required");
    const before = existingFile(root, config.baseSchema);
    const after = existingFile(root, config.schema);
    if (realpathSync(before) === realpathSync(after))
      throw new Error("schema and baseSchema must be different files");
    const report: Report = (subject, message) => {
      result.findings.push({ rule: "API-11", file: config.schema!, subject, message });
    };
    const limitations = new Set<string>();
    const baseDeclared = new Map<string, string>();
    const currentDeclared = new Map<string, string>();
    compareOperations(
      readOperations(root, config.baseSchema, limitations, baseDeclared),
      readOperations(root, config.schema, limitations, currentDeclared),
      report,
    );
    for (const key of new Set([...baseDeclared.keys(), ...currentDeclared.keys()])) {
      if (baseDeclared.get(key) !== currentDeclared.get(key))
        limitations.add(`${config.schema}: ${key} requires separate review`);
    }
    result.limitations = [...limitations].sort();
  }
  if ("generatedFiles" in config || "generator" in config)
    checkGeneration(root, config, result.findings);
  result.findings.sort(
    (a, b) =>
      a.rule.localeCompare(b.rule, "en") ||
      a.file.localeCompare(b.file, "en") ||
      a.subject.localeCompare(b.subject, "en") ||
      a.message.localeCompare(b.message, "en"),
  );
  return result;
}
