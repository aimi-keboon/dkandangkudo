// Simulate fresh page contexts with shared device storage. No network or browser account.
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const html=fs.readFileSync(__dirname+"/../coach.html","utf8");
const source=html.split("<script>")[1].split("</script>")[0];
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}};
const device=storage(),tab=storage(),calls=[];
let fail=true;
const hours=["07:00","08:00","09:00","10:00","11:00","16:00","17:00","18:00"];
const today="2099-03-31",tomorrow="2099-04-01";
function schedule(month){
 const days={};
 for(let i=31;i>0;i--){
   const k=month+"-"+String(i).padStart(2,"0");
   if(new Date(k+"T12:00:00Z").toISOString().slice(0,10)!==k)continue;
   days[k]={rides:[],open:hours};
 }
 const key=month==="2099-03"?today:tomorrow;
 days[key].rides.push({start:key+" 07:00",status:"Confirmed",name:key===today?"Rider A":"Rider B",email:"test@example.org",order:"A"});
 return {today,month,days,people:[],blocks:[],hours};
}
function flatten(node){return [node.textContent,...(node.children||[]).map(flatten)].join(" ")}
const fetch=async(url,{body})=>{
 const method=body.get("action");calls.push(method);
 assert(!url.includes("sample-token"));
 if(method==="coachMonth"&&fail)return {json:async()=>({ok:false,message:"Temporarily unavailable"})};
 const value=method==="coachSignIn"?"sample-token":method==="coachMonth"?
   schedule(body.get("month")||"2099-03"):true;
 return {json:async()=>({ok:true,value})};
};
function page(){
 const node=()=>({value:"",dataset:{},style:{},children:[],append(child){this.children.push(child)},replaceChildren(...children){this.children=children},setAttribute(){},reset(){}});
 const nodes={};
 for(const m of html.matchAll(/<[^>]*? id="([^"]+)"[^>]*>/g))nodes[m[1]]={...node(),hidden:m[0].includes(" hidden")};
 const document={getElementById:id=>nodes[id],createElement:node,querySelector:node,querySelectorAll:()=>[]};
 const window={localStorage:device,sessionStorage:tab,addEventListener(){}};
 vm.runInNewContext(source,{document,window,fetch,URLSearchParams,Option:function(){}});
 return nodes;
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 let ui=page();
 ui.email.value="coach@example.org";ui.request.onsubmit({preventDefault(){}});await tick();
 assert(ui.request.hidden&&!ui.verify.hidden);
 ui=page();assert.equal(ui.email.value,"coach@example.org");assert(!ui.verify.hidden);
 ui.pin.value="ABCD123456";ui.verify.onsubmit({preventDefault(){}});await tick();
 assert(ui.login.hidden&&!ui.retry.hidden);assert.equal(ui.status.textContent,"Temporarily unavailable");
 fail=false;ui.retryButton.onclick();await tick();
 assert(!ui.dashboard.hidden&&ui.login.hidden);
 assert.match(flatten(ui.nextRide),/Rider A/);
 assert.match(flatten(ui.agenda),/Rider A.*Rider B/);
 assert.equal(ui.rides.children.length,8);
 assert.match(flatten(ui.rides),/7:00 am.*Rider A.*6:00 pm/);
 const dates=ui.days.children.filter(n=>n.dataset.day);
 assert.equal(dates[0].dataset.day,"2099-03-01");
 assert.equal(ui.days.children.indexOf(dates[0]),13); // March begins on Sunday
 assert.match(flatten(dates[1]),/Closed/);
 dates[1].onclick();assert.equal(ui.rides.children.length,0);assert(ui.availability.hidden);
 assert.match(ui.summary.textContent,/Closed every Monday/);
 dates[2].onclick();assert.equal(ui.rides.children.length,8);
 ui=page();await tick();assert(!ui.dashboard.hidden&&ui.login.hidden);
 assert.equal(calls.filter(c=>c==="coachSignIn").length,1);
 ui.exit.onclick();await tick();
 assert.equal(calls.at(-1),"coachLogout");
 ui=page();await tick();assert(!ui.login.hidden&&ui.dashboard.hidden);
 console.log("Coach email handoff, dashboard retry, reopen and logout UI checks passed");
})().catch(e=>{console.error(e);process.exitCode=1});
