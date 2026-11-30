// index.js — TaxEase Backend Entry Point (PostgreSQL edition)
require("./config/env");
const express = require("express");
const cors = require("cors");

const app = express();

// Middleware
const allowedOrigins = process.env.NODE_ENV === "production"
  ? [
      "https://adminbusiness.diamondaccounts.ca",  // admin panel frontend
      "https://apibusiness.diamondaccounts.ca",     // API domain (Swagger UI, direct calls)
      "https://tax.diamondaccounts.ca",             // client mobile web
    ]
  : true; // allow all in dev

app.use(cors({
  origin: allowedOrigins,
  methods: ["GET","POST","PATCH","PUT","DELETE","OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "ngrok-skip-browser-warning"],
  credentials: true,
}));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Logger
app.use((req, _, next) => {
  console.log(`${new Date().toISOString()}  ${req.method}  ${req.path}`);
  next();
});

// Swagger UI
require("./swagger").setupSwagger(app);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api/auth",            require("./routes/auth"));
app.use("/api/admin",           require("./routes/admin"));
app.use("/api/admin/templates", require("./routes/admin-templates"));
app.use("/api/admin/submissions", require("./routes/admin-submissions"));

const { adminRouter: adminS3, clientRouter: clientS3 } = require("./routes/admin-s3");
app.use("/api/admin/s3",        adminS3);
app.use("/v3/api/v1/s3",        clientS3);

const { adminRouter: adminGenDocs, clientRouter: clientGenDocs } = require("./routes/general-docs");
app.use("/api/admin",           adminGenDocs);
app.use("/v3/api/v1/general-docs", clientGenDocs);

const { adminRouter: adminProfiles, clientRouter: clientProfiles } = require("./routes/profiles");
app.use("/api/admin",              adminProfiles);
app.use("/v3/api/v1/profiles",     clientProfiles);

const { adminRouter: adminOnboarding, clientRouter: clientOnboarding } = require("./routes/onboarding");
app.use("/api/admin",              adminOnboarding);
app.use("/v3/api/v1/onboarding",   clientOnboarding);

app.use("/api/admin/document-list", require("./routes/document-list"));
app.use("/api/admin",               require("./routes/client-attachments"));

const { adminRouter: adminClientTakeOn } = require("./routes/client-take-on");
app.use("/api/admin",                 adminClientTakeOn);

const { adminRouter: adminClientNotes } = require("./routes/client-notes");
app.use("/api/admin",                 adminClientNotes);

const { adminRouter: adminTaskComments } = require("./routes/task-comments");
app.use("/api/admin",                 adminTaskComments);

// Superadmin: staff account management, permissions, audit log
app.use("/api/admin",                 require("./routes/admin-users"));

// Superadmin (manage_notifications permission): task-type -> notification email
app.use("/api/admin",                 require("./routes/notification-configs"));

// Client auth — customer-type lookup for Flutter post-login
app.use("/v3/api/v1/auth",     require("./routes/client-auth"));

// Client routes (kept on same paths for mobile app compatibility)
app.use("/v3/api/v1/tasks",     require("./routes/client-tasks"));
app.use("/v3/api/v1",           require("./routes/client-forms"));
app.use("/v3/api/v1/documents", require("./routes/client-documents"));
app.use("/v3/api/v1/payroll",   require("./routes/client-payroll"));

// Health check — used by nginx, PM2, and load balancers
app.get("/health", (_, res) => res.json({
  status: "ok", uptime: process.uptime(), ts: Date.now(),
}));

app.get("/", (_, res) => res.json({
  name: "Diamond Accounts Tax API", version: "2.0.0", status: "running",
  docs: "/api-docs",
  database: "PostgreSQL",
}));

app.use((_, res) => res.status(404).json({ success: false, message: "Route not found" }));

// Global error handler
app.use((err, req, res, _next) => {
  console.error("Unhandled error:", err.message);
  res.status(500).json({ success: false, message: "Internal server error" });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`\n  TaxEase Backend v2.0  →  http://localhost:${PORT}`);
  console.log(`  Swagger UI            →  http://localhost:${PORT}/api-docs`);
  console.log(`  Database              →  PostgreSQL`);
  console.log("  ────────────────────────────────────────────");
  console.log("  POST http://localhost:3001/api/auth/login");
  console.log("  POST http://localhost:3001/api/auth/accept-invite");
  console.log("  GET  http://localhost:3001/api/admin/templates\n");
});

// Daily chaser-email sweep (bookkeeping data requests, query/HST-approval
// reminders — see chaser-scheduler.js). PM2 runs this service as a 2-instance
// cluster; without this guard both workers would register the cron job and
// every reminder would send twice. PM2 sets NODE_APP_INSTANCE per worker
// (cluster mode) — only instance 0 schedules it. Falls back to running when
// unset (e.g. `node src/index.js` directly / `npm run dev`, not under PM2).
if (process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0") {
  const cron = require("node-cron");
  const { runChaserSweep } = require("./chaser-scheduler");
  // Hourly, on the hour. The sweep itself decides whether this tick is inside
  // the Atlantic send window (weekday, not a Canadian bank holiday, >= 09:00,
  // and >= 13:00 on Mondays) — a daily 08:00 UTC run could never honour a
  // time-of-day rule. Task regeneration runs on every tick; only the emails
  // wait for the window, and a per-task guard keeps it to one email per day.
  cron.schedule("0 * * * *", () => {
    runChaserSweep().catch((err) => console.error("Chaser sweep failed:", err.message));
  });
  console.log("  Chaser sweep scheduled — hourly; emails sent only inside the Atlantic send window\n");
}
