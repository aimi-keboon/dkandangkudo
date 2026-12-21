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

// New purchases, code sign-in and server-side session ledger.
riders[0].push(row[6],"");
const sessions=[],cache=new Map(),pins=[];
const lessonSheet={getLastRow:()=>sessions.length+1,appendRow:r=>sessions.push(r.slice()),
  getRange:(n,c)=>({getValues:()=>sessions,setValue:v=>sessions[n-2][c-1]=v})};
const book={getSpreadsheetTimeZone:()=>"Asia/Kuala_Lumpur",getSheetByName:name=>
  name==="Riding Sessions"?lessonSheet:name==="Riding Bookings"?sheet:
  {getLastRow:()=>riders.length+1,getRange:(n,c)=>({getValues:()=>riders,setValue:v=>riders[n-2][c-1]=v})}};
sheet.getParent=ctx.sheetBook_=()=>book;
ctx.LockService={getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})};
ctx.CacheService={getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})};
ctx.accountKey_=v=>v;
ctx.Utilities.getUuid=require("node:crypto").randomUUID;
ctx.Utilities.formatDate=(d,z,p)=>{
  const iso=new Date(+d+28800000).toISOString();
  return p==="HH:mm"?iso.slice(11,16):p==="yyyy-MM-dd HH:mm"?iso.slice(0,16).replace("T"," "):iso.slice(0,10);
};
ctx.MailApp.sendEmail=(m,subject,body)=>body?pins.push(body.split(" ")[4].slice(0,8)):emails.push(m);
events.length=emails.length=0;
assert.equal(ctx.paidOrders_(book,row[6]).length,0);
Object.assign(row,{3:"Pending",10:"",14:"student-package",17:"",24:"",25:"",26:"",27:""});
payment.payment_status="unpaid";run();
ctx.studentCode(row[6]);assert.equal(pins.length,0);
assert.throws(()=>ctx.studentMonth("invalid",""),/sign in/);
payment.payment_status="paid";run();run();
assert.equal(events.length,0);assert.equal(emails.length,2);
assert(emails[0].htmlBody.includes(ctx.portalUrl_()));
cache.clear();ctx.studentCode(row[6]);ctx.studentCode(row[6]);assert.equal(pins.length,1);
assert.throws(()=>ctx.studentSignIn(row[6],"bad"),/Incorrect/);
const token=ctx.studentSignIn(row[6],pins[0]);
assert.throws(()=>ctx.studentSignIn(row[6],pins[0]),/new code/);
const month=()=>ctx.studentMonth(token,"2099-03");
const day="2099-03-03"; // Tuesday
assert.equal(month().days["2099-03-02"].length,0);
assert.equal(month().days[day].join(),"07:00,08:00,09:00,10:00,11:00,16:00,17:00,18:00");
const reserve=(t,d=day,id=row[1])=>ctx.studentBook(token,id,d,t);
assert.throws(()=>reserve("07:00",day,"another-plan"),/remaining/);
assert.throws(()=>reserve("07:00","2099-03-02"),/Invalid/);
assert.throws(()=>reserve("12:00"),/Invalid/);
const start=ctx.rideStart_(day,"08:00");
events.push({getStartTime:()=>start,getEndTime:()=>new Date(+start+1800000)});
assert.throws(()=>reserve("08:00"),/unavailable/);
events.length=0;
cal.createEvent=(title,s,e)=>{assert.equal(+s,+start);assert.equal(e-s,3600000);
  const event={getTitle:()=>title,getId:()=>title,setVisibility(){},getStartTime:()=>s,getEndTime:()=>e};
  events.push(event);return event};
