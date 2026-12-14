import fs from "fs";
import path from "path";

const root = path.resolve(__dirname, "..");
function walk(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".ts") ? [path.join(d, e.name)] : []));
}

describe("bugs que voltaram (reopenCount)", () => {
  it("todo update que reabre um bug também soma reopenCount", () => {
    const bad: string[] = [];
    for (const f of walk(path.join(root, "src"))) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/data:\s*\{\s*status:\s*"REOPENED"([^}]*)\}/g)) {
        if (!/reopenCount:\s*\{\s*increment:\s*1\s*\}/.test(m[0])) bad.push(path.relative(root, f));
      }
    }
    expect(bad).toEqual([]);
  });
  it("schema e migration têm a coluna, e a migration conta os já reabertos como 1", () => {
    expect(fs.readFileSync(path.join(root, "prisma/schema.prisma"), "utf8")).toMatch(/reopenCount\s+Int\s+@default\(0\)/);
    const sql = fs.readFileSync(path.join(root, "prisma/migrations/0002_bug_reopen_count/migration.sql"), "utf8");
    expect(sql).toMatch(/ADD COLUMN "reopenCount" INTEGER NOT NULL DEFAULT 0/);
    expect(sql).toMatch(/SET "reopenCount" = 1 WHERE "status" = 'REOPENED'/);
  });
});
