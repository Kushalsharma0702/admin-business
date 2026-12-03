const express = require("express");
const db = require("../db");
const { fail, ok } = require("../helpers");
const { requireAuth } = require("../middleware/auth");
const { sendClientTakeOnCompletedEmail } = require("../config/aws");
const { normalizeChaserSchedule } = require("../chaser-schedule");
const { generateTasksForClient } = require("../task-generation");
const { resolveNotificationEmails } = require("../notification-routing");

// Bridges this form's bookkeeping_period/bookkeeping_first_date answers (what
// the client/staff actually fill in) into the field names schedule.js's
// bookkeepingPeriods() reads (bookkeepingFrequency/bookkeepingQuarterOption) —
// these evolved as two separate representations of the same concept; this is
// the one place that reconciles them so submitting this form actually drives
// real task generation instead of just being stored, unused, in answers JSON.
const QUARTER_GROUP_BY_MONTH_MOD3 = { 1: "Jan/Apr/Jul/Oct", 2: "Feb/May/Aug/Nov", 0: "Mar/Jun/Sep/Dec" };

// Back-compat: submissions saved before Bookkeeping became an explicit Yes/No
// have a bookkeeping_period but no `bookkeeping` answer. Treat those as Yes, so
// existing clients keep their Bookkeeping tab and keep generating tasks. The
// value is persisted on their next save.
function withBookkeepingDefault(answers) {
  if (answers.bookkeeping == null && answers.bookkeeping_period) {
    return { ...answers, bookkeeping: "Yes" };
  }
  return answers;
}

function bookkeepingConfigFromAnswers(rawAnswers) {
  // Bookkeeping must be switched on in Services before any task is generated —
  // mirrors the spec's "if the Bookkeeping option is selected the bookkeeping
  // task should generate".
  const answers = withBookkeepingDefault(rawAnswers);
  if (answers.bookkeeping !== "Yes") return null;
  const freq = answers.bookkeeping_period;
  if (!freq) return null;
  const config = { bookkeepingFrequency: freq };
  if (answers.bookkeeping_first_date) {
    config.bookkeepingFirstDate = answers.bookkeeping_first_date;
    if (freq === "Quarterly") {
      const month = Number(String(answers.bookkeeping_first_date).slice(5, 7));
      config.bookkeepingQuarterOption = QUARTER_GROUP_BY_MONTH_MOD3[month % 3];
    }
  }
  // The Due Date repeat rule chosen on the Bookkeeping tab. Passed through
  // as-is; schedule.js normalizes and ignores anything it doesn't recognise,
  // so a cleared/absent rule simply falls back to the standard offsets.
  if (answers.bookkeeping_due_rule && typeof answers.bookkeeping_due_rule === "object") {
    config.bookkeepingDueRule = answers.bookkeeping_due_rule;
  }
  if (Array.isArray(answers.bookkeeping_document_requests) && answers.bookkeeping_document_requests.length) {
    config.documentRequests = answers.bookkeeping_document_requests;
  }
  return config;
}

// Same bridge pattern as bookkeeping, for the hst_details tab. schedule.js's
// hstPeriods() expects the internal frequency string "annual" (not the UI's
// "Yearly" label) — that mapping happens here, the one place that matters.
function hstConfigFromAnswers(answers) {
  if (answers.hst !== "Yes") return null;
  const freq = answers.hst_period;
  if (!freq) return null;
  const config = { salesTaxFrequency: freq === "Yearly" ? "annual" : freq.toLowerCase() };
  if (freq === "Yearly" && answers.hst_year_end) config.salesTaxYearEnd = answers.hst_year_end;
  if (freq === "Quarterly" && answers.hst_quarter_option) config.hstQuarterOption = answers.hst_quarter_option;
  // Its own key: this config is merged with the bookkeeping one, which uses documentRequests.
  if (Array.isArray(answers.hst_document_requests) && answers.hst_document_requests.length) {
    config.hstDocumentRequests = answers.hst_document_requests;
  }
  return config;
}

// Merges every per-service bridge into one config object for
// generateTasksForClient, which already knows how to plan several task types
// from a single merged config (see task-generation.js / schedule.js).
function recurringConfigFromAnswers(answers) {
  const config = {};
  const bk = bookkeepingConfigFromAnswers(answers);
  if (bk) Object.assign(config, bk);
  const hst = hstConfigFromAnswers(answers);
  if (hst) Object.assign(config, hst);
  return Object.keys(config).length ? config : null;
}

