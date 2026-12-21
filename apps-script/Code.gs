/**
 * D'Kandang Kudo — Google Sheets + Stripe Checkout.
 * Separate Apps Script deployment. Nothing charges until DKK_CHECKOUT_ENABLED=true.
 * Do not store Stripe secrets in GitHub or Sheets.
 */
const DKK = Object.freeze({
  bookings: "Riding Bookings",
  membership: "Membership Registrations",
  riders: "Outride Riders",
  baseUrl: "https://dkandangkudo.com",
  ridingPrices: {"single":13500,"coach-5":60000,"coach-10":110000,"club-5":47500,"club-10":85000},
  rentalCents: 1500,
  membershipCents: 5000,
  maxPax: 10,
  oneHourSlots: ["07:00","08:00","09:00","10:00","11:00","16:00","17:00","18:00"],
  // Existing LIVE Stripe subscription price for D'Kandang Kudo Stable Membership.
  membershipPriceId: "price_1UEnG7L8CyJDBl205qCoFbh9",

  experiences: ["Beginner", "Intermediate", "Experienced"]
});
const OUT_HEADERS = [
  "Submitted At","Booking ID","Booking Status","Payment Status","Name","Phone","Email",
  "Pax","Price / Pax (RM)","Total (RM)","Ride Date","Session","Notes",
  "Timing Acknowledged","Source",
  "Stripe Session ID","Stripe Customer ID","Payment Confirmed At","Last Checked At",
  "Helmet Count","Boots Count","Rental Total (RM)","Riding Option","Paddock Hours","Preferred Time",
  "Client Email Sent","Admin Email Sent","Admin Calendar Event ID"
];
const MEM_HEADERS = [
  "Submitted At","Member Registration ID","Registration Status","Payment Status","Name","Phone",
  "Email","Riding Experience","Monthly Fee (RM)","Billing","Source",
  "Stripe Session ID","Stripe Customer ID","Stripe Subscription ID",
  "Latest Invoice ID","Payment Confirmed At","Last Checked At","Subscription Status"
];
const RIDER_HEADERS = [
  "Booking ID","Rider Number","Full Name","Mobile","Weight (kg)",
  "Experience","Helmet Rental","Boots Rental","Student Email","Access Email Sent"
];

function props_() { return PropertiesService.getScriptProperties(); }
function sheetBook_() {
  const id = String(props_().getProperty("DKK_SPREADSHEET_ID") || "");
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw new Error("Set DKK_SPREADSHEET_ID");
  return SpreadsheetApp.openById(id);
}
function ensureSheet_(book, name, headers) {
  let sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  if (sheet.getMaxColumns() < headers.length) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(),headers.length-sheet.getMaxColumns());
  }
  const oldWidth = Math.min(sheet.getLastColumn(),headers.length);
  if (sheet.getLastRow() > 0 && oldWidth > 0) {
    const existing = sheet.getRange(1,1,1,oldWidth).getValues()[0];
    if (existing.some((h,i) => String(h) !== headers[i]))
      throw new Error("Unexpected columns in " + name + ". No data changed.");
  }
  sheet.getRange(1,1,1,headers.length).setValues([headers]);
  sheet.getRange(1,1,1,headers.length).setFontWeight("bold").setBackground("#20533b").setFontColor("#fff");
  sheet.setFrozenRows(1);
  return sheet;
}
/**
 * Rename the existing bookings tab in place rather than creating a new blank tab.
 * Renaming preserves its sheet ID, rows, formulas, history and existing payment IDs.
 * Accept the historical code name and the visible "Oride booking" spelling.
 */
function migrateBookingTab_(book) {
  const target = book.getSheetByName(DKK.bookings);
  const aliases = ["Outride Bookings", "Outride Booking", "Oride booking", "Oride bookings"];
  const legacy = book.getSheets().filter(sheet =>
    aliases.some(name => name.toLowerCase() === sheet.getName().trim().toLowerCase()));
  if (target && legacy.length) {
    throw new Error("Both Riding Bookings and a legacy booking tab exist. Resolve them before setup; no data was changed.");
  }
  if (legacy.length > 1) {
    throw new Error("Multiple old booking tabs found. Rename/reconcile them manually to avoid splitting records.");
  }
  if (target) return target;
  if (legacy.length === 1) {
    legacy[0].setName(DKK.bookings);
    return legacy[0];
  }
  // A new workbook may have no bookings tab yet. In a populated workbook,
  // fail rather than silently creating an empty tab that hides old bookings.
  if (book.getSheets().some(sheet => sheet.getLastRow() > 1)) {
    throw new Error("Could not find the existing booking tab. Rename it to Riding Bookings manually, then rerun setup.");
  }
  return null;
}

