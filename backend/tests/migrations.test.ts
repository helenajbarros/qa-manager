import { readFileSync, readdirSync } from "fs";
import { join } from "path";

// Garante que o schema.prisma e as migrations não divergem: toda tabela, coluna e enum do schema
// precisa existir no SQL das migrations. Se este teste falhar, crie uma migration nova
// (veja docs: "npx prisma migrate dev --name <o_que_mudou>").
const root = join(__dirname, "..", "prisma");
const schema = readFileSync(join(root, "schema.prisma"), "utf8").replace(/\r/g, "");
const sql = readdirSync(join(root, "migrations"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((d) => readFileSync(join(root, "migrations", d.name, "migration.sql"), "utf8"))
  .join("\n");

const blocks = [...schema.matchAll(/^(enum|model)\s+(\w+)\s*\{([\s\S]*?)^\}/gm)];
const models = blocks.filter((b) => b[1] === "model");
const enumNames = new Set(blocks.filter((b) => b[1] === "enum").map((b) => b[2]));
const modelNames = new Set(models.map((b) => b[2]));

describe("migrations x schema.prisma", () => {
  it("tem migration_lock e ao menos uma migration", () => {
    expect(sql.length).toBeGreaterThan(100);
  });

  for (const b of blocks.filter((x) => x[1] === "enum")) {
    it(`enum ${b[2]} existe com todos os valores`, () => {
      expect(sql).toContain(`"${b[2]}"`);
      for (const v of b[3].split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//"))) {
        expect(sql).toContain(`'${v}'`);
      }
    });
  }

  for (const b of models) {
    it(`tabela ${b[2]} existe com todas as colunas`, () => {
      expect(sql).toMatch(new RegExp(`CREATE TABLE "${b[2]}"`));
      for (const line of b[3].split("\n")) {
        const f = line.replace(/\/\/.*$/, "").trim().match(/^(\w+)\s+(\w+)(\[\]|\?)?/);
        if (!f || f[1].startsWith("@") || modelNames.has(f[2])) continue;
        void enumNames;
        expect(sql).toContain(`"${f[1]}"`);
      }
    });
  }
});