// Who hears about a completed take-on. Routed through the same editable
// table as every other admin-side notification (Admins → Notifications), so
// the list can be changed without a deploy; the env var and then
// accounts@diamondaccounts.ca are the fallbacks when nothing is configured.
const CLIENT_TAKE_ON_NOTIFY_EMAIL =
  process.env.CLIENT_TAKE_ON_NOTIFY_EMAIL || "accounts@diamondaccounts.ca";

const CLIENT_TAKE_ON_SCHEMA = {
  version: 1,
  title: "Client Take-On",
  sections: [
    {
      key: "basic_details",
      title: "Basic Details",
      fields: [
        { key: "client_name", label: "Client Name", type: "text", required: true },
        { key: "business_name", label: "Business Name", type: "text", required: true },
        {
          key: "business_structure",
          label: "Business Structure",
          type: "select",
          required: true,
          options: ["Sole Proprietor", "Partnership", "Incorporation"],
        },
        {
          key: "nature_of_business",
          label: "Nature of Business",
          type: "select",
          required: true,
          options: [
            "Financial Services", "Insurance Providers", "Real Estate", "Legal & Consulting Services",
            "Investment & Asset Management", "Fintech & Payment Services", "E-commerce & Online Marketplaces",
            "Gambling & Gaming", "Telecommunications & Utilities", "Shipping & Logistics",
            "Precious Metals & Gemstone Trading", "Art Dealing & Auctions", "Charities & Non-Profit Organizations",
            "Healthcare & Pharmaceutical", "Public Sector & Government Contracts", "Corporate Services & Company Formation",
            "Cryptocurrency Exchanges", "Restaurants & Cafes", "Meat Shops & Butcheries",
            "Convenience Stores", "Retail Businesses (Clothing, Electronics, etc.)", "Supermarkets & Grocery Stores",
            "Wholesale Trading (Food, Electronics, etc.)", "Hospitality & Hotels", "Construction Companies & Contractors",
            "Automobile Dealerships", "Bars & Nightclubs", "Fitness Centers & Gyms",
            "Franchises (fast food, retail chains, etc.)", "Professional Services (accountants, consultants, etc.)",
            "Garages & Auto Repair Shops", "Car Wash Services", "Fuel Stations",
            "Transportation Services (Taxi, Ride-sharing)", "Rental Services (Car, Equipment, Property)",
            "Manufacturing & Assembly Plants", "Farming & Agriculture", "Beauty Salons & Barbershops",
            "Tattoo Parlors", "Event Management & Catering Services", "Dry Cleaning & Laundry Services",
            "Printing & Publishing Businesses", "Construction Materials Suppliers (building materials, hardware)",
            "Heavy Machinery Rental Services", "Property & Equipment Leasing", "Scaffolding & Crane Services",
            "Interior Design & Renovation Services", "Home Maintenance Services (plumbing, electrical, HVAC)",
            "Landscaping & Gardening Services", "Moving & Storage Companies",
          ],
        },
        { key: "business_details", label: "More Details About Business", type: "textarea" },
        { key: "specific_notes", label: "Specific Details Regarding Client/Business for Accounting", type: "textarea" },
        // Options are the active admins, filled in per request (see schemaForClient).
        { key: "support_staff", label: "Support Staff Handling Client", type: "select", options: [] },
      ],
    },
    {
      key: "address",
      title: "Address",
      fields: [
        { key: "street", label: "Street Address", type: "text", required: true },
        { key: "apt_suite", label: "Apt / Suite / Unit (optional)", type: "text" },
        { key: "city", label: "Town/City", type: "text", required: true },
        {
          key: "province",
          label: "Province/Territory",
          type: "select",
          required: true,
          options: [
            "Alberta",
            "British Columbia",
            "Manitoba",
            "New Brunswick",
            "Newfoundland and Labrador",
            "Northwest Territories",
            "Nova Scotia",
            "Nunavut",
            "Ontario",
            "Prince Edward Island",
            "Quebec",
            "Saskatchewan",
            "Yukon",
          ],
        },
        { key: "postal_code", label: "Postal Code", type: "text", required: true },
        { key: "country", label: "Country", type: "text", placeholder: "Canada" },
      ],
    },
    {
      key: "contacts",
      title: "Contact Information",
      fields: [
        { key: "main_contact_name", label: "Main Contact Name", type: "text", required: true },
        { key: "main_contact_email", label: "Main Contact Email", type: "text", required: true },
        { key: "main_contact_phone", label: "Main Contact Telephone/Mobile No.", type: "text", digits: 10, required: true },
        { key: "main_contact_sin", label: "Main Contact SIN No.", type: "text", digits: 9 },
        { key: "sec_contact_name", label: "Secondary Contact Name", type: "text" },
        { key: "sec_contact_email", label: "Secondary Contact Email", type: "text" },
        { key: "sec_contact_phone", label: "Secondary Contact Telephone/Mobile No.", type: "text", digits: 10 },
        { key: "sec_contact_sin", label: "Secondary Contact SIN No.", type: "text", digits: 9 },
      ],
    },
    {
      key: "tax_setup",
      title: "Tax Setup",
      fields: [
        { key: "business_number", label: "Business Number", type: "text", required: true },
        { key: "cra_access", label: "CRA Access", type: "select", options: ["Yes", "No"], required: true },
        { key: "incorporation_date", label: "Business Incorporation Date", type: "date", required: true },
        { key: "effective_hst_date", label: "Effective HST Date of Registration", type: "date" },
      ],
    },
    {
      key: "services",
      title: "Services",
      fields: [
        // Bookkeeping is a yes/no here on purpose. Saying Yes reveals a
        // dedicated Bookkeeping tab holding the period/date/method/software
        // detail — those change over a client's life and are edited there,
        // not buried in the one-off take-on sheet.
        { key: "bookkeeping", label: "Bookkeeping", type: "select", options: ["Yes", "No"] },
        { key: "payroll_period", label: "Payroll Period", type: "select", options: ["Weekly", "Monthly", "Bi-Weekly", "Four-Weekly", "15th and Last day of Month", "Six-Monthly", "Annual"] },
        // HST, same Yes/No-gates-a-tab pattern as Bookkeeping — see hst_details below.
        { key: "hst", label: "HST", type: "select", options: ["Yes", "No"] },
        { key: "corporation_tax_period", label: "Corporation Tax Period", type: "select", options: ["Yearly"] },
        { key: "corporation_tax_year_end_date", label: "Corporation Tax Year End Date", type: "date" },
        { key: "services_remarks", label: "Services Remarks", type: "textarea" },
      ],
    },
    {
      // Rendered on its own "Bookkeeping" tab, not inside the Client Take-On
      // form. `tab` tells the frontend to skip it in the main form; the tab
      // only appears at all when services.bookkeeping === "Yes".
      key: "bookkeeping_details",
      title: "Bookkeeping",
      tab: "bookkeeping",
      showWhen: { field: "bookkeeping", value: "Yes" },
      fields: [
        { key: "bookkeeping_period", label: "Bookkeeping Period", type: "select", options: ["Weekly", "Monthly", "Quarterly", "Yearly"] },
        // futureOnly: the picker blocks past dates and the PUT below enforces it
        // server-side when the value is changed.
        { key: "bookkeeping_first_date", label: "First Bookkeeping Date", type: "date", futureOnly: true },
        // Repeat rule deciding when each generated bookkeeping task falls due.
        // Rendered by a dedicated picker (type "duerule"); the stored value is
        // an object, not a string — see schedule.js's normalizeDueRule.
        {
          key: "bookkeeping_due_rule", label: "Due Date", type: "duerule",
          placeholder: "Leave on the default to keep the standard deadline for this frequency.",
        },
        { key: "bookkeeping_method", label: "Bookkeeping Method", type: "select", options: ["Paper record", "Spreadsheet", "Desktop", "Online"], defaultValue: "Online" },
        // Admin-configured reminder cadence for this client's bookkeeping tasks
        // (see chaser-schedule.js). The stored value is an object; absent or
        // mode "default" keeps the standard cadence.
        {
          key: "bookkeeping_chaser_schedule", label: "Chaser Email Schedule", type: "chaser",
          placeholder: "Leave on the default to use the standard reminder cadence for this frequency.",
        },
        { key: "accounting_software", label: "Accounting Software", type: "select", options: ["Quickbooks", "Xero", "VT", "Sage", "Others"] },
        // Only meaningful when "Others" is picked — the renderer hides it otherwise.
        {
          key: "accounting_software_other", label: "Accounting Software (please specify)", type: "text",
          dependsOn: { field: "accounting_software", value: "Others" },
        },
        // Which documents to ask for on every recurring Bookkeeping task this
        // client gets going forward (see bookkeepingConfigFromAnswers below,
        // and generateTasksForClient's use of config.documentRequests). Each
        // new Bookkeeping task is seeded with a copy of this list at creation
        // time; the task's own panel shows it read-only from then on - this
        // tab is the only place it's edited. Existing already-generated tasks
        // keep whatever list they were created with; changing this does not
        // retroactively touch them.
        {
          key: "bookkeeping_document_requests", label: "Documents requested", type: "documentRequests",
          placeholder: "What every new Bookkeeping task should ask the client to upload.",
        },
      ],
    },
    {
      key: "hst_details",
      title: "HST",
      tab: "hst",
      showWhen: { field: "hst", value: "Yes" },
      fields: [
        { key: "hst_period", label: "HST Frequency", type: "select", options: ["Monthly", "Quarterly", "Yearly"] },
        {
          key: "hst_quarter_option", label: "Quarter Group", type: "select",
          options: ["Jan/Apr/Jul/Oct", "Feb/May/Aug/Nov", "Mar/Jun/Sept/Dec"],
          dependsOn: { field: "hst_period", value: "Quarterly" },
        },
        {
          key: "hst_year_end", label: "Sales Tax Year End", type: "date",
          dependsOn: { field: "hst_period", value: "Yearly" },
        },
        // Same as Bookkeeping: copied onto each new HST filing task when it is created.
        {
          key: "hst_document_requests", label: "Documents requested", type: "documentRequests",
          placeholder: "What every new HST task should ask the client to upload.",
        },
      ],
    },
    {
      key: "fees",
      title: "Fees",
      fields: [
        { key: "monthly_retainer", label: "Monthly Retainer ($)", type: "number" },
        { key: "pending_task_fees", label: "Specific Fees for Pending Task ($)", type: "number" },
      ],
    },
  ],
};

