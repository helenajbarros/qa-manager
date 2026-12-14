import { chromium } from "playwright";
import { manageOwnData, setAutoTag } from "/tmp/qa/qa-autopilot/backend/src/services/own-data";
(async () => {
  const mode = process.argv[2];
  const tag = process.argv[3] || "QA-AUTO";
  setAutoTag(tag);
  const b = await chromium.launch({ executablePath: "/sessions/practical-elegant-cerf/tmp/chromium", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const { patchContext } = require("/tmp/qa/qa-autopilot/backend/src/services/browser-compat"); const ctx = await patchContext(await b.newContext());
  const r = await manageOwnData(ctx, ["http://127.0.0.1:4020/"], { tag, edit: mode !== "list", remove: mode === "clean" });
  console.log(JSON.stringify({ found: r.found.map((f) => f.text), edited: r.edited, deleted: r.deleted, skipped: r.skipped }));
  await b.close();
})();
