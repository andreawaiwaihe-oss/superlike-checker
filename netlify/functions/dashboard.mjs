import { authorized, csrf, latest, normalizeUid, password, statuses } from "../../lib/core.mjs";
import { read, update } from "../../lib/store.mjs";

const UID = /^(?:https?:\/\/(?:www\.|m\.)?weibo\.com\/u\/)?([0-9]{1,20})\/?$/;
const escape = value => String(value ?? "").replace(/[&<>"']/g,
  char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
const headers = { "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff",
  "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" };
const response = (body, status = 200, extra = {}) => new Response(body, { status, headers: { ...headers, ...extra } });
const redirect = path => response(null, 303, { Location: path });
const form = (path, content) => `<form method="post" action="${path}"><input type="hidden" name="csrf" value="${csrf()}">${content}</form>`;
const field = uid => `<input type="hidden" name="uid" value="${escape(uid)}">`;
const page = (body, status = 200) => response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>超like 核验后台</title>
<style>
*{box-sizing:border-box}body{background:#f5f4fb;color:#231b3d;font:15px system-ui,sans-serif;margin:0}
main{max-width:1050px;margin:auto;padding:32px 18px}h1{font-size:30px}h2{font-size:18px}
section{background:#fff;border:1px solid #e3dff0;border-radius:14px;padding:18px;margin:14px 0;overflow:auto}
button,input,select,textarea{font:inherit;margin:4px;padding:8px}button{border:0;border-radius:8px;background:#5142a6;color:#fff;cursor:pointer}
textarea{display:block;width:min(100%,520px);min-height:90px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px;border-bottom:1px solid #eee;white-space:nowrap}a{color:#4e3ba9}
</style><main>${body}</main></html>`, status, {"Content-Type":"text/html; charset=utf-8"});
const table = (labels, rows) => `<table><thead><tr>${labels.map(v=>`<th>${v}</th>`).join("")}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const csv = value => {
  let text = String(value ?? "");
  if (/^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};
const localDate = value => new Intl.DateTimeFormat("zh-CN", { timeZone:"Asia/Shanghai", dateStyle:"short", timeStyle:"medium" }).format(new Date(value));

export default async function dashboard(request) {
  if (!password()) return response("请配置至少 16 字符的 SUPERLIKE_PASSWORD", 503);
  if (!authorized(request)) return response("请登录", 401, { "WWW-Authenticate":'Basic realm="Superlike", charset="UTF-8"' });
  const url = new URL(request.url);
  if (request.method === "POST") {
    const values = await request.formData();
    if (values.get("csrf") !== csrf()) return response("页面已过期，请刷新", 403);
    const action = values.get("action");
    const submittedUid = values.get("uid");
    if (action === "add") {
      const lines = String(values.get("uids") || "").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      const matches = lines.map(line => UID.exec(line));
      if (!matches.length || matches.some(x => !x)) return page('<a href="/">返回</a><p>每行请输入一个 UID 或微博主页链接。</p>',400);
      const unique = new Set(matches.map(match => normalizeUid(match[1])));
      const counts = await update(state => {
        let added = 0;
        let restored = 0;
        for (const uid of unique) {
          if (state.accounts[uid]) continue;
          if (Object.hasOwn(state.accounts, uid)) restored++;
          else added++;
          state.accounts[uid] = true;
        }
        return { added, restored, skipped: matches.length - added - restored };
      });
      return redirect("/?" + new URLSearchParams(counts));
    }
    if (typeof submittedUid !== "string" || !/^[0-9]{1,20}$/.test(submittedUid)) return response("UID 无效",400);
    const uid = normalizeUid(submittedUid);
    if (action === "archive") {
      await update(state => { if (uid in state.accounts) state.accounts[uid] = false; });
      return redirect("/");
    }
    if (action === "review") {
      const pair = [values.get("wu"), values.get("zhang")];
      const note = String(values.get("note") || "");
      if (pair.some(v => !statuses.includes(v)) || note.length > 500) return response("复核信息无效",400);
      const saved = await update(state => {
        if (!(uid in state.accounts)) return false;
        state.history.push({ uid, values:pair, note, source:"人工", at:new Date().toISOString(),
          nickname: latest(state, uid)?.nickname || "" });
      });
      return saved === false ? response("账号不存在",404) : redirect("/history?uid=" + uid);
    }
    return response(null,400);
  }
  if (request.method !== "GET") return response(null,405);
  const state = await read();
  if (url.pathname.endsWith("/export")) {
    const rows = [["UID","微博昵称","吴磊","张奕然","备注","来源","北京时间"],
      ...state.history.map(r=>[r.uid,r.nickname,...r.values,r.note,r.source,localDate(r.at)])];
    return response("\uFEFF" + rows.map(row=>row.map(csv).join(",")).join("\r\n"),200,
      {"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="superlike-history.csv"'});
  }
  if (url.pathname.endsWith("/history")) {
    const uid = normalizeUid(url.searchParams.get("uid") || "");
    if (!Object.hasOwn(state.accounts, uid)) return response("账号不存在",404);
    const options = statuses.map(v=>`<option>${v}</option>`).join("");
    const records = state.history.filter(r=>r.uid===uid).reverse();
    return page(`<a href="/">返回</a><h1>${escape(uid)} 核验历史</h1><section>${form("/",
      field(uid) + `<label>吴磊<select name="wu">${options}</select></label><label>张奕然<select name="zhang">${options}</select></label>
      <input name="note" maxlength="500" placeholder="复核备注"><button name="action" value="review">保存复核</button>`)}
      </section><section>${table(["北京时间","昵称","吴磊","张奕然","备注","来源"],
        records.map(r=>[localDate(r.at),r.nickname,...r.values,r.note,r.source].map(escape)))}</section>`);
  }
  const rows = Object.keys(state.accounts).filter(uid=>state.accounts[uid]).map(uid=>{
    const r = latest(state,uid);
    return [`<a href="/history?uid=${uid}">${uid}</a>`, ...[r?.nickname,...(r?.values || ["待查","待查"]),r?.note].map(escape),
      form("/",field(uid)+'<button name="action" value="archive">移出</button>')];
  });
  const counts = ["added", "restored", "skipped"].map(key => url.searchParams.get(key));
  const notice = counts.every(value => /^[0-9]+$/.test(value || ""))
    ? `<p role="status">新增 ${counts[0]} 筆 · 恢復 ${counts[1]} 筆 · 略過重複 ${counts[2]} 筆</p>` : "";
  const job = state.job;
  const busy = job?.running && Date.now() - job.started < 900000;
  const controls = busy ? "" : form("/.netlify/functions/run-background",
    '<button name="scope" value="all">查全部</button><button name="scope" value="new">只查新增</button><button name="scope" value="review">重查待复核</button>')
    .replace("<form ",'<form target="_blank" ');
  return page(`<h1>超like 核验后台</h1><section>${form("/",'<label>UID 或微博主页链接，每行一个<textarea name="uids" required></textarea></label><button name="action" value="add">导入账号</button>')}${notice}</section>
  <section>${controls}<p>${job ? escape(`${job.done}/${job.total} · ${busy ? "查询中" : job.message || "批次已超时"}`) : ""}</p>
  <a href="/">刷新核验进度</a> · <a href="/export">下载历史 CSV</a></section>
  <section><h2>账号清单 · ${rows.length}</h2>${table(["UID","昵称","吴磊","张奕然","备注","操作"],rows)}</section>`);
}

export const config = { path: ["/", "/history", "/export"], preferStatic: false };
