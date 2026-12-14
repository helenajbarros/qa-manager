import express from "express";
import cors from "cors";
import request from "supertest";

// mesma regra do index.ts
function build(front: string) {
  const allowed = front.split(",").map((o) => o.trim()).filter(Boolean);
  const app = express();
  app.use(cors({ origin(o, cb) {
    if (!o || allowed.length === 0) return cb(null, true);
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return cb(null, true);
    return cb(null, allowed.includes(o));
  } }));
  app.post("/x", (_q, r) => r.json({}));
  return app;
}
it("libera localhost mesmo com FRONTEND_URL de produção", async () => {
  const r = await request(build("https://prod.com")).options("/x").set("Origin", "http://localhost:5173").set("Access-Control-Request-Method", "POST");
  expect(r.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
});
it("bloqueia origem desconhecida", async () => {
  const r = await request(build("https://prod.com")).options("/x").set("Origin", "https://evil.com").set("Access-Control-Request-Method", "POST");
  expect(r.headers["access-control-allow-origin"]).toBeUndefined();
});
