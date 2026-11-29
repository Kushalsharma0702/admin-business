// routes/general-docs.js — General Documentation: admin config + client uploads
const express = require("express");
const multer  = require("multer");
const db      = require("../db");
const { fail, ok } = require("../helpers");
const { requireAuth } = require("../middleware/auth");
const { getDownloadUrl, getObjectBuffer, putObject, buildS3Key, sendReuploadRequestEmail } = require("../config/aws");
const { streamZip } = require("../zip");
const env = require("../config/env");

// ── Helpers ───────────────────────────────────────────────────────────────────

const ACCEPTED_TYPES = ["pdf", "jpg", "jpeg", "png", "xls", "xlsx", "doc", "docx", "csv", "zip"];

function validateFields(fields) {
  if (!Array.isArray(fields)) return "fields must be an array";
  for (const f of fields) {
    if (!f.key || typeof f.key !== "string") return "Each field must have a string key";
  }
  return null;
}

function normalizeFields(fields) {
  return fields.map((f, idx) => ({
    key:           f.key.trim().toLowerCase().replace(/\s+/g, "_"),
    name:          (f.name || f.key || "").trim(),
    placeholder:   (f.placeholder || "").trim(),
    required:      f.required === true,
    // Policy: every field takes all file types and any number of files; any
    // admin-sent maxCount/acceptedTypes are ignored.
    maxCount:      null,
    acceptedTypes: ACCEPTED_TYPES,
    notes:         (f.notes || "").trim(),
    displayOrder:  typeof f.displayOrder === "number" ? f.displayOrder : idx + 1,
  }));
}

// Every client gets this field out of the box — the Flutter onboarding
// screen's "I will provide the incorporation documents" checkbox renders an
// upload control directly beneath it, but only once a general_doc_configs
// row with at least one field exists; before this, that row was never
// created until an admin manually ran "Configure" on the General Docs tab,
// so the checkbox had nothing to render against for a brand-new client.
const DEFAULT_GENERAL_DOC_FIELDS = [
  {
    key: "incorporation_documents", name: "Incorporation Documents",
    placeholder: "", required: false, maxCount: 5,
    acceptedTypes: ACCEPTED_TYPES, notes: "", displayOrder: 1,
  },
];

// The onboarding form shows this checklist right under "I will provide the
// incorporation documents", and that upload has to be there by default. The
// default above only applies to a client with no checklist yet; once an admin
// saves their own fields (or switches the checklist off) it was gone. Merge it
// back in for the client-facing reads/uploads without touching what the admin
// saved: an admin who defines their own "incorporation_documents" field wins.
function withIncorporationField(cfg) {
  const own = cfg && cfg.enabled ? (cfg.fields || []) : [];
  const has = own.some((f) => f.key === DEFAULT_GENERAL_DOC_FIELDS[0].key);
  return {
    ...(cfg || {}),
    enabled: true,
    fields: has ? own : [DEFAULT_GENERAL_DOC_FIELDS[0], ...own],
  };
}

async function getConfigForClient(clientId) {
  const { rows: [cfg] } = await db.query(
    "SELECT * FROM general_doc_configs WHERE client_id=$1",
    [clientId]
  );
  if (cfg) return cfg;

  const { rows: [created] } = await db.query(
    `INSERT INTO general_doc_configs (client_id, enabled, fields)
     VALUES ($1, true, $2)
     ON CONFLICT (client_id) DO NOTHING
     RETURNING *`,
    [clientId, JSON.stringify(DEFAULT_GENERAL_DOC_FIELDS)]
  );
  if (created) return created;

  // Lost a race with a concurrent request that inserted first — read it back.
  const { rows: [existing] } = await db.query(
    "SELECT * FROM general_doc_configs WHERE client_id=$1",
    [clientId]
  );
  return existing || null;
}

async function getUploadsForClient(clientId) {
  const { rows } = await db.query(
    "SELECT * FROM general_doc_uploads WHERE client_id=$1 ORDER BY field_key, slot_index",
    [clientId]
  );
  return rows;
}

