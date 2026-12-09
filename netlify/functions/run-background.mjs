import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { authorized, csrf, latest, lookup, template } from "../../lib/core.mjs";
import { update } from "../../lib/store.mjs";

export default async function run(request) {
  if (request.method !== "POST" || !authorized(request)) return;
  const form = await request.formData();
  if (form.get("csrf") !== csrf()) return;
  const scope = form.get("scope");
  if (!["all", "new", "review"].includes(scope)) return;
  const id = randomUUID();
  const started = Date.now();
  const uids = await update(state => {
    if (state.job?.running && started - state.job.started < 900000) return false;
    const selected = Object.keys(state.accounts).filter(uid => {
      if (!state.accounts[uid]) return false;
      const record = latest(state, uid);
      return scope === "all" || (scope === "new" && !record) || (scope === "review" && record?.values.includes("待复核"));
    }).slice(0, 100);
    state.job = { id, started, done: 0, total: selected.length, running: true, message: "" };
    return selected;
  });
  if (!uids) return;
  let message = "核验完成";
  try {
    const config = template();
    for (const uid of uids) {
      if (Date.now() - started > 800000) {
        message = "运行时间到限，剩余账号下次查询";
        break;
      }
      const result = await lookup(config, uid);
      await update(state => {
        state.history.push({ uid, ...result, source: "自动", at: new Date().toISOString() });
        if (state.job?.id === id) state.job.done++;
      });
      if (result.stop) {
        message = "微博拒绝请求或限流，剩余账号未查询";
        break;
      }
      await delay(1200);
    }
  } catch {
    message = "核验中止，请检查微博会话配置后重试";
  } finally {
    await update(state => {
      if (state.job?.id !== id) return false;
      Object.assign(state.job, { running: false, message });
    });
  }
}
