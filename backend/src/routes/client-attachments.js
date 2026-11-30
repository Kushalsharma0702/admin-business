// routes/client-attachments.js — documents staff upload against a client, each
// with a name they type (Client Take-On). Admin only; never shown to the client.
const express = require("express");
const multer = require("multer");
const db = require("../db");
const { fail, ok, isUuid } = require("../helpers");
const { requireAuth } = require("../middleware/auth");
const { getDownloadUrl, putObject, buildS3Key } = require("../config/aws");
const env = require("../config/env");

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

const serialize = (r) => ({
  id: r.id, name: r.name, fileName: r.original_filename, fileSize: Number(r.file_size),
  uploadedAt: r.uploaded_at, uploadedByName: r.uploaded_by_name ?? null,
});

async function findClient(id) {
  const { rows: [client] } = await db.query(
    "SELECT id FROM users WHERE (id::text=$1 OR slug=$1) AND role='client'", [id]);
  return client;
}

const router = express.Router();
router.use(requireAuth("admin"));

router.get("/clients/:clientId/attachments", async (req, res) => {
  const client = await findClient(req.params.clientId);
  if (!client) return res.status(404).json(fail("Client not found"));
  const { rows } = await db.query(
    `SELECT a.*, u.name AS uploaded_by_name FROM client_attachments a
     LEFT JOIN users u ON u.id = a.uploaded_by
     WHERE a.client_id=$1 ORDER BY a.uploaded_at DESC`, [client.id]);
  return res.json(ok(rows.map(serialize), "Documents fetched"));
});

// multipart/form-data: name, file
router.post("/clients/:clientId/attachments",
  (req, res, next) => upload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json(fail("File too large (25 MB max)"));
    return next(err);
  }),
  async (req, res) => {
    const client = await findClient(req.params.clientId);
    if (!client) return res.status(404).json(fail("Client not found"));
    const name = String(req.body?.name || "").trim().slice(0, 160);
    if (!name) return res.status(400).json(fail("Give the document a name"));
    if (!req.file) return res.status(400).json(fail("Choose a file to upload"));

    const s3Key = buildS3Key({ clientId: "client-attachments", taskId: client.id, fileName: req.file.originalname });
    try {
      await putObject({ key: s3Key, body: req.file.buffer, contentType: req.file.mimetype });
    } catch (err) {
      console.error("Client attachment upload failed:", err.message);
      return res.status(502).json(fail("The file could not be stored. Please try again."));
    }
    const { rows: [row] } = await db.query(
      `INSERT INTO client_attachments
         (client_id, name, original_filename, file_type, file_size, s3_key, s3_bucket, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [client.id, name, req.file.originalname, req.file.mimetype, req.file.size, s3Key, env.S3_BUCKET, req.user.sub]);
    return res.status(201).json(ok(serialize(row), "Document uploaded"));
  });

async function findAttachment(id) {
  if (!isUuid(id)) return null;
  const { rows: [row] } = await db.query("SELECT * FROM client_attachments WHERE id=$1", [id]);
  return row;
}

router.get("/client-attachments/:id/download", async (req, res) => {
  const att = await findAttachment(req.params.id);
  if (!att) return res.status(404).json(fail("Document not found"));
  try {
    const url = await getDownloadUrl({ bucket: att.s3_bucket || env.S3_BUCKET, key: att.s3_key, forceDownload: true, fileName: att.original_filename });
    return res.json(ok({ downloadUrl: url, fileName: att.original_filename }, "Download URL generated"));
  } catch {
    return res.status(500).json(fail("Could not generate download URL"));
  }
});

// Removes the entry from the list; the stored file is kept, as with task attachments.
router.delete("/client-attachments/:id", async (req, res) => {
  const att = await findAttachment(req.params.id);
  if (!att) return res.status(404).json(fail("Document not found"));
  await db.query("DELETE FROM client_attachments WHERE id=$1", [att.id]);
  return res.json(ok({ id: att.id }, "Document removed"));
});

module.exports = router;
