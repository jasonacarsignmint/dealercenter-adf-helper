"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const {sampleDigest,registerControlledTest,sftpSettings} = require("./controlled-test-delivery");
const sample = {submissionId:"synthetic-test-001",requestType:"test-drive",
firstName:"CSM",lastName:"TEST",email:"sample@example.com",phone:"+12025550100",
year:"2023",make:"Example",model:"Sample",trim:"Example trim",
vin:"1HGCM82633A004352",stockNumber:"SAMPLE001",price:"12345",
preferredDate:"2026-12-08",preferredTime:"14:30:00",
message:"Synthetic CSM 2.0 test inquiry. Do not contact."};
const token = "fake-test-only-token-not-a-real-secret-123";
function fixture(config={},fail=false) {
  let routes={},uploads=[],events=[];
  const app={get:(path,fn)=>routes["GET "+path]=fn,post:(path,fn)=>routes["POST "+path]=fn};
  registerControlledTest(app,{enabled:true,token,expectedDigest:sampleDigest(sample),vendorId:"123456",sftpReady:true,...config},
    async (xml,name)=>{uploads.push({xml,name});if(fail)throw Error("mock uncertain delivery")},msg=>events.push(msg));
  async function invoke(route,body,headers={authorization:"Bearer "+token}) {
    let out={status:200};
    await routes[route]({body,get:k=>headers[k]},{
      status(code){out.status=code;return this},set(){return this},json(data){out.data=data;return this}
    });
    return out;
  }
  const ready = auth=>invoke("GET /dealercenter-test/readiness",{},auth);
  const send=(p,nonce,auth="Bearer "+token)=>invoke("POST /dealercenter-test",p,
    {authorization:auth,"x-csm-test-challenge":nonce});
  return {ready,send,uploads,events};
}
test("disabled or incomplete configuration cannot send",async()=>{
  for(const config of [{enabled:false},{token:""},{expectedDigest:"bad"},{sftpReady:false}]){
    const f=fixture(config);assert.equal((await f.ready()).status,503);
    assert.equal((await f.send(sample,"bad")).status,503);assert.equal(f.uploads.length,0);
  }
});
test("one authenticated challenge accepts only the exact authorized synthetic sample",async()=>{
  const f=fixture();
  assert.equal((await f.ready({authorization:"Bearer wrong"})).status,401);
  const nonce=(await f.ready()).data.challenge;
  assert.equal((await f.send(sample,nonce,"Bearer wrong")).status,401);
  assert.equal((await f.send(sample,"incorrect")).status,403);
  assert.equal((await f.send({...sample,vin:"2HGCM82633A004352"},nonce)).status,400);
  assert.equal((await f.send({...sample,email:"not-the-sample@example.com"},nonce)).status,400);
  assert.equal(f.uploads.length,0);
  const r=await f.send(sample,nonce);
  assert.equal(r.status,200);assert.equal(r.data.uploaded,true);assert.equal(r.data.crmImportVerified,false);
  assert.equal(f.uploads.length,1);
  assert.match(f.uploads[0].xml,/<vin>1HGCM82633A004352<\/vin>/);
  assert.match(f.uploads[0].xml,/<stock>SAMPLE001<\/stock>/);
  assert.match(f.uploads[0].xml,/Schedule Test Drive/);
  assert.match(f.uploads[0].xml,/Do not contact/);
  assert.equal(f.uploads[0].name,"CSM_TEST_synthetic-test-001.xml");
  assert.equal((await f.send(sample,nonce)).status,409);
  assert.equal((await f.ready()).status,409);
  assert.equal(f.uploads.length,1);
});
test("a failed or ambiguous upload consumes authorization; no automatic retry",async()=>{
  const f=fixture({},true), nonce=(await f.ready()).data.challenge;
  assert.equal((await f.send(sample,nonce)).status,502);
  assert.equal((await f.send(sample,nonce)).status,409);assert.equal(f.uploads.length,1);
});
test("a restart invalidates the previously issued challenge",async()=>{
  const f=fixture(),nonce=(await f.ready()).data.challenge;
  const restarted=fixture();
  assert.equal((await restarted.send(sample,nonce)).status,403);
  assert.equal(restarted.uploads.length,0);
});
test("missing or invalid SFTP settings fail closed",()=>{
  assert.equal(sftpSettings({}),null);
  const env={SFTP_HOST:"example.invalid",SFTP_USERNAME:"fake",SFTP_PASSWORD:"fake"};
  assert.equal(sftpSettings({...env,SFTP_PORT:"oops"}),null);
  assert.equal(sftpSettings({...env,SFTP_DIR:"/Leads/../Other"}),null);
  assert.equal(sftpSettings(env).dir,"/Leads");
});