function requireOwner_(){
  const user=Session.getActiveUser().getEmail();
  if(!user || user!==Session.getEffectiveUser().getEmail())throw Error("Owner access required.");
}
function setupDkkCheckout() {
  requireOwner_();
  const book = sheetBook_();
  migrateBookingTab_(book);
  ensureSheet_(book,DKK.bookings,OUT_HEADERS);
  ensureSheet_(book,DKK.membership,MEM_HEADERS);
  ensureSheet_(book,DKK.riders,RIDER_HEADERS);
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === "syncDkkPayments")) {
    ScriptApp.newTrigger("syncDkkPayments").timeBased().everyMinutes(5).create();
  }
  return book.getUrl();
}
function stripe_(method,path,fields) {
  const secret = String(props_().getProperty("DKK_STRIPE_SECRET_KEY") || "");
  if (!/^sk_live_/.test(secret)) throw new Error("A live Stripe secret key is required in DKK_STRIPE_SECRET_KEY");
  const options = {
    method:method,
    headers:{"Authorization":"Bearer "+secret},
    muteHttpExceptions:true
  };
  if (method === "post") {
    options.contentType="application/x-www-form-urlencoded";
    options.payload=Object.keys(fields||{}).map(k =>
      encodeURIComponent(k)+"="+encodeURIComponent(fields[k])).join("&");
  }
  const res=UrlFetchApp.fetch("https://api.stripe.com/v1"+path,options);
  if (res.getResponseCode()<200 || res.getResponseCode()>=300)
    throw new Error("Stripe API error "+res.getResponseCode());
  return JSON.parse(res.getContentText());
}
function validEmail_(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v||"").trim()); }
function validPhone_(v) { return /^\+?[0-9 ()-]{7,24}$/.test(String(v||"").trim()); }
function safe_(v) {
  const s=String(v===undefined||v===null?"":v).trim().slice(0,3800);
  return /^[=+@-]/.test(s)?"'"+s:s;
}
function esc_(v) {
  return String(v||"").replace(/[&<>"']/g,c =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function reference_(kind) {
  return "DKK-"+kind+"-"+Utilities.formatDate(new Date(),"Asia/Kuala_Lumpur","yyyyMMdd-HHmmss")+"-"+
    Utilities.getUuid().replace(/-/g,"").slice(0,6).toUpperCase();
}
function rateLimit_(email,phone) {
  const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,email+"|"+phone);
  const key="dkk_"+digest.map(n=>("0"+(n&255).toString(16)).slice(-2)).join("").slice(0,40);
  const lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cache=CacheService.getScriptCache();
    const count=Number(cache.get(key)||"0");
    if(count>=5)throw new Error("Too many attempts. Please try later.");
    cache.put(key,String(count+1),900);
  } finally { lock.releaseLock(); }
}
function eligibleDate_(text) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;
  const date=new Date(text+"T12:00:00+08:00");
  if(!Number.isFinite(date.getTime()) || Utilities.formatDate(date,"Asia/Kuala_Lumpur","yyyy-MM-dd")!==text) return false;
  const today=Utilities.formatDate(new Date(),"Asia/Kuala_Lumpur","yyyy-MM-dd");
  return text>=today;
}
function validRideDate_(text) {
  if(!eligibleDate_(text))return false;
  const date=new Date(text+"T12:00:00+08:00");
  return date.getUTCDay()!==1; // Malaysia local noon has the same calendar weekday in UTC
}
function parseRiding_(p) {
  const name=String(p.name||"").trim(), phone=String(p.phone||"").trim(),email=String(p.email||"").trim();
  const pax=Number(p.pax),service=String(p.service||""),date=String(p.date||"");
  const hours=1; // Every riding reservation is for one hour; package sessions are booked separately.
  const preferredTime=String(p.preferred_time||"");
  const enrollment=p.source==="student-package";
  const unitCents=DKK.ridingPrices[service];
  if(!name || name.length>120 || !validPhone_(phone) || !singleAddress_(email) ||
    !Number.isInteger(pax) || pax<1 || pax>DKK.maxPax ||
    !Object.prototype.hasOwnProperty.call(DKK.ridingPrices,service) ||
    (!enrollment && (!DKK.oneHourSlots.includes(preferredTime) || !validRideDate_(date))) || p.timing_ack!=="yes")
    throw new Error("Please check the booking contact, riding option and rider count.");
  const json=String(p.riders_json||"");
  if(json.length>18000)throw new Error("Too much rider information.");
  let riders;
  try { riders=JSON.parse(json); } catch (_) { throw new Error("Rider details are invalid."); }
  if(!Array.isArray(riders)||riders.length!==pax) throw new Error("Details for all riders are required.");
  const sanitized=riders.map((r,i)=>{
    if(!r || typeof r!=="object" || Array.isArray(r))throw new Error("Invalid rider "+(i+1));
    const riderName=String(r.name||"").trim(),mobile=String(r.phone||"").trim();
    const weight=Number(r.weight),experience=String(r.experience||"");
    if(!riderName || riderName.length>120 || !validPhone_(mobile) ||
       !Number.isFinite(weight) || weight<20 || weight>250 ||
       !DKK.experiences.includes(experience) || typeof r.helmet!=="boolean" || r.boots===true)
      throw new Error("Please complete name, mobile, weight, experience and rentals for rider "+(i+1)+".");
    const login=String(r.email||"").trim().toLowerCase();
    if(enrollment && (!singleAddress_(login)||login.length>254))
      throw Error("Enter a login email for every rider. Refresh the booking form if needed.");
    return {name:riderName,email:login,phone:mobile,weight,experience,helmet:r.helmet};
  });
  if(enrollment && new Set(sanitized.map(r=>r.email)).size!==pax)throw Error("Each rider needs a separate email.");
  const helmets=sanitized.filter(r=>r.helmet).length;
  const totalCents=pax*unitCents*hours+helmets*DKK.rentalCents;
  return {name,phone,email,pax,date:enrollment?"":date,service,hours,preferredTime:enrollment?"":preferredTime,enrollment,unitCents,riders:sanitized,helmets,
    totalCents,notes:String(p.notes||"").trim().slice(0,1500)};
}
function validateMembership_(p) {
  const name=String(p.name||"").trim(),phone=String(p.phone||"").trim(),
    email=String(p.email||"").trim(),exp=String(p.experience||"");
  if(!name || name.length>120 || !validPhone_(phone) || !validEmail_(email) ||
     !DKK.experiences.includes(exp) || p.subscription_ack!=="yes")
    throw new Error("Please complete membership details and accept recurring billing.");
  return {name,phone,email,experience:exp};
}
function addLine_(fields,index,name,amount,quantity) {
  fields["line_items["+index+"][price_data][currency]"]="myr";
  fields["line_items["+index+"][price_data][unit_amount]"]=String(amount);
  fields["line_items["+index+"][price_data][product_data][name]"]=name;
  fields["line_items["+index+"][quantity]"]=String(quantity);
}
function saveRiding_(order,session,id) {
  const lock=LockService.getScriptLock();lock.waitLock(25000);
  try {
    const book=sheetBook_();
    const main=book.getSheetByName(DKK.bookings),riders=book.getSheetByName(DKK.riders);
    if(!main||!riders)throw new Error("Run setupDkkCheckout first");
    const values=[new Date(),id,"Awaiting payment","Pending",safe_(order.name),safe_(order.phone),
      safe_(order.email),order.pax,order.unitCents/100,order.totalCents/100,order.date,order.preferredTime,
      safe_(order.notes),"Yes",order.enrollment?"student-package":"riding-booking",safe_(session.id),"","","",
      order.helmets,0,order.helmets*DKK.rentalCents/100,
      safe_(order.service),order.hours,safe_(order.preferredTime)];
    main.appendRow(values);
    const riderRows=order.riders.map((r,i)=>[id,i+1,safe_(r.name),safe_(r.phone),r.weight,
      r.experience,r.helmet?"Yes":"No","No",safe_(r.email),""]);
    riders.getRange(riders.getLastRow()+1,1,riderRows.length,RIDER_HEADERS.length).setValues(riderRows);
    SpreadsheetApp.flush();
  } finally {lock.releaseLock();}
}
function saveMember_(data,session,id) {
  const lock=LockService.getScriptLock();lock.waitLock(25000);
  try {
    const sheet=sheetBook_().getSheetByName(DKK.membership);
    if(!sheet)throw new Error("Run setupDkkCheckout first");
    sheet.appendRow([new Date(),id,"Awaiting payment","Pending",safe_(data.name),
      safe_(data.phone),safe_(data.email),data.experience,50,"Monthly","membership-registration",
      safe_(session.id),"","","","","",""]);
    SpreadsheetApp.flush();
  } finally {lock.releaseLock();}
}
// A group purchase has a single rate. Verify every rider independently.
function checkRate_(order,book) {
  const club=order.service.startsWith("club-");
  const memberships=records_(book,DKK.membership,MEM_HEADERS.length);
  const matches=order.riders.every(rider=>{
    const active=memberships.some(m=>{
      if(String(m[6]).trim().toLowerCase()!==rider.email || m[2]!=="Active" || m[3]!=="Paid" ||
         !/^sub_[A-Za-z0-9]+$/.test(m[13]))return false;
      const sub=stripe_("get","/subscriptions/"+m[13]+"?expand%5B%5D=latest_invoice");
      return sub.status==="active" && sub.latest_invoice && sub.latest_invoice.status==="paid" &&
        sub.items.data.some(item=>item.price.id===DKK.membershipPriceId);
    });
    return active===club;
  });
  if(!matches)throw Error("Check the rider emails and rate. Active club members use club packages only. Book other riders separately.");
}

