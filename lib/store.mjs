import { getStore } from "@netlify/blobs";

const store = () => getStore({ name: "superlike", consistency: "strong" });
const blank = () => ({ accounts: {}, history: [], job: null });

export async function read() {
  return (await store().get("dashboard", { type: "json" })) || blank();
}

export async function update(change) {
  const blob = store();
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await blob.getWithMetadata("dashboard", { type: "json" });
    const state = current?.data || blank();
    const result = change(state);
    if (result === false) return false;
    const written = await blob.setJSON("dashboard", state,
      current ? { onlyIfMatch: current.etag } : { onlyIfNew: true });
    if (written.modified) return result;
  }
  throw new Error("并发修改，请重试");
}