const VALID_KEYS = new Set(
  CLIENT_TAKE_ON_SCHEMA.sections.flatMap((s) => s.fields.map((f) => f.key))
);

// Fields with `digits` take exactly that many digits.
const DIGIT_FIELDS = CLIENT_TAKE_ON_SCHEMA.sections.flatMap((s) => s.fields).filter((f) => f.digits);

// Only values that changed are checked, so records saved before this rule can still be saved.
function digitError(answers, previous) {
  for (const f of DIGIT_FIELDS) {
    const value = String(answers[f.key] ?? "").trim();
    if (!value || value === String(previous?.[f.key] ?? "").trim()) continue;
    if (!new RegExp(`^\\d{${f.digits}}$`).test(value)) return `${f.label} must be exactly ${f.digits} digits`;
  }
  return null;
}

// The schema with the admin roster as Support Staff options. A name saved before this
// was a drop-down stays selectable, so it is not silently blanked.
async function schemaForClient(answers) {
  const { rows } = await db.query(
    "SELECT name FROM users WHERE role IN ('admin','superadmin') AND is_active = TRUE ORDER BY name");
  const names = rows.map((r) => r.name).filter(Boolean);
  const saved = String(answers?.support_staff || "").trim();
  if (saved && !names.includes(saved)) names.push(saved);
  return {
    ...CLIENT_TAKE_ON_SCHEMA,
    sections: CLIENT_TAKE_ON_SCHEMA.sections.map((s) => ({
      ...s, fields: s.fields.map((f) => (f.key === "support_staff" ? { ...f, options: names } : f)),
    })),
  };
}

