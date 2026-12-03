// Edit-Task features: admin status -> client status, "Request Data" (default note + document list),
// editable missing-data items, and the General Documentation ZIP.
//
// Runs the real Express app IN-PROCESS against a LOCAL database. SES and S3 are stubbed, so nothing is
// sent or stored anywhere; the script refuses to run unless DATABASE_URL is local.
//   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/biz_test JWT_SECRET=x FRONTEND_URL=http://x node scripts/test-task-requests.js
process.chdir(__dirname + "/..");
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL || "")) { console.error("refusing: DATABASE_URL is not local"); process.exit(2); }
process.env.PORT = "3104"; process.env.NODE_APP_INSTANCE = "9";             // no hourly chaser cron in this process

// ── stubs (installed BEFORE the app loads its modules) ──
const { SESClient } = require("@aws-sdk/client-ses");
const EMAILS = [];
SESClient.prototype.send = async function (cmd) { const i = cmd.input || {}; EMAILS.push({ to: (i.Destination?.ToAddresses || [])[0], subject: i.Message?.Subject?.Data, html: i.Message?.Body?.Html?.Data || "", text: i.Message?.Body?.Text?.Data || "" }); return { MessageId: "stub" }; };
const aws = require("../src/config/aws");
const STORE = new Map();
aws.putObject = async ({ key, body }) => { STORE.set(key, Buffer.from(body)); };
aws.getObjectBuffer = async ({ key }) => { if (!STORE.has(key)) throw new Error("NoSuchKey " + key); return STORE.get(key); };

const jwt = require("jsonwebtoken");
const db = require("../src/db");
const env = require("../src/config/env");
require("../src/index.js");

const BASE = "http://127.0.0.1:3104";
let pass = 0, total = 0;
const check = (n, ok, d) => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : `  -> ${String(d).slice(0, 220)}`)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, path, token, body, form) {
  const r = await fetch(BASE + path, { method, headers: { ...(form ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: "Bearer " + token } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
  const buf = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(buf.toString("utf8")); } catch {}
  return { s: r.status, j, buf, h: r.headers };
}
// minimal ZIP central-directory reader: [{ name, data }]
function readZip(buf) {
  const out = []; let eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); const n = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) { const csize = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), cmtLen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString("utf8"); const lh = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    out.push({ name, data: buf.slice(lh, lh + csize) }); p += 46 + nameLen + extraLen + cmtLen; }
  return out;
}