function buildDocStatus(config, uploads) {
  if (!config || !config.enabled) return { enabled: false, fields: [], overall: "not_required" };

  const fields = (config.fields || []).map((f) => {
    // A file flagged reupload_requested still occupies its slot (admin needs to
    // see what's there) but must NOT count toward completion — that's the whole
    // point of asking for a replacement.
    const allFieldUploads = uploads.filter((u) => u.field_key === f.key);
    // Unlimited uploads, all types — also overrides limits saved before this policy.
    const maxCount = Math.max(1, allFieldUploads.length);
    f = { ...f, maxCount, acceptedTypes: ACCEPTED_TYPES };
    const fulfilledUploads = allFieldUploads.filter((u) => u.status === "uploaded");
    // Every used slot plus one free "add another" slot.
    const slotCount = Math.max(0, ...allFieldUploads.map((u) => u.slot_index)) + 1;
    const slots = Array.from({ length: slotCount }, (_, i) => {
      const slotIdx = i + 1;
      const upload = allFieldUploads.find((u) => u.slot_index === slotIdx) || null;
      return {
        slotIndex:    slotIdx,
        uploadedFile: upload ? {
          id:               upload.id,
          fileName:         upload.file_name,
          originalFilename: upload.original_filename,
          fileType:         upload.file_type,
          fileSize:         Number(upload.file_size),
          s3Key:            upload.s3_key,
          uploadedAt:       upload.uploaded_at,
          reuploadReason:      upload.reupload_reason || null,
          reuploadRequestedAt: upload.reupload_requested_at || null,
        } : null,
        status: upload ? upload.status : "pending",
      };
    });

    return {
      ...f,
      uploadedCount: fulfilledUploads.length,
      pendingCount:  Math.max(0, f.maxCount - fulfilledUploads.length),
      slots,
      status: f.required
        ? (fulfilledUploads.length >= f.maxCount ? "complete" : "pending")
        : (fulfilledUploads.length > 0 ? "complete" : "optional"),
    };
  });

  const requiredFields = fields.filter((f) => f.required);
  const allRequiredComplete = requiredFields.every((f) => f.status === "complete");
  const anyUploaded = uploads.length > 0;

  const overall = allRequiredComplete
    ? "submitted"
    : anyUploaded ? "partial" : "pending";

  return { enabled: true, fields, overall };
}

// ── Admin Router ──────────────────────────────────────────────────────────────

const adminRouter = express.Router();
adminRouter.use(requireAuth("admin"));

// GET /api/admin/clients/:clientId/general-docs
// Returns the config + upload status for a client
adminRouter.get("/clients/:clientId/general-docs", async (req, res) => {
  const { rows: [client] } = await db.query(
    "SELECT id FROM users WHERE (id::text=$1 OR slug=$1) AND role='client'",
    [req.params.clientId]
  );
  if (!client) return res.status(404).json(fail("Client not found"));

  const [config, uploads] = await Promise.all([
    getConfigForClient(client.id),
    getUploadsForClient(client.id),
  ]);

  // Show the client's default incorporation upload to the admin too, keeping
  // the admin's own fields and on/off toggle exactly as saved.
  const adminFields = config?.fields || [];
  const withIncorp = adminFields.some((f) => f.key === DEFAULT_GENERAL_DOC_FIELDS[0].key)
    ? adminFields : [DEFAULT_GENERAL_DOC_FIELDS[0], ...adminFields];
  const status = buildDocStatus({ ...(config || {}), fields: withIncorp }, uploads);

  return res.json(ok({
    clientId:    client.id,
    config:      config ? { enabled: config.enabled, fields: config.fields, updatedAt: config.updated_at } : null,
    ...status,
    uploadCount: uploads.length,
    uploads:     uploads.map((u) => ({
      id:               u.id,
      fieldKey:         u.field_key,
      slotIndex:        u.slot_index,
      fileName:         u.file_name,
      originalFilename: u.original_filename,
      fileType:         u.file_type,
      fileSize:         Number(u.file_size),
      s3Key:            u.s3_key,
      uploadedAt:       u.uploaded_at,
    })),
  }, "General documentation status fetched"));
});