reserve("08:00");run();
assert.equal(events.length,1);assert.equal(emails.length,4);
assert.equal(month().plans[0].left,0);assert.throws(()=>reserve("09:00"),/remaining/);
// Four paid riders on the same order have independent balances and a shared three-place limit.
for(let i=2;i<=4;i++)riders.push([row[1],i,"Other "+i,"0123456789",65,"Beginner","No","No","other"+i+"@example.org",""]);
row[7]=4;
const login=email=>{ctx.studentCode(email);return ctx.studentSignIn(email,pins.at(-1))};
const other=[2,3,4].map(n=>login("other"+n+"@example.org"));
assert.equal(ctx.studentMonth(other[0],"2099-03").plans[0].left,1);
ctx.studentBook(other[0],row[1],day,"08:00");
assert(!emails.at(-2).body.includes(row[6]));
ctx.studentBook(other[1],row[1],day,"08:00");
assert.equal(events.length,3);assert.equal(sessions.length,3);
assert.throws(()=>ctx.studentBook(other[2],row[1],day,"08:00"),/unavailable/);
assert(!ctx.studentMonth(other[2],"2099-03").days[day].includes("08:00"));
assert.equal(ctx.studentMonth(other[2],"2099-03").plans[0].booked.length,0);
assert.equal(ctx.paidOrders_(book,"payer@example.org").length,0);
sessions[1][3]="Cancelled";events.splice(1,1);
assert(ctx.studentMonth(other[2],"2099-03").days[day].includes("08:00"));
events.length=0;row[22]="lesson-5";
assert.equal(month().plans[0].left,4);
assert.throws(()=>reserve("08:00"),/unavailable/);
// A ride years ago still consumes one credit, without expiring the others.
sessions[0][2]=ctx.rideStart_("2020-01-04","08:00");
for(const sku of ["coach-5","coach-10","club-5","club-10"]){
  row[22]=sku;
  const size=sku.endsWith("-5")?5:10;
  assert.equal(month().plans[0].left,size-1);
  assert(month().days[day].includes("08:00"));
  reserve("08:00");
  assert.equal(month().plans[0].left,size-2);
  assert(emails.at(-1).body.includes("never expire"));
  sessions.pop();events.length=0;
}
row[3]="Refunded";run();assert.throws(()=>month(),/active package/);
ctx.studentLogout(token);assert.throws(()=>month(),/expired/);
console.log("Student calendar checks passed");
const example={name:"Rider",phone:"0123456789",weight:55,experience:"Beginner",helmet:false,boots:false,email:"one@example.org"};
const purchase={source:"student-package",name:"Parent",phone:example.phone,email:"parent@example.org",service:"coach-5",timing_ack:"yes",pax:2};
const checkout=second=>ctx.parseRiding_({...purchase,riders_json:JSON.stringify([example,{...example,email:second}])});
assert.throws(()=>checkout("ONE@example.org"),/separate email/);
assert.throws(()=>checkout(""),/login email/);
assert.equal(checkout("two@example.org").totalCents,135000);
assert.equal(checkout("two@example.org").date,"");
const portal=vm.runInContext("PORTAL_HTML_",ctx);
new vm.Script(portal.split("<script>")[1].split("</script>")[0]);
console.log("Group checkout and portal syntax checks passed");

const makeOrder=(service,extra={})=>ctx.parseRiding_({...purchase,service,pax:1,calculated_total:1,
  riders_json:JSON.stringify([{...example,...extra}])});
for(const [sku,price] of Object.entries({"single":150,"coach-5":675,"coach-10":1250,"club-5":550,"club-10":1000})){
  assert.equal(makeOrder(sku).totalCents,price*100);
  assert.equal(makeOrder(sku,{helmet:true}).totalCents,(price+15)*100);
}
for(const sku of ["lesson-trial","paddock-hour","lesson-5","lesson-10"])assert.throws(()=>makeOrder(sku));
assert.throws(()=>makeOrder("single",{boots:true}));
const member=Object.assign([], {2:"Active",3:"Paid",6:example.email,13:"sub_123"});
const clubBook={getSheetByName:()=>({getLastRow:()=>2,getRange:()=>({getValues:()=>[member]})})};
let sub={status:"active",latest_invoice:{status:"paid"},items:{data:[{price:{id:vm.runInContext("DKK.membershipPriceId",ctx)}}]}};
ctx.stripe_=()=>sub;
ctx.checkRate_(makeOrder("club-5"),clubBook);
assert.throws(()=>ctx.checkRate_(makeOrder("single"),clubBook));
assert.throws(()=>ctx.checkRate_({...checkout("two@example.org"),service:"club-5"},clubBook));
sub.status="canceled";
assert.throws(()=>ctx.checkRate_(makeOrder("club-10"),clubBook));
ctx.checkRate_(makeOrder("single"),clubBook);
console.log("Coaching rates, equipment, membership and non-expiring credits passed");