function sanitizeAnswers(answers) {
  if (!answers || typeof answers !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(answers)) {
    if (VALID_KEYS.has(k)) out[k] = v;
  }
  return out;
}

async function getSubmission(clientId) {
  const { rows: [row] } = await db.query(
    "SELECT * FROM client_take_on_submissions WHERE client_id=$1",
    [clientId]
  );
  return row || null;
}

function serializeSubmission(row) {
  return {
    answers: withBookkeepingDefault(row?.answers || {}),
    status: row?.status || "not_started",
    submittedAt: row?.submitted_at || null,
    updatedAt: row?.updated_at || null,
  };
}

const adminRouter = express.Router();
adminRouter.use(requireAuth("admin"));

adminRouter.get("/clients/:clientId/client-take-on", async (req, res) => {
  const { rows: [client] } = await db.query(
    "SELECT id FROM users WHERE (id::text=$1 OR slug=$1) AND role='client'",
    [req.params.clientId]
  );
  if (!client) return res.status(404).json(fail("Client not found"));

  const submission = await getSubmission(client.id);
  return res.json(ok({
    clientId: client.id,
    schema: await schemaForClient(submission?.answers),
    submission: serializeSubmission(submission),
  }, "Client take-on fetched"));
});

adminRouter.put("/clients/:clientId/client-take-on", async (req, res) => {
  const { rows: [client] } = await db.query(
    "SELECT id, name, email FROM users WHERE (id::text=$1 OR slug=$1) AND role='client'",
    [req.params.clientId]
  );
  if (!client) return res.status(404).json(fail("Client not found"));

  const answers = sanitizeAnswers(req.body?.answers);
  const submit = req.body?.submit === true;

  // A plain save must never drag an already-completed take-on back to "draft" —
  // the Bookkeeping tab saves through this same endpoint long after the sheet
  // was completed.
  const previous = await getSubmission(client.id);
  const wasSubmitted = previous?.status === "submitted";
  const status = submit || wasSubmitted ? "submitted" : "draft";

  const badDigits = digitError(answers, previous?.answers);
  if (badDigits) return res.status(400).json(fail(badDigits));

  // First Bookkeeping Date must not be in the past. Only checked when the value
  // actually changes, so re-saving other fields for a client whose first date
  // has since passed isn't blocked. Compared against the UTC date, which is
  // never ahead of the Atlantic date by more than a few hours, so "today" is
  // allowed rather than risking a false rejection near midnight.
  const newFirst = answers.bookkeeping_first_date ? String(answers.bookkeeping_first_date).slice(0, 10) : null;
  const oldFirst = previous?.answers?.bookkeeping_first_date
    ? String(previous.answers.bookkeeping_first_date).slice(0, 10) : null;
  if (newFirst && newFirst !== oldFirst && newFirst < new Date().toISOString().slice(0, 10)) {
    return res.status(400).json(fail("First Bookkeeping Date must be today or a future date"));
  }

  // The old "Incorporation Documents" checklist is no longer on the form (documents are
  // uploaded as attachments now), but what was recorded there is kept.
  if (previous?.answers?.incorporation_documents) {
    answers.incorporation_documents = previous.answers.incorporation_documents;
  }

  // Store only a clean custom schedule; anything else means "default cadence".
  if ("bookkeeping_chaser_schedule" in answers) {
    const schedule = normalizeChaserSchedule(answers.bookkeeping_chaser_schedule);
    if (schedule) answers.bookkeeping_chaser_schedule = schedule;
    else delete answers.bookkeeping_chaser_schedule;
  }

  // Bookkeeping Method defaults to Online once bookkeeping is switched on.
  if (answers.bookkeeping === "Yes" && !answers.bookkeeping_method) {
    answers.bookkeeping_method = "Online";
  }

  const { rows: [row] } = await db.query(
    `INSERT INTO client_take_on_submissions (client_id, answers, status, submitted_at)
     VALUES ($1, $2, $3, CASE WHEN $3='submitted' THEN NOW() ELSE NULL END)
     ON CONFLICT (client_id) DO UPDATE
       SET answers=$2,
           status=$3,
           submitted_at=CASE WHEN $3='submitted' THEN NOW()
                             ELSE client_take_on_submissions.submitted_at END,
           updated_at=NOW()
     RETURNING *`,
    [client.id, JSON.stringify(answers), status]
  );

  // Notify once, on the transition into completed — not on every later edit.
  if (submit && !wasSubmitted) {
    (async () => {
      const emails = await resolveNotificationEmails("CLIENT_TAKE_ON", CLIENT_TAKE_ON_NOTIFY_EMAIL);
      if (!emails.length) return;
      await sendClientTakeOnCompletedEmail({
        clientName: client.name,
        clientEmail: client.email,
        submittedAt: row.submitted_at,
        toEmail: emails,
      });
    })().catch((err) => {
      console.error("Client take-on completion email failed:", err.message);
    });
  }

  // Regenerate on any save of a completed take-on, so changing the frequency or
  // first date on the Bookkeeping/HST tab actually produces tasks. Generation
  // dedups on periodKey, so re-running is a no-op for periods that already
  // have one.
  if (status === "submitted") {
    const recurringConfig = recurringConfigFromAnswers(answers);
    if (recurringConfig) {
      generateTasksForClient(client.id, recurringConfig, req.user.sub).catch((err) => {
        console.error(`Recurring task generation failed for client ${client.id}:`, err.message);
      });
    }
  }

  return res.json(ok(
    serializeSubmission(row),
    submit ? "Client take-on submitted" : "Saved"
  ));
});

module.exports = { adminRouter, CLIENT_TAKE_ON_SCHEMA, bookkeepingConfigFromAnswers, hstConfigFromAnswers, recurringConfigFromAnswers };
