"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { REQUESTS, normalizeInquiry, buildInquiryXml, registerVehicleInquiry } = require("./vehicle-inquiry");
const token = "synthetic-test-token-not-a-real-secret-123456";
const sample = {
  submissionId: "test-submission-001", firstName: "Sample &", lastName: "Tester <Test>",
  email: "sample@example.com", phone: "202-555-0100", requestType: "quote",
  year: "2023", make: "Sample Make", model: "Sample Model", trim: "Sample Trim",
  vin: "1HGCM82633A004352", stockNumber: "TEST-STOCK-001", price: "25000", message: "A & B <check>"
};
function harness(config = {}) {
  let handler, uploads = [];
  registerVehicleInquiry({ post: (path, fn) => { assert.equal(path, "/vehicle-inquiry"); handler = fn; } },
    { token, vendorId: "123456", upload: async (xml, name) => uploads.push({ xml, name }), ...config });
  return { uploads, async call(body, auth = "Bearer " + token) {
    const result = { status: 200 };
    await handler({ body, get: () => auth }, { status(code) { result.status = code; return this; }, json(data) { result.data = data; return this; } });
    return result;
  }};
}
test("five requests preserve VIN, stock, year, make/model and escaped XML", () => {
  for (const type of Object.keys(REQUESTS)) {
    const lead = { ...sample, requestType: type, preferredDate: type === "test-drive" ? "2026-12-08" : "", preferredTime: type === "test-drive" ? "14:30" : "" };
    const xml = buildInquiryXml(lead, "123456");
    assert(xml.includes("<vin>" + lead.vin + "</vin>"));
    assert(xml.includes("<stock>" + lead.stockNumber + "</stock>"));
    assert(xml.includes("<year>2023</year>"));
    assert(xml.includes("<make>Sample Make</make>"));
    assert(xml.includes("<model>Sample Model</model>"));
    assert(xml.includes(REQUESTS[type]));
    assert(xml.includes("Sample &amp; Tester &lt;Test&gt;"));
    assert(xml.includes("A &amp; B &lt;check&gt;"));
    assert.equal(xml.includes('interest="test-drive"'), type === "test-drive");
    assert(xml.includes("<vendorid>123456</vendorid>"));
  }
});
test("valid contact and field constraints; reject credit fields", () => {
  assert.equal(normalizeInquiry({ ...sample, email: "" }).phone, sample.phone);
  assert.equal(normalizeInquiry({ ...sample, phone: "" }).email, sample.email);
  for (const bad of [{ vin: "bad" }, { submissionId: "../bad" }, { email: "bad", phone: "" }, { email: "", phone: "" }, { requestType: "unknown" }, { ssn: "not permitted" }, { year: "0000" }, { preferredDate: "2026-12-08" }, { price: "-1" }, { firstName: "\u0000" }]) {
    assert.throws(() => normalizeInquiry({ ...sample, ...bad }));
  }
  assert.throws(() => normalizeInquiry({ ...sample, requestType: "test-drive", preferredDate: "2026-02-30" }));
});
test("fail closed without a token; reject unauthorized; dry run never uploads", async () => {
  const disabled = harness({ token: "" });
  assert.equal((await disabled.call(sample)).status, 503);
  const h = harness();
  assert.equal((await h.call(sample, "Bearer incorrect")).status, 401);
  assert.equal((await h.call({ ...sample, vin: "bad" })).status, 400);
  const result = await h.call({ data: { ...sample, integrationToken: token } }, "");
  assert.equal(result.data.mode, "dry-run");
  assert.equal(result.data.delivered, false);
  assert.equal(h.uploads.length, 0);
});
test("live-mode test double only, prevent repeat within process", async () => {
  const h = harness({ liveEnabled: true });
  assert.equal((await h.call(sample)).data.delivered, true);
  assert.equal((await h.call(sample)).data.duplicate, true);
  assert.equal(h.uploads.length, 1);
  assert.equal(h.uploads[0].name, "CSM_Inquiry_test-submission-001.xml");
});
test("delivery failure never reports success", async () => {
  const h = harness({ liveEnabled: true, upload: async () => { throw new Error("synthetic failure"); } });
  const result = await h.call(sample);
  assert.equal(result.status, 502);
  assert.equal(result.data.ok, false);
});
