"use strict";

const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const posix = require("node:path").posix;
const { normalizeInquiry, buildInquiryXml } = require("./vehicle-inquiry");

function equal(a,b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x,y);
}
function sampleDigest(payload) {
  return createHash("sha256").update(JSON.stringify(normalizeInquiry(payload))).digest("hex");
}
function isSynthetic(v) {
  return v.firstName === "CSM" && v.lastName === "TEST" &&
    v.email === "sample@example.com" &&
    v.phone.replace(/\D/g,"") === "12025550100" &&
    v.message === "Synthetic CSM 2.0 test inquiry. Do not contact." &&
    v.requestType === "test-drive";
}
function registerControlledTest(app, config, upload, log = console.log) {
  // This route does not start any delivery on boot and does not enable
  // the ordinary inquiry bridge. A new secret and digest must be supplied
  // through the service's private environment for a single supervised test.
  const available = config.enabled === true &&
    typeof config.token === "string" && config.token.length >= 32 &&
    /^[a-f0-9]{64}$/.test(config.expectedDigest || "") &&
    /^\d+$/.test(config.vendorId || "") && config.sftpReady === true;
  let attempted = false;
  let challenge = "", expiresAt = 0;
  const authorized = req => equal(req.get("authorization"), "Bearer " + config.token);
  const reply = (res,status,error) => res.status(status).json({ok:false,error});
  app.get("/dealercenter-test/readiness", (req,res) => {
    if (!available) return reply(res,503,"Controlled delivery disabled");
    if (!authorized(req)) return reply(res,401,"Unauthorized");
    if (attempted) return reply(res,409,"One test already attempted; reconcile in DealerCenter");
    challenge = randomBytes(32).toString("hex");
    expiresAt = Date.now() + 120000;
    res.set("Cache-Control","no-store");
    return res.json({ok:true,mode:"single-synthetic-test",challenge,expiresInSeconds:120});
  });
  app.post("/dealercenter-test", async (req,res) => {
    if (!available) return reply(res,503,"Controlled delivery disabled");
    if (!authorized(req)) return reply(res,401,"Unauthorized");
    if (attempted) return reply(res,409,"One test already attempted; reconcile in DealerCenter");
    if (!challenge || Date.now() > expiresAt || !equal(req.get("x-csm-test-challenge"),challenge))
      return reply(res,403,"Invalid or expired single-use challenge");
    let v,xml;
    try {
      v = normalizeInquiry(req.body);
      if (!isSynthetic(v) || !equal(sampleDigest(v),config.expectedDigest))
        return reply(res,400,"Not the authorized synthetic sample");
      xml = buildInquiryXml(v,config.vendorId);
    } catch (_) {
      return reply(res,400,"Invalid sample");
    }
    // Consume before the network call. Never automatically retry an
    // uncertain SFTP outcome, even if the connection closes.
    attempted = true;
    challenge = "";
    const filename = "CSM_TEST_" + v.submissionId + ".xml";
    try {
      await upload(xml,filename);
      log("CSM controlled test SFTP upload acknowledged: " + v.submissionId);
      return res.json({ok:true,mode:"single-synthetic-test",uploaded:true,submissionId:v.submissionId,filename,crmImportVerified:false});
    } catch (_) {
      log("CSM controlled test delivery not confirmed: " + v.submissionId);
      return reply(res,502,"Delivery not confirmed; do not retry until reconciled in DealerCenter");
    }
  });
}
function sftpSettings(env) {
  const port = Number(env.SFTP_PORT || 22);
  const dir = env.SFTP_DIR || "/Leads";
  if (!env.SFTP_HOST || !env.SFTP_USERNAME || !env.SFTP_PASSWORD ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      !dir.startsWith("/") || dir.split("/").includes("..") || dir === "/") return null;
  return { host:env.SFTP_HOST, port, username:env.SFTP_USERNAME,
    password:env.SFTP_PASSWORD, dir };
}
async function uploadTestLead(xml,filename,settings) {
  if (!settings || !/^CSM_TEST_[A-Za-z0-9_-]{8,100}\.xml$/.test(filename))
    throw new Error("Test delivery configuration invalid");
  const SftpClient = require("ssh2-sftp-client");
  const client = new SftpClient();
  const final = posix.join(settings.dir,filename);
  const temporary = final + ".part";
  try {
    await client.connect({host:settings.host,port:settings.port,
      username:settings.username,password:settings.password,
      readyTimeout:25000,retries:0});
    if (await client.exists(final) || await client.exists(temporary))
      throw new Error("Test file already exists; reconcile before retrying");
    await client.put(Buffer.from(xml,"utf8"),temporary,{writeStreamOptions:{flags:"wx"}});
    await client.rename(temporary,final);
  } finally {
    try { await client.end(); } catch (_) {}
  }
}
module.exports = {sampleDigest,registerControlledTest,sftpSettings,uploadTestLead};