function doPost(e) {
  try {
    const p=e&&e.parameter||{};
    if(String(p.flowerpot||"").trim())return page_("Thank you.",null);
    if(props_().getProperty("DKK_CHECKOUT_ENABLED")!=="true")
      return page_("Secure checkout is not enabled yet. Please contact the stable.",null);
    const source=String(p.source||"");
    if(source==="riding-booking" || source==="student-package") {
      if(source!=="student-package" || !Object.prototype.hasOwnProperty.call(DKK.ridingPrices,p.service))
        return page_("Pricing has changed. Refresh the booking form to see the current options.",null);
      if(!sheetBook_().getSheetByName(LESSONS_))throw new Error("Student booking setup is incomplete.");
      const o=parseRiding_(p);
      rateLimit_(o.email,o.phone);
      checkRate_(o,sheetBook_());
      const id=reference_("RID");
      const f={
        mode:"payment",customer_email:o.email,"client_reference_id":id,
        "metadata[booking_id]":id,
        success_url:portalUrl_(),
        cancel_url:DKK.baseUrl+"/booking.html?checkout=cancel"
      };
      addLine_(f,0,RIDE_PRODUCTS[o.service],o.unitCents,o.pax);
      if(o.helmets)addLine_(f,1,"Helmet rental (first visit)",DKK.rentalCents,o.helmets);
      const session=stripe_("post","/checkout/sessions",f);
      // Never send a rider to checkout if Stripe's total differs from our server calculation.
      // Existing static Payment Links cannot satisfy this check.
      assertCheckoutTotal_(session, {
        id: id, mode: "payment", totalCents: o.totalCents
      });
      try { saveRiding_(o,session,id); }
      catch(err) { expire_(session.id);throw err; }
      return page_("Booking "+id+" recorded. Continue to secure Stripe payment (RM"+(o.totalCents/100).toFixed(2)+"). After payment, sign in to choose a time. Each rider signs in with their own email.",session.url);
    }
    if(source==="membership-registration") {
       return page_("New memberships are no longer offered. Please contact the stable about an existing membership.",null);
     }
     if(false && source==="membership-registration") {
      const m=validateMembership_(p);rateLimit_(m.email,m.phone);
      const priceId=DKK.membershipPriceId;
      if(!/^price_[A-Za-z0-9]+$/.test(priceId))throw new Error("Subscription price is not configured.");
      const price=stripe_("get","/prices/"+encodeURIComponent(priceId));
      if(!price.livemode||!price.active||price.currency!=="myr"||price.unit_amount!==DKK.membershipCents||
          !price.recurring||price.recurring.interval!=="month"||price.recurring.interval_count!==1)
        throw new Error("The Stripe membership price must be recurring RM50/month.");
      const id=reference_("MEM");
      const f={
        mode:"subscription",customer_email:m.email,"client_reference_id":id,
        "metadata[registration_id]":id,
        "subscription_data[metadata][registration_id]":id,
        "line_items[0][price]":priceId,"line_items[0][quantity]":"1",
        success_url:DKK.baseUrl+"/membership.html?checkout=success&ref="+encodeURIComponent(id),
        cancel_url:DKK.baseUrl+"/membership.html?checkout=cancel"
      };
      const session=stripe_("post","/checkout/sessions",f);
      // Membership is a fixed RM50 monthly subscription; verify its initial total.
      assertCheckoutTotal_(session, {
        id: id, mode: "subscription", totalCents: DKK.membershipCents
      });
      try {saveMember_(m,session,id);} catch(err){expire_(session.id);throw err;}
      return page_("Registration "+id+" saved. Continue to secure Stripe to start your RM50/month subscription.",session.url);
    }
    return page_("Unrecognised request.",null);
  } catch(err) {
    console.warn("Checkout failed: "+err.message);
    return page_("Unable to prepare checkout: "+err.message+" Please review your details or contact the stable.",null);
  }
}
function validCheckout_(s) {
  return s&&/^cs_(test_)?[A-Za-z0-9_]+$/.test(String(s.id||""))&&
    /^https:\/\/checkout\.stripe\.com\//.test(String(s.url||""));
}
/**
 * Fail closed if Stripe returns a payment URL with an unexpected total.
 * The booking displayed total is not trusted: parseRiding_ independently
 * validates each rider and rental choice, then computes expected cents.
 */
function assertCheckoutTotal_(session, expected) {
  const valid = validCheckout_(session) &&
    session.mode === expected.mode &&
    session.currency === "myr" &&
    Number.isInteger(session.amount_total) &&
    session.amount_total === expected.totalCents &&
    session.client_reference_id === expected.id &&
    !session.payment_link;
  if (!valid) {
    if (session && /^cs_(test_)?[A-Za-z0-9_]+$/.test(String(session.id || ""))) {
      expire_(session.id);
    }
    throw new Error("Stripe checkout total did not match the calculated booking amount. No payment link was issued.");
  }
}

function expire_(id) {
  try{stripe_("post","/checkout/sessions/"+encodeURIComponent(id)+"/expire",{});}
  catch(err){console.warn("Could not expire untracked checkout: "+err.message);}
}
function doGet(){return HtmlService.createHtmlOutput(PORTAL_HTML_).setTitle("DKK · Student calendar").addMetaTag("viewport","width=device-width, initial-scale=1");}
function page_(message,url) {
  const safeUrl=url&&/^https:\/\/checkout\.stripe\.com\//.test(url)?url:"";
  const action=safeUrl?
    '<a class="btn" href="'+esc_(safeUrl)+'" target="_top">Continue to secure Stripe payment</a>':
    '<a class="btn" href="'+DKK.baseUrl+'" target="_top">Return to D’Kandang Kudo</a>';
  return HtmlService.createHtmlOutput('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>D’Kandang Kudo Checkout</title><style>body{margin:0;background:#f7f6f1;color:#19281f;font:16px/1.6 system-ui,sans-serif;'+
    'display:grid;place-items:center;min-height:95vh;padding:20px;box-sizing:border-box}.panel{max-width:520px;padding:34px;'+
    'border:1px solid #e2e7df;border-radius:20px;background:#fff}.btn{display:inline-block;margin-top:16px;'+
    'background:#20533b;color:#fff;padding:14px 20px;border-radius:40px;text-decoration:none;font-weight:700}</style></head>'+ 
    '<body><main class="panel"><h1>D’Kandang Kudo Stable</h1><p>'+esc_(message)+'</p>'+action+
    '<p><small>Stripe processes payment. Returning to the website alone does not prove payment. The stable confirms all ride bookings separately.</small></p>'+
    '</main></body></html>').setTitle("D’Kandang Kudo — Checkout");
}
/**
 * Time-based polling (no incoming Stripe webhook; Apps Script doesn't expose headers
 * required to validate Stripe-Signature). Only a verified Stripe API response marks Paid.
 * Keep old rows unchanged if they have no Stripe session.
 */
function syncDkkPayments(e) {
  if(!e || !e.triggerUid || !ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==="syncDkkPayments" && (t.getUniqueId()===String(e.triggerUid) || Number(t.getUniqueId())===Number(e.triggerUid)))) requireOwner_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(20000))return;
  try {
    const book=sheetBook_();
    syncOutrides_(book.getSheetByName(DKK.bookings));
    syncMemberships_(book.getSheetByName(DKK.membership));
  } finally{lock.releaseLock();}
}

const RIDE_ZONE = "Asia/Kuala_Lumpur";
const RIDE_LOCATION = "D'Kandang Kudo Stable, Lot 2947, Kampung Jimah Baru, 71950 Siliau, Negeri Sembilan";
// Retired SKUs stay readable for paid bookings. Only ridingPrices accepts new orders.
const RIDE_PRODUCTS = {"single":"Single class","coach-5":"5-class coaching package",
  "coach-10":"10-class coaching package","club-5":"Club · 5-class coaching package",
  "club-10":"Club · 10-class coaching package","lesson-trial":"Trial class (1 session)","lesson-5":"5 riding lessons",
  "lesson-10":"10 riding lessons","paddock-hour":"Paddock riding (1 hour)"};