// PUT /api/admin/clients/:clientId/general-docs
// Create or update the general doc config for a client
adminRouter.put("/clients/:clientId/general-docs", async (req, res) => {
  const { rows: [client] } = await db.query(
    "SELECT id FROM users WHERE (id::text=$1 OR slug=$1) AND role='client'",
    [req.params.clientId]
  );
  if (!client) return res.status(404).json(fail("Client not found"));

  const { enabled = true, fields = [] } = req.body;

  const validationError = validateFields(fields);
  if (validationError) return res.status(400).json(fail(validationError));

  const normalizedFields = normalizeFields(fields);

  const { rows: [cfg] } = await db.query(
    `INSERT INTO general_doc_configs (client_id, enabled, fields, created_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (client_id) DO UPDATE
       SET enabled=$2, fields=$3, updated_at=NOW()
     RETURNING *`,
    [client.id, enabled, JSON.stringify(normalizedFields), req.user.sub]
  );

  return res.json(ok({
    clientId:  client.id,
    enabled:   cfg.enabled,
    fields:    cfg.fields,
    updatedAt: cfg.updated_at,
  }, "General documentation config saved"));
});

// GET /api/admin/clients/:clientId/general-docs/archive
// Every uploaded general document of the client as one .zip (files named <field>_<slot>_<file>, so they sort by document field).
adminRouter.get("/clients/:clientId/general-docs/archive", async (req, res) => {
  const { rows: [client] } = await db.query(
    "SELECT id, name FROM users WHERE (id::text=$1 OR slug=$1) AND role='client'", [req.params.clientId]);
  if (!client) return res.status(404).json(fail("Client not found"));
  const [config, uploads] = await Promise.all([getConfigForClient(client.id), getUploadsForClient(client.id)]);
  const files = uploads.filter((u) => u.s3_key);
  if (!files.length) return res.status(404).json(fail("This client has no uploaded documents yet"));

  const fieldName = (key) => ((config?.fields || []).find((f) => f.key === key)?.name || key).replace(/[\\/:*?"<>|]+/g, "_");
  if (files.reduce((n, u) => n + Number(u.file_size || 0), 0) > 3.8 * 1024 ** 3) {
    return res.status(413).json(fail("The uploads total more than ~3.8 GB, which is too large for one zip — download the files individually"));
  }
  const skipped = [];
  const entries = files.map((u) => ({
    name: `${fieldName(u.field_key)}_${u.slot_index}_${u.original_filename || u.file_name}`,
    date: u.uploaded_at,
    read: () => getObjectBuffer({ bucket: u.s3_bucket, key: u.s3_key }),
  }));
  entries.push({
    name: "_SKIPPED_FILES.txt",
    read: async () => {
      if (!skipped.length) throw new Error("nothing skipped");
      return Buffer.from(`These files could not be added to this archive:\n${skipped.join("\n")}\n`);
    },
  });
  const safe = String(client.name || "client").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${safe}_general_documents.zip"`);
  try {
    await streamZip(res, entries, {
      onSkip: (e, err) => { if (e.name !== "_SKIPPED_FILES.txt") { skipped.push(e.name); console.error(`General-docs zip: could not add ${e.name}:`, err.message); } },
    });
  } catch (err) {
    console.error("General-docs zip aborted:", err.message);
    res.destroy();
  }
});

// DELETE /api/admin/general-docs/uploads/:uploadId
// Admin can delete a client's uploaded file
adminRouter.delete("/general-docs/uploads/:uploadId", async (req, res) => {
  const { rows: [upload] } = await db.query(
    "SELECT * FROM general_doc_uploads WHERE id=$1",
    [req.params.uploadId]
  );
  if (!upload) return res.status(404).json(fail("Upload not found"));

  await db.query("DELETE FROM general_doc_uploads WHERE id=$1", [upload.id]);
  return res.json(ok({ id: upload.id, deletedAt: new Date().toISOString() }, "Upload deleted"));
});

// GET /api/admin/general-docs/uploads/:uploadId/download?download=1
// Presigned URL for an admin to view (inline) or, with ?download=1, force-save
// the client's uploaded file.
adminRouter.get("/general-docs/uploads/:uploadId/download", async (req, res) => {
  const { rows: [upload] } = await db.query(
    "SELECT * FROM general_doc_uploads WHERE id=$1",
    [req.params.uploadId]
  );
  if (!upload) return res.status(404).json(fail("Upload not found"));
  if (!upload.s3_key) return res.status(400).json(fail("No S3 file associated with this upload"));

  try {
    const url = await getDownloadUrl({
      bucket: upload.s3_bucket || env.S3_BUCKET, key: upload.s3_key,
      forceDownload: req.query.download === "1", fileName: upload.original_filename,
    });
    return res.json(ok({ downloadUrl: url, fileName: upload.original_filename }, "Download URL generated"));
  } catch {
    return res.status(500).json(fail("Could not generate download URL"));
  }
});

// POST /api/admin/general-docs/uploads/:uploadId/request-reupload — { reason? }
// Flags the file as needing to be re-sent: it stays visible to admin (View/
// Download still work), stops counting toward completion for the client, and
// emails the client what to re-send and why.
adminRouter.post("/general-docs/uploads/:uploadId/request-reupload", async (req, res) => {
  const { rows: [upload] } = await db.query(
    "SELECT * FROM general_doc_uploads WHERE id=$1",
    [req.params.uploadId]
  );
  if (!upload) return res.status(404).json(fail("Upload not found"));

  const reason = (req.body?.reason || "").trim() || null;

  const { rows: [updated] } = await db.query(
    `UPDATE general_doc_uploads
     SET status='reupload_requested', reupload_reason=$1, reupload_requested_at=NOW(), reupload_requested_by=$2
     WHERE id=$3 RETURNING *`,
    [reason, req.user.sub, upload.id]
  );

  const [{ rows: [client] }, config] = await Promise.all([
    db.query("SELECT name, email FROM users WHERE id=$1", [upload.client_id]),
    getConfigForClient(upload.client_id),
  ]);
  const fieldName = (config?.fields || []).find((f) => f.key === upload.field_key)?.name || upload.field_key;

  if (client?.email) {
    sendReuploadRequestEmail({ toEmail: client.email, clientName: client.name, fieldName, reason }).catch((err) => {
      console.error(`Re-upload request email failed for upload ${upload.id}:`, err.message);
    });
  }

  return res.json(ok({
    id:                  updated.id,
    status:              updated.status,
    reuploadReason:      updated.reupload_reason,
    reuploadRequestedAt: updated.reupload_requested_at,
  }, "Re-upload requested"));
});

// ── Client Router ─────────────────────────────────────────────────────────────

const clientRouter = express.Router();
clientRouter.use(requireAuth("client"));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// GET /v3/api/v1/general-docs
// Client: get their general documentation config + upload status
clientRouter.get("/", async (req, res) => {
  const clientId = req.user.sub;
  const [config, uploads] = await Promise.all([
    getConfigForClient(clientId),
    getUploadsForClient(clientId),
  ]);

  const status = buildDocStatus(withIncorporationField(config), uploads);
  return res.json(ok({ clientId, ...status }, "General documentation fetched"));
});

// POST /v3/api/v1/general-docs/upload
// Client: upload a file for a specific field + slot
clientRouter.post("/upload", upload.single("file"), async (req, res) => {
  const clientId = req.user.sub;

  // Always accepts the default incorporation upload (see withIncorporationField).
  const config = withIncorporationField(await getConfigForClient(clientId));

  if (!req.file) return res.status(400).json(fail("file is required"));

  const { fieldKey, slotIndex: rawSlot } = req.body;
  if (!fieldKey) return res.status(400).json(fail("fieldKey is required"));

  const fields = config.fields || [];
  const fieldDef = fields.find((f) => f.key === fieldKey);
  if (!fieldDef) return res.status(400).json(fail(`Unknown field key: ${fieldKey}`));

  const slotIndex = Number(rawSlot) || 1;
  if (slotIndex < 1) {
    return res.status(400).json(fail("slotIndex must be 1 or greater"));
  }

  const ext = req.file.originalname.split(".").pop()?.toLowerCase() || "";
  const allowed = ACCEPTED_TYPES;
  if (!allowed.includes(ext)) {
    return res.status(400).json(fail(`Invalid file type .${ext}. Allowed: ${allowed.join(", ")}`));
  }

  const s3Key = buildS3Key({
    clientId, taskId: "general-docs", fieldId: fieldKey,
    fileName: `slot${slotIndex}_${Date.now()}_${req.file.originalname}`,
  });

  let s3KeyFinal = s3Key;
  try {
    await putObject({ key: s3Key, body: req.file.buffer, contentType: req.file.mimetype });
  } catch {
    s3KeyFinal = null; // local dev fallback
  }

  // Upsert: replace any existing upload for this slot
  const { rows: [existing] } = await db.query(
    "SELECT id FROM general_doc_uploads WHERE client_id=$1 AND field_key=$2 AND slot_index=$3",
    [clientId, fieldKey, slotIndex]
  );
  if (existing) {
    await db.query("DELETE FROM general_doc_uploads WHERE id=$1", [existing.id]);
  }

  const { rows: [doc] } = await db.query(
    `INSERT INTO general_doc_uploads
       (client_id, field_key, slot_index, file_name, original_filename, file_type, file_size, s3_key, s3_bucket)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING *`,
    [clientId, fieldKey, slotIndex, req.file.originalname, req.file.originalname,
     req.file.mimetype, req.file.size, s3KeyFinal, env.S3_BUCKET]
  );

  return res.status(201).json(ok({
    id:          doc.id,
    fieldKey:    doc.field_key,
    slotIndex:   doc.slot_index,
    fileName:    doc.file_name,
    fileSize:    Number(doc.file_size),
    uploadedAt:  doc.uploaded_at,
  }, "File uploaded successfully"));
});

// DELETE /v3/api/v1/general-docs/upload/:uploadId
// Client: remove one of their uploads
clientRouter.delete("/upload/:uploadId", async (req, res) => {
  const clientId = req.user.sub;
  const { rows: [upload] } = await db.query(
    "SELECT * FROM general_doc_uploads WHERE id=$1 AND client_id=$2",
    [req.params.uploadId, clientId]
  );
  if (!upload) return res.status(404).json(fail("Upload not found"));

  await db.query("DELETE FROM general_doc_uploads WHERE id=$1", [upload.id]);
  return res.json(ok({ id: upload.id }, "Upload removed"));
});

// GET /v3/api/v1/general-docs/upload/:uploadId/download
clientRouter.get("/upload/:uploadId/download", async (req, res) => {
  const clientId = req.user.sub;
  const { rows: [upload] } = await db.query(
    "SELECT * FROM general_doc_uploads WHERE id=$1 AND client_id=$2",
    [req.params.uploadId, clientId]
  );
  if (!upload) return res.status(404).json(fail("Upload not found"));
  if (!upload.s3_key) return res.status(400).json(fail("No file associated with this upload"));

  try {
    const url = await getDownloadUrl({ bucket: upload.s3_bucket || env.S3_BUCKET, key: upload.s3_key });
    return res.json(ok({ downloadUrl: url }, "Download URL generated"));
  } catch {
    return res.status(500).json(fail("Could not generate download URL"));
  }
});

module.exports = { adminRouter, clientRouter };
