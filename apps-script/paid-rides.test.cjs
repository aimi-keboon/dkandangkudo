// Run locally with node apps-script/paid-rides.test.cjs. No network or account access.
const assert = require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const row=Array(28).fill("");
Object.assign(row,{1:"DKK-RID-123",3:"Pending",4:"Example",5:"0123456789",6:"client@example.org",7:1,8:75,9:90,10:"2027-01-02",12:"Beginner",14:"riding-booking",15:"cs_live_123",19:1,20:0,21:15,22:"lesson-trial",24:"17:00"});
const riders=[[row[1],1,"Rider","0199999999",65,"Beginner","Yes","No"]];
const emails=[],events=[];
let fail=true;
const cal={getEvents:()=>events,createEvent:(title,start,end,opts)=>{
  assert.equal(start.toISOString(),"2027-01-02T09:00:00.000Z");
  assert.equal(end-start,3600000);
  assert(!opts.description.includes("Rider"));
  const e={getTitle:()=>title,getId:()=>"evt",setVisibility:v=>assert.equal(v,"private")};
  events.push(e);return e;
}};
const ctx={console,Date,SpreadsheetApp:{flush(){}},CalendarApp:{getCalendarById:()=>cal,Visibility:{PRIVATE:"private"}},
  MailApp:{sendEmail:m=>{if(fail&&m.to==="admin@example.org")throw Error("simulated outage");emails.push(m)}},
  Utilities:{formatDate:(d,z,p)=>new Date(+d+28800000).toISOString().slice(0,10)}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname+"/Code.gs","utf8")+"\nthis.headers=OUT_HEADERS;",ctx);
ctx.props_=()=>({getProperty:k=>k==="DKK_ADMIN_EMAIL"?"admin@example.org":""});
let payment={mode:"payment",currency:"myr",amount_total:9000,client_reference_id:row[1],status:"open",payment_status:"unpaid"};
ctx.stripe_=()=>payment;
const sheet={getMaxColumns:()=>28,getLastRow:()=>2,getParent:()=>({getSpreadsheetTimeZone:()=>"Asia/Kuala_Lumpur",
 getSheetByName:()=>({getLastRow:()=>2,getRange:()=>({getValues:()=>riders})})}),
 getRange:(n,c)=>({getValues:()=>[n===1?ctx.headers:row.slice()],setValues:([a])=>row.splice(c-1,a.length,...a),setValue:v=>row[c-1]=v})};
const run=()=>ctx.syncOutrides_(sheet);
run();assert.equal(events.length+emails.length,0);
Object.assign(payment,{status:"complete",payment_status:"paid",amount_total:1});
run();assert.equal(row[3],"Review");assert.equal(events.length+emails.length,0);
payment.amount_total=9000;row[3]="Paid";run();assert.equal(events.length+emails.length,0);
row[3]="Pending";run();assert.equal(row[3],"Paid");assert.equal(emails.length,1);
assert.equal(emails[0].to,row[6]);assert(emails[0].body.includes("RM90.00"));assert(!emails[0].body.includes("65 kg"));
assert.equal(row[26],"Pending");assert.equal(events.length,1);
fail=false;row[27]="Pending";run();run();assert.equal(events.length,1);assert.equal(row[27],"evt");
assert.equal(emails.length,2);assert(emails[1].body.includes("65 kg"));assert(emails[1].body.includes("helmet"));
assert(!ctx.singleAddress_("one@example.org,two@example.org"));
console.log("Paid ride checks passed");