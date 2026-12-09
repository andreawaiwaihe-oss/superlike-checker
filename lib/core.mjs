import { createHmac, timingSafeEqual } from "node:crypto";

export const statuses = ["待复核", "未找到", "已点亮"];
export const targets = {
  "吴磊": "1008086de98a1a1a398df9761c706bfaac6b00",
  "张奕然": "100808db807a7a7c131532c93920af92091f0e",
};
const HOST = "https://api.weibo.cn";
const ENDPOINT = "/2/shproxy/chaohua/icon/detail";

export function classify(data, uid) {
  if (data?.union_id !== "chao_like") throw new Error("响应非超like");
  const share = data.share_info;
  let actual;
  try {
    actual = new URL(new URL(share.share_qrcode).searchParams.get("data")).searchParams.get("blogger_uid");
  } catch {}
  if (actual !== uid) throw new Error("响应中的账号 UID 无法核对");
  const section = data.show_sg_info;
  const list = section?.sg_list;
  if (!Array.isArray(list) || list.some(item => typeof item?.name !== "string" || !item.name.trim())) {
    throw new Error("响应缺少可读名单");
  }
  const visible = list.filter(item => item.is_show !== false);
  const partial = visible.length !== list.length || (section.show_all_switch && !section.all_switch_status);
  return {
    nickname: typeof share.user_name === "string" ? share.user_name : "",
    values: Object.entries(targets).map(([name, id]) =>
      visible.some(item => item.page_id === id || (!item.page_id && item.name.trim() === name))
        ? "已点亮" : partial ? "待复核" : "未找到"),
    note: partial ? "名单可能未显示完整" : "",
  };
}

export function template() {
  const { query, headers } = JSON.parse(process.env.WEIBO_REQUEST || "{}");
  if (typeof query !== "string" || !headers || typeof headers !== "object") throw new Error("请配置微博会话");
  const params = new URLSearchParams(query);
  if (params.get("union_id") !== "chao_like" || params.getAll("blogger_uid").length !== 1) throw new Error("会话模板有误");
  return { query, headers };
}

export async function lookup(base, uid) {
  const query = base.query.replace(/(^|&)blogger_uid=[^&]*/, (_, prefix) => prefix + "blogger_uid=" + uid);
  let response;
  try {
    response = await fetch(HOST + ENDPOINT + "?" + query, {
      headers: base.headers, redirect: "error", signal: AbortSignal.timeout(5500)
    });
  } catch {
    return { values: ["待复核", "待复核"], note: "连接微博失败" };
  }
  if (!response.ok) return { values: ["待复核", "待复核"], note: "微博 HTTP " + response.status,
    stop: [401, 403, 429].includes(response.status) };
  let data;
  try { data = await response.json(); } catch {
    return { values: ["待复核", "待复核"], note: "微博返回非 JSON" };
  }
  try { return classify(data, uid); } catch (error) {
    return { values: ["待复核", "待复核"], note: error.message };
  }
}

export function password() {
  const value = process.env.SUPERLIKE_PASSWORD;
  return value?.length >= 16 ? value : null;
}
export function authorized(request) {
  const value = password();
  if (!value) return false;
  const expected = Buffer.from("Basic " + Buffer.from("admin:" + value).toString("base64"));
  const actual = Buffer.from(request.headers.get("authorization") || "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function csrf() {
  return createHmac("sha256", password()).update("superlike-form").digest("hex");
}
export function latest(state, uid) {
  return state.history.findLast(record => record.uid === uid);
}

export function normalizeUid(value) {
  return value.replace(/^0+(?=[0-9])/, "");
}