(async () => {
  await sleep(1500);
  const ids = [];
  const mkUser = async (label, role) => { const { rows: [u] } = await db.query("INSERT INTO users (email,password_hash,name,role,portal_status,must_change_password) VALUES ($1,'x',$2,$3,'active',FALSE) RETURNING id", [`${label}-${Date.now()}@example.com`, label, role]); ids.push(u.id); return u; };
  try {
    const admin = await mkUser("TR Admin", "superadmin"), client = await mkUser("TR Client", "client"), other = await mkUser("TR Other Client", "client");
    const A = jwt.sign({ sub: admin.id, role: "superadmin", name: "TR Admin" }, env.JWT_SECRET), C = jwt.sign({ sub: client.id, role: "client", name: "TR Client" }, env.JWT_SECRET);
    const O = jwt.sign({ sub: other.id, role: "client", name: "x" }, env.JWT_SECRET);

    // ── 1. Admin status -> what the client sees ─────────────────────────────────
    const reqsBody = [{ name: "Bank 0010", maxCount: 2, acceptedTypes: ["pdf"], required: true }, { name: "Bank 0547", maxCount: 2, acceptedTypes: ["pdf"], required: true }];
    let r = await api("POST", `/api/admin/clients/${client.id}/tasks`, A, { title: "Bookkeeping", taskType: "BOOKKEEPING", documentRequests: reqsBody });
    const t = r.j?.data; check("setup: bookkeeping task created with two document requests", r.s === 201 && t?.id, `${r.s} ${r.buf}`);
    const clientSees = async (id) => (await api("GET", `/v3/api/v1/tasks/${id}`, C)).j?.data?.clientProgress;
    const MAP = require("../src/workflows").BOOKKEEPING_ADMIN_STATUS_CLIENT_LABEL;
    let allOk = true, firstBad = null;
    for (const [adminStatus, label] of Object.entries(MAP)) {
      const before = await clientSees(t.id);
      const p = await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus });
      const after = await clientSees(t.id);
      const want = label ?? before;
      if (p.s !== 200 || after !== want) { allOk = false; firstBad ||= `${adminStatus}: got ${after}, want ${want} (http ${p.s})`; }
    }
    check("every admin status updates the status the client sees (18 statuses)", allOk, firstBad);
    check("'Send for automation' / 'Received from automation' show the client 'Work in Progress'", MAP["Send for automation"] === "Work in Progress" && MAP["Received from automation"] === "Work in Progress");
    await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus: "Query sent to client" });
    check("'Query sent to client' tells the client a response is pending", (await clientSees(t.id)) === "Query response pending");
    const info = (await api("POST", `/api/admin/clients/${client.id}/tasks`, A, { title: "Other task", taskType: "info" })).j.data;
    const infoBefore = (await db.query("SELECT client_progress FROM tasks WHERE id=$1", [info.id])).rows[0].client_progress;
    await api("PATCH", `/api/admin/tasks/${info.id}`, A, { adminStatus: "Work in Progress" });
    check("other task types keep their own client status (not changed by the new mapping)", (await db.query("SELECT client_progress FROM tasks WHERE id=$1", [info.id])).rows[0].client_progress === infoBefore, infoBefore);
    check("editing without touching the status does not alter the client status", await (async () => { const b = await clientSees(t.id); await api("PATCH", `/api/admin/tasks/${t.id}`, A, { description: "d" }); return (await clientSees(t.id)) === b; })());
    const bad = await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus: "Nonsense" });
    check("an invalid status is still rejected (400)", bad.s === 400, bad.s);

    const hst = (await api("POST", `/api/admin/clients/${client.id}/tasks`, A, { title: "HST", taskType: "HST" })).j.data;
    const q = await api("PATCH", `/api/admin/tasks/${hst.id}`, A, { adminStatus: "Query received" });
    check("HST accepts 'Query received'", q.s === 200 && q.j?.data?.adminStatus === "Query received", q.s);

    // ── 2. "Request Data": first request with a note ─────────────────────────────
    await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus: "Data not received" });
    const statusBefore = (await db.query("SELECT admin_status, reminder_count FROM tasks WHERE id=$1", [t.id])).rows[0];
    const noteText = "Please upload the requested data for Oct 1 to Oct 31. <script>alert(1)</script>";
    let m = EMAILS.length; r = await api("POST", `/api/admin/tasks/${t.id}/request-data`, A, { period: "Oct 1 - Oct 31", note: noteText, sendEmail: true });
    check("Request Data accepted and emailed", r.s === 200 && r.j?.data?.emailed === true, `${r.s} ${r.buf}`);
    const mail = EMAILS.slice(m)[0] || {};
    check("email goes to the client", String(mail.to).toLowerCase().startsWith("tr client-"), mail.to);
    check("email lists BOTH document fields", mail.html?.includes("Bank 0010") && mail.html?.includes("Bank 0547"), mail.html?.slice(0, 80));
    check("email carries the note and the period", mail.html?.includes("requested data for Oct 1 to Oct 31") && mail.html?.includes("Oct 1 - Oct 31"));
    check("admin-typed HTML is escaped (no script tag in the email)", !mail.html?.includes("<script>") && mail.html?.includes("&lt;script&gt;"));
    check("it is the FIRST-request wording, not 'still missing'", /We need your information/.test(mail.html || "") && !/still missing/i.test(mail.html || ""));
    const after2 = (await db.query("SELECT admin_status, reminder_count, metadata FROM tasks WHERE id=$1", [t.id])).rows[0];
    check("status is unchanged by a Request Data", after2.admin_status === statusBefore.admin_status, after2.admin_status);
    check("the first request is counted so the chaser knows it was sent", after2.reminder_count === statusBefore.reminder_count + 1);
    const bk = (await api("GET", `/v3/api/v1/tasks/${t.id}/document-buckets`, C)).j?.data;
    check("client sees the note and period for the upload fields", bk?.dataRequest?.note === noteText && bk?.dataRequest?.period === "Oct 1 - Oct 31", JSON.stringify(bk?.dataRequest));
    const noReq = (await api("POST", `/api/admin/tasks/${info.id}/request-data`, A, {}));
    check("nothing to request (no fields, no note) is refused (400)", noReq.s === 400, noReq.s);
    check("a client cannot call Request Data (403)", (await api("POST", `/api/admin/tasks/${t.id}/request-data`, C, { note: "x" })).s === 403);
    await api("POST", `/api/admin/tasks/${t.id}/request-data`, A, { note: "no email this time" });
    check("saving without emailing sends nothing", EMAILS.length === m + 1, EMAILS.length - m);

    // ── 3. Partial data: unfinished fields become editable copies ────────────────
    const reqs = (await api("GET", `/api/admin/clients/${client.id}/tasks`, A)).j.data.find((x) => x.id === t.id).metadata.documentRequests;
    await api("PATCH", `/api/admin/tasks/${t.id}`, A, { documentRequests: reqs });
    m = EMAILS.length;
    r = await api("POST", `/api/admin/tasks/${t.id}/missing-data-request`, A, {
      period: "Oct 1 to 15", note: "We have received your data but some are missing, please upload these.", sendEmail: true,
      outstandingKeys: [reqs[1].key],
      items: [{ key: reqs[1].key, name: "Bank - 0547 - Oct 1 to 15 Data missing" }, { key: "not_a_real_key", name: "should be dropped" }] });
    check("missing-data request accepted", r.s === 200 && r.j?.data?.missingDataRequest, `${r.s} ${r.buf}`);
    const mdr = r.j?.data?.missingDataRequest;
    check("only real outstanding fields keep an edited name (unknown key dropped)", JSON.stringify(mdr.items) === JSON.stringify([{ key: reqs[1].key, name: "Bank - 0547 - Oct 1 to 15 Data missing" }]), JSON.stringify(mdr.items));
    const mm = EMAILS.slice(m)[0] || {};
    check("email lists the ADMIN'S edited wording", mm.html?.includes("Bank - 0547 - Oct 1 to 15 Data missing") && !mm.html?.includes(">Bank 0547<"), mm.html?.slice(0, 80));
    check("email does not list the unticked field (Bank 0010)", !mm.html?.includes("Bank 0010"));
    check("email says 'still missing'", /still missing/i.test(mm.html || ""));
    const row = (await db.query("SELECT admin_status, client_progress, metadata FROM tasks WHERE id=$1", [t.id])).rows[0];
    check("original document requests are untouched (names, order)", JSON.stringify(row.metadata.documentRequests.map((q) => q.name)) === JSON.stringify(["Bank 0010", "Bank 0547"]), JSON.stringify(row.metadata.documentRequests.map((q) => q.name)));
    check("status -> Partial Data received; client sees 'Data pending'", row.admin_status === "Partial Data received" && row.client_progress === "Data pending", `${row.admin_status} / ${row.client_progress}`);
    const bk2 = (await api("GET", `/v3/api/v1/tasks/${t.id}/document-buckets`, C)).j?.data;
    const out = (bk2?.requirements || []).find((q) => q.outstanding);
    check("client's upload list shows the admin's wording for the outstanding field", out?.outstandingLabel === "Bank - 0547 - Oct 1 to 15 Data missing" && (bk2.requirements || []).filter((q) => q.outstanding).length === 1, JSON.stringify(out));
    check("a different client cannot see this task's requests (404)", (await api("GET", `/v3/api/v1/tasks/${t.id}/document-buckets`, O)).s === 404);
    const noItems = await api("POST", `/api/admin/tasks/${t.id}/missing-data-request`, A, { period: "p", note: "n" });
    check("a request without edited items still works (defaults to original names)", noItems.s === 200 && Array.isArray(noItems.j?.data?.missingDataRequest?.items) && noItems.j.data.missingDataRequest.items.length === 0);

    // ── 3b. A submitted task is handed back to the client when more data is asked for ──
    const up1 = async (slot) => { const fd = new FormData(); fd.append("file", new Blob([Buffer.from("%PDF-x" + slot)], { type: "application/pdf" }), `s${slot}.pdf`); fd.append("category", reqs[0].key); fd.append("slotIndex", String(slot)); return api("POST", `/v3/api/v1/tasks/${t.id}/documents/upload`, C, null, fd); };
    const state = async () => (await db.query("SELECT status, completed_at, closed_at FROM tasks WHERE id=$1", [t.id])).rows[0];
    const submit = () => api("POST", `/v3/api/v1/tasks/${t.id}/documents/submit`, C, { uploadedDocuments: { [reqs[0].key]: ["s1.pdf"] } });
    const ask = () => api("POST", `/api/admin/tasks/${t.id}/missing-data-request`, A, { period: "p", note: "n" });

    await up1(1);
    await submit();
    const blocked = await submit();
    check("after submit the client cannot submit again (409)", (await state()).status === "complete" && blocked.s === 409, `${blocked.s}`);
    await ask();
    let st = await state();
    const again = await up1(2);
    check("missing-data request reopens the task and more files can be added", st.status === "pending" && !st.completed_at && (again.s === 200 || again.s === 201), `${st.status} ${again.s} ${again.buf}`);
    check("client can submit again", (await submit()).s === 200 && (await state()).status === "complete");
    await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus: "Partial Data received", description: "unrelated edit" });
    check("re-saving the same status does NOT undo the resubmission", (await state()).status === "complete");
    await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus: "Review" });
    check("another status does not reopen", (await state()).status === "complete");
    await api("PATCH", `/api/admin/tasks/${t.id}`, A, { adminStatus: "Partial Data received" });
    st = await state();
    check("changing the status to Partial Data received reopens", st.status === "pending" && !st.completed_at, st.status);
    const logged = (await db.query("SELECT COUNT(*)::int AS c FROM task_activity_log WHERE task_id=$1 AND action='task_reopened_for_client'", [t.id])).rows[0].c;
    check("each reopening is recorded in All activity", logged === 2, logged);
    await submit();
    await api("POST", `/api/admin/tasks/${t.id}/close`, A, {});
    await ask();
    check("a task the admin closed is not reopened", (await state()).status === "complete");
    await api("POST", `/api/admin/tasks/${t.id}/reopen`, A, {});

    // ── 3c. One zip per requested document; zip uploads; Take-On digit rules; title ──
    const put = async (cat, name, slot) => { const fd = new FormData(); fd.append("file", new Blob([Buffer.from(name)]), name); fd.append("category", cat); fd.append("slotIndex", String(slot)); return api("POST", `/v3/api/v1/tasks/${t.id}/documents/upload`, C, null, fd); };
    const zipUp = await put(reqs[1].key, "scans.zip", 1);
    check("a .zip file can be uploaded", zipUp.s === 200 || zipUp.s === 201, `${zipUp.s} ${zipUp.buf}`);
    const one = await api("GET", `/api/admin/tasks/${t.id}/documents/archive?category=${reqs[1].key}`, A);
    const names = one.s === 200 ? readZip(one.buf).map((e) => e.name) : [];
    check("per-document zip holds only that document's files", names.length === 1 && names[0].endsWith("scans.zip") && one.h.get("content-disposition").includes(reqs[1].key), `${one.s} ${names}`);
    check("per-document zip with nothing uploaded is 404", (await api("GET", `/api/admin/tasks/${t.id}/documents/archive?category=nope`, A)).s === 404);

    const takeOn = `/api/admin/clients/${client.id}/client-take-on`;
    const schema = (await api("GET", takeOn, A)).j.data.schema.sections.flatMap((x) => x.fields);
    const staff = schema.find((f) => f.key === "support_staff");
    check("Support Staff is a drop-down of admins", staff.type === "select" && staff.options.length > 0, JSON.stringify(staff));
    const save = (answers) => api("PUT", takeOn, A, { answers, submit: false });
    check("8-digit SIN is rejected", (await save({ main_contact_sin: "12345678" })).s === 400);
    check("11-digit phone is rejected", (await save({ sec_contact_phone: "14165551001" })).s === 400);
    check("9-digit SIN and 10-digit phone save", (await save({ main_contact_sin: "123456789", main_contact_phone: "4165551001", support_staff: "Old Name" })).s === 200);
    check("a previously saved free-text staff name stays selectable", (await api("GET", takeOn, A)).j.data.schema.sections.flatMap((x) => x.fields).find((f) => f.key === "support_staff").options.includes("Old Name"));
    await db.query("UPDATE client_take_on_submissions SET answers = answers || '{\"main_contact_phone\":\"+1-416\"}'::jsonb WHERE client_id=$1", [client.id]);
    check("an old unchanged value does not block saving", (await save({ main_contact_phone: "+1-416", main_contact_sin: "123456789" })).s === 200);

    const { taskTitle } = require("../src/helpers");
    check("bookkeeping title carries the period", taskTitle("Bookkeeping", "BOOKKEEPING", { bookkeepingPeriod: { start: "2026-11-01", end: "2026-11-30" } }) === "Bookkeeping - November 1, 2026 to November 30, 2026");
    check("a typed title or a task without a period is left alone", taskTitle("My books", "BOOKKEEPING", { bookkeepingPeriod: { start: "2026-11-01", end: "2026-11-30" } }) === "My books" && taskTitle("Bookkeeping", "BOOKKEEPING", {}) === "Bookkeeping");
    await api("PUT", takeOn, A, { answers: { bookkeeping: "Yes", bookkeeping_period: "Monthly", bookkeeping_first_date: "2099-01-01" }, submit: true });
    await api("PUT", takeOn, A, { answers: { bookkeeping: "Yes", bookkeeping_period: "Monthly", bookkeeping_first_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10) }, submit: true });
    await sleep(800);
    const titles = (await db.query("SELECT title FROM tasks WHERE client_id=$1 AND metadata->>'autoGenerated'='true' AND task_type='BOOKKEEPING'", [client.id])).rows.map((x) => x.title);
    check("a generated task is stored with the period in its title", titles.length > 0 && titles.every((x) => /^Bookkeeping - \w+ \d+, \d{4} to \w+ \d+, \d{4}$/.test(x)), titles);

    // ── 3d. Released app versions can keep adding files (they offer slots 1..quantity) ──
    const buckets = (await api("GET", `/v3/api/v1/tasks/${t.id}/document-buckets`, C)).j.data;
    const rows = buckets.requirements;
    check("every unlimited request offers an empty slot within quantity",
      rows.every((q) => q.unlimited && q.slots.some((s) => !s.uploadedFile && s.slotIndex <= q.quantity)), JSON.stringify(rows.map((q) => [q.quantity, q.uploadedCount])));
    check("totals count one file per request as enough", buckets.summary.totalSlots === rows.reduce((n, q) => n + Math.max(1, q.uploadedCount), 0) && buckets.summary.complete === rows.every((q) => q.uploadedCount > 0), JSON.stringify(buckets.summary));

    // ── 3e. Superadmin-editable document list; Client Take-On attachments ──────────
    const SA = A;
    const plain = await mkUser("zz-plain", "admin");
    const PA = jwt.sign({ sub: plain.id, role: "admin" }, env.JWT_SECRET);
    const first = (await api("GET", "/api/admin/document-list", A)).j.data;
    check("any admin reads the list; it starts with the five company documents", first.length === 5 && first[0].key === "certificate_of_incorporation", JSON.stringify(first));
    check("a normal admin reads but cannot change the list (403)", (await api("GET", "/api/admin/document-list", PA)).s === 200 && (await api("PUT", "/api/admin/document-list", PA, { items: [] })).s === 403);
    check("a client cannot read it (403)", (await api("GET", "/api/admin/document-list", C)).s === 403);
    const saved = await api("PUT", "/api/admin/document-list", SA, { items: [{ key: "franchise_agreement", name: "Franchise Agreement" }, { name: "  GST Letter " }, { name: "gst letter" }, { name: "" }] });
    check("superadmin saves: renamed keeps its key, blanks and repeats dropped", saved.s === 200 && JSON.stringify(saved.j.data) === JSON.stringify([{ key: "franchise_agreement", name: "Franchise Agreement" }, { key: "gst_letter", name: "GST Letter" }]), `${saved.s} ${saved.buf}`);
    check("the saved list is what admins then read", (await api("GET", "/api/admin/document-list", A)).j.data.length === 2);

    const att = `/api/admin/clients/${client.id}/attachments`;
    const form = (name, withFile = true) => { const fd = new FormData(); fd.append("name", name); if (withFile) fd.append("file", new Blob([Buffer.from("x")], { type: "application/pdf" }), "reg.pdf"); return fd; };
    check("a document needs a name and a file (400)", (await api("POST", att, A, null, form(""))).s === 400 && (await api("POST", att, A, null, form("n", false))).s === 400);
    const up2 = await api("POST", att, A, null, form("Registers"));
    check("admin uploads a named document", up2.s === 201 && up2.j.data.name === "Registers" && up2.j.data.fileName === "reg.pdf", `${up2.s} ${up2.buf}`);
    check("it is listed", (await api("GET", att, A)).j.data.length === 1);
    check("the client cannot list or upload (403)", (await api("GET", att, C)).s === 403);
    check("download gives a link", (await api("GET", `/api/admin/client-attachments/${up2.j.data.id}/download`, A)).j?.data?.downloadUrl?.startsWith("http"));
    check("remove works and a bad id is 404", (await api("DELETE", `/api/admin/client-attachments/${up2.j.data.id}`, A)).s === 200 && (await api("DELETE", "/api/admin/client-attachments/nope", A)).s === 404);

    const sections = (await api("GET", `/api/admin/clients/${client.id}/client-take-on`, A)).j.data.schema.sections.map((x) => x.key);
    check("Client Take-On no longer has the incorporation checklist", !sections.includes("incorporation_docs"), sections);
    await db.query("UPDATE client_take_on_submissions SET answers = answers || '{\"incorporation_documents\":[{\"document_name\":\"Registers\"}]}'::jsonb WHERE client_id=$1", [client.id]);
    await api("PUT", `/api/admin/clients/${client.id}/client-take-on`, A, { answers: { client_name: "x" }, submit: false });
    const kept = (await db.query("SELECT answers FROM client_take_on_submissions WHERE client_id=$1", [client.id])).rows[0].answers;
    check("what was recorded in the old checklist is not lost on save", kept.incorporation_documents?.[0]?.document_name === "Registers", JSON.stringify(kept.incorporation_documents));

    // ── 3f. HST and T2 tasks with requested documents reach the app ─────────────
    const tko = `/api/admin/clients/${client.id}/client-take-on`;
    const hstSchema = (await api("GET", tko, A)).j.data.schema.sections.find((x) => x.key === "hst_details").fields.map((f) => f.key);
    check("HST tab has a Documents requested list", hstSchema.includes("hst_document_requests"), hstSchema);
    await db.query("DELETE FROM tasks WHERE client_id=$1 AND task_type IN ('HST','BOOKKEEPING') AND metadata->>'autoGenerated'='true'", [client.id]);
    await api("PUT", tko, A, { answers: { hst: "Yes", hst_period: "Monthly", bookkeeping: "Yes", bookkeeping_period: "Monthly",
      bookkeeping_first_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      bookkeeping_document_requests: [{ name: "BK Bank" }], hst_document_requests: [{ name: "HST Sales Report" }] }, submit: true });
    await sleep(1000);
    const gen = (await db.query("SELECT task_type, metadata->'documentRequests' AS r FROM tasks WHERE client_id=$1 AND metadata->>'autoGenerated'='true' AND task_type IN ('HST','BOOKKEEPING')", [client.id])).rows;
    check("new HST tasks get the HST list, Bookkeeping keeps its own", gen.some((x) => x.task_type === "HST") && gen.every((x) => (x.r?.[0]?.name) === (x.task_type === "HST" ? "HST Sales Report" : "BK Bank")), JSON.stringify(gen));
    for (const type of ["HST", "CORPORATE_TAX_RETURN"]) {
      const tk = (await api("POST", `/api/admin/clients/${client.id}/tasks`, A, { title: type, taskType: type, documentRequests: [{ name: "Statement" }] })).j.data;
      const det = (await api("GET", `/v3/api/v1/tasks/${tk.id}/details`, C)).j?.data;
      check(`${type}: the app is sent the requested document`, det?.fields?.documentBuckets?.[0]?.label === "Statement", JSON.stringify(det?.fields?.documentBuckets));
    }

    // ── 3f. Emails switched off for a client: nothing reaches them, by any route ──
    const { rows: [bc] } = await db.query("INSERT INTO users (email,password_hash,name,role,portal_status,must_change_password) VALUES ('zz-blocked@example.com','x','Zz Blocked','client','pending',FALSE) RETURNING id");
    ids.push(bc.id);
    const BC = jwt.sign({ sub: bc.id, role: "client", name: "Zz Blocked" }, env.JWT_SECRET);
    const sentTo = (n) => EMAILS.slice(n).filter((e) => e.to === "zz-blocked@example.com").length;
    check("the switch can be turned on", (await api("PATCH", `/api/admin/clients/${bc.id}`, A, { emailsBlocked: true })).s === 200
      && (await api("GET", `/api/admin/clients/${bc.id}`, A)).j.data.emailsBlocked === true);
    check("a non-boolean value is refused (400)", (await api("PATCH", `/api/admin/clients/${bc.id}`, A, { emailsBlocked: "yes" })).s === 400);
    let e0 = EMAILS.length;
    const inv = await api("POST", `/api/admin/clients/${bc.id}/resend-invite`, A);
    check("resend invite is refused and sends nothing", inv.s === 409 && sentTo(e0) === 0, inv.s);
    const bt = (await api("POST", `/api/admin/clients/${bc.id}/tasks`, A, { title: "Bookkeeping", taskType: "BOOKKEEPING", config: { bookkeepingFrequency: "Monthly" }, documentRequests: [{ name: "Bank" }] })).j.data;
    e0 = EMAILS.length;
    const rd = await api("POST", `/api/admin/tasks/${bt.id}/request-data`, A, { note: "n", sendEmail: true });
    check("'Request data' sends nothing and says why", sentTo(e0) === 0 && /turned off/.test(rd.j?.data?.emailError || rd.j?.message || ""), rd.buf);
    const md = await api("POST", `/api/admin/tasks/${bt.id}/missing-data-request`, A, { note: "n", sendEmail: true });
    check("a missing-data request sends nothing", sentTo(e0) === 0 && /turned off/.test(md.j?.data?.emailError || ""), md.buf);
    const { sendQueryReminderEmail, EmailBlockedError } = require("../src/config/aws");
    let threw = null; try { await sendQueryReminderEmail({ toEmail: "ZZ-Blocked@Example.com", clientName: "x", taskTitle: "t", taskType: "HST" }); } catch (err) { threw = err; }
    check("the send function itself refuses, whatever the letter case", threw instanceof EmailBlockedError && sentTo(e0) === 0);
    check("a blocked task gets no reminder and no count from the hourly job", await (async () => {
      await db.query("UPDATE tasks SET reminder_count=0, last_reminder_sent_at=NULL, admin_status='Query sent to client' WHERE id=$1", [bt.id]);
      await require("../src/chaser-scheduler").runChaserSweep(new Date("2026-12-02T15:00:00Z"));
      const r = (await db.query("SELECT reminder_count FROM tasks WHERE id=$1", [bt.id])).rows[0].reminder_count;
      return r === 0 && sentTo(e0) === 0;
    })());
    await api("PATCH", `/api/admin/clients/${bc.id}`, A, { emailsBlocked: false });
    e0 = EMAILS.length;
    await api("POST", `/api/admin/tasks/${bt.id}/request-data`, A, { note: "n", sendEmail: true });
    check("turned back on, emails go again", sentTo(e0) === 1);
    void BC;

    // ── 4. General Documentation: download everything as one ZIP ─────────────────
    const up = async (field, name, body, slot = 1) => { const fd = new FormData(); fd.append("file", new Blob([Buffer.from(body)], { type: "application/pdf" }), name); fd.append("fieldKey", field); fd.append("slotIndex", String(slot)); return api("POST", "/v3/api/v1/general-docs/upload", C, null, fd); };
    check("archive with no uploads is 404 (not an empty zip)", (await api("GET", `/api/admin/clients/${client.id}/general-docs/archive`, A)).s === 404);
    await api("PUT", `/api/admin/clients/${client.id}/general-docs`, A, { enabled: true, fields: [{ key: "bank_0010", name: "Bank Account 0010", maxCount: 3, acceptedTypes: ["pdf"] }, { key: "bank_0547", name: "Bank Account 0547", maxCount: 3, acceptedTypes: ["pdf"] }] });
    const u1 = await up("bank_0010", "jan.pdf", "%PDF-0010-jan", 1), u2 = await up("bank_0010", "feb.pdf", "%PDF-0010-feb", 2), u3 = await up("bank_0547", "jan.pdf", "%PDF-0547-jan", 1);
    check("client uploads three files (two fields; two for the same account)", [u1, u2, u3].every((x) => x.s === 200 || x.s === 201), [u1.s, u2.s, u3.s]);
    const z = await api("GET", `/api/admin/clients/${client.id}/general-docs/archive`, A);
    check("ZIP download works (200, application/zip, attachment)", z.s === 200 && z.h.get("content-type") === "application/zip" && /attachment; filename=".*general_documents\.zip"/.test(z.h.get("content-disposition") || ""), `${z.s} ${z.h.get("content-type")}`);
    const entries = z.s === 200 ? readZip(z.buf) : [];
    check("ZIP holds all three files, named by document field", JSON.stringify(entries.map((e) => e.name).sort()) === JSON.stringify(["Bank Account 0010_1_jan.pdf", "Bank Account 0010_2_feb.pdf", "Bank Account 0547_1_jan.pdf"]), entries.map((e) => e.name));
    check("ZIP contents are byte-identical to what the client uploaded", entries.every((e) => (e.data.toString() === { "Bank Account 0010_1_jan.pdf": "%PDF-0010-jan", "Bank Account 0010_2_feb.pdf": "%PDF-0010-feb", "Bank Account 0547_1_jan.pdf": "%PDF-0547-jan" }[e.name])));
    check("a client cannot download the admin archive (403)", (await api("GET", `/api/admin/clients/${client.id}/general-docs/archive`, C)).s === 403);
    check("unknown client -> 404", (await api("GET", "/api/admin/clients/00000000-0000-0000-0000-000000000000/general-docs/archive", A)).s === 404);
  } catch (e) { check("test completed without throwing", false, e.stack || e.message); }
  finally {
    await db.query("DELETE FROM tasks WHERE client_id = ANY($1)", [ids]); await db.query("DELETE FROM general_doc_uploads WHERE client_id = ANY($1)", [ids]);
    await db.query("DELETE FROM users WHERE id = ANY($1)", [ids]);
    console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
  }
})();
