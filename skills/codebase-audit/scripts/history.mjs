// Read-only history measurements for a reviewer-selected repository scope.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

function git(args, input) {
  return execFileSync("git", args, {
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
}
function fieldDate(value) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new Error("Expected a calendar date YYYY-MM-DD");
  return value;
}
const round = (value) => Math.round(value * 10000) / 10000;

function snapshotLines(allowed) {
  // Group blobs by byte size, since a full project's sources may exceed a single stdout buffer.
  const entries = git(["ls-tree", "-rlz", "HEAD"]).toString().split("\0");
  const result = new Map();
  let batch = [],
    bytes = 0;
  function flush() {
    if (!batch.length) return;
    const raw = git(
      ["cat-file", "--batch"],
      batch.map((e) => e.hash).join("\n") + "\n",
    );
    let pos = 0;
    for (const e of batch) {
      const headerEnd = raw.indexOf(10, pos);
      if (
        headerEnd < 0 ||
        raw.toString("ascii", pos, headerEnd) !== e.hash + " blob " + e.size
      )
        throw new Error("Could not read scoped blob " + e.hash);
      const start = headerEnd + 1,
        end = start + e.size;
      let lines = end > start && raw[end - 1] !== 10 ? 1 : 0;
      for (let i = start; i < end; i++) if (raw[i] === 10) lines++;
      result.set(e.path, lines);
      pos = end + 1;
    }
    batch = [];
    bytes = 0;
  }
  for (const row of entries) {
    const match = /^(100644|100755) blob ([a-f\d]+) +([0-9]+)\t([\s\S]+)$/.exec(
      row,
    );
    if (!match || !allowed.has(match[4])) continue;
    const size = Number(match[3]);
    if (size > 32 * 1024 * 1024)
      throw new Error("Source blob exceeds measurement limit: " + match[4]);
    if (bytes + size > 8 * 1024 * 1024 || batch.length >= 128) flush();
    batch.push({ path: match[4], size, hash: match[2] });
    bytes += size;
  }
  flush();
  return result;
}

function collect(options) {
  const names = JSON.parse(readFileSync(options.scope, "utf8"));
  if (
    !Array.isArray(names) ||
    !names.length ||
    names.some(
      (p) =>
        typeof p !== "string" ||
        !p ||
        p.startsWith("/") ||
        p.split("/").includes(".."),
    )
  )
    throw new Error(
      "--scope must name a JSON array of repository-relative file paths",
    );
  if (git(["rev-parse", "--show-prefix"]).toString().trim())
    throw new Error("Run from the repository root");
  const scope = new Set(names),
    current = snapshotLines(scope);
  const since = fieldDate(
    options.since ||
      new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10),
  );
  const previous = options.previous ? fieldDate(options.previous) : null;
  if (previous && previous < since)
    throw new Error(
      "Use --since on or before --previous to include the previous report window",
    );
  const head = git(["rev-parse", "HEAD"]).toString().trim();
  const base = options.base
    ? git([
        "rev-parse",
        "--verify",
        "--end-of-options",
        options.base + "^{commit}",
      ])
        .toString()
        .trim()
    : null;
  const migrationRoots = (options["migration-root"] || []).map(
    (p) => p.replace(/\/+$/, "") + "/",
  );
  const args = [
    "log",
    "--reverse",
    "--topo-order",
    "--no-merges",
    "--no-renames",
    "--numstat",
    "-z",
    "--since-as-filter=" + since + "T00:00:00Z",
    "--format=%x00COMMIT%x00%H%x00%ct%x00%s%x00%b%x00",
    head,
  ];
  if (base) args.push("^" + base);
  const parts = git([...args, "--"])
    .toString()
    .split("\0");
  const commits = [];
  let commit;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === "COMMIT") {
      const sha = parts[++i],
        date = new Date(Number(parts[++i]) * 1000).toISOString().slice(0, 10);
      const subject = parts[++i],
        body = parts[++i];
      commit = {
        sha,
        date,
        subject,
        revert:
          /^Revert "/i.test(subject) ||
          /^This reverts commit [a-f\d]+/im.test(body),
        files: [],
      };
      commits.push(commit);
    } else {
      const row = /^\n?(\d+)\t(\d+)\t([\s\S]+)$/.exec(parts[i]);
      if (row && scope.has(row[3]))
        commit.files.push({
          path: row[3],
          added: Number(row[1]),
          deleted: Number(row[2]),
        });
    }
  }
  const stats = new Map(),
    eligibleTouches = new Map(),
    sharedCounts = new Map(),
    lastFix = new Map(),
    recentPaths = new Set();
  const work = previous ? [] : null,
    rewrite = previous ? { deleted: 0, previouslyTouchedDeleted: 0 } : null;
  const reverts = [],
    schemaChanges = [];
  let bulkExcluded = 0,
    checked = 0,
    ordinal = 0;
  for (const c of commits) {
    if (!c.files.length) continue;
    checked++;
    ordinal++;
    const recent = previous && c.date >= previous;
    const fix =
      recent &&
      !c.revert &&
      /\b(fix|fixes|fixed|bug|hotfix)\b|修复|修正/i.test(c.subject);
    const paths = c.files.map((f) => f.path).sort();
    let earlier;
    for (const f of c.files) {
      const s = stats.get(f.path) || {
        path: f.path,
        commits: 0,
        added: 0,
        deleted: 0,
      };
      s.commits++;
      s.added += f.added;
      s.deleted += f.deleted;
      stats.set(f.path, s);
      if (recent) {
        rewrite.deleted += f.deleted;
        if (recentPaths.has(f.path))
          rewrite.previouslyTouchedDeleted += f.deleted;
        recentPaths.add(f.path);
      }
      const other = lastFix.get(f.path);
      if (fix && other && (!earlier || other.ordinal > earlier.ordinal))
        earlier = other;
    }
    if (fix) {
      if (earlier)
        work.push({
          sha: c.sha,
          earlier: earlier.sha,
          paths: paths.filter((p) => lastFix.get(p)?.sha === earlier.sha),
        });
      for (const p of paths) lastFix.set(p, { sha: c.sha, ordinal });
    }
    if (c.revert && (!previous || recent))
      reverts.push({ sha: c.sha, date: c.date, subject: c.subject });
    if (
      migrationRoots.some((prefix) => paths.some((p) => p.startsWith(prefix)))
    ) {
      const migrations = paths.filter((p) =>
        migrationRoots.some((prefix) => p.startsWith(prefix)),
      );
      const other = c.files.filter((f) => !migrations.includes(f.path));
      schemaChanges.push({
        sha: c.sha,
        migrations,
        otherFiles: other.length,
        otherLines: other.reduce((sum, f) => sum + f.added + f.deleted, 0),
      });
    }
    if (paths.length > 30) {
      bulkExcluded++;
      continue;
    }
    for (let j = 0; j < paths.length; j++) {
      const p = paths[j];
      eligibleTouches.set(p, (eligibleTouches.get(p) || 0) + 1);
      for (const q of paths.slice(j + 1)) {
        const pair = p + "\0" + q;
        sharedCounts.set(pair, (sharedCounts.get(pair) || 0) + 1);
      }
    }
  }
  const cochange = [];
  for (const [key, count] of sharedCounts) {
    const [a, b] = key.split("\0"),
      ratio = count / Math.min(eligibleTouches.get(a), eligibleTouches.get(b));
    if (count >= 5 && ratio >= 0.5 && current.has(a) && current.has(b))
      cochange.push({ a, b, count, ratio: round(ratio) });
  }
  cochange.sort(
    (a, b) =>
      b.count - a.count ||
      b.ratio - a.ratio ||
      a.a.localeCompare(b.a) ||
      a.b.localeCompare(b.b),
  );
  const files = Array.from(current, ([path, currentLines]) => {
    const s = stats.get(path) || { path, commits: 0, added: 0, deleted: 0 };
    return {
      ...s,
      currentLines,
      relativeChurn: currentLines
        ? round((s.added + s.deleted) / currentLines)
        : null,
    };
  });
  if (rewrite)
    rewrite.ratio = rewrite.deleted
      ? round(rewrite.previouslyTouchedDeleted / rewrite.deleted)
      : null;
  return {
    head,
    base,
    since,
    previous,
    shallow:
      git(["rev-parse", "--is-shallow-repository"]).toString().trim() ===
      "true",
    scopeFiles: scope.size,
    commitsInScope: checked,
    currentSourceFiles: files.length,
    bulkExcluded,
    files,
    cochange,
    reverts,
    reworkCandidates: work,
    rewrite,
    schemaChanges: migrationRoots.length ? schemaChanges : null,
  };
}
try {
  const { values } = parseArgs({
    options: {
      scope: { type: "string" },
      since: { type: "string" },
      previous: { type: "string" },
      base: { type: "string" },
      "migration-root": { type: "string", multiple: true },
    },
  });
  if (!values.scope)
    throw new Error("--scope must name a JSON array of source paths");
  console.log(JSON.stringify(collect(values), null, 2));
} catch (error) {
  console.error(error.stderr?.toString().trim() || error.message);
  process.exitCode = 1;
}
