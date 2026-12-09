import { getStore } from "@netlify/blobs";
import { normalizeUid } from "./core.mjs";

const store = () => getStore({ name: "superlike", consistency: "strong" });
const blank = () => ({ accounts: {}, history: [], job: null });

function normalizeAccounts(state) {
  const accounts = {};
  for (const [uid, active] of Object.entries(state.accounts)) {
    const key = normalizeUid(uid);
    accounts[key] = Boolean(accounts[key] || active);
  }
  state.accounts = accounts;
  for (const record of state.history) record.uid = normalizeUid(record.uid);
  return state;
}

export async function read() {
  return normalizeAccounts((await store().get("dashboard", { type: "json" })) || blank());
}

export async function update(change) {
  const blob = store();
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await blob.getWithMetadata("dashboard", { type: "json" });
    const state = normalizeAccounts(current?.data || blank());
    const result = change(state);
    if (result === false) return false;
    const written = await blob.setJSON("dashboard", state,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
    if (written.modified) return result;
  }
  throw new Error("并发修改，请重试");
}
