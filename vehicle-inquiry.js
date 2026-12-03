"use strict";

const { timingSafeEqual } = require("node:crypto");

const REQUESTS = Object.freeze({
  quote: "Request a Written Quote",
  walkaround: "Request a Walkaround",
  "test-drive": "Schedule Test Drive",
  carfax: "Request CARFAX History Report",
  records: "Request Vehicle Records"
});
const FIELDS = new Set([
  "submissionId", "requestType", "firstName", "lastName", "email", "phone",
  "year", "make", "model", "trim", "vin", "stockNumber", "price",
  "preferredDate", "preferredTime", "message", "integrationToken"
]);
function invalid() { throw new Error("Invalid inquiry"); }
function field(data, key, limit, required = false) {
  const raw = data[key];
  if (raw == null || raw === "") {
    if (required) invalid();
    return "";
  }
  if (typeof raw !== "string" && typeof raw !== "number") invalid();
  const value = String(raw).trim();
  if ((required && !value) || value.length > limit ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/u.test(value)) invalid();
  return value;
}
function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function normalizeInquiry(data) {
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      Object.keys(data).some(key => !FIELDS.has(key))) invalid();
  const result = {
    submissionId: field(data, "submissionId", 100, true),
    requestType: field(data, "requestType", 24, true),
    firstName: field(data, "firstName", 80, true),
    lastName: field(data, "lastName", 80, true),
    email: field(data, "email", 254),
    phone: field(data, "phone", 35),
    year: field(data, "year", 4, true),
    make: field(data, "make", 80, true),
    model: field(data, "model", 120, true),
    trim: field(data, "trim", 120),
    vin: field(data, "vin", 17, true).toUpperCase(),
    stockNumber: field(data, "stockNumber", 80, true),
    price: field(data, "price", 16),
    preferredDate: field(data, "preferredDate", 10),
    preferredTime: field(data, "preferredTime", 8),
    message: field(data, "message", 1000)
  };
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(result.submissionId) ||
      !Object.hasOwn(REQUESTS, result.requestType) ||
      !/^[A-HJ-NPR-Z0-9]{17}$/.test(result.vin) ||
      !/^\d{4}$/.test(result.year) ||
      Number(result.year) < 1900 || Number(result.year) > 2100 ||
      (!result.email && !result.phone) ||
      (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) ||
      (result.phone && (result.phone.replace(/\D/g, "").length < 7 ||
       result.phone.replace(/\D/g, "").length > 15 || !/^[+\d().\s-]+$/.test(result.phone))) ||
      (result.price && (!/^\d{1,8}(\.\d{1,2})?$/.test(result.price) || Number(result.price) <= 0))) invalid();
  if (result.requestType !== "test-drive" && (result.preferredDate || result.preferredTime)) invalid();
  if (result.preferredDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result.preferredDate)) invalid();
    const d = new Date(result.preferredDate + "T00:00:00Z");
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== result.preferredDate) invalid();
  }
  if (result.preferredTime && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(result.preferredTime)) invalid();
  return result;
}
function buildInquiryXml(inquiry, vendorId, now = new Date()) {
  const v = normalizeInquiry(inquiry);
  if (typeof vendorId !== "string" || !/^\d+$/.test(vendorId)) throw new Error("Vendor configuration missing");
  const tag = (name, value) => "<" + name + ">" + escapeXml(value) + "</" + name + ">";
  const comments = [
    "Inquiry: " + REQUESTS[v.requestType],
    "Vehicle: " + [v.year, v.make, v.model, v.trim].filter(Boolean).join(" "),
    "VIN: " + v.vin, "Stock: " + v.stockNumber,
    v.preferredDate && "Preferred test-drive date: " + v.preferredDate,
    v.preferredTime && "Preferred test-drive time (local): " + v.preferredTime,
    v.message && "Message: " + v.message
  ].filter(Boolean).join(" | ");
  const e = escapeXml;
  // Retain DealerCenter's vendorid field used by the existing accepted integration.
  return [
    '<?xml version="1.0" encoding="UTF-8"?>', '<?ADF VERSION="1.0"?>', "<adf>", '<prospect status="new">',
    '<id source="Car-Sign-Mint Website">' + e(v.submissionId) + "</id>",
    tag("requestdate", now.toISOString()),
    '<vehicle interest="' + (v.requestType === "test-drive" ? "test-drive" : "buy") + '" status="used">',
    tag("year", v.year), tag("make", v.make), tag("model", v.model),
    tag("vin", v.vin), tag("stock", v.stockNumber), v.trim ? tag("trim", v.trim) : "",
    v.price ? '<price type="asking" currency="USD">' + e(v.price) + "</price>" : "",
    "</vehicle>", "<customer>", "<contact>",
    '<name part="full">' + e(v.firstName + " " + v.lastName) + "</name>",
    v.email ? tag("email", v.email) : "", v.phone ? tag("phone", v.phone) : "",
    "</contact>", tag("comments", comments), "</customer>", "<vendor>", "<contact>",
    '<name part="full">Car-Sign-Mint</name>', "</contact>", tag("vendorid", vendorId),
    "</vendor>", "<provider>", '<name part="full">Car-Sign-Mint Website (Vehicle Inquiry)</name>',
    "</provider>", "</prospect>", "</adf>"
  ].filter(Boolean).join("\n");
}
function authenticated(expected, supplied) {
  if (typeof expected !== "string" || expected.length < 32 || typeof supplied !== "string") return false;
  const a = Buffer.from(expected), b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}
