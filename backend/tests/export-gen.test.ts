jest.mock("../src/config/db", () => ({ prisma: {} }));
import fs from "fs";
import path from "path";
import { buildExport } from "../src/services/export";
import { sampleInput } from "./fixtures-export";

it("grava variantes em disco (EXPORT_DIR)", async () => {
  const dir = process.env.EXPORT_DIR;
  if (!dir) return;
  const variants = JSON.parse(process.env.EXPORT_VARIANTS || "[]");
  for (const v of variants) {
    const r = await buildExport(sampleInput(v.tabs !== false), v.opts);
    for (const [p, c] of r.files) {
      const f = path.join(dir, v.name, p);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, c);
    }
    fs.writeFileSync(path.join(dir, v.name, "_warnings.json.txt"), JSON.stringify(r.warnings, null, 1));
  }
});
