// Dumps every Firestore document (typed REST JSON, one per line) to stdout.
// Runs inside the app container; see README.
import { createRequire } from "node:module";
const require = createRequire("/app/package.json");
const { cert } = require("firebase-admin/app");
const sa = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT, "base64").toString("utf8"));
const { access_token } = await cert(sa).getAccessToken();
const root = `projects/${sa.project_id}/databases/(default)/documents`;
const headers = { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" };
async function call(url, init) {
  const r = await fetch(`https://firestore.googleapis.com/v1/${url}`, { headers, ...init });
  if (!r.ok) throw new Error(`firestore ${r.status}`);
  return r.json();
}
let count = 0;
async function walk(parent) {
  let pageToken;
  do {
    const c = await call(`${parent}:listCollectionIds`, { method: "POST", body: JSON.stringify({ pageSize: 100, pageToken }) });
    for (const id of c.collectionIds ?? []) {
      let next;
      do {
        // showMissing: parents without a document can still have subcollections.
        const q = new URLSearchParams({ pageSize: "300", showMissing: "true", ...(next ? { pageToken: next } : {}) });
        const p = await call(`${parent}/${encodeURIComponent(id)}?${q}`);
        for (const d of p.documents ?? []) {
          if (d.createTime) {
            process.stdout.write(JSON.stringify(d) + "\n");
            count++;
          }
        }
        // Only users/{uid} and its aiChats have subcollections.
        if (parent === root || id === "aiChats") for (const d of p.documents ?? []) await walk(d.name);
        next = p.nextPageToken;
      } while (next);
    }
    pageToken = c.nextPageToken;
  } while (pageToken);
}
await walk(root);
console.error(`${count} documents`);
