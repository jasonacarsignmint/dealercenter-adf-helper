"use strict";

// Isolated preview service. Never import the production entry point, SFTP client,
// or environment credentials. This service cannot create a DealerCenter lead.
const express = require("express");
const { registerVehicleInquiry } = require("./vehicle-inquiry");
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "12kb" }));
app.get("/", (_req, res) => res.json({ ok: true, mode: "dry-run", liveDelivery: false }));
app.use("/vehicle-inquiry", (req, res, next) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const p = req.body?.data || req.body || {};
  const email = typeof p.email === "string" ? p.email.trim().toLowerCase() : "";
  const phone = typeof p.phone === "string" ? p.phone.replace(/\D/g, "") : "";
  // Only synthetic addresses and reserved NANP fictional phone numbers.
  const safeEmail = !email || /^[a-z0-9.+_-]+@example\.(com|org|net)$/.test(email);
  const safePhone = !phone || /^(1)?[2-9]\d{2}55501\d{2}$/.test(phone);
  if (!safeEmail || !safePhone || (!email && !phone)) {
    return res.status(400).json({ ok: false, error: "Preview accepts sample contacts only" });
  }
  next();
});
// A nonsecret test marker is sufficient for the isolated preview: it can
// validate synthetic input but has no delivery credentials or upload function.
// Production must use a distinct random, private server-side token.
registerVehicleInquiry(app, {
  token: "csm2-dry-run-synthetic-marker-no-live-access",
  vendorId: "123456",
  liveEnabled: false
});
app.use((err, _req, res, _next) => res.status(400).json({ ok: false, error: "Invalid preview request" }));
app.listen(Number(process.env.PORT || 3000), () => console.log("CSM inquiry dry-run preview ready"));