// Annual membership is the only recurring line. Simulate the initial checkout and a later renewal.
const joinOrder=(sku,helmet=false,overrides={})=>ctx.parseRiding_({...purchase,service:sku,
  annual_consent:"annual-rm60-v1",email:example.email,pax:1,riders_json:JSON.stringify([{...example,helmet}]),...overrides});
assert.throws(()=>joinOrder("single"),/requires/);
assert.throws(()=>joinOrder("club-5",false,{email:"other@example.org"}),/matching/);
assert.throws(()=>joinOrder("club-5",false,{annual_consent:"bad"}),/consent/);
const annualId="DKK-ANN-123";
for(const [sku,base] of [["club-5",61000],["club-10",106000]]){
  for(const helmet of [true,false]){
    const o=joinOrder(sku,helmet),f=ctx.checkoutFields_(o,annualId);
    assert.equal(o.totalCents,base+(helmet?1500:0));
    assert.equal(f.mode,"subscription");
    const lines=Object.keys(f).filter(k=>k.endsWith("[recurring][interval]"));
    assert.equal(lines.length,1);assert.equal(f[lines[0]],"year");
    assert.equal(f[lines[0].replace("[recurring][interval]","[unit_amount]")],"6000");
    assert.equal(f["subscription_data[metadata][dkk_annual]"],annualId);
  }
}
assert.equal(ctx.checkoutFields_(makeOrder("club-5"),"DKK-RID-1").mode,"payment");
sub.status="active";
assert.throws(()=>ctx.preventDuplicate_(example.email,clubBook),/existing/);
const annualSub={status:"active",metadata:{dkk_annual:annualId},latest_invoice:"in_first",
 items:{data:[{quantity:1,price:{unit_amount:6000,currency:"myr",recurring:{interval:"year",interval_count:1}}}]}};
assert(ctx.annualPlan_(annualSub,annualId));
annualSub.items.data[0].price.recurring.interval="month";
assert(!ctx.annualPlan_(annualSub,annualId));
annualSub.items.data[0].price.recurring.interval="year";
const memRows=[],orderRows=[],guestRows=[];
const mockSheet=rows=>({getLastRow:()=>rows.length+1,getParent:()=>annualBook,
 appendRow:r=>rows.push(r),getRange:(n,c)=>({getValues:()=>rows.map(r=>r.slice()),
 setValues:rs=>rows.push(...rs),setValue:v=>rows[n-2][c-1]=v})});
const memSheet=mockSheet(memRows);
const annualBook={getSheetByName:n=>n==="Membership Registrations"?memSheet:mockSheet(n==="Riding Bookings"?orderRows:guestRows)};
const checkoutSession={id:"cs_test_123",mode:"subscription",currency:"myr",client_reference_id:annualId,
  status:"open",amount_total:61000};
ctx.saveRiding_(joinOrder("club-5"),checkoutSession,annualId,annualBook);
assert.equal(memRows[0][8],60);assert.equal(memRows[0][9],"Annual");assert.equal(orderRows[0][9],610);
ctx.props_=()=>({getProperty:()=>"",setProperty(){}});
ctx.stripe_=(_,path)=>path.startsWith("/checkout/")?checkoutSession:path.startsWith("/subscriptions/")?annualSub:{status:"paid"};
assert.throws(()=>ctx.preventDuplicate_(example.email,annualBook),/existing/);
ctx.syncMemberships_(memSheet);assert.equal(memRows[0][3],"Pending");
Object.assign(checkoutSession,{status:"complete",payment_status:"paid",subscription:"sub_test1"});
ctx.syncMemberships_(memSheet);assert.equal(memRows[0][2],"Active");
annualSub.latest_invoice="in_next";ctx.syncMemberships_(memSheet);
assert.equal(memRows[0][14],"in_next");assert.equal(orderRows.length,1);
annualSub.status="past_due";ctx.syncMemberships_(memSheet);assert.equal(memRows[0][3],"Payment issue");
annualSub.status="canceled";ctx.syncMemberships_(memSheet);assert.equal(memRows[0][2],"Inactive");
assert.equal(orderRows.length,1);
console.log("Annual checkout, duplicate prevention, renewal and cancellation checks passed");