function rideAdmin_() {
  const email = String(props_().getProperty("DKK_ADMIN_EMAIL") || "").trim();
  if (!singleAddress_(email)) throw new Error("Check DKK_ADMIN_EMAIL");
  return email;
}
function singleAddress_(email) {
  return validEmail_(email) && !/[,;<>\s]/.test(email);
}
function rideCalendar_() {
  const id = String(props_().getProperty("DKK_ADMIN_CALENDAR_ID") || rideAdmin_()).trim();
  const cal = CalendarApp.getCalendarById(id);
  if (!cal) throw new Error("Check DKK_ADMIN_CALENDAR_ID and calendar access");
  return cal;
}
// Run interactively as the owner of the existing five-minute trigger.
function setupPaidRides() {
  requireOwner_();
  rideAdmin_();
  const calendar = rideCalendar_();
  MailApp.getRemainingDailyQuota();
  setupDkkCheckout();
  ensureSheet_(sheetBook_(),LESSONS_,LESSON_HEADERS_);
  console.log("Paid ride notifications configured for " + calendar.getName());
}
function rideDetails_(row, riders, zone) {
  const fmt = (v, pattern) => v instanceof Date ? Utilities.formatDate(v,zone,pattern) : String(v).trim();
  const day = fmt(row[10],"yyyy-MM-dd");
  const time = fmt(row[24] || row[11],"HH:mm").replace(/^(\d{1,2}:\d{2}):00$/,"$1").replace(/^(\d):/,"0$1");
  const purchase = row[14]==="student-package" && !day;
  const start = purchase ? null : new Date(day+"T"+time+":00+08:00");
  if (!purchase && (!DKK.oneHourSlots.includes(time) || !Number.isFinite(start.getTime()) ||
      Utilities.formatDate(start,RIDE_ZONE,"yyyy-MM-dd")!==day)) throw new Error("Check ride date and time");
  const end = purchase ? null : new Date(start.getTime()+3600000);
  const slot = purchase ? "" : Utilities.formatDate(start,RIDE_ZONE,"EEE, d MMM yyyy, h:mm a") +
    " – " + Utilities.formatDate(end,RIDE_ZONE,"h:mm a") + " (Malaysia time)";
  const product = RIDE_PRODUCTS[row[22]];
  const id = String(row[1]);
  if (!product || riders.length!==Number(row[7]) || !riders.length) throw new Error("Check rider records");
  const money = v => "RM"+Number(v).toFixed(2);
  const contact = String(row[6]).trim();
  const clean = v => String(v || "").replace(/^'(?=[=+@-])/,"").replace(/[\r\n]+/g," ");
  const common = ["D’Kandang Kudo Stable", "Booking reference: "+id, "Payment received: "+money(row[9]),
    purchase ? "Each rider can sign in with their own student email to choose a time.\n"+portalUrl_() : "Requested ride: "+slot, "Location: "+RIDE_LOCATION, "https://share.google/4D2YEM4XT6NJR5cBn",
    "", product+" · "+row[7]+" rider(s) × "+money(row[8]),
    "First-visit rentals: "+row[19]+" helmet(s)"+(row[20]?", "+row[20]+" pair(s) of boots":"")+" · "+money(row[21]),
    "Booking contact: "+clean(row[4])+" · "+clean(row[5])+" · "+contact, "", "Riders"];
  const body = admin => common.concat(riders.map(r => {
    const gear = [r[6]==="Yes"?"helmet":"",r[7]==="Yes"?"boots":""].filter(Boolean);
    return r[1]+". "+clean(r[2])+" · "+r[5]+" · "+(gear.join(" + ") || "no rentals")+
      (admin ? " · "+clean(r[3])+" · "+r[4]+" kg"+(r[8]?" · "+clean(r[8]):"") : "");
  }), ["", "Booking notes: "+(clean(row[12]) || "None"), "",
    purchase ? "No time has been reserved yet." : admin ? "Please review availability, rider suitability and weather before confirming the slot." :
      "Your payment is confirmed. Please wait for the stable to confirm your requested slot before travelling.",
    row[14]==="student-package" ? "Package size: "+CREDITS_[row[22]]+" session(s) per rider." : "",
    MONTHS_[row[22]]?"Valid for "+MONTHS_[row[22]]+" months from each rider’s first lesson.":"",
    "Stable phone: +60 19-258 4291"]).join("\n");
  return {id,contact,product,start,end,clientBody:body(false),adminBody:body(true),pax:row[7]};
}
function calendarHold_(ride) {
  const cal=rideCalendar_();
  const title="DKK · Paid hold · "+ride.product+" · "+ride.pax+" rider(s) · "+ride.id;
  const found=cal.getEvents(ride.start,ride.end).find(event=>event.getTitle()===title);
  const event=found || cal.createEvent(title,ride.start,ride.end,{location:RIDE_LOCATION,
    description:"Paid. Awaiting stable confirmation. See admin email for "+ride.id+"."});
  event.setVisibility(CalendarApp.Visibility.PRIVATE);
  return event.getId();
}
function rideEmailHtml_(subject,body) {
  const lines=body.split("\n");
  const heading=lines.shift();
  const items=lines.map(line=>{
    if(!line)return '<div style="height:12px"></div>';
    if(line==="https://share.google/4D2YEM4XT6NJR5cBn")
      return '<a style="color:#20533b;font-weight:bold" href="'+line+'">View stable on Google Maps</a>';
    if(line===portalUrl_())return '<a style="color:#20533b;font-weight:bold" href="'+line+'">Open student calendar →</a>';
    const value=esc_(line);
    return '<div style="margin:4px 0;overflow-wrap:anywhere">'+
      (/^(Payment received:|Requested ride:|Riders$)/.test(line)?'<strong>'+value+'</strong>':value)+'</div>';
  }).join("");
  return '<div style="background:#f7f6f1;padding:16px;font:15px/1.5 Arial,sans-serif;color:#19281f">'+
    '<div style="max-width:580px;margin:auto;background:white;border-radius:16px;overflow:hidden">'+
    '<div style="background:#20533b;color:white;padding:20px">'+esc_(heading)+
    '<h2 style="font-size:20px;margin:6px 0 0">'+esc_(subject)+'</h2></div>'+
    '<div style="padding:20px">'+items+'</div></div></div>';
}
function deliverRide_(sheet,num,row,ride) {
  function attempt(index,fn) {
    if(row[index]!=="Pending")return;
    try {
      const result=fn();
      sheet.getRange(num,index+1).setValue(result);
      SpreadsheetApp.flush();
      row[index]=result;
    } catch(err) { console.warn("Delivery pending "+ride.id+" / "+OUT_HEADERS[index]+": "+err.message); }
  }
  const purchase=row[14]==="student-package";
  if(!purchase)attempt(27,()=>calendarHold_(ride));
  function send(to,subject,body) {
    if(!singleAddress_(to))throw new Error("Check recipient address");
    MailApp.sendEmail({to,subject:subject+" | "+ride.id,body,htmlBody:rideEmailHtml_(subject,body),name:"D'Kandang Kudo Stable"});
    return new Date();
  }
  attempt(25,()=>send(ride.contact,purchase?"Payment received – book your ride":"Payment received – ride pending confirmation",ride.clientBody));
  attempt(26,()=>send(rideAdmin_(),purchase?"Paid package – student access ready":"Paid booking – review requested",ride.adminBody));
}
function deliverPaidRides_(sheet,rows) {
  const due=[];
  rows.forEach((r,i)=>{
    if(r[3]==="Paid" && ["student-package","riding-booking"].includes(r[14]) && r.slice(25,28).includes("Pending"))due.push(i);
  });
  if(!due.length)return;
  const book=sheet.getParent(), riders=book.getSheetByName(DKK.riders);
  const grouped=new Map();
  if(!riders || riders.getLastRow()<2)throw new Error("Missing rider details");
  riders.getRange(2,1,riders.getLastRow()-1,RIDER_HEADERS.length).getValues().forEach(r=>{
    if(!grouped.has(r[0]))grouped.set(r[0],[]);
    grouped.get(r[0]).push(r);
  });
  for(const i of due) {
    const r=rows[i];
    try {
      const ride=rideDetails_(r,grouped.get(r[1]) || [],book.getSpreadsheetTimeZone());
      deliverRide_(sheet,i+2,r,ride);
    } catch(err) { console.warn("Check paid booking "+r[1]+": "+err.message); }
  }
}

function syncOutrides_(sheet) {
  if(!sheet||sheet.getLastRow()<2)return;
  if(sheet.getMaxColumns()<OUT_HEADERS.length ||
    sheet.getRange(1,1,1,OUT_HEADERS.length).getValues()[0].some((v,i)=>v!==OUT_HEADERS[i]))
    throw new Error("Run setupPaidRides before syncing payments");
  const rows=sheet.getRange(2,1,sheet.getLastRow()-1,OUT_HEADERS.length).getValues();
  let processed=0;
  for(let i=rows.length-1;i>=0&&processed<40;i--){
    const row=rows[i],id=String(row[1]),sessionId=String(row[15]||"");
    const previous=String(row[3]||"");
    if(!/^cs_(test_)?[A-Za-z0-9_]+$/.test(sessionId)||
      ["Paid","Expired","Review","Cancelled","Refunded"].includes(previous))continue;
    processed++;
    try {
      const session=stripe_("get","/checkout/sessions/"+encodeURIComponent(sessionId));
      const expected=Math.round(Number(row[9])*100);
      if(session.client_reference_id!==id||session.currency!=="myr"||
        session.amount_total!==expected||session.mode!=="payment") {
        sheet.getRange(i+2,4).setValue("Review");continue;
      }
      let status="Pending",booking="Awaiting payment";
      if(session.status==="complete"&&session.payment_status==="paid") {
        status="Paid";booking="Awaiting stable confirmation";
        if(["student-package","riding-booking"].includes(row[14])){
          const pending=["Pending","Pending","Pending"];
          if(row[14]==="student-package"){ booking="Student access active"; pending[2]="See Riding Sessions"; }
          sheet.getRange(i+2,26,1,3).setValues([pending]);
          row.splice(25,3,...pending);
        }
        sheet.getRange(i+2,18).setValue(new Date());
        if(session.customer)sheet.getRange(i+2,17).setValue(safe_(session.customer));
      } else if(session.status==="expired") {
        status="Expired";booking="Payment not completed";
      } else if(session.status==="complete")status="Processing";
      sheet.getRange(i+2,3).setValue(booking);
      sheet.getRange(i+2,4).setValue(status);
      row[3]=status;
      sheet.getRange(i+2,19).setValue(new Date());
      if(status==="Paid"&&!["riding-booking","student-package"].includes(row[14]))notifyPaid_(String(row[6]),id,"Riding payment verified. Your ride is awaiting stable confirmation.");
    } catch(err){console.warn("Riding sync error "+id+": "+err.message);}
  }
  SpreadsheetApp.flush();
  deliverPaidRides_(sheet,rows);
  if(rows.some(r=>r[14]==="student-package" && r[3]==="Paid")){
    retrySessions_(sheet.getParent(),rows);
    inviteStudents_(sheet.getParent(),rows);
  }
}
function syncMemberships_(sheet) {
  if(!sheet||sheet.getLastRow()<2)return;
  const rows=sheet.getRange(2,1,sheet.getLastRow()-1,MEM_HEADERS.length).getValues();
  let processed=0;
  for(let i=rows.length-1;i>=0&&processed<40;i--){
    const r=rows[i],id=String(r[1]),sessionId=String(r[11]||"");
    if(!/^cs_(test_)?[A-Za-z0-9_]+$/.test(sessionId))continue;
    processed++;
    try {
      const session=stripe_("get","/checkout/sessions/"+encodeURIComponent(sessionId));
      if(session.client_reference_id!==id||session.mode!=="subscription"||
         session.currency!=="myr"||session.amount_total!==DKK.membershipCents) {
        sheet.getRange(i+2,4).setValue("Review");continue;
      }
      if(session.customer)sheet.getRange(i+2,13).setValue(safe_(session.customer));
      const subId=typeof session.subscription==="string"?session.subscription:
        String(r[13]||"");
      let status="Pending",memberStatus="Awaiting payment",subStatus="",invoiceId="";
      if(subId&&/^sub_[A-Za-z0-9]+$/.test(subId)){
        const sub=stripe_("get","/subscriptions/"+encodeURIComponent(subId));
        subStatus=String(sub.status||"");
        invoiceId=typeof sub.latest_invoice==="string"?sub.latest_invoice:
          sub.latest_invoice&&sub.latest_invoice.id||"";
        let invoicePaid=false;
        if(invoiceId){
          const invoice=stripe_("get","/invoices/"+encodeURIComponent(invoiceId));
          invoicePaid=invoice.paid===true&&invoice.status==="paid";
        }
        if(subStatus==="active"&&invoicePaid){
          status="Paid";memberStatus="Active";
        } else if(subStatus==="past_due"||subStatus==="unpaid"){
          status="Payment issue";memberStatus="Payment issue";
        } else if(["canceled","incomplete_expired"].includes(subStatus)){
          status="Expired";memberStatus="Inactive";
        } else if(subStatus==="active") {
          status="Processing";memberStatus="Awaiting payment verification";
        } else if(subStatus==="trialing"){
          status="Review";memberStatus="Requires review";
        }
        sheet.getRange(i+2,14).setValue(safe_(subId));
        sheet.getRange(i+2,15).setValue(safe_(invoiceId));
      } else if(session.status==="expired"){
        status="Expired";memberStatus="Registration expired";
      } else if(session.status==="complete"){
        status="Processing";
      }
      const previous=String(r[3]);
      sheet.getRange(i+2,3).setValue(memberStatus);
      sheet.getRange(i+2,4).setValue(status);
      sheet.getRange(i+2,17).setValue(new Date());
      sheet.getRange(i+2,18).setValue(safe_(subStatus));
      if(status==="Paid"&&previous!=="Paid"){
        sheet.getRange(i+2,16).setValue(new Date());
        notifyPaid_(String(r[6]),id,"Your RM50/month membership payment is verified. Your subscription is active.");
      }
    }catch(err){console.warn("Membership sync error "+id+": "+err.message);}
  }
}
function notifyPaid_(to,id,text) {
  if(!validEmail_(to))return;
  try{
    MailApp.sendEmail({to,subject:"D'Kandang Kudo — "+id,body:text+"\nReference: "+id+
      "\nContact: +60 19-258 4291",name:"D'Kandang Kudo Stable"});
    const admin=String(props_().getProperty("DKK_ADMIN_EMAIL")||"");
    if(validEmail_(admin))MailApp.sendEmail({to:admin,
      subject:"Payment update — "+id,body:text+"\nReference: "+id,
      name:"D'Kandang Kudo Stable"});
  }catch(err){console.warn("Payment email failed: "+err.message);}
}


/** Test pricing and reject old outrides without charging Stripe. */
function testDkkBookingValidation() {
  requireOwner_();
  const now=new Date();
  let date="";
  for(let i=1;i<=8;i++){
    const d=Utilities.formatDate(new Date(now.getTime()+i*86400000),"Asia/Kuala_Lumpur","yyyy-MM-dd");
    if(validRideDate_(d)){date=d;break;}
  }
  for(const service in DKK.ridingPrices){
    const p={name:"Test",phone:"+60111111111",email:"test@example.com",pax:"2",
      date:date,service:service,hours:"1",
      preferred_time:"10:00",timing_ack:"yes",
      riders_json:JSON.stringify([
        {name:"Rider A",phone:"+60111111111",weight:65,experience:"Beginner",helmet:true},
        {name:"Rider B",phone:"+60122222222",weight:72,experience:"Intermediate",helmet:false}
      ])};
    const order=parseRiding_(p);
    const expected=2*DKK.ridingPrices[service]+1500;
    if(order.totalCents!==expected)throw new Error("Pricing mismatch for "+service);
  }
  const old={name:"Test",phone:"+60111111111",email:"test@example.com",pax:"1",
    date:date,service:"outride",preferred_time:"10:00",timing_ack:"yes",riders_json:"[]"};
  let rejected=false;
  try{parseRiding_(old);}catch(e){rejected=true;}
  if(!rejected)throw new Error("Retired outride accepted");
  const invalidSlot={name:"Test",phone:"+60111111111",email:"test@example.com",pax:"1",
    date:date,service:"single",preferred_time:"12:00",timing_ack:"yes",riders_json:"[]"};
  let blocked=false;
  try{parseRiding_(invalidSlot);}catch(e){blocked=true;}
  if(!blocked)throw new Error("Out-of-hours booking accepted");
  console.log("Pricing, rentals, one-hour slot restrictions and retired outride rejection passed; no charges created.");
}


// Paid orders are the account and credit ledger. No independent signup or balance edits.
const MONTHS_={"coach-5":2,"club-5":2,"coach-10":4,"club-10":4};
const CREDITS_={"single":1,"coach-5":5,"club-5":5,"coach-10":10,"club-10":10,"lesson-trial":1,"lesson-5":5,"lesson-10":10,"paddock-hour":1};
const LESSONS_="Riding Sessions";
const LESSON_HEADERS_=["Session ID","Booking ID","Start","Status","Event ID","Student Email Sent","Admin Email Sent","Student Email","Rider Number"];
function portalUrl_(){return "https://script.google.com/macros/s/AKfycbzDm56EjwkL8YZOpj6QiUJW3RRKGD9P7KAPIwXt4L7vbrRtP_bkitQiiew4XDn3WBAL/exec";}
function records_(book,name,width){
  const sheet=book.getSheetByName(name);
  if(!sheet)throw Error("Please contact the stable for setup.");
  return sheet.getLastRow()<2?[]:sheet.getRange(2,1,sheet.getLastRow()-1,width).getValues();
}
function paidPackage_(r){
  return r[14]==="student-package" && r[3]==="Paid" && r[17] && r[15] &&
    Object.prototype.hasOwnProperty.call(CREDITS_,r[22]);
}
function inviteStudents_(book,orders){
  const paid=new Map(orders.filter(paidPackage_).map(r=>[r[1],r]));
  const sheet=book.getSheetByName(DKK.riders);
  records_(book,DKK.riders,RIDER_HEADERS.length).forEach((r,i)=>{
    const order=paid.get(r[0]), email=String(r[8]||"").trim().toLowerCase();
    if(!order || r[9] || !singleAddress_(email))return;
    try{
      if(email!==String(order[6]).trim().toLowerCase()){
        const subject="Your DKK riding package is ready";
        const body=["D’Kandang Kudo Stable",RIDE_PRODUCTS[order[22]],"Reference: "+order[1],
          "Sign in with this email to choose your own riding times.",portalUrl_(),"Stable phone: +60 19-258 4291"].join("\n");
        MailApp.sendEmail({to:email,subject,body,htmlBody:rideEmailHtml_(subject,body),name:"D'Kandang Kudo Stable"});
        sheet.getRange(i+2,10).setValue(new Date());
      }else if(order[25] instanceof Date)sheet.getRange(i+2,10).setValue(order[25]);
    }catch(e){console.warn("Access email pending "+order[1]+" rider "+r[1]);}
  });
}
function paidOrders_(book,email){
  const ids=new Map(records_(book,DKK.riders,RIDER_HEADERS.length)
    .filter(r=>String(r[8]||"").trim().toLowerCase()===email).map(r=>[r[0],r[1]]));
  return records_(book,DKK.bookings,OUT_HEADERS.length).filter(r=>paidPackage_(r)&&ids.has(r[1]))
    .map(order=>({order,number:ids.get(order[1])}));
}
function locked_(fn){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))throw Error("Calendar busy. Try again shortly.");
  try{return fn();}finally{try{SpreadsheetApp.flush();}finally{lock.releaseLock();}}
}
function accountKey_(email){
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,email));
}
function studentCode(email){
  email=String(email).trim().toLowerCase();
  if(!singleAddress_(email)||email.length>254)return false;
  return locked_(()=>{
    const cache=CacheService.getScriptCache(), key=accountKey_(email);
    if(cache.get("wait"+key))return true;
    cache.put("wait"+key,"1",60);
    if(!paidOrders_(sheetBook_(),email).length)return true;
    const pin=Utilities.getUuid().replace(/-/g,"").slice(0,8).toUpperCase();
    cache.put("otp"+key,JSON.stringify({pin,tries:5,expires:Date.now()+600000}),600);
    MailApp.sendEmail(email,"Your DKK student sign-in code", "Your one-time code is "+pin+". It expires in 10 minutes. Do not share it.");
    return true;
  });
}
function studentSignIn(email,pin){
  return locked_(()=>{
    email=String(email).trim().toLowerCase();
    if(!singleAddress_(email)||email.length>254)throw Error("Check your email address.");
    const cache=CacheService.getScriptCache(), key="otp"+accountKey_(email);
    const state=JSON.parse(cache.get(key)||"null");
    if(!state || state.expires<=Date.now() || state.tries<1)throw Error("Request a new code.");
    if(String(pin).trim().toUpperCase()!==state.pin){
      state.tries--;cache.put(key,JSON.stringify(state),600);throw Error("Incorrect or expired code.");
    }
    cache.remove(key);
    if(!paidOrders_(sheetBook_(),email).length)throw Error("No active package.");
    const token=Utilities.getUuid()+Utilities.getUuid();
    cache.put("login"+token,email,3600);
    return token;
  });
}
function studentLogout(token){CacheService.getScriptCache().remove("login"+String(token));}
// Malaysia date strings sort chronologically. Clamp month-end anniversaries.
function through_(first,months){
  const [y,m,d]=first.split("-").map(Number);
  const last=new Date(Date.UTC(y,m+months,0));
  last.setUTCDate(Math.min(d,last.getUTCDate()));
  return last.toISOString().slice(0,10);
}
function fitsPackage_(plan,day){
  if(!plan.months||!plan.booked.length)return true;
  const first=plan.booked[0].start.slice(0,10);
  const last=plan.booked[plan.booked.length-1].start.slice(0,10);
  return day<first ? last<=through_(day,plan.months) : day<=plan.until;
}
function account_(token){
  if(typeof token!=="string"||token.length!==72)throw Error("Please sign in again.");
  const email=CacheService.getScriptCache().get("login"+token);
  if(!email)throw Error("Session expired. Please sign in again.");
  const book=sheetBook_(), orders=paidOrders_(book,email);
  if(!orders.length)throw Error("No active package.");
  const sessions=records_(book,LESSONS_,LESSON_HEADERS_.length).filter(r=>r[3]!=="Cancelled");
  const plans=orders.map(({order:r,number})=>{
    const booked=sessions.filter(s=>s[1]===r[1]&&s[8]===number).map(s=>({
      start:Utilities.formatDate(s[2],RIDE_ZONE,"yyyy-MM-dd HH:mm"),status:String(s[3])
    })).sort((a,b)=>a.start.localeCompare(b.start));
    const months=MONTHS_[r[22]]||0;
    const until=months&&booked.length?through_(booked[0].start.slice(0,10),months):"";
    const expired=until && until<Utilities.formatDate(new Date(),RIDE_ZONE,"yyyy-MM-dd");
    return {months,until,id:String(r[1]),label:RIDE_PRODUCTS[r[22]],booked,left:expired?0:Math.max(0,CREDITS_[r[22]]-booked.length)};
  });
  return {book,orders,plans,sessions,email};
}
function rideStart_(day,time){return new Date(day+"T"+time+":00+08:00");}
const SLOT_CAPACITY_=3;
function free_(start,events,sessions,email){
  const t=+start;
  if(t<=Date.now())return false;
  const atHour=sessions.filter(s=>+s[2]===t);
  if(atHour.length>=SLOT_CAPACITY_ || atHour.some(s=>s[7]===email))return false;
  // Only the exact holds already counted above may coexist. Other admin events block the hour.
  return !events.some(e=>+e.getStartTime()<t+3600000 && +e.getEndTime()>t &&
    !atHour.some(s=>s[4]!=="Pending" && s[4]===e.getId() && +e.getStartTime()===t && +e.getEndTime()===t+3600000));
}
function studentMonth(token,month){
  const a=account_(token);
  const today=Utilities.formatDate(new Date(),RIDE_ZONE,"yyyy-MM-dd");
  month=month||today.slice(0,7);
  if(typeof month!=="string"||!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw Error("Invalid month.");
  const first=rideStart_(month+"-01","00:00");
  const n=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();
  const events=rideCalendar_().getEvents(first,new Date(+first+n*86400000));
  const days={};
  for(let i=1;i<=n;i++){
    const day=month+"-"+String(i).padStart(2,"0");
    days[day]=day<today||rideStart_(day,"12:00").getUTCDay()===1?[]:
      DKK.oneHourSlots.filter(time=>free_(rideStart_(day,time),events,a.sessions,a.email));
  }
  a.plans.forEach(plan=>plan.blocked=Object.keys(days).filter(day=>!fitsPackage_(plan,day)));
  return {plans:a.plans,month,today,days};
}
function studentBook(token,id,day,time){
  return locked_(()=>{
    const a=account_(token),plan=a.plans.find(p=>p.id===id);
    if(!plan||!plan.left)throw Error("No sessions remaining on this package.");
    if(typeof day!=="string"||!validRideDate_(day)||!DKK.oneHourSlots.includes(time))throw Error("Invalid date or time.");
    if(!fitsPackage_(plan,day))throw Error("Choose a date within your package validity period.");
    const start=rideStart_(day,time);
    const events=rideCalendar_().getEvents(start,new Date(+start+3600000));
    if(!free_(start,events,a.sessions,a.email))throw Error("That hour is unavailable. Refresh the calendar.");
    const sheet=a.book.getSheetByName(LESSONS_);
    const {order,number}=a.orders.find(item=>item.order[1]===id);
    const record=[reference_("SES"),id,start,"Awaiting stable confirmation","Pending","Pending","Pending",safe_(a.email),number];
    sheet.appendRow(record);
    SpreadsheetApp.flush();
    // This one row consumes one session. The payment trigger retries calendar and email delivery.
    try{sendSession_(a.book,order,record,sheet.getLastRow());}
    catch(e){console.warn("Session delivery pending "+record[0]);}
    return record[0];
  });
}
function sendSession_(book,order,s,num){
  const row=order.slice(),sheet=book.getSheetByName(LESSONS_);
  row[10]=Utilities.formatDate(s[2],RIDE_ZONE,"yyyy-MM-dd");
  row[24]=Utilities.formatDate(s[2],RIDE_ZONE,"HH:mm");
  const riders=records_(book,DKK.riders,RIDER_HEADERS.length).filter(r=>r[0]===s[1]&&r[1]===s[8]&&String(r[8]).trim().toLowerCase()===s[7]);
  if(riders.length!==1)throw Error("Review rider details.");
  const rider=riders[0];
  row[4]=rider[2];row[5]=rider[3];row[6]=s[7];row[7]=1;
  row[19]=Number(rider[6]==="Yes");row[20]=Number(rider[7]==="Yes");
  row[21]=(row[19]+row[20])*DKK.rentalCents/100;row[9]=Number(row[8])+row[21];
  const adminNotes=row[12];row[12]="";
  const ride=rideDetails_(row,riders,book.getSpreadsheetTimeZone());
  ride.id=s[0];
  ride.adminBody+="\nOriginal order notes: "+String(adminNotes||"None");
  function deliver(col,fn){
    if(s[col-1]!=="Pending")return;
    try{sheet.getRange(num,col).setValue(fn());SpreadsheetApp.flush();}
    catch(e){console.warn("Retry session "+s[0]+" column "+col);}
  }
  deliver(5,()=>calendarHold_(ride));
  function send(admin){
    const to=admin?rideAdmin_():ride.contact;
    if(!singleAddress_(to))throw Error("Invalid email");
    const subject="Ride request received | "+s[0];
    const body=(admin?ride.adminBody:ride.clientBody)+"\nSession: "+s[0]+"\nPackage payment already received. No new charge.";
    MailApp.sendEmail({to,subject,body,htmlBody:rideEmailHtml_(subject,body),name:"D'Kandang Kudo Stable"});
    return new Date();
  }
  deliver(6,()=>send(false));deliver(7,()=>send(true));
}
function retrySessions_(book,orders){
  records_(book,LESSONS_,LESSON_HEADERS_.length).forEach((s,i)=>{
    if(s[3]==="Cancelled"||!s.slice(4,7).includes("Pending"))return;
    const order=orders.find(r=>r[1]===s[1]&&r[3]==="Paid"&&r[14]==="student-package");
    if(order)try{sendSession_(book,order,s,i+2);}catch(e){console.warn("Review session "+s[0]);}
  });
}

const PORTAL_HTML_ = `<!doctype html><html lang="en"><head><base target="_top"><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{background:#f7f6f1;color:#19281f;font:16px/1.45 system-ui,sans-serif;margin:0}
main{margin:auto;max-width:580px;padding:16px}header,.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
a{color:#20533b;font-weight:700}header a{text-decoration:none;font-size:19px;letter-spacing:-.6px}
section{background:white;border:1px solid #e1e6dd;border-radius:20px;padding:clamp(14px,4vw,26px);margin:12px 0;box-shadow:0 6px 20px #14372808}
h1,h2{line-height:1.15;letter-spacing:-.04em;margin:6px 0 14px}h2{font-size:20px;margin:10px 0}
small,.hint{display:block;color:#536457;font-size:14px;margin:8px 0}
.kicker{font-size:12px;letter-spacing:.14em;font-weight:800;color:#20533b}
button,input,select{font:inherit;width:100%;min-height:44px;border:1px solid #ccd6ca;border-radius:12px;padding:9px;color:inherit;background:white}
button{background:#20533b;border:0;color:white;font-weight:700;cursor:pointer;border-radius:28px}
label{font-weight:650;font-size:14px;display:block;margin:10px 0 4px}
button:disabled{background:#f5f5f2;color:#979e95;cursor:default}
.row button,header button{width:auto;min-width:42px;color:#20533b;background:#eff4ed}
#days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;font-size:14px;margin:8px 0}
#days button{color:#20533b;background:#e7f1e7;padding:0;border-radius:10px;min-height:38px}
#days button:disabled{color:#abb0a9;background:#fafaf8}
#days button[aria-pressed=true]{background:#20533b;color:white}
#days .mine{box-shadow:inset 0 -4px #c29238}
#status{font-weight:600;color:#20533b;overflow-wrap:anywhere;position:sticky;top:0;background:#f7f6f1;z-index:1}
#status:not(:empty){padding:10px 0}#rides p{border-top:1px solid #ddd;padding:10px 0;margin:0}
#buy{display:block;text-align:center;margin:16px auto}.action{margin-top:12px}
</style></head><body><main>
<header><a href="https://dkandangkudo.com">D’Kandang Kudo</a><button id="exit" hidden>Sign out</button></header>
<div id="status" role="status"></div>
<section id="login"><span class="kicker">STUDENT CALENDAR</span><h1>Book your ride</h1>
<p>Use the student email entered for you at checkout. Your account activates automatically once we verify payment, usually within five minutes.</p>
<form id="request"><label for="email">Student email</label><input id="email" type="email" autocomplete="email" required maxlength="254">
<button class="action" id="send">Email me a sign-in code</button></form>
<form id="verify" hidden><label for="pin">8-character code</label><input id="pin" autocomplete="one-time-code" maxlength="8" minlength="8" required>
<button class="action">Sign in</button></form></section>
<section id="calendar" hidden><span class="kicker">MY RIDES</span>
<label for="plan">Paid package</label><select id="plan"></select><small id="balance"></small>
<div class="row"><button id="prev" aria-label="Previous month">‹</button><h2 id="month"></h2><button id="next" aria-label="Next month">›</button></div>
<div id="days"></div><small>Green dates have openings for you. Up to 3 riders per hour. Gold marks your rides. Closed Mondays.</small>
<form id="reserve"><label id="when" for="hour"></label><select required id="hour"></select>
<small>Malaysia time · One session for you. Please wait for the stable to confirm before travelling.</small>
<button id="book">Request this hour</button></form>
<div class="row"><h2>My sessions</h2><button id="refresh">Refresh</button></div><div id="rides"></div></section>
<a id="buy" href="https://dkandangkudo.com/booking.html">Buy a riding package →</a>
</main><script>
const el=id=>document.getElementById(id);
const call=(name,...args)=>new Promise((resolve,reject)=>{
  google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[name](...args);
});
let token='', data, day='', busy=false;
function note(msg){el('status').textContent=msg}
function clearAccount(){
  token=''; data=null;day='';el('calendar').hidden=el('exit').hidden=el('verify').hidden=true;
  el('login').hidden=false;el('request').reset();el('verify').reset();
  for(const id of ['plan','days','hour','rides','balance','when','month'])el(id).replaceChildren();
}
async function task(fn){
  if(busy)return;
  busy=true;document.querySelector('main').inert=true;note('Please wait…');
  try{note(await fn()||'')}catch(e){
    if(/sign in again|No active package/i.test(e.message))clearAccount();
    note(e.message.replace(/^Error: /,''));
  }finally{busy=false;document.querySelector('main').inert=false}
}
el('request').onsubmit=e=>{e.preventDefault();task(async()=>{
  if(!await call('studentCode',el('email').value))return 'Check your email address.';
  el('verify').hidden=false;el('pin').value='';
  return 'If your payment is verified, check your inbox for a code. It expires in 10 minutes. Wait a minute before requesting another.';
})};
el('verify').onsubmit=e=>{e.preventDefault();task(async()=>{
  token=await call('studentSignIn',el('email').value,el('pin').value);
  el('pin').value='';await loadMonth('');
})};
el('exit').onclick=()=>task(async()=>{const old=token;clearAccount();await call('studentLogout',old);return 'Signed out.'});
const dateOf=d=>new Date(d+'T12:00:00Z');
const fmt=(d,opts)=>dateOf(d).toLocaleDateString('en-GB',{...opts,timeZone:'UTC'});
const clock=h=>(h%12||12)+':00 '+(h<12?'AM':'PM');
const range=t=>clock(+t.slice(0,2))+' – '+clock(+t.slice(0,2)+1);
function move(delta){
  const d=dateOf(data.month+'-01');d.setUTCMonth(d.getUTCMonth()+delta);
  task(()=>loadMonth(d.toISOString().slice(0,7)));
}
el('prev').onclick=()=>move(-1);el('next').onclick=()=>move(1);el('refresh').onclick=()=>move(0);
async function loadMonth(month){
  data=await call('studentMonth',token,month);
  el('calendar').hidden=el('exit').hidden=false;el('login').hidden=true;
  const previous=el('plan').value;
  el('plan').replaceChildren(...data.plans.map(p=>new Option(p.label+' · '+p.left+' left',p.id)));
  el('plan').value=(data.plans.find(p=>p.id===previous&&p.left)||data.plans.find(p=>p.left)||data.plans[0]).id;
  el('prev').disabled=data.month<=data.today.slice(0,7);
  const first=data.month+'-01';
  el('month').textContent=fmt(first,{month:'long',year:'numeric'});
  const grid=el('days');grid.replaceChildren();
  for(const word of ['Mo','Tu','We','Th','Fr','Sa','Su']){
    const span=document.createElement('span');span.textContent=word;grid.append(span);
  }
  const booked=data.plans.flatMap(p=>p.booked.map(b=>({...b,label:p.label}))).sort((a,b)=>a.start.localeCompare(b.start));
  for(const [key,slots] of Object.entries(data.days)){
    const b=document.createElement('button');b.textContent=+key.slice(-2);b.disabled=!slots.length;
    if(key===first)b.style.gridColumnStart=(dateOf(first).getUTCDay()+6)%7+1;
    const mine=booked.some(s=>s.start.startsWith(key));
    if(mine)b.className='mine';
    b.setAttribute('aria-label',key+(mine?' · your ride':'')+' · '+slots.length+' openings');
    b.dataset.day=key;b.onclick=()=>selectDay(key);grid.append(b);
  }
  el('rides').replaceChildren();
  if(!booked.length)el('rides').textContent='No sessions booked yet.';
  for(const b of booked){
    const p=document.createElement('p'),small=document.createElement('small');
    p.textContent=fmt(b.start.slice(0,10),{dateStyle:'medium'})+' · '+range(b.start.slice(-5));
    small.textContent=b.label+' · '+b.status;p.append(small);el('rides').append(p);
  }
  selectDay(data.days[day]?.length?day:Object.keys(data.days).find(k=>data.days[k].length)||'');
}
function selectDay(key){
  const current=data.plans.find(p=>p.id===el('plan').value);
  const usable=k=>current.left && data.days[k]?.length && !current.blocked.includes(k);
  document.querySelectorAll('#days button').forEach(b=>b.disabled=!usable(b.dataset.day));
  day=key=usable(key)?key:Object.keys(data.days).find(usable)||'';
  document.querySelectorAll('#days button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===key)));
  const p=data.plans.find(p=>p.id===el('plan').value);
  el('balance').textContent=p.id+' · '+p.left+' session(s) left'+(p.until?' · Valid through '+fmt(p.until,{dateStyle:'medium'}):p.months?' · '+p.months+' months from first lesson':'');
  el('when').textContent=p.until&&p.until<data.today?'Package expired':!p.left?'No sessions left on this package':key?fmt(key,{dateStyle:'full'}):'No openings this month';
  el('hour').replaceChildren(new Option('Choose an hour',''),...(data.days[key]||[]).map(t=>new Option(range(t),t)));
  el('hour').disabled=el('book').disabled=!key||!p.left;
}
el('plan').onchange=()=>selectDay(day);
el('reserve').onsubmit=e=>{e.preventDefault();task(async()=>{
  const time=el('hour').value;
  if(!confirm('Use one session on '+day+' at '+range(time)+' (Malaysia time)?'))return;
  const id=await call('studentBook',token,el('plan').value,day,time);
  el('book').disabled=true;
  try{await loadMonth(data.month)}catch(e){return 'Request saved · '+id+'. Refresh to update your balance.'}
  return 'Request saved · '+id+'. Awaiting stable confirmation.';
})};
</script></body></html>
`;