function registerVehicleInquiry(app, config) {
  // Never enable delivery until the trusted server-side caller and DealerCenter intake have been verified.
  const live = config.liveEnabled === true;
  const processing = new Set();
  const sent = new Set();
  app.post("/vehicle-inquiry", async (req, res) => {
    if (typeof config.token !== "string" || config.token.length < 32) {
      return res.status(503).json({ ok: false, error: "Inquiry intake unavailable" });
    }
    const payload = req.body && (req.body.data || req.body);
    const header = req.get("authorization") || "";
    // A server-side Wix Automation may send the token as a mapped request field
    // when the automation action cannot configure Authorization headers.
    // This token MUST NOT be embedded in public website JavaScript.
    const token = header.startsWith("Bearer ") ? header.slice(7) : payload?.integrationToken;
    if (!authenticated(config.token, token)) return res.status(401).json({ ok: false, error: "Unauthorized" });
    let inquiry, xml;
    try {
      inquiry = normalizeInquiry(payload);
      xml = buildInquiryXml(inquiry, config.vendorId);
    } catch (_) {
      return res.status(400).json({ ok: false, error: "Invalid inquiry or vendor configuration" });
    }
    if (!live) return res.json({ ok: true, mode: "dry-run", delivered: false, submissionId: inquiry.submissionId });
    if (typeof config.upload !== "function") return res.status(503).json({ ok: false, error: "Delivery unavailable" });
    const id = inquiry.submissionId;
    if (sent.has(id)) return res.json({ ok: true, delivered: true, duplicate: true, submissionId: id });
    if (processing.has(id)) return res.status(409).json({ ok: false, error: "Submission in progress" });
    processing.add(id);
    try {
      await config.upload(xml, "CSM_Inquiry_" + id + ".xml");
      sent.add(id);
      if (sent.size > 2048) sent.delete(sent.values().next().value);
      return res.json({ ok: true, delivered: true, submissionId: id });
    } catch (_) {
      // Do not log contact data, XML, credentials, or an uncertain delivery as successful.
      return res.status(502).json({ ok: false, error: "Delivery not confirmed; reconcile before retrying" });
    } finally {
      processing.delete(id);
    }
  });
}
module.exports = { REQUESTS, normalizeInquiry, buildInquiryXml, registerVehicleInquiry };