// Verify separate coach credentials, calendar edits and rider credit accounting.
const coachHtml=vm.runInContext("COACH_HTML_",ctx);
new vm.Script(coachHtml.split("<script>")[1].split("</script>")[0]);
let admin="coach@example.org",code="",notices=[];
const settings=new Map();
ctx.accountKey_=v=>require("node:crypto").createHash("sha256").update(v).digest("base64url");
ctx.props_=()=>({getProperty:k=>k==="DKK_ADMIN_EMAIL"?admin:settings.get(k),
 setProperty:(k,v)=>settings.set(k,v),deleteProperty:k=>settings.delete(k)});
ctx.MailApp.sendEmail=(to,subject,body)=>{
  if(!body){notices.push(to);return;}
  assert.equal(to,admin);code=body.match(/[A-F0-9]{10}/)[0];
};
ctx.coachCode("student@example.org");assert.equal(code,"");
ctx.coachCode(admin);assert(code);
assert.throws(()=>ctx.coachSignIn(admin,"wrong"),/Invalid/);
cache.clear();
const coach=ctx.coachSignIn(admin,code);
assert(!settings.get("DKK_COACH_SESSIONS_V1").includes(coach));
cache.clear();
ctx.requireCoach_(coach);
assert.throws(()=>ctx.coachSignIn(admin,code),/new code/);
cache.set("login"+token,"student@example.org");
assert.throws(()=>ctx.coachMonth(token,""),/expired/);
assert.throws(()=>ctx.coachChange(token,{action:"block"}),/expired/);
assert.throws(()=>ctx.studentMonth(coach,""),/expired/);
const sample=[["SES1",annualId,start,"Awaiting stable confirmation","event1",new Date(),new Date(),example.email,1]];
const coachBook={getSheetByName:n=>n==="Riding Sessions"?{...mockSheet(sample),
 getRange:(n,c)=>({getValues:()=>sample.map(r=>r.slice()),setValues:([pair])=>sample[n-2].splice(c-1,2,...pair)})}:annualBook.getSheetByName(n)};
