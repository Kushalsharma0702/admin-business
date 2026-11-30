// routes/document-list.js — the quick-add list of General Documentation (Invite
// form and General Docs tab). Every admin reads it; only a superadmin changes it.
const express = require("express");
const db = require("../db");
const { fail, ok } = require("../helpers");
const { requireAuth } = require("../middleware/auth");
const { requireSuperAdmin } = require("../middleware/permissions");

const SETTING = "general_document_list";
const DEFAULT_LIST = [
  { key: "certificate_of_incorporation",  name: "Certificate of Incorporation" },
  { key: "certificate_of_registration",   name: "Certificate of Registration" },
  { key: "shareholding_register",         name: "Shareholding Register" },
  { key: "franchise_agreement",           name: "Franchise Purchase and Sell Agreement" },
  { key: "prior_year_accounting_records", name: "Previous Year Accounting Records" },
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

// Trims names, drops blanks and repeats, and keeps each entry's key stable so a
// renamed document still matches what clients already uploaded.
function cleanList(items) {
  const keys = new Set();
  const names = new Set();
  const out = [];
  for (const item of items) {
    const name = String(item?.name ?? "").trim().slice(0, 120);
    if (!name || names.has(name.toLowerCase())) continue;
    let key = slug(String(item?.key || name)) || "document";
    for (let n = 2; keys.has(key); n++) key = `${slug(name) || "document"}_${n}`;
    keys.add(key);
    names.add(name.toLowerCase());
    out.push({ key, name });
  }
  return out;
}

const router = express.Router();
router.use(requireAuth("admin"));

router.get("/", async (_req, res) => {
  const { rows: [row] } = await db.query("SELECT value FROM app_settings WHERE key=$1", [SETTING]);
  return res.json(ok(row ? row.value : DEFAULT_LIST, "Document list fetched"));
});

router.put("/", requireSuperAdmin, async (req, res) => {
  if (!Array.isArray(req.body?.items)) return res.status(400).json(fail("items array is required"));
  const items = cleanList(req.body.items);
  if (items.length > 100) return res.status(400).json(fail("At most 100 documents"));
  await db.query(
    `INSERT INTO app_settings (key, value, updated_by) VALUES ($1,$2,$3)
     ON CONFLICT (key) DO UPDATE SET value=$2, updated_by=$3, updated_at=NOW()`,
    [SETTING, JSON.stringify(items), req.user.sub]
  );
  return res.json(ok(items, "Document list saved"));
});

module.exports = router;
