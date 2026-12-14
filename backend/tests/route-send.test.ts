import fs from "fs";
import path from "path";
describe("rotas de envio", () => {
  it("a rota /:id/send deixa qa-manager e pthi passarem", () => {
    const src = fs.readFileSync(path.join(__dirname, "../src/routes/autopilot.routes.ts"), "utf8");
    const i = src.indexOf('router.post("/:id/send"');
    expect(i).toBeGreaterThan(-1);
    expect(src.slice(i, i + 400)).toContain('["qa-manager", "pthi"]');
  });
});