ctx.sheetBook_=()=>coachBook;
orderRows[0][3]="Paid";orderRows[0][17]=new Date();
const agenda=[];
cal.getEvents=(s,e)=>agenda.filter(a=>+a.getStartTime()<+e&&+a.getEndTime()>+s);
cal.getEventById=id=>agenda.find(a=>a.getId()===id);
let eventIndex=0;
cal.createEvent=(title,s,e)=>{
 const id="event"+(++eventIndex),tags={};
 const item={getId:()=>id,getTitle:()=>title,getStartTime:()=>s,getEndTime:()=>e,
   setTime:(from,to)=>{s=from;e=to},setTitle:v=>title=v,setVisibility(){},getDescription:()=>"",setDescription(){},
   setTag:(k,v)=>tags[k]=v,getTag:k=>tags[k],deleteEvent:()=>agenda.splice(agenda.indexOf(item),1)};
 agenda.push(item);return item;
};
cal.createEvent("DKK · Paid hold · SES1",start,new Date(+start+3600000));
const dashboard=()=>ctx.coachMonth(coach,"2099-03");
const action=(a,extra={})=>ctx.coachChange(coach,{...dashboard().days[day].rides[0],action:a,...extra});
assert.equal(dashboard().people[0].left,4);
const initial=dashboard().days[day].rides[0];
assert.equal(dashboard().days["2099-03-02"].open.length,0);
assert.throws(()=>action("move",{day:"2099-03-02",time:"07:00"}),/valid riding/);
assert.throws(()=>action("block",{day:"2099-03-02",time:"day"}),/valid riding/);
sample[0][2]=day+" 8:00";
assert.equal(dashboard().days[day].rides[0].start,day+" 08:00");
sample[0][2]=start;
const linked=cal.createEvent("DKK · Paid hold · OLD",start,new Date(+start+3600000));
const personal=cal.createEvent("Private appointment",start,new Date(+start+3600000));
orderRows.push(Object.assign([],{1:"OLD",2:"Confirmed",3:"Paid",4:"Earlier rider",6:"guest@example.org",14:"riding-booking",27:linked.getId()}));
assert.equal(dashboard().days[day].rides.length,2);
assert(dashboard().days[day].rides.find(r=>r.readOnly&&r.name==="Earlier rider"));
assert(!JSON.stringify(dashboard()).includes("Private appointment"));
personal.deleteEvent();linked.deleteEvent();orderRows.pop();
action("approve");assert.equal(sample[0][3],"Confirmed");
assert.throws(()=>ctx.coachChange(coach,{...initial,action:"cancel"}),/changed/);
assert.throws(()=>action("attend"),/attendance/);
assert.throws(()=>action("block",{day,time:"day"}),/overlap/);
assert.throws(()=>action("unblock",{id:"event1"}),/dashboard blocks/);
action("block",{day,time:"10:00"});
assert(!dashboard().days[day].open.includes("10:00"));
assert.throws(()=>action("move",{day,time:"10:00"}),/unavailable/);
action("unblock",{id:dashboard().blocks[0].id});
action("move",{day,time:"10:00"});
assert.equal(+agenda[0].getStartTime(),+ctx.rideStart_(day,"10:00"));
assert.equal(dashboard().people[0].left,4);
action("cancel");assert.equal(agenda.length,0);
assert.equal(dashboard().people[0].left,5);assert.equal(notices.length,3);
const yesterday=ctx.rideStart_("2020-01-04","09:00");
const oldEvent=cal.createEvent("DKK · Confirmed · SES2",yesterday,new Date(+yesterday+3600000));
sample.push(["SES2",annualId,yesterday,"Confirmed",oldEvent.getId(),new Date(),new Date(),example.email,1]);
ctx.coachChange(coach,{action:"attend",id:"SES2",start:"2020-01-04 09:00",status:"Confirmed"});
assert.equal(sample[1][3],"Attended");assert.equal(dashboard().people[0].left,4);
admin="changed@example.org";assert.throws(dashboard,/expired/);
admin="coach@example.org";ctx.coachLogout(coach);assert.throws(dashboard,/expired/);
console.log("Single-coach authentication, schedule, attendance, notifications and credit checks passed");
ctx.ContentService={MimeType:{JSON:"json"},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})};
const api=params=>ctx.doPost({parameter:{source:"coach-v2",...params}});
assert(!api({action:"coachChange",token,change:"{}"}).ok);
assert(!api({action:"coachMonth",token:coach,month:""}).ok);
assert(!api({action:"setupPaidRides"}).ok);
assert(api({action:"coachCode",email:admin}).ok);
const loginResult=api({action:"coachSignIn",email:admin,code});
assert(loginResult.ok);cache.clear();
const readMonth=()=>api({action:"coachMonth",token:loginResult.value,month:"2099-03"});
assert(readMonth().ok);
const saved=ctx.sheetBook_;
ctx.sheetBook_=()=>{throw Error("Temporary calendar problem")};
assert.equal(readMonth().message,"Temporary calendar problem");
ctx.sheetBook_=saved;
assert(readMonth().ok);
const entry=JSON.parse(settings.get("DKK_COACH_SESSIONS_V1"))[0];
assert(Math.abs(entry.until-Date.now()-30*86400000)<60000);
entry.until=Date.now()-1;
settings.set("DKK_COACH_SESSIONS_V1",JSON.stringify([entry]));
assert(!readMonth().ok);
console.log("Durable coach sign-in, retry, revocation, expiration and API checks passed");
