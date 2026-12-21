// Simulate fresh page contexts with shared device storage. No network or browser account.
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const html=fs.readFileSync(__dirname+"/../coach.html","utf8");
const source=html.split("<script>")[1].split("</script>")[0];
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}};
const device=storage(),tab=storage(),calls=[];
let fail=true;
const fetch=async(url,{body})=>{
 const method=body.get("action");calls.push(method);
 assert(!url.includes("sample-token"));
 if(method==="coachMonth"&&fail)return {json:async()=>({ok:false,message:"Temporarily unavailable"})};
 const value=method==="coachSignIn"?"sample-token":method==="coachMonth"?
   {today:"2027-01-01",month:"2027-01",days:{"2027-01-01":{rides:[],open:[]}},people:[],blocks:[],hours:[]}:true;
 return {json:async()=>({ok:true,value})};
};
function page(){
 const node=()=>({value:"",dataset:{},style:{},append(){},replaceChildren(){},setAttribute(){},reset(){}});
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
 ui=page();await tick();assert(!ui.dashboard.hidden&&ui.login.hidden);
 assert.equal(calls.filter(c=>c==="coachSignIn").length,1);
 ui.exit.onclick();await tick();
 assert.equal(calls.at(-1),"coachLogout");
 ui=page();await tick();assert(!ui.login.hidden&&ui.dashboard.hidden);
 console.log("Coach email handoff, dashboard retry, reopen and logout UI checks passed");
})().catch(e=>{console.error(e);process.exitCode=1});
