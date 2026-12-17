import { supabase } from "./supabase-config.js";

const labels = {
  dashboard: "Organization Profile & Overall Health",
  products: "Product Master Database",
  suppliers: "Supplier Directory",
  purchasing: "Purchasing & Purchase Orders",
  customers: "Customer Accounts & Orders",
  transactions: "Transactions & Sales",
  inventory: "Warehouse & Stock Operations",
  reports: "Business Intelligence & Product Sales",
  users: "Personnel Directory",
  settings: "Preferences & System Settings",
};

const ORG_ID = "4e762e56-2d6c-468d-a50b-6c009e700064";

const content = document.getElementById("content");
const title = document.getElementById("title");
const toast = document.getElementById("toast");
const dashboardMarkup = content.innerHTML;
let dashboardOrganizationRole = document.getElementById("organizationCardRole")?.textContent || "Account Role";
let activeAdminPage = null;
let dashboardRequestSequence = 0;
let dashboardLoadPromise = null;
let adminPageLoadSequence = 0;

function getAdminPageFromHash(hash) {
  const route = String(hash || "").replace(/^#/, "");
  return labels[route] ? route : "dashboard";
}

let customers = [];
let orders = [];
let customerFavorites = [];
let selectedCustomerId = null;
let selectedOrderId = null;
let customerSearch = "";
let orderManagementSource = "transactions";
let orderManagementFilters = { search: "", status: "all", payment: "all", fulfillment: "all", from: "", to: "" };
let orderManagementPage = 1;
let orderUpdateInProgress = false;
let lowStockThreshold = 10;
let adminSearchRequestSequence = 0;
let adminSearchDebounceTimer = null;
let adminNotificationRows = [];
let adminNotificationReadIds = new Set();
let adminNotificationUserId = null;
let adminNotificationRefreshSequence = 0;
let posProducts = [];
let posCustomers = [];
let posBasket = [];
let posReferenceLoadPromise = null;
let posSaleSubmissionInProgress = false;
let posSaleIdempotencyKey = null;
let posSales = [];


function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(notify.timer);

  notify.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 2300);
}

function formatDate(value) {
  if (!value) return "—";
  const text = String(value).trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  let date;
  if (isDateOnly) {
    const [year, month, day] = text.split("-").map(Number);
    date = new Date(year, month - 1, day);
  } else {
    date = new Date(text);
  }
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    ...(isDateOnly ? {} : { timeZone: "Asia/Manila" })
  });
}

function money(value) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "—";
  return "₱" + Number(value).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

async function getStaffFunctionErrorMessage(error) {
  const fallback = error?.message || "The Staff invitation request failed.";
  const context = error?.context;
  if (!context || typeof context.clone !== "function") return fallback;
  try {
    const raw = await context.clone().text();
    if (!raw) return fallback;
    let body;
    try { body = JSON.parse(raw); } catch { return raw.slice(0, 500) || fallback; }
    return body?.error || body?.message || fallback;
  } catch {
    return fallback;
  }
}

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[char];
  });
}



async function fetchOrgAHistory() {
 const {data,error}=await supabase.from("org_a_history").select("event_date,record_type,reference_number,product_code_snapshot,product_name_snapshot,product_category_snapshot,supplier_name_snapshot,customer_label,sales_channel,movement_type,quantity,unit_price,total_amount,is_sample_record").eq("organization_id",ORG_ID).eq("is_sample_record",true).order("event_date",{ascending:true}).range(0,9999);
 if(error)throw error; return Array.isArray(data)?data:[];
}
function summarizeOrgAHistory(rows,year="all"){
 const scoped=rows.filter(r=>year==="all"||String(r.event_date||"").slice(0,4)===String(year));
 const sales=scoped.filter(r=>r.record_type==="sale"), purchases=scoped.filter(r=>r.record_type==="purchase"), inventory=scoped.filter(r=>r.record_type==="inventory");
 const sum=list=>list.reduce((n,r)=>n+Number(r.total_amount||0),0), monthly=new Map(), categories=new Map(), suppliers=new Map();
 sales.forEach(r=>{const k=String(r.event_date||"").slice(0,7);monthly.set(k,(monthly.get(k)||0)+Number(r.total_amount||0));const c=r.product_category_snapshot||"—";categories.set(c,(categories.get(c)||0)+Number(r.total_amount||0));});
 purchases.forEach(r=>{const s=r.supplier_name_snapshot||"—";suppliers.set(s,(suppliers.get(s)||0)+Number(r.total_amount||0));});
 return {scoped,sales,purchases,inventory,salesTotal:sum(sales),purchaseTotal:sum(purchases),monthly,categories,suppliers};
}
function renderOrgAHistoryDashboard(rows, level="year", period="all"){
 const host=document.getElementById("orgAHistoryDashboard");if(!host)return;
 const state=host.__historyState||{level:"year",period:"all"};
 if(arguments.length>1){state.level=level;state.period=period;}
 host.__historyState=state;
 const datePart=r=>String(r.event_date||"").slice(0,10);
 const scoped=rows.filter(r=>state.level==="year"?true:state.level==="month"?datePart(r).slice(0,4)===state.period:datePart(r).slice(0,7)===state.period);
 const sales=scoped.filter(r=>r.record_type==="sale"),purchases=scoped.filter(r=>r.record_type==="purchase"),inventory=scoped.filter(r=>r.record_type==="inventory");
 const salesTotal=sales.reduce((n,r)=>n+Number(r.total_amount||0),0),purchaseTotal=purchases.reduce((n,r)=>n+Number(r.total_amount||0),0);
 const groups=new Map();
 sales.forEach(r=>{const d=datePart(r);const key=state.level==="year"?d.slice(0,4):state.level==="month"?d.slice(0,7):d;groups.set(key,(groups.get(key)||0)+Number(r.total_amount||0));});
 const entries=Array.from(groups.entries()).sort((a,b)=>a[0].localeCompare(b[0]));
 const max=Math.max(1,...entries.map(x=>x[1]));
 const label=key=>state.level==="year"?key:state.level==="month"?new Date(Number(key.slice(0,4)),Number(key.slice(5,7))-1,1).toLocaleDateString("en-PH",{month:"short"}):new Date(key+"T00:00:00").toLocaleDateString("en-PH",{day:"2-digit",month:"short"});
 const heading=state.level==="year"?"Sales by Year":state.level==="month"?"Sales by Month · "+state.period:"Sales by Day · "+new Date(state.period+"-01T00:00:00").toLocaleDateString("en-PH",{month:"long",year:"numeric"});
 const crumb=state.level==="year"?"All years":state.level==="month"?state.period.slice(0,4):state.period.slice(0,4)+" / "+label(state.period);
 const bars=entries.map(([key,value])=>{const canDrill=state.level!=="day";return "<button type='button' class='reports-chart-column historical-records-bar' "+(canDrill?"data-history-drill='"+safeText(key)+"'":"disabled aria-disabled='true'")+" title='"+safeText(key+": "+money(value))+"' aria-label='"+safeText("Open "+key+", sales "+money(value))+"' style='appearance:none;border:0;background:transparent;font:inherit;cursor:"+(canDrill?"pointer":"default")+";min-width:0'><b>"+safeText(compactPeso(value))+"</b><i style='height:"+Math.max(value>0?4:0,value/max*90)+"px'></i><small>"+safeText(label(key))+"</small></button>";}).join("");
 host.innerHTML="<div class='panelhead'><div><h3>Three-Year Historical Records</h3><p>Supabase historical records · "+safeText(crumb)+"</p></div><span class='count'>HISTORICAL DATA</span></div><p class='sales-scope-note' role='note'>Historical records are illustrative and separate from actual orders, payments, inventory stock, and purchasing records.</p><div class='stats dashboard-purchasing-stats'><article class='card stat'><div>Historical Sales</div><strong>"+safeText(money(salesTotal))+"</strong></article><article class='card stat'><div>Historical Purchases</div><strong>"+safeText(money(purchaseTotal))+"</strong></article><article class='card stat'><div>Historical Inventory Events</div><strong>"+inventory.length+"</strong></article><article class='card stat'><div>Historical Records</div><strong>"+scoped.length+"</strong></article></div><div class='panelhead' style='margin-top:14px'><div><h3>"+safeText(heading)+"</h3><p>Click a bar to drill down; use Roll up to return.</p></div><div style='display:flex;gap:8px;align-items:center'><button type='button' class='outline' data-history-rollup "+(state.level==="year"?"disabled":"")+">← Roll up</button><button type='button' class='outline' data-history-reset>All years</button></div></div><div class='reports-sales-chart'>"+(bars||"<p class='category-sales-empty'>No historical sales records for this period.</p>")+"</div>";
 host.onclick=event=>{const drill=event.target.closest("[data-history-drill]");if(drill){const key=drill.getAttribute("data-history-drill");if(state.level==="year")renderOrgAHistoryDashboard(rows,"month",key);else if(state.level==="month")renderOrgAHistoryDashboard(rows,"day",key);return;}if(event.target.closest("[data-history-rollup]")){if(state.level==="day")renderOrgAHistoryDashboard(rows,"month",state.period.slice(0,4));else if(state.level==="month")renderOrgAHistoryDashboard(rows,"year","all");return;}if(event.target.closest("[data-history-reset]"))renderOrgAHistoryDashboard(rows,"year","all");};
}
function renderOrgAHistoryReports(rows,year="all"){
 const host=document.getElementById("orgAHistoryReportContent");if(!host)return;const s=summarizeOrgAHistory(rows,year),months=Array.from(s.monthly.entries()).sort((a,b)=>a[0].localeCompare(b[0]));
 const table=(items,label)=>items.length?items.map(([n,v])=>"<tr><td>"+safeText(n)+"</td><td>"+safeText(money(v))+"</td></tr>").join(""):"<tr><td colspan='2'>No "+label+" data.</td></tr>";
 host.innerHTML="<p class='sales-scope-note' role='note'>SAMPLE DATA ONLY · NOT REAL BUSINESS TRANSACTIONS. "+safeText(year==="all"?"All years":year)+" historical records. No live records are included.</p><div class='grid reports-kpis' style='grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:16px'><article class='card stat'><div>Historical Sales</div><strong>"+safeText(money(s.salesTotal))+"</strong></article><article class='card stat'><div>Historical Purchases</div><strong>"+safeText(money(s.purchaseTotal))+"</strong></article><article class='card stat'><div>Inventory Events</div><strong>"+s.inventory.length+"</strong></article><article class='card stat'><div>Total Historical Records</div><strong>"+s.scoped.length+"</strong></article></div><h3>Monthly Historical Sales</h3><div class='tablewrap'><table><thead><tr><th>MONTH</th><th>SALES RECORDS</th><th>HISTORICAL SALES</th></tr></thead><tbody>"+(months.map(([m,v])=>"<tr><td>"+safeText(m)+"</td><td>"+s.sales.filter(r=>String(r.event_date).slice(0,7)===m).length+"</td><td>"+safeText(money(v))+"</td></tr>").join("")||"<tr><td colspan='3'>No historical sales in this period.</td></tr>")+"</tbody></table></div><div class='grid' style='grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:18px'><div><h3>Historical Sales by Product Category</h3><div class='tablewrap'><table><thead><tr><th>CATEGORY</th><th>SALES</th></tr></thead><tbody>"+table(Array.from(s.categories.entries()).sort((a,b)=>b[1]-a[1]),"category")+"</tbody></table></div></div><div><h3>Historical Purchases by Supplier</h3><div class='tablewrap'><table><thead><tr><th>SUPPLIER</th><th>PURCHASES</th></tr></thead><tbody>"+table(Array.from(s.suppliers.entries()).sort((a,b)=>b[1]-a[1]),"supplier")+"</tbody></table></div></div></div>";
}
function exportOrgAHistory(rows,year="all"){
 const s=summarizeOrgAHistory(rows,year),data=[["Date","Record Type","Reference","Product Code","Product","Category","Supplier","Sample Customer","Channel","Movement","Quantity","Unit Price","Total"]];
 s.scoped.forEach(r=>data.push([r.event_date,r.record_type,r.reference_number,r.product_code_snapshot,r.product_name_snapshot,r.product_category_snapshot,r.supplier_name_snapshot,r.customer_label,r.sales_channel,r.movement_type,r.quantity,r.unit_price,r.total_amount]));
 const csv="\uFEFF"+data.map(row=>row.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n"),url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),link=document.createElement("a");
 link.href=url;link.download="org-a-historical-records-"+year+".csv";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function getAdminInitials(name){const parts=String(name||"Account").trim().split(/\s+/).filter(Boolean);return(parts.length>1?parts[0][0]+parts[1][0]:(parts[0]||"A").slice(0,2)).toUpperCase();}
function validateAdminAvatarUrl(value){const raw=String(value??"").trim();if(!raw)return null;if(raw.length>2048)throw new Error("Avatar URL must be 2,048 characters or fewer.");let u;try{u=new URL(raw);}catch{throw new Error("Enter a valid HTTPS avatar URL.");}if(u.protocol!=="https:"||!u.hostname||u.username||u.password)throw new Error("Avatar URL must use HTTPS and cannot contain login credentials.");return u.href;}
function validateAdminProfileFields(n,p,a){const full_name=String(n??"").trim(),phone=String(p??"").trim();if(full_name.length<2||full_name.length>80||/[\u0000-\u001f\u007f]/.test(full_name))throw new Error("Name must be 2–80 characters and cannot contain control characters.");if(phone&&(phone.length>20||!/^\+?[0-9\s().-]+$/.test(phone)||(phone.match(/\d/g)||[]).length<7||(phone.match(/\d/g)||[]).length>15))throw new Error("Enter a valid phone number (7–15 digits).");return{full_name,phone:phone||null,avatar_url:validateAdminAvatarUrl(a)};}
async function saveAdminProfileRecord(client,id,data){const{data:row,error}=await client.from("profiles").update(data).eq("id",id).select("full_name, phone, avatar_url").single();if(error)throw error;if(!row)throw new Error("Profile update was not confirmed. Please refresh and try again.");return row;}
async function changeAdminPasswordWithReauth(auth,user,currentPassword,newPassword){if(!user?.id||!user?.email)throw new Error("The signed-in administrator could not be verified. Please sign in again.");const{data:before,error:beforeError}=await auth.getUser();if(beforeError||!before?.user||before.user.id!==user.id||before.user.email?.toLowerCase()!==user.email.toLowerCase())throw new Error("Your signed-in administrator session changed. Please sign in again.");const{data:verified,error:verifyError}=await auth.signInWithPassword({email:before.user.email,password:currentPassword});if(verifyError)throw new Error("Current password could not be verified. Check it and try again.");if(!verified?.user||verified.user.id!==user.id)throw new Error("Password verification did not match the signed-in administrator. No password change was made.");const{data:after,error:afterError}=await auth.getUser();if(afterError||!after?.user||after.user.id!==user.id)throw new Error("The administrator session changed during verification. No password change was made.");const{error:updateError}=await auth.updateUser({password:newPassword});if(updateError)throw updateError;}
function setAdminAvatar(element,name,url){if(!element)return;const initials=getAdminInitials(name);element.replaceChildren();let safe=null;try{safe=validateAdminAvatarUrl(url);}catch{}if(!safe){element.textContent=initials;return;}const img=document.createElement("img");img.alt="";img.decoding="async";img.referrerPolicy="no-referrer";img.addEventListener("error",()=>element.replaceChildren(document.createTextNode(initials)),{once:true});img.src=safe;element.appendChild(img);}

const ADMIN_AVATAR_BUCKET="admin-avatars";
const ADMIN_AVATAR_MAX_BYTES=2*1024*1024;
const ADMIN_AVATAR_MIME_EXTENSIONS=Object.freeze({"image/jpeg":"jpg","image/png":"png","image/webp":"webp"});
let settingsAvatarPreviewObjectUrl=null;
function validateAdminAvatarFile(file){
 if(!file||typeof file.size!=="number"||file.size<=0)throw new Error("Choose a non-empty image file.");
 if(file.size>ADMIN_AVATAR_MAX_BYTES)throw new Error("Image must be 2 MB or smaller.");
 const extension=ADMIN_AVATAR_MIME_EXTENSIONS[file.type];
 if(!extension)throw new Error("Choose a JPG, PNG, or WebP image.");
 return{extension,contentType:file.type};
}
async function verifyAdminAvatarImage(file){
 validateAdminAvatarFile(file);
 if(typeof createImageBitmap==="function"){
  let bitmap=null;
  try{bitmap=await createImageBitmap(file);if(!bitmap?.width||!bitmap?.height)throw new Error();return true;}
  catch{throw new Error("The selected file could not be opened as an image.");}
  finally{if(bitmap&&typeof bitmap.close==="function")bitmap.close();}
 }
 if(typeof Image!=="function"||typeof URL?.createObjectURL!=="function")throw new Error("This browser cannot verify the selected image. Please use a supported browser.");
 const objectUrl=URL.createObjectURL(file);
 try{const image=new Image();image.src=objectUrl;if(typeof image.decode==="function")await image.decode();else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;});if(!image.naturalWidth||!image.naturalHeight)throw new Error();return true;}
 catch{throw new Error("The selected file could not be opened as an image.");}
 finally{URL.revokeObjectURL(objectUrl);}
}
function createAdminAvatarStoragePath(userId,file){
 const{extension}=validateAdminAvatarFile(file),id=globalThis.crypto?.randomUUID?.();
 if(!id)throw new Error("Secure file-name generation is unavailable in this browser.");
 if(!/^[0-9a-f-]{36}$/i.test(String(userId||"")))throw new Error("The signed-in administrator ID could not be verified.");
 return String(userId)+"/"+id+"."+extension;
}
function getAdminAvatarStoragePath(client,avatarUrl,userId){
 if(!client?.supabaseUrl||!avatarUrl||!userId)return null;
 try{
  const projectUrl=new URL(client.supabaseUrl),objectUrl=new URL(avatarUrl);
  if(objectUrl.origin!==projectUrl.origin||objectUrl.username||objectUrl.password||objectUrl.search||objectUrl.hash)return null;
  const decode=path=>path.split("/").filter(Boolean).map(decodeURIComponent);
  const base=decode(projectUrl.pathname),parts=decode(objectUrl.pathname);
  const prefix=[...base,"storage","v1","object","public",ADMIN_AVATAR_BUCKET,String(userId)];
  if(parts.length!==prefix.length+1||!prefix.every((v,i)=>parts[i]===v))return null;
  const file=parts[parts.length-1];
  if(!file||file==="."||file===".."||file.includes("/")||file.includes("\\")||!/\.(jpe?g|png|webp)$/i.test(file))return null;
  return String(userId)+"/"+file;
 }catch{return null;}
}
async function removeAdminAvatarObject(client,path,userId){
 const parts=String(path||"").split("/");
 if(parts.length!==2||parts[0]!==String(userId)||!parts[1]||parts[1]==="."||parts[1]===".."||parts[1].includes("\\")||!/\.(jpe?g|png|webp)$/i.test(parts[1]))throw new Error("Refusing to delete an avatar outside the signed-in administrator's folder.");
 const{error}=await client.storage.from(ADMIN_AVATAR_BUCKET).remove([path]);if(error)throw error;
}
async function saveAdminAvatarProfile(client,userId,file,removePhoto,fullName,phone,savedAvatarUrl){
 let uploadedObjectPath=null,profileSaved=false;
 const avatarChanged=Boolean(file||removePhoto);let nextAvatarUrl=savedAvatarUrl||null;
 try{
  if(file){
   const{contentType}=validateAdminAvatarFile(file);await verifyAdminAvatarImage(file);
   uploadedObjectPath=createAdminAvatarStoragePath(userId,file);
   const bucket=client.storage.from(ADMIN_AVATAR_BUCKET);
   const{error:uploadError}=await bucket.upload(uploadedObjectPath,file,{cacheControl:"3600",contentType,upsert:false});
   if(uploadError)throw uploadError;
   const publicResult=bucket.getPublicUrl(uploadedObjectPath);
   nextAvatarUrl=validateAdminAvatarUrl(publicResult?.data?.publicUrl);
   if(!nextAvatarUrl)throw new Error("Storage did not return a usable avatar URL.");
  }else if(removePhoto)nextAvatarUrl=null;
  const payload=validateAdminProfileFields(fullName,phone,null);
  payload.avatar_url=avatarChanged?nextAvatarUrl:(savedAvatarUrl||null);
  const saved=await saveAdminProfileRecord(client,userId,payload);profileSaved=true;
  let cleanupWarning="";
  if(avatarChanged&&savedAvatarUrl&&savedAvatarUrl!==(saved.avatar_url||null)){
   const oldPath=getAdminAvatarStoragePath(client,savedAvatarUrl,userId);
   if(oldPath&&oldPath!==uploadedObjectPath){
    try{await removeAdminAvatarObject(client,oldPath,userId);}
    catch{cleanupWarning="Profile saved, but the previous avatar file could not be deleted and remains in Storage.";}
   }
  }
  return{saved,uploadedObjectPath,cleanupWarning};
 }catch(error){
  if(!profileSaved&&uploadedObjectPath){
   try{await removeAdminAvatarObject(client,uploadedObjectPath,userId);}
   catch{throw new Error((error?.message||"Profile could not be saved.")+" The uploaded replacement file could not be cleaned up from Storage.");}
  }
  throw error;
 }
}
function releaseSettingsAvatarPreview(){if(settingsAvatarPreviewObjectUrl){URL.revokeObjectURL(settingsAvatarPreviewObjectUrl);settingsAvatarPreviewObjectUrl=null;}}
function setSettingsAvatarPreview(element,name,source,isObjectUrl=false){
 if(!isObjectUrl){setAdminAvatar(element,name,source);return;}if(!element)return;
 const initials=getAdminInitials(name);element.replaceChildren();const image=document.createElement("img");image.alt="";image.decoding="async";
 image.addEventListener("error",()=>element.replaceChildren(document.createTextNode(initials)),{once:true});image.src=source;element.appendChild(image);
}
function updateAdminIdentity(profile){const name=String(profile?.full_name||"Account").trim()||"Account";["sidebarUserName","headerUserName"].forEach(id=>{const e=document.getElementById(id);if(e)e.textContent=name;});setAdminAvatar(document.getElementById("sidebarAvatar"),name,profile?.avatar_url);setAdminAvatar(document.getElementById("headerAvatar"),name,profile?.avatar_url);}

function dateText(value) {
  if (!value) return "—";

  return new Date(value).toLocaleString("en-PH");
}

function statusText(status) {
  const names = {
    pending: "Pending",
    approved: "Approved",
    processing: "Processing",
    ready_for_pickup: "Ready for Pickup",
    out_for_delivery: "Out for Delivery",
    completed: "Completed",
    rejected: "Rejected",
    cancelled: "Cancelled",
    unpaid: "Unpaid",
    pending: "Pending",
    paid: "Paid",
    failed: "Failed",
  };

  return names[status] || status || "—";
}

function statusClass(status) {
  if (
    ["completed", "paid", "approved", "ready_for_pickup"].includes(status)
  ) {
    return "tag";
  }

  return "pending";
}


function filterOrgAUserRows(rows, filters = {}) {
  const search = String(filters.search || "").trim().toLocaleLowerCase();
  const role = String(filters.role || "all");
  const status = String(filters.status || "all");
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    const name = String(row?.name || "");
    const email = String(row?.email || "");
    const rowRole = String(row?.role || "");
    const rowStatus = String(row?.membership_status || "");
    const matchesSearch = !search ||
      name.toLocaleLowerCase().includes(search) ||
      email.toLocaleLowerCase().includes(search);
    return matchesSearch &&
      (role === "all" || rowRole === role) &&
      (status === "all" || rowStatus === status);
  });
}

async function renderOrgAUsersPage() {
  location.hash = "users";
  document.getElementById("sidebar").classList.remove("open");
  content.innerHTML = [
    '<div class="users-page-heading"><div><span class="reports-kicker">ORGANIZATION A</span><h2>User Management</h2><p>Manage Staff access and registered Customer accounts</p></div><button class="primary-btn users-invite-trigger" id="openStaffInvite" type="button">＋ Invite Staff Member</button></div>',
    '<p class="users-page-message" id="usersPageMessage" role="status" aria-live="polite">Loading accounts...</p>',
    '<section class="card users-directory-card"><div class="users-section-heading"><div><h3>Staff Accounts</h3><p>Manage Staff and Organization Admin roles and access.</p></div><span class="users-section-count" id="staffAccountCount">Loading...</span></div>',
    '<div class="users-directory-toolbar"><label class="users-search-label" for="staffSearch">Search staff<input id="staffSearch" type="search" placeholder="Search by name or email" autocomplete="off"></label><label for="staffRoleFilter">Role<select id="staffRoleFilter"><option value="all">All roles</option><option value="org_admin">Organization Admin</option><option value="staff">Staff</option></select></label><label for="staffStatusFilter">Status<select id="staffStatusFilter"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label></div>',
    '<div class="users-directory-table-wrap"><table class="users-directory-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Account status</th><th>Actions</th></tr></thead><tbody id="staffAccountRows"></tbody></table></div><p class="users-directory-count" id="staffAccountSummary"></p></section>',
    '<section class="card users-directory-card users-customer-accounts-card"><div class="users-section-heading"><div><h3>Customer Accounts</h3><p>Registered Customer Portal accounts are managed separately from Staff.</p></div><span class="users-section-count" id="customerAccountCount">Loading...</span></div>',
    '<div class="users-directory-toolbar users-customer-toolbar"><label class="users-search-label" for="customerAccountSearch">Search customers<input id="customerAccountSearch" type="search" placeholder="Search by name, email, or phone" autocomplete="off"></label><label for="customerAccountStatusFilter">Status<select id="customerAccountStatusFilter"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label></div>',
    '<div class="users-directory-table-wrap"><table class="users-directory-table"><thead><tr><th>Customer</th><th>Email</th><th>Phone</th><th>Account status</th><th>Actions</th></tr></thead><tbody id="customerAccountRows"></tbody></table></div><p class="users-directory-count" id="customerAccountSummary"></p></section>',
    '<section class="card users-invitations-card"><div class="users-invitations-heading"><div><h3>Staff Invitations</h3><p>Track pending, accepted, expired, and cancelled Staff invitations.</p></div><span class="users-invitations-count" id="staffInvitationCount">Loading...</span></div><div class="users-directory-table-wrap"><table class="users-directory-table"><thead><tr><th>Staff member</th><th>Email</th><th>Status</th><th>Sent</th><th>Expires</th><th>Actions</th></tr></thead><tbody id="staffInvitationRows"><tr><td colspan="6">Loading invitations...</td></tr></tbody></table></div></section>',
    '<div class="staff-invite-modal" id="staffInviteModal" hidden><div class="staff-invite-dialog" role="dialog" aria-modal="true" aria-labelledby="staffInviteTitle"><div class="staff-invite-dialog-heading"><div><h3 id="staffInviteTitle">Invite Staff Member</h3><p>Send a secure invitation to join Organization A.</p></div><button type="button" class="staff-invite-close" id="closeStaffInvite" aria-label="Close">×</button></div><form id="staffInviteForm"><label>Full name<input id="staffInviteName" type="text" maxlength="80" autocomplete="name" required></label><label>Email address<input id="staffInviteEmail" type="email" maxlength="254" autocomplete="email" required></label><label>Assigned role<input type="text" value="Staff" readonly></label><p class="staff-invite-note">The invited person confirms their email and creates their own password. Invitation links expire after 1 hour.</p><p id="staffInviteMessage" class="staff-invite-message" role="status" aria-live="polite"></p><div class="staff-invite-actions"><button type="button" class="secondary-btn" id="cancelStaffInvite">Cancel</button><button type="submit" class="primary-btn" id="sendStaffInvite">Send Invitation</button></div></form></div></div>',
    '<div class="staff-invite-modal" id="userAccountEditModal" hidden><div class="staff-invite-dialog" role="dialog" aria-modal="true" aria-labelledby="userAccountEditTitle"><div class="staff-invite-dialog-heading"><div><h3 id="userAccountEditTitle">Edit Account</h3><p id="userAccountEditDescription">Update account access and details.</p></div><button type="button" class="staff-invite-close" id="closeUserAccountEdit" aria-label="Close">×</button></div><form id="userAccountEditForm"><input id="userAccountEditId" type="hidden"><input id="userAccountEditType" type="hidden"><label>Full name<input id="userAccountEditName" type="text" maxlength="80" readonly aria-readonly="true"></label><label>Email address<input id="userAccountEditEmail" type="email" readonly aria-readonly="true"></label><label id="userAccountEditRoleLabel">Role<select id="userAccountEditRole" disabled><option value="staff">Staff</option><option value="org_admin">Organization Admin</option></select></label><label id="userAccountEditPhoneLabel" hidden>Phone number<input id="userAccountEditPhone" type="tel" maxlength="20" readonly aria-readonly="true"></label><label>Account status<select id="userAccountEditStatus"><option value="active">Active</option><option value="inactive">Inactive</option></select></label><p class="staff-invite-note" id="userAccountEditNote">Inactive accounts cannot sign in. Existing order history is retained.</p><p id="userAccountEditMessage" class="staff-invite-message" role="status" aria-live="polite"></p><div class="staff-invite-actions"><button type="button" class="secondary-btn" id="cancelUserAccountEdit">Cancel</button><button type="submit" class="primary-btn" id="saveUserAccountEdit">Save Changes</button></div></form></div></div>'
  ].join("");

  const message = document.getElementById("usersPageMessage");
  const staffSearch = document.getElementById("staffSearch");
  const staffRoleFilter = document.getElementById("staffRoleFilter");
  const staffStatusFilter = document.getElementById("staffStatusFilter");
  const staffRows = document.getElementById("staffAccountRows");
  const staffCount = document.getElementById("staffAccountCount");
  const staffSummary = document.getElementById("staffAccountSummary");
  const customerSearch = document.getElementById("customerAccountSearch");
  const customerStatusFilter = document.getElementById("customerAccountStatusFilter");
  const customerRows = document.getElementById("customerAccountRows");
  const customerCount = document.getElementById("customerAccountCount");
  const customerSummary = document.getElementById("customerAccountSummary");
  const invitationRows = document.getElementById("staffInvitationRows");
  const invitationCount = document.getElementById("staffInvitationCount");
  let staffData = [];
  let customerData = [];
  let invitationData = [];

  const setMessage = (text, kind = "") => {
    message.textContent = text;
    message.className = "users-page-message" + (kind ? " is-" + kind : "");
  };
  const statusBadge = status => {
    const badge = document.createElement("span");
    badge.className = "users-membership-status" + (status === "active" ? " is-active" : " is-inactive");
    badge.textContent = status === "active" ? "Active" : "Inactive";
    return badge;
  };
  const emptyRow = (body, colspan, text) => {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = colspan;
    cell.className = "users-table-empty";
    cell.textContent = text;
    row.appendChild(cell);
    body.appendChild(row);
  };
  const renderStaffRows = () => {
    const search = staffSearch.value.trim().toLocaleLowerCase();
    const filtered = staffData.filter(user =>
      (!search || String(user.name || "").toLocaleLowerCase().includes(search) || String(user.email || "").toLocaleLowerCase().includes(search)) &&
      (staffRoleFilter.value === "all" || user.role === staffRoleFilter.value) &&
      (staffStatusFilter.value === "all" || user.status === staffStatusFilter.value)
    );
    staffRows.replaceChildren();
    if (!filtered.length) emptyRow(staffRows, 5, staffData.length ? "No Staff accounts match your filters." : "No Staff accounts were found.");
    filtered.forEach(user => {
      const row = document.createElement("tr");
      [user.name || "Unnamed user", user.email || "Email unavailable", user.role === "org_admin" ? "Organization Admin" : "Staff"].forEach(value => {
        const cell = document.createElement("td"); cell.textContent = value; row.appendChild(cell);
      });
      const statusCell = document.createElement("td"); statusCell.appendChild(statusBadge(user.status)); row.appendChild(statusCell);
      const actionCell = document.createElement("td");
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "users-row-action"; edit.textContent = "Edit";
      edit.dataset.accountType = "staff"; edit.dataset.accountId = user.id; actionCell.appendChild(edit); row.appendChild(actionCell);
      staffRows.appendChild(row);
    });
    staffCount.textContent = String(staffData.length);
    staffSummary.textContent = filtered.length + " of " + staffData.length + " Staff accounts";
  };
  const renderCustomerRows = () => {
    const search = customerSearch.value.trim().toLocaleLowerCase();
    const filtered = customerData.filter(customer =>
      (!search || [customer.name, customer.email, customer.phone].some(value => String(value || "").toLocaleLowerCase().includes(search))) &&
      (customerStatusFilter.value === "all" || customer.status === customerStatusFilter.value)
    );
    customerRows.replaceChildren();
    if (!filtered.length) emptyRow(customerRows, 5, customerData.length ? "No Customer accounts match your filters." : "No registered Customer accounts were found.");
    filtered.forEach(customer => {
      const row = document.createElement("tr");
      [customer.name || "Unnamed customer", customer.email || "Email unavailable", customer.phone || "—"].forEach(value => {
        const cell = document.createElement("td"); cell.textContent = value; row.appendChild(cell);
      });
      const statusCell = document.createElement("td"); statusCell.appendChild(statusBadge(customer.status)); row.appendChild(statusCell);
      const actionCell = document.createElement("td");
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "users-row-action"; edit.textContent = "Edit";
      edit.dataset.accountType = "customer"; edit.dataset.accountId = customer.id; actionCell.appendChild(edit); row.appendChild(actionCell);
      customerRows.appendChild(row);
    });
    customerCount.textContent = String(customerData.length);
    customerSummary.textContent = filtered.length + " of " + customerData.length + " Customer accounts";
  };

  const loadAccounts = async () => {
    setMessage("Loading Staff and Customer accounts...");
    const { data, error } = await supabase.functions.invoke("manage-user-accounts", { body: { action: "list" } });
    if (error) throw error;
    if (!Array.isArray(data?.staff) || !Array.isArray(data?.customers)) throw new Error("The account service returned an invalid response.");
    staffData = data.staff;
    customerData = data.customers;
    renderStaffRows();
    renderCustomerRows();
    setMessage("Staff and Customer accounts loaded.", "success");
  };

  const inviteModal = document.getElementById("staffInviteModal");
  const inviteForm = document.getElementById("staffInviteForm");
  const inviteMessage = document.getElementById("staffInviteMessage");
  const closeInviteModal = () => { inviteModal.hidden = true; inviteForm.reset(); inviteMessage.textContent = ""; };
  document.getElementById("openStaffInvite").addEventListener("click", () => { inviteModal.hidden = false; document.getElementById("staffInviteName").focus(); });
  document.getElementById("closeStaffInvite").addEventListener("click", closeInviteModal);
  document.getElementById("cancelStaffInvite").addEventListener("click", closeInviteModal);
  inviteModal.addEventListener("click", event => { if (event.target === inviteModal) closeInviteModal(); });

  const formatInviteDate = value => value ? new Date(value).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const renderInvitations = () => {
    invitationRows.replaceChildren();
    if (!invitationData.length) emptyRow(invitationRows, 6, "No Staff invitations have been sent yet.");
    invitationData.forEach(invite => {
      const row = document.createElement("tr");
      [invite.full_name, invite.email].forEach(value => { const cell = document.createElement("td"); cell.textContent = value || "—"; row.appendChild(cell); });
      const statusCell = document.createElement("td"), badge = document.createElement("span");
      badge.className = "staff-invite-status is-" + invite.status; badge.textContent = invite.status.charAt(0).toUpperCase() + invite.status.slice(1);
      statusCell.appendChild(badge); row.appendChild(statusCell);
      [formatInviteDate(invite.sent_at), formatInviteDate(invite.expires_at)].forEach(value => { const cell = document.createElement("td"); cell.textContent = value; row.appendChild(cell); });
      const actionCell = document.createElement("td");
      if (["pending", "expired", "cancelled"].includes(invite.status)) {
        const resend = document.createElement("button"); resend.type = "button"; resend.className = "users-row-action"; resend.textContent = invite.status === "pending" ? "Resend" : "Reinvite"; resend.dataset.inviteAction = "resend"; resend.dataset.inviteId = invite.id; actionCell.appendChild(resend);
        if (invite.status === "pending") {
          const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "users-row-action danger"; cancel.textContent = "Cancel"; cancel.dataset.inviteAction = "cancel"; cancel.dataset.inviteId = invite.id; actionCell.appendChild(cancel);
        }
      } else actionCell.textContent = "—";
      row.appendChild(actionCell); invitationRows.appendChild(row);
    });
    const pending = invitationData.filter(row => row.status === "pending").length;
    invitationCount.textContent = pending + " pending · " + invitationData.length + " total";
  };
  const loadInvitations = async () => {
    invitationRows.innerHTML = '<tr><td colspan="6">Loading invitations...</td></tr>';
    const { data, error } = await supabase.functions.invoke("staff-invitations", { body: { action: "list" } });
    if (error) throw error;
    invitationData = Array.isArray(data?.invitations) ? data.invitations : [];
    renderInvitations();
  };

  inviteForm.addEventListener("submit", async event => {
    event.preventDefault();
    const name = document.getElementById("staffInviteName").value.trim();
    const email = document.getElementById("staffInviteEmail").value.trim().toLowerCase();
    const send = document.getElementById("sendStaffInvite");
    if (name.length < 2 || !email) { inviteMessage.textContent = "Enter the Staff member's name and email address."; return; }
    send.disabled = true; send.textContent = "Sending...";
    inviteMessage.textContent = "Creating the Staff invitation and sending the email...";
    try {
      const { data, error } = await supabase.functions.invoke("staff-invitations", {
        body: { action: "invite", full_name: name, email, redirect_to: "https://stpb-farm-supplies-equipment.vercel.app/staff-setup.html" }
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "The invitation could not be sent.");
      closeInviteModal();
      notify("Staff invitation sent to " + email + ".");
      await loadInvitations();
      await loadAccounts();
    } catch (error) {
      inviteMessage.textContent = await getStaffFunctionErrorMessage(error);
    } finally { send.disabled = false; send.textContent = "Send Invitation"; }
  });

  invitationRows.addEventListener("click", async event => {
    const button = event.target.closest("[data-invite-action]");
    if (!button || button.disabled) return;
    const action = button.dataset.inviteAction;
    button.disabled = true; button.textContent = action === "resend" ? "Sending..." : "Cancelling...";
    try {
      const { data, error } = await supabase.functions.invoke("staff-invitations", {
        body: { action, invitation_id: button.dataset.inviteId, redirect_to: "https://stpb-farm-supplies-equipment.vercel.app/staff-setup.html" }
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "The invitation action failed.");
      notify(data.message || "Invitation updated.");
      await loadInvitations();
      await loadAccounts();
    } catch (error) { notify(await getStaffFunctionErrorMessage(error)); button.disabled = false; button.textContent = action === "resend" ? "Resend" : "Cancel"; }
  });

  const editModal = document.getElementById("userAccountEditModal");
  const editForm = document.getElementById("userAccountEditForm");
  const editMessage = document.getElementById("userAccountEditMessage");
  const editName = document.getElementById("userAccountEditName");
  const editEmail = document.getElementById("userAccountEditEmail");
  const editRoleLabel = document.getElementById("userAccountEditRoleLabel");
  const editPhoneLabel = document.getElementById("userAccountEditPhoneLabel");
  const editRole = document.getElementById("userAccountEditRole");
  const editPhone = document.getElementById("userAccountEditPhone");
  const editStatus = document.getElementById("userAccountEditStatus");
  const closeEditModal = () => { editModal.hidden = true; editForm.reset(); editMessage.textContent = ""; };
  document.getElementById("closeUserAccountEdit").addEventListener("click", closeEditModal);
  document.getElementById("cancelUserAccountEdit").addEventListener("click", closeEditModal);
  editModal.addEventListener("click", event => { if (event.target === editModal) closeEditModal(); });

  const openAccountEditor = (type, id) => {
    const user = (type === "staff" ? staffData : customerData).find(row => row.id === id);
    if (!user) return;
    document.getElementById("userAccountEditId").value = user.id;
    document.getElementById("userAccountEditType").value = type;
    document.getElementById("userAccountEditTitle").textContent = type === "staff" ? "Edit Staff Account" : "Edit Customer Account";
    document.getElementById("userAccountEditDescription").textContent = "Only the account status can be changed. Other account details are read-only.";
    editName.value = user.name || "";
    editName.readOnly = true;
    editEmail.value = user.email || "";
    editRoleLabel.hidden = type !== "staff";
    editPhoneLabel.hidden = type !== "customer";
    editRole.value = user.role || "staff";
    editPhone.value = user.phone || "";
    editStatus.value = user.status || "active";
    document.getElementById("userAccountEditNote").textContent = "Only Account Status is editable here. Name, email, role, and phone details are read-only.";
    editMessage.textContent = "";
    editModal.hidden = false;
    editStatus.focus();
  };

  const handleAccountEditClick = event => {
    const button = event.target.closest("[data-account-type][data-account-id]");
    if (!button) return;
    openAccountEditor(button.dataset.accountType, button.dataset.accountId);
  };
  staffRows.addEventListener("click", handleAccountEditClick);
  customerRows.addEventListener("click", handleAccountEditClick);

  editForm.addEventListener("submit", async event => {
    event.preventDefault();
    const save = document.getElementById("saveUserAccountEdit");
    const type = document.getElementById("userAccountEditType").value;
    const userId = document.getElementById("userAccountEditId").value;
    const status = editStatus.value;
    const payload = type === "staff"
      ? { action: "update_staff", user_id: userId, role: editRole.value, status }
      : { action: "update_customer", user_id: userId, full_name: editName.value.trim(), phone: editPhone.value.trim(), status };
    save.disabled = true; save.textContent = "Saving...";
    editMessage.textContent = "Saving account changes securely...";
    try {
      const { data, error } = await supabase.functions.invoke("manage-user-accounts", { body: payload });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "The account could not be updated.");
      closeEditModal();
      notify(data.message || "Account updated.");
      await loadAccounts();
    } catch (error) {
      editMessage.textContent = await getStaffFunctionErrorMessage(error);
    } finally { save.disabled = false; save.textContent = "Save Changes"; }
  });

  [staffSearch, staffRoleFilter, staffStatusFilter].forEach(input => input.addEventListener(input === staffSearch ? "input" : "change", renderStaffRows));
  [customerSearch, customerStatusFilter].forEach(input => input.addEventListener(input === customerSearch ? "input" : "change", renderCustomerRows));

  try {
    await loadAccounts();
    try { await loadInvitations(); }
    catch (inviteError) {
      invitationRows.innerHTML = '<tr><td colspan="6">Unable to load Staff invitations: ' + safeText(inviteError.message || "Please try again.") + '</td></tr>';
      invitationCount.textContent = "Unavailable";
    }
  } catch (error) {
    const denied = error?.code === "42501" || /permission denied|not authorized|authentication required|active administrator access/i.test(String(error?.message || ""));
    setMessage(denied ? "Access denied. Only active Organization A Administrators can manage accounts." : "Unable to load accounts. " + String(error?.message || "Please try again."), denied ? "denied" : "error");
    emptyRow(staffRows, 5, "Accounts could not be loaded.");
    emptyRow(customerRows, 5, "Accounts could not be loaded.");
    staffCount.textContent = "—"; customerCount.textContent = "—";
  }
}

/* =========================================
   PAGE NAVIGATION
========================================= */

// The shared CSS progress sweep gives every Admin sidebar route the same loading feedback.
function runAdminPageLoad(loadPage, page = activeAdminPage) {
  const requestId = ++adminPageLoadSequence;
  content.classList.add("admin-page-loading");
  content.setAttribute("aria-busy", "true");

  const finish = () => {
    if (requestId !== adminPageLoadSequence || activeAdminPage !== page) return;
    content.classList.remove("admin-page-loading");
    content.removeAttribute("aria-busy");
  };

  window.requestAnimationFrame(() => {
    if (requestId !== adminPageLoadSequence || activeAdminPage !== page) return;
    Promise.resolve()
      .then(loadPage)
      .catch(error => {
        console.error("Admin " + page + " page loading error:", error);
        if (activeAdminPage === page) {
          notify("Unable to load " + (labels[page] || "this page") + ": " + (error.message || "Please try again."));
        }
      })
      .finally(finish);
  });
}

async function renderPurchasingPage() {
  location.hash = "purchasing";
  document.getElementById("sidebar")?.classList.remove("open");
  content.innerHTML = [
    '<div class="purchasing-page-heading"><div><span class="reports-kicker">ORGANIZATION A · INTERNAL RECORDS</span><h2>Purchasing</h2><p>Create and manage internal purchase orders for farm supplies and equipment.</p></div><button class="supplier-btn supplier-btn-primary" id="purchasingCreateButton" type="button">+ Create Purchase Order</button></div>',
    '<section class="purchasing-summary" aria-label="Purchase order summary"><article class="card purchasing-summary-card"><small>Total Purchase Orders</small><strong id="poTotalCount">—</strong><span>All saved records</span></article><article class="card purchasing-summary-card"><small>Pending</small><strong id="poPendingCount">—</strong><span>Draft and pending orders</span></article><article class="card purchasing-summary-card"><small>Partially Received</small><strong id="poPartialCount">—</strong><span>Delivery progress</span></article><article class="card purchasing-summary-card"><small>Received</small><strong id="poReceivedCount">—</strong><span>Fully delivered orders</span></article></section>',
    '<section class="purchasing-toolbar"><label class="suppliers-search"><span aria-hidden="true">⌕</span><input id="poSearch" type="search" placeholder="Search PO number or supplier..." aria-label="Search purchase orders"></label><select id="poStatusFilter" aria-label="Filter purchase order status"><option value="all">All statuses</option><option value="draft">Draft</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="partially_received">Partially Received</option><option value="received">Received</option><option value="cancelled">Cancelled</option></select><span class="suppliers-record-count" id="poRecordCount">Loading purchase orders...</span></section>',
    '<section class="card suppliers-table-card purchasing-orders-card"><div class="suppliers-table-wrap"><table class="suppliers-table purchasing-table"><thead><tr><th>PURCHASE ORDER</th><th>SUPPLIER</th><th>ORDER DATE</th><th>EXPECTED DELIVERY</th><th>ITEMS</th><th>TOTAL</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody id="poRows"><tr><td colspan="8">Loading purchase orders...</td></tr></tbody></table></div></section>',
    '<p class="suppliers-footnote">Receive supplies against Pending orders, record partial deliveries, and update inventory only after a receipt is confirmed. All records are internal demonstrations; no supplier is contacted.</p>',
    '<div class="supplier-modal-backdrop" id="poModal" hidden></div>'
  ].join("");
  const tbody = document.getElementById("poRows");
  const search = document.getElementById("poSearch");
  const statusFilter = document.getElementById("poStatusFilter");
  const count = document.getElementById("poRecordCount");
  const modal = document.getElementById("poModal");
  const summary = {
    total: document.getElementById("poTotalCount"),
    pending: document.getElementById("poPendingCount"),
    partial: document.getElementById("poPartialCount"),
    received: document.getElementById("poReceivedCount")
  };
  let suppliers = [];
  let products = [];
  let records = [];
  let actionInProgress = false;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const localDate = () => {
    const date = new Date();
    return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
  };
  const formatDate = value => {
    if (!value) return "—";
    const date = new Date(value + "T00:00:00");
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-PH",{year:"numeric",month:"short",day:"numeric"});
  };
  const statusLabel = value => ({
    draft:"Draft",pending:"Pending",approved:"Approved",
    partially_received:"Partially Received",received:"Received",cancelled:"Cancelled"
  }[value] || value || "Unknown");
  const closeModal = () => { modal.hidden = true; modal.replaceChildren(); };

  function renderRows() {
    const term = search.value.trim().toLowerCase();
    const selectedStatus = statusFilter.value;
    const filtered = records.filter(row =>
      (!selectedStatus || selectedStatus === "all" || row.status === selectedStatus) &&
      [row.po_number,row.supplier_name_snapshot,row.notes].some(value => String(value || "").toLowerCase().includes(term))
    );
    count.textContent = filtered.length + (filtered.length === 1 ? " purchase order" : " purchase orders");
    tbody.replaceChildren();
    if (!filtered.length) {
      const tr = document.createElement("tr"), td = document.createElement("td");
      td.colSpan = 8;
      td.textContent = records.length ? "No purchase orders match your search or status filter." : "No purchase orders have been created yet. Select Create Purchase Order to add your first internal record.";
      tr.appendChild(td); tbody.appendChild(tr); return;
    }
    filtered.forEach(row => {
      const tr = document.createElement("tr");
      const values = [
        ["Purchase Order",row.po_number,"purchasing-po-number"],
        ["Supplier",row.supplier_name_snapshot,""],
        ["Order Date",formatDate(row.order_date),""],
        ["Expected Delivery",formatDate(row.expected_delivery_date),""],
        ["Items",String(row.item_count || 0),""],
        ["Total",money(row.total_amount),"purchasing-po-total"]
      ];
      values.forEach(([label,value,className]) => {
        const td = document.createElement("td"); td.dataset.label = label; td.textContent = value;
        if (className) td.className = className;
        tr.appendChild(td);
      });
      const statusCell = document.createElement("td"), badge = document.createElement("span");
      statusCell.dataset.label = "Status"; badge.className = "purchasing-status purchasing-status-" + row.status;
      badge.textContent = statusLabel(row.status); statusCell.appendChild(badge); tr.appendChild(statusCell);
      const actions = document.createElement("td"); actions.dataset.label = "Actions"; actions.className = "supplier-actions-cell";
      const wrap = document.createElement("div"); wrap.className = "supplier-actions-wrap";
      [["View","view"],...(row.status === "draft" || row.status === "pending" ? [["Edit","edit"]] : [])].forEach(([label,action]) => {
        const button = document.createElement("button"); button.type = "button"; button.className = "supplier-btn-small";
        button.dataset.action = action; button.dataset.orderId = row.id; button.textContent = label; wrap.appendChild(button);
      });
      if (row.status === "draft") {
        const button = document.createElement("button"); button.type = "button"; button.className = "supplier-btn-small supplier-btn-light";
        button.dataset.action = "mark-pending"; button.dataset.orderId = row.id; button.textContent = "Mark Pending"; wrap.appendChild(button);
      }
      if (row.status === "pending" || row.status === "partially_received") {
        const button = document.createElement("button"); button.type = "button"; button.className = "supplier-btn-small supplier-btn-light";
        button.dataset.action = "receive"; button.dataset.orderId = row.id; button.textContent = "Receive Supplies"; wrap.appendChild(button);
      }
      actions.appendChild(wrap); tr.appendChild(actions); tbody.appendChild(tr);
    });
  }

  async function loadOrders() {
    tbody.innerHTML = "<tr><td colspan='8'>Loading purchase orders...</td></tr>";
    const {data,error} = await supabase.from("purchase_orders")
      .select("id,po_number,supplier_id,supplier_name_snapshot,order_date,expected_delivery_date,status,subtotal,total_amount,notes,created_at")
      .eq("organization_id",ORG_ID).order("created_at",{ascending:false});
    if (error) throw error;
    records = Array.isArray(data) ? data : [];
    const itemCounts = new Map();
    if (records.length) {
      const {data:itemRows,error:itemError} = await supabase.from("purchase_order_items")
        .select("purchase_order_id").in("purchase_order_id",records.map(row=>row.id));
      if (itemError) throw itemError;
      (itemRows || []).forEach(item => itemCounts.set(item.purchase_order_id,(itemCounts.get(item.purchase_order_id)||0)+1));
    }
    records.forEach(row => { row.item_count = itemCounts.get(row.id) || 0; });
    summary.total.textContent = String(records.length);
    summary.pending.textContent = String(records.filter(row=>row.status==="draft"||row.status==="pending").length);
    summary.partial.textContent = String(records.filter(row=>row.status==="partially_received").length);
    summary.received.textContent = String(records.filter(row=>row.status==="received").length);
    renderRows();
  }

  function makeProductSelect(selectedId) {
    const select = document.createElement("select");
    select.className = "po-item-product"; select.required = true; select.setAttribute("aria-label","Product");
    const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = "Select product"; select.appendChild(placeholder);
    products.forEach(product => {
      const option = document.createElement("option"); option.value = product.id;
      option.textContent = (product.product_code ? product.product_code + " · " : "") + product.product_name;
      if (product.id === selectedId) option.selected = true;
      select.appendChild(option);
    });
    return select;
  }

  function addItemRow(container,item={}) {
    const tr = document.createElement("tr");
    const productCell = document.createElement("td"); productCell.appendChild(makeProductSelect(item.product_id || ""));
    const quantityCell = document.createElement("td"), quantity = document.createElement("input");
    quantity.type = "number"; quantity.className = "po-item-quantity"; quantity.min = "1"; quantity.step = "1"; quantity.required = true; quantity.value = item.quantity ?? "1"; quantity.setAttribute("aria-label","Quantity"); quantityCell.appendChild(quantity);
    const costCell = document.createElement("td"), cost = document.createElement("input");
    cost.type = "number"; cost.className = "po-item-cost"; cost.min = "0"; cost.step = "0.01"; cost.required = true; cost.placeholder = "0.00"; cost.value = item.unit_cost ?? ""; cost.setAttribute("aria-label","Unit cost in Philippine pesos"); costCell.appendChild(cost);
    const totalCell = document.createElement("td"); totalCell.className = "po-item-line-total"; totalCell.textContent = money((Number(item.quantity)||0)*(Number(item.unit_cost)||0));
    const actionCell = document.createElement("td"), remove = document.createElement("button");
    remove.type = "button"; remove.className = "supplier-btn-small supplier-btn-danger po-remove-line"; remove.textContent = "Remove"; remove.setAttribute("aria-label","Remove product line"); actionCell.appendChild(remove);
    tr.append(productCell,quantityCell,costCell,totalCell,actionCell); container.appendChild(tr);
    return tr;
  }

  function recalculateForm(form) {
    let total = 0;
    form.querySelectorAll("#poItemRows tr").forEach(row => {
      const quantity = Number(row.querySelector(".po-item-quantity").value);
      const cost = Number(row.querySelector(".po-item-cost").value);
      const line = Number.isFinite(quantity) && Number.isFinite(cost) ? quantity * cost : 0;
      total += line; row.querySelector(".po-item-line-total").textContent = money(line);
    });
    form.querySelector("#poFormTotal").textContent = money(total);
  }

  async function showPurchaseOrderForm(record=null) {
    if (actionInProgress) return;
    const editing = Boolean(record);
    let existingItems = [];
    if (editing) {
      const {data,error} = await supabase.from("purchase_order_items")
        .select("id,product_id,product_name_snapshot,quantity,unit_cost,unit_snapshot")
        .eq("purchase_order_id",record.id).order("created_at",{ascending:true});
      if (error) { notify("Unable to load purchase order items: " + error.message); return; }
      existingItems = data || [];
    }
    modal.innerHTML = '<section class="supplier-modal supplier-modal-wide purchasing-modal" role="dialog" aria-modal="true" aria-labelledby="poModalTitle"><header class="supplier-modal-header"><div><span class="reports-kicker">ORGANIZATION A · INTERNAL RECORD</span><h3 id="poModalTitle">' + (editing ? "Edit Purchase Order" : "Create Purchase Order") + '</h3></div><button class="supplier-modal-close" type="button" aria-label="Close">×</button></header><form id="poForm" novalidate><div class="supplier-modal-body"><div class="supplier-form-grid purchasing-form-grid"><label class="supplier-field supplier-field-full">Supplier <span>*</span><select name="supplier_id" required><option value="">Select an active supplier</option>' + suppliers.map(s=>'<option value="' + escapeHtml(s.id) + '">' + escapeHtml(s.supplier_name) + '</option>').join("") + '</select></label><label class="supplier-field">Order Date <span>*</span><input name="order_date" type="date" required></label><label class="supplier-field">Expected Delivery Date<input name="expected_delivery_date" type="date"></label><label class="supplier-field supplier-field-full">Internal Notes<textarea name="notes" rows="2" maxlength="1000" placeholder="Optional internal notes"></textarea></label><label class="supplier-field">Save Status<select name="status"><option value="draft">Draft</option><option value="pending">Pending</option></select></label></div><div class="po-items-heading"><div><h4>Products</h4><p>Add the products and quantities intended for purchase.</p></div><button type="button" class="supplier-btn supplier-btn-light" id="poAddItem">+ Add Product</button></div><div class="suppliers-table-wrap po-items-wrap"><table class="suppliers-table po-items-table"><thead><tr><th>PRODUCT</th><th>QUANTITY</th><th>UNIT COST (₱)</th><th>LINE TOTAL</th><th></th></tr></thead><tbody id="poItemRows"></tbody></table></div><div class="po-total-row"><span>Estimated Total</span><strong id="poFormTotal">₱0.00</strong></div><p class="purchasing-footnote">Unit cost is entered manually. The product&#39;s retail selling price is not copied into this field. Estimated totals do not represent a payment.</p></div><footer class="supplier-modal-footer"><button class="supplier-btn supplier-btn-light" type="button" data-po-cancel>Cancel</button><button class="supplier-btn supplier-btn-primary" id="poSaveButton" type="submit">' + (editing ? "Save Changes" : "Save Purchase Order") + '</button></footer></form></section>';
    modal.hidden = false;
    const form = modal.querySelector("#poForm");
    form.elements.supplier_id.value = editing ? (record.supplier_id || "") : "";
    form.elements.order_date.value = editing ? record.order_date : localDate();
    form.elements.expected_delivery_date.value = editing ? (record.expected_delivery_date || "") : "";
    form.elements.notes.value = editing ? (record.notes || "") : "";
    form.elements.status.value = editing ? record.status : "draft";
    const itemRows = form.querySelector("#poItemRows");
    if (existingItems.length) existingItems.forEach(item=>addItemRow(itemRows,item));
    else addItemRow(itemRows);
    recalculateForm(form);
    modal.querySelector(".supplier-modal-close").addEventListener("click",closeModal);
    modal.querySelector("[data-po-cancel]").addEventListener("click",closeModal);
    modal.addEventListener("click",event=>{if(event.target===modal)closeModal();},{once:true});
    form.querySelector("#poAddItem").addEventListener("click",()=>{addItemRow(itemRows);recalculateForm(form);});
    itemRows.addEventListener("click",event=>{
      if (!event.target.closest(".po-remove-line")) return;
      if (itemRows.children.length <= 1) { notify("A purchase order needs at least one product line."); return; }
      event.target.closest("tr").remove(); recalculateForm(form);
    });
    form.addEventListener("input",()=>recalculateForm(form));
    form.addEventListener("change",()=>recalculateForm(form));
    form.addEventListener("submit",async event=>{
      event.preventDefault(); if(actionInProgress)return;
      const orderDate = form.elements.order_date.value;
      const expectedDate = form.elements.expected_delivery_date.value || null;
      if (expectedDate && expectedDate < orderDate) { notify("Expected delivery date cannot be earlier than the order date."); return; }
      const items = [];
      for (const row of itemRows.querySelectorAll("tr")) {
        const productId = row.querySelector(".po-item-product").value;
        const quantityText = row.querySelector(".po-item-quantity").value.trim();
        const costText = row.querySelector(".po-item-cost").value.trim();
        const quantity = Number(quantityText), unitCost = Number(costText);
        if (!productId || !quantityText || !Number.isInteger(quantity) || quantity <= 0 || !costText || !Number.isFinite(unitCost) || unitCost < 0) {
          notify("Complete every product, positive quantity, and non-negative unit cost."); return;
        }
        items.push({product_id:productId,quantity,unit_cost:unitCost});
      }
      if (!form.elements.supplier_id.value || !orderDate || !items.length) { notify("Select a supplier, enter the order date, and add at least one product."); return; }
      const save = form.querySelector("#poSaveButton");
      actionInProgress = true; save.disabled = true; save.textContent = "Saving...";
      try {
        const {data:authData,error:authError} = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!authData?.user) throw new Error("Your session has expired. Please sign in again.");
        const {data,error} = await supabase.rpc("save_org_a_purchase_order",{
          p_purchase_order_id: editing ? record.id : null,
          p_supplier_id: form.elements.supplier_id.value,
          p_order_date: orderDate,
          p_expected_delivery_date: expectedDate,
          p_notes: form.elements.notes.value.trim() || null,
          p_items: items
        });
        if (error) throw error;
        const savedId = data;
        if (!savedId) throw new Error("The purchase order was not saved. Please try again.");
        const selectedStatus = form.elements.status.value;
        if (selectedStatus !== (editing ? record.status : "draft")) {
          const {data:statusData,error:statusError} = await supabase.from("purchase_orders")
            .update({status:selectedStatus,updated_by:authData.user.id,updated_at:new Date().toISOString()})
            .eq("id",savedId).eq("organization_id",ORG_ID).select("id").maybeSingle();
          if (statusError || !statusData?.id) {
            closeModal(); await loadOrders();
            notify("Purchase order saved as Draft, but its status could not be changed to " + statusLabel(selectedStatus) + ".");
            return;
          }
        }
        closeModal(); await loadOrders(); notify(editing ? "Purchase order updated." : "Purchase order saved.");
      } catch(error) {
        notify("Unable to save purchase order: " + (error.message || "Please try again."));
        save.disabled = false; save.textContent = editing ? "Save Changes" : "Save Purchase Order";
      } finally { actionInProgress = false; }
    });
    modal.querySelector(".supplier-modal-close").focus();
  }

  async function showPurchaseOrder(record) {
    const {data:items,error} = await supabase.from("purchase_order_items")
      .select("product_name_snapshot,product_code_snapshot,unit_snapshot,quantity,unit_cost,line_total")
      .eq("purchase_order_id",record.id).order("created_at",{ascending:true});
    if (error) { notify("Unable to load purchase order details: " + error.message); return; }
    modal.innerHTML = '<section class="supplier-modal supplier-modal-wide purchasing-modal" role="dialog" aria-modal="true" aria-labelledby="poViewTitle"><header class="supplier-modal-header"><div><span class="reports-kicker">INTERNAL RECORD · NOT A REAL ORDER</span><h3 id="poViewTitle"></h3></div><button class="supplier-modal-close" type="button" aria-label="Close">×</button></header><div class="supplier-modal-body"><dl class="supplier-detail-grid" id="poDetailGrid"></dl><div class="suppliers-table-wrap po-items-wrap"><table class="suppliers-table po-items-table"><thead><tr><th>PRODUCT</th><th>QUANTITY</th><th>UNIT COST</th><th>LINE TOTAL</th></tr></thead><tbody id="poDetailItems"></tbody></table></div><div class="po-total-row"><span>Estimated Total</span><strong id="poDetailTotal"></strong></div><section class="po-receiving-history"><div class="po-items-heading"><div><h4>Receiving History</h4><p>Confirmed internal receipts and inventory movements.</p></div></div><div id="poReceiptHistory" class="po-receipt-history"><p class="purchasing-footnote">Loading receiving history...</p></div></section><p class="purchasing-footnote">Internal record only. No supplier was contacted and no payment was made. Inventory changes are recorded only after a receipt is confirmed.</p></div><footer class="supplier-modal-footer"><button class="supplier-btn supplier-btn-light" type="button" data-po-close>Close</button>' + ((record.status==="draft"||record.status==="pending")?'<button class="supplier-btn supplier-btn-primary" type="button" id="poDetailEdit">Edit Purchase Order</button>':'') + ((record.status==="pending"||record.status==="partially_received")?'<button class="supplier-btn supplier-btn-primary" type="button" id="poDetailReceive">Receive Supplies</button>':'') + '</footer></section>';
    modal.hidden = false;
    modal.querySelector("#poViewTitle").textContent = record.po_number;
    const grid = modal.querySelector("#poDetailGrid");
    [["Supplier",record.supplier_name_snapshot],["Order Date",formatDate(record.order_date)],["Expected Delivery",formatDate(record.expected_delivery_date)],["Status",statusLabel(record.status)],["Record Type","Internal Record"],["Notes",record.notes || "No notes"]].forEach(([label,value])=>{
      const item=document.createElement("div"),dt=document.createElement("dt"),dd=document.createElement("dd");
      dt.textContent=label;dd.textContent=value;item.append(dt,dd);grid.appendChild(item);
    });
    const itemBody=modal.querySelector("#poDetailItems");
    (items||[]).forEach(item=>{
      const tr=document.createElement("tr");
      [item.product_name_snapshot + (item.product_code_snapshot ? " · " + item.product_code_snapshot : ""),String(item.quantity) + " " + item.unit_snapshot,money(item.unit_cost),money(item.line_total)].forEach((value,index)=>{
        const td=document.createElement("td");td.dataset.label=["Product","Quantity","Unit Cost","Line Total"][index];td.textContent=value;tr.appendChild(td);
      });
      itemBody.appendChild(tr);
    });
    modal.querySelector("#poDetailTotal").textContent=money(record.total_amount);
    modal.querySelector(".supplier-modal-close").addEventListener("click",closeModal);
    modal.querySelector("[data-po-close]").addEventListener("click",closeModal);
    modal.querySelector("#poDetailEdit")?.addEventListener("click",()=>showPurchaseOrderForm(record));
    modal.querySelector("#poDetailReceive")?.addEventListener("click",()=>showReceiveForm(record));
    await loadReceiptHistory(record);
    modal.addEventListener("click",event=>{if(event.target===modal)closeModal();},{once:true});
  }

  async function loadReceiptHistory(record){
    const host=modal.querySelector("#poReceiptHistory");if(!host)return;
    const {data:receipts,error}=await supabase.from("purchase_order_receipts").select("id,receipt_number,received_at,received_by_name_snapshot,notes").eq("purchase_order_id",record.id).order("received_at",{ascending:false});
    if(error){host.textContent="Unable to load receiving history: "+error.message;return;}
    host.replaceChildren();
    if(!receipts?.length){const p=document.createElement("p");p.className="purchasing-footnote";p.textContent="No supplies have been received for this purchase order yet.";host.appendChild(p);return;}
    const {data:items,error:itemError}=await supabase.from("purchase_order_receipt_items").select("receipt_id,product_name_snapshot,product_code_snapshot,unit_snapshot,quantity_received,stock_before,stock_after").in("receipt_id",receipts.map(r=>r.id)).order("created_at",{ascending:true});
    if(itemError){host.textContent="Unable to load receipt lines: "+itemError.message;return;}
    receipts.forEach(r=>{
      const card=document.createElement("article");card.className="po-receipt-card";
      const h=document.createElement("div");h.className="po-receipt-heading";
      const strong=document.createElement("strong");strong.textContent=r.receipt_number;
      const date=document.createElement("span");date.textContent=dateText(r.received_at);h.append(strong,date);card.append(h);
      const meta=document.createElement("p");meta.className="po-receipt-meta";meta.textContent="Received by "+(r.received_by_name_snapshot||"Organization A Administrator");card.append(meta);
      const table=document.createElement("table");table.className="suppliers-table po-items-table";
      table.innerHTML="<thead><tr><th>PRODUCT</th><th>QTY RECEIVED</th><th>STOCK BEFORE</th><th>STOCK AFTER</th></tr></thead><tbody></tbody>";
      const body=table.querySelector("tbody");
      (items||[]).filter(i=>i.receipt_id===r.id).forEach(i=>{const tr=document.createElement("tr");[i.product_name_snapshot+(i.product_code_snapshot?" · "+i.product_code_snapshot:""),i.quantity_received+" "+i.unit_snapshot,String(i.stock_before),String(i.stock_after)].forEach((v,n)=>{const td=document.createElement("td");td.dataset.label=["Product","Qty Received","Stock Before","Stock After"][n];td.textContent=v;tr.appendChild(td);});body.appendChild(tr);});
      const wrap=document.createElement("div");wrap.className="suppliers-table-wrap po-items-wrap";wrap.append(table);card.append(wrap);
      if(r.notes){const note=document.createElement("p");note.className="po-receipt-meta";note.textContent="Notes: "+r.notes;card.append(note);}host.append(card);
    });
  }

  async function showReceiveForm(record){
    if(actionInProgress)return;
    const {data:lines,error}=await supabase.from("purchase_order_items").select("id,product_name_snapshot,product_code_snapshot,unit_snapshot,quantity").eq("purchase_order_id",record.id).order("created_at",{ascending:true});
    if(error){notify("Unable to load ordered quantities: "+error.message);return;}
    const {data:prior,error:priorError}=await supabase.from("purchase_order_receipt_items").select("purchase_order_item_id,quantity_received").eq("purchase_order_id",record.id);
    if(priorError){notify("Unable to load previous receipts: "+priorError.message);return;}
    const sums=new Map();(prior||[]).forEach(x=>sums.set(x.purchase_order_item_id,(sums.get(x.purchase_order_item_id)||0)+Number(x.quantity_received)));
    const open=(lines||[]).map(x=>({...x,received:sums.get(x.id)||0,remaining:Number(x.quantity)-(sums.get(x.id)||0)})).filter(x=>x.remaining>0);
    if(!open.length){notify("All ordered quantities have already been received.");return;}
    let requestKey=null;
    modal.innerHTML='<section class="supplier-modal supplier-modal-wide purchasing-modal" role="dialog" aria-modal="true" aria-labelledby="poReceiveTitle"><header class="supplier-modal-header"><div><span class="reports-kicker">ORGANIZATION A · INTERNAL RECORD</span><h3 id="poReceiveTitle">Receive Supplies</h3><p>'+escapeHtml(record.po_number)+' · '+escapeHtml(record.supplier_name_snapshot)+'</p></div><button class="supplier-modal-close" type="button" aria-label="Close">×</button></header><form id="poReceiveForm" novalidate><div class="supplier-modal-body"><div class="supplier-form-notice"><strong>Confirm only what physically arrived</strong><span>Enter actual delivered quantities. Stock changes only after you confirm this receipt. No supplier will be contacted.</span></div><div class="suppliers-table-wrap po-items-wrap"><table class="suppliers-table po-items-table po-receive-table"><thead><tr><th>PRODUCT</th><th>ORDERED</th><th>PREVIOUSLY RECEIVED</th><th>REMAINING</th><th>RECEIVED NOW</th></tr></thead><tbody id="poReceiveRows"></tbody></table></div><label class="supplier-field supplier-field-full po-receive-notes">Receiving Notes<textarea name="notes" rows="2" maxlength="1000" placeholder="Optional notes about this delivery"></textarea></label></div><footer class="supplier-modal-footer"><button class="supplier-btn supplier-btn-light" type="button" data-cancel>Cancel</button><button class="supplier-btn supplier-btn-primary" id="poConfirmReceipt" type="submit">Confirm Receipt & Update Stock</button></footer></form></section>';
    modal.hidden=false;const form=modal.querySelector("#poReceiveForm"),body=form.querySelector("#poReceiveRows");
    open.forEach(x=>{const tr=document.createElement("tr");const values=[x.product_name_snapshot+(x.product_code_snapshot?" · "+x.product_code_snapshot:""),String(x.quantity)+" "+x.unit_snapshot,String(x.received),String(x.remaining)];values.forEach((v,n)=>{const td=document.createElement("td");td.dataset.label=["Product","Ordered","Previously Received","Remaining"][n];td.textContent=v;tr.appendChild(td);});const td=document.createElement("td"),input=document.createElement("input");input.type="number";input.className="po-receive-quantity";input.min="0";input.max=String(x.remaining);input.step="1";input.value="0";input.dataset.itemId=x.id;input.dataset.remaining=String(x.remaining);input.setAttribute("aria-label","Quantity received for "+x.product_name_snapshot);td.dataset.label="Received Now";td.append(input);tr.append(td);body.append(tr);});
    const close=()=>{modal.hidden=true;modal.replaceChildren();};modal.querySelector(".supplier-modal-close").addEventListener("click",close);modal.querySelector("[data-cancel]").addEventListener("click",close);modal.addEventListener("click",e=>{if(e.target===modal)close();},{once:true});
    form.addEventListener("submit",async e=>{
      e.preventDefault();if(actionInProgress)return;const receiptItems=[];
      for(const input of form.querySelectorAll(".po-receive-quantity")){const raw=input.value.trim(),qty=Number(raw),max=Number(input.dataset.remaining);if(!raw||!Number.isInteger(qty)||qty<0||qty>max){notify("Enter a whole number from 0 to the remaining quantity.");return;}if(qty>0)receiptItems.push({purchase_order_item_id:input.dataset.itemId,quantity_received:qty});}
      if(!receiptItems.length){notify("Enter at least one quantity greater than zero.");return;}
      if(!requestKey){if(!globalThis.crypto?.randomUUID){notify("Secure receipt submission is unavailable in this browser.");return;}requestKey=globalThis.crypto.randomUUID();}
      const button=form.querySelector("#poConfirmReceipt");actionInProgress=true;button.disabled=true;button.textContent="Recording Receipt...";
      try{
        const {data,error:rpcError}=await supabase.rpc("receive_org_a_purchase_order",{p_purchase_order_id:record.id,p_idempotency_key:requestKey,p_items:receiptItems,p_notes:form.elements.notes.value.trim()||null});
        if(rpcError)throw rpcError;if(!data)throw new Error("Receipt was not confirmed by the database.");
        modal.hidden=true;modal.replaceChildren();await loadOrders();const updated=records.find(x=>x.id===record.id);notify("Receipt recorded. Inventory stock has been updated.");if(updated)await showPurchaseOrder(updated);
      }catch(err){notify("Unable to record receipt: "+(err.message||"Please refresh and try again."));button.disabled=false;button.textContent="Confirm Receipt & Update Stock";}
      finally{actionInProgress=false;}
    });
    modal.querySelector(".supplier-modal-close").focus();
  }

  async function markPending(record) {
    if (actionInProgress || !confirm("Mark " + record.po_number + " as Pending? This only changes the internal record; it does not send an order to the supplier.")) return;
    actionInProgress = true;
    try {
      const {data,error} = await supabase.from("purchase_orders")
        .update({status:"pending",updated_at:new Date().toISOString()})
        .eq("id",record.id).eq("organization_id",ORG_ID).eq("status","draft").select("id").maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error("The purchase order status was not changed.");
      await loadOrders(); notify("Purchase order marked Pending. No supplier was contacted.");
    } catch(error) { notify("Unable to update purchase order: " + (error.message || "Please try again.")); }
    finally { actionInProgress = false; renderRows(); }
  }

  document.getElementById("purchasingCreateButton").addEventListener("click",()=>showPurchaseOrderForm());
  search.addEventListener("input",renderRows);
  statusFilter.addEventListener("change",renderRows);
  tbody.addEventListener("click",event=>{
    const button=event.target.closest("button[data-action]");
    if(!button||!tbody.contains(button)||actionInProgress)return;
    const record=records.find(row=>row.id===button.dataset.orderId);if(!record)return;
    if(button.dataset.action==="view")showPurchaseOrder(record);
    else if(button.dataset.action==="edit")showPurchaseOrderForm(record);
    else if(button.dataset.action==="mark-pending")markPending(record);
    else if(button.dataset.action==="receive")showReceiveForm(record);
  });

  try {
    const [supplierResult,productResult] = await Promise.all([
      supabase.from("suppliers").select("id,supplier_name,status,is_demo_record").eq("organization_id",ORG_ID).eq("status","active").eq("is_demo_record",true).order("supplier_name",{ascending:true}),
      supabase.from("products").select("id,product_code,product_name,unit,is_active").eq("organization_id",ORG_ID).eq("is_active",true).order("product_name",{ascending:true})
    ]);
    if (supplierResult.error) throw supplierResult.error;
    if (productResult.error) throw productResult.error;
    suppliers = supplierResult.data || [];
    products = productResult.data || [];
    if (!suppliers.length) notify("Add or reactivate a supplier in Supplier Directory before creating a purchase order.");
    if (!products.length) notify("No active Organization A products are available for purchase orders.");
    await loadOrders();
  } catch(error) {
    records = [];
    Object.values(summary).forEach(element=>element.textContent="—");
    count.textContent="Unable to load purchasing records.";
    tbody.innerHTML="<tr><td colspan='8'>Unable to load Purchasing data: " + escapeHtml(error.message || "Please refresh and try again.") + "</td></tr>";
    notify("Unable to load Purchasing data: " + (error.message || "Please try again."));
  }
}

async function renderSuppliersPage() {
  location.hash="suppliers";
  document.getElementById("sidebar")?.classList.remove("open");
  content.innerHTML=[
    '<div class="suppliers-page-heading"><div><span class="reports-kicker">ORGANIZATION A · SUPPLIER MANAGEMENT</span><h2>Supplier Directory</h2><p>Manage the five approved supplier records and their internal purchasing references.</p></div><button class="supplier-btn supplier-btn-primary" id="supplierAddButton" type="button">+ Add Supplier</button></div>',
    '<section class="suppliers-summary" aria-label="Supplier record summary"><article class="card suppliers-summary-card"><small>Total Records</small><strong id="supplierTotalCount">—</strong></article><article class="card suppliers-summary-card"><small>Active Records</small><strong id="supplierActiveCount">—</strong></article><article class="card suppliers-summary-card"><small>Inactive Records</small><strong id="supplierInactiveCount">—</strong></article></section>',
    '<section class="suppliers-toolbar"><label class="suppliers-search"><span aria-hidden="true">⌕</span><input id="supplierSearch" type="search" placeholder="Search supplier name or saved contact details..." aria-label="Search supplier records"></label><span class="suppliers-record-count" id="supplierRecordCount">Loading supplier records...</span></section>',
    '<section class="card suppliers-table-card"><div class="suppliers-table-wrap"><table class="suppliers-table"><thead><tr><th>SUPPLIER NO.</th><th>SUPPLIER NAME</th><th>CONTACT PERSON</th><th>EMAIL</th><th>PHONE</th><th>STATUS</th><th>RECORD TYPE</th><th>ACTIONS</th></tr></thead><tbody id="supplierRows"><tr><td colspan="8">Loading supplier records...</td></tr></tbody></table></div></section>',
    '<p class="suppliers-footnote">Supplier numbers are internal identifiers, not DTI or SEC registration numbers. Verify legal registration details from official supplier documents before recording them.</p>',
    '<div class="supplier-modal-backdrop" id="supplierModal" hidden></div>'
  ].join("");
  const tbody=document.getElementById("supplierRows"),search=document.getElementById("supplierSearch");
  const count=document.getElementById("supplierRecordCount"),total=document.getElementById("supplierTotalCount");
  const active=document.getElementById("supplierActiveCount"),inactive=document.getElementById("supplierInactiveCount");
  const modal=document.getElementById("supplierModal");
  let records=[],actionInProgress=false;

  function closeSupplierModal(){modal.hidden=true;modal.replaceChildren();}

  function showSupplierView(record){
    modal.innerHTML='<section class="supplier-modal" role="dialog" aria-modal="true" aria-labelledby="supplierModalTitle"><header class="supplier-modal-header"><div><span class="reports-kicker">SUPPLIER DETAILS</span><h3 id="supplierModalTitle"></h3></div><button class="supplier-modal-close" type="button" aria-label="Close">×</button></header><div class="supplier-modal-body"><dl class="supplier-detail-grid" id="supplierDetailGrid"></dl></div><footer class="supplier-modal-footer"><button class="supplier-btn supplier-btn-light" type="button" data-modal-close>Close</button><button class="supplier-btn supplier-btn-primary" type="button" id="supplierViewEdit">Edit Record</button></footer></section>';
    modal.hidden=false;modal.querySelector("#supplierModalTitle").textContent=record.supplier_name;
    const fields=[["Supplier No.",record.supplier_code],["Record Type",record.record_type],["Contact Person",record.contact_person],["Email",record.email],["Phone",record.phone],["Address",record.address],["Legal Registration Number",record.registration_number],["Payment Terms",record.payment_terms],["Status",record.status==="active"?"Active":"Inactive"],["Notes",record.notes]];
    const grid=modal.querySelector("#supplierDetailGrid");
    fields.forEach(([label,value])=>{const item=document.createElement("div"),dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=label;dd.textContent=value||"—";item.append(dt,dd);grid.appendChild(item);});
    modal.querySelector(".supplier-modal-close").addEventListener("click",closeSupplierModal);
    modal.querySelector("[data-modal-close]").addEventListener("click",closeSupplierModal);
    modal.querySelector("#supplierViewEdit").addEventListener("click",()=>showSupplierForm(record));
    modal.addEventListener("click",event=>{if(event.target===modal)closeSupplierModal();},{once:true});
    modal.querySelector(".supplier-modal-close").focus();
  }

  function showSupplierForm(record=null){
    const editing=Boolean(record);
    modal.innerHTML='<section class="supplier-modal supplier-modal-wide" role="dialog" aria-modal="true" aria-labelledby="supplierModalTitle"><header class="supplier-modal-header"><div><span class="reports-kicker">ORGANIZATION A · INTERNAL RECORD</span><h3 id="supplierModalTitle">'+(editing?"Edit Supplier Record":"Add Supplier Record")+'</h3></div><button class="supplier-modal-close" type="button" aria-label="Close">×</button></header><form id="supplierForm" novalidate><div class="supplier-modal-body"><div class="supplier-form-grid"><label class="supplier-field">Supplier No.<input name="supplier_code" type="text" readonly placeholder="Assigned automatically"></label><label class="supplier-field">Record Type<select name="record_type"><option value="Equipment Supplier">Equipment Supplier</option><option value="Agricultural Supplies Supplier">Agricultural Supplies Supplier</option><option value="Feeds Supplier">Feeds Supplier</option><option value="Fertilizer and Chemicals Supplier">Fertilizer and Chemicals Supplier</option><option value="Seeds and Planting Materials Supplier">Seeds and Planting Materials Supplier</option><option value="General Agricultural Supplier">General Agricultural Supplier</option></select></label><label class="supplier-field supplier-field-full">Supplier Name <span>*</span><input name="supplier_name" type="text" minlength="2" maxlength="160" required autocomplete="off" placeholder="Enter supplier name"></label><label class="supplier-field">Contact Person<input name="contact_person" type="text" maxlength="160" autocomplete="off" placeholder="Optional"></label><label class="supplier-field">Email<input name="email" type="email" maxlength="254" autocomplete="off" placeholder="Optional"></label><label class="supplier-field">Phone<input name="phone" type="tel" maxlength="60" autocomplete="off" placeholder="Optional"></label><label class="supplier-field">Legal Registration Number<input name="registration_number" type="text" maxlength="120" autocomplete="off" placeholder="Enter only if verified"></label><label class="supplier-field supplier-field-full">Address<textarea name="address" rows="2" maxlength="500" placeholder="Optional"></textarea></label><label class="supplier-field supplier-field-full">Payment Terms<input name="payment_terms" type="text" maxlength="160" autocomplete="off" placeholder="Optional reference only"></label><label class="supplier-field">Status<select name="status"><option value="active">Active</option><option value="inactive">Inactive</option></select></label><label class="supplier-field supplier-field-full">Notes<textarea name="notes" rows="3" maxlength="1000" placeholder="Optional internal notes"></textarea></label></div></div><footer class="supplier-modal-footer"><button class="supplier-btn supplier-btn-light" type="button" data-modal-cancel>Cancel</button><button class="supplier-btn supplier-btn-primary" id="supplierSaveButton" type="submit">'+(editing?"Save Changes":"Add Supplier")+'</button></footer></form></section>';
    modal.hidden=false;
    const form=modal.querySelector("#supplierForm"),values=record||{status:"active",record_type:"General Agricultural Supplier"};
    ["supplier_code","record_type","supplier_name","contact_person","email","phone","address","registration_number","payment_terms","status","notes"].forEach(key=>{if(values[key]!==undefined&&values[key]!==null)form.elements[key].value=values[key];});
    modal.querySelector(".supplier-modal-close").addEventListener("click",closeSupplierModal);
    modal.querySelector("[data-modal-cancel]").addEventListener("click",closeSupplierModal);
    modal.addEventListener("click",event=>{if(event.target===modal)closeSupplierModal();},{once:true});
    form.elements.supplier_name.focus();
    form.addEventListener("submit",async event=>{
      event.preventDefault();if(actionInProgress)return;
      const name=form.elements.supplier_name.value.trim();
      if(name.length<2||name.length>160){form.elements.supplier_name.setCustomValidity("Supplier name must be between 2 and 160 characters.");form.reportValidity();form.elements.supplier_name.setCustomValidity("");return;}
      const email=form.elements.email.value.trim().toLowerCase();
      if(email&&!form.elements.email.checkValidity()){form.elements.email.reportValidity();return;}
      const payload={
        supplier_name:name,record_type:form.elements.record_type.value,supplier_code:editing?record.supplier_code:null,contact_person:form.elements.contact_person.value.trim()||null,email:email||null,
        phone:form.elements.phone.value.trim()||null,address:form.elements.address.value.trim()||null,
        registration_number:form.elements.registration_number.value.trim()||null,payment_terms:form.elements.payment_terms.value.trim()||null,
        status:form.elements.status.value,notes:form.elements.notes.value.trim()||null,is_demo_record:true,updated_at:new Date().toISOString()
      };
      const save=modal.querySelector("#supplierSaveButton");actionInProgress=true;save.disabled=true;save.textContent="Saving...";
      try{
        const{data:authData,error:authError}=await supabase.auth.getUser();if(authError)throw authError;
        if(!authData?.user)throw new Error("Your session has expired. Please sign in again.");
        payload.updated_by=authData.user.id;
        let result;
        if(editing)result=await supabase.from("suppliers").update(payload).eq("id",record.id).eq("organization_id",ORG_ID).select("id").maybeSingle();
        else{const lastNumber=records.reduce((max,row)=>{const match=String(row.supplier_code||"").match(/^SUP-A-(\d+)$/);return match?Math.max(max,Number(match[1])):max;},0);payload.supplier_code="SUP-A-"+String(lastNumber+1).padStart(4,"0");payload.organization_id=ORG_ID;payload.created_by=authData.user.id;result=await supabase.from("suppliers").insert(payload).select("id").single();}
        if(result.error)throw result.error;if(!result.data?.id)throw new Error("No supplier record was changed. Check your access and try again.");
        closeSupplierModal();notify(editing?"Supplier record updated.":"Supplier record added.");await loadSupplierRecords();
      }catch(error){notify("Unable to save supplier record: "+(error.message||"Please try again."));save.disabled=false;save.textContent=editing?"Save Changes":"Add Supplier";}
      finally{actionInProgress=false;renderSupplierRows();}
    });
  }

  async function loadSupplierRecords(){
    tbody.innerHTML="<tr><td colspan='8'>Loading supplier records...</td></tr>";
    const{data,error}=await supabase.from("suppliers").select("id,supplier_code,record_type,supplier_name,contact_person,email,phone,address,registration_number,payment_terms,status,notes").eq("organization_id",ORG_ID).order("supplier_code",{ascending:true});
    if(error){records=[];total.textContent=active.textContent=inactive.textContent="—";count.textContent="Unable to load supplier records.";tbody.innerHTML="<tr><td colspan='8'>Unable to load supplier records. Please refresh and try again.</td></tr>";notify("Unable to load supplier records: "+error.message);return;}
    records=Array.isArray(data)?data:[];total.textContent=String(records.length);
    active.textContent=String(records.filter(row=>row.status==="active").length);
    inactive.textContent=String(records.filter(row=>row.status==="inactive").length);renderSupplierRows();
  }

  function renderSupplierRows(){
    const term=search.value.trim().toLowerCase();
    const filtered=records.filter(row=>[row.supplier_code,row.record_type,row.supplier_name,row.contact_person,row.email,row.phone,row.address,row.registration_number,row.payment_terms,row.notes].some(value=>String(value||"").toLowerCase().includes(term)));
    count.textContent=filtered.length+(filtered.length===1?" matching record":" matching records");tbody.replaceChildren();
    if(!filtered.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=8;td.textContent="No supplier records match your search.";tr.appendChild(td);tbody.appendChild(tr);return;}
    filtered.forEach(row=>{
      const tr=document.createElement("tr");
      [["Supplier No.",row.supplier_code||"—","suppliers-code-cell"],["Supplier Name",row.supplier_name,"suppliers-name-cell"],["Contact Person",row.contact_person||"—",""],["Email",row.email||"—",""],["Phone",row.phone||"—",""]].forEach(([label,value,className])=>{const td=document.createElement("td");td.dataset.label=label;td.textContent=value;if(className)td.className=className;tr.appendChild(td);});
      const statusCell=document.createElement("td"),status=document.createElement("span");statusCell.dataset.label="Status";status.className="suppliers-status "+(row.status==="active"?"is-active":"is-inactive");status.textContent=row.status==="active"?"Active":"Inactive";statusCell.appendChild(status);tr.appendChild(statusCell);
      const typeCell=document.createElement("td"),type=document.createElement("span");typeCell.dataset.label="Record Type";type.className="suppliers-record-type";type.textContent=row.record_type||"General Agricultural Supplier";typeCell.appendChild(type);tr.appendChild(typeCell);
      const actions=document.createElement("td");actions.dataset.label="Actions";actions.className="supplier-actions-cell";
      const actionWrap=document.createElement("div");actionWrap.className="supplier-actions-wrap";
      [["View","view",""],["Edit","edit",""],["Deactivate","deactivate","supplier-btn-light"]].forEach(([label,action,extra])=>{const button=document.createElement("button");button.type="button";button.className="supplier-btn-small "+extra;button.dataset.action=action;button.dataset.supplierId=row.id;button.textContent=label;button.disabled=actionInProgress||(action==="deactivate"&&row.status!=="active");actionWrap.appendChild(button);});
      actions.appendChild(actionWrap);tr.appendChild(actions);tbody.appendChild(tr);
    });
  }

  async function updateSupplierStatus(record,nextStatus){
    if(actionInProgress)return;const verb=nextStatus==="inactive"?"deactivate":"reactivate";
    if(!confirm("Are you sure you want to "+verb+" the supplier record “"+record.supplier_name+"”?"))return;
    actionInProgress=true;
    try{
      const{data:authData,error:authError}=await supabase.auth.getUser();if(authError)throw authError;if(!authData?.user)throw new Error("Your session has expired. Please sign in again.");
      const{data,error}=await supabase.from("suppliers").update({status:nextStatus,updated_by:authData.user.id,updated_at:new Date().toISOString()}).eq("id",record.id).eq("organization_id",ORG_ID).select("id").maybeSingle();
      if(error)throw error;if(!data?.id)throw new Error("No supplier record was changed. Check your access and try again.");
      notify(nextStatus==="inactive"?"Supplier record deactivated.":"Supplier record reactivated.");await loadSupplierRecords();
    }catch(error){notify("Unable to update supplier status: "+(error.message||"Please try again."));}
    finally{actionInProgress=false;renderSupplierRows();}
  }



  document.getElementById("supplierAddButton").addEventListener("click",()=>showSupplierForm());
  search.addEventListener("input",renderSupplierRows);
  tbody.addEventListener("click",event=>{
    const button=event.target.closest("button[data-action]");if(!button||!tbody.contains(button)||actionInProgress)return;
    const record=records.find(row=>row.id===button.dataset.supplierId);if(!record)return;
    switch(button.dataset.action){
      case "view":showSupplierView(record);break;
      case "edit":showSupplierForm(record);break;
      case "deactivate":updateSupplierStatus(record,"inactive");break;
      
    }
  });
  await loadSupplierRecords();
}
function navigate(page, options = {}) {
  if (!labels[page]) return;
  document.getElementById("sidebar")?.classList.remove("open");
  if (activeAdminPage === page && !options.force) {
    if (page === "dashboard" && options.refreshIfCurrent) {
      refreshDashboardData({ notifySuccess: false });
    }
    refreshAdminNotifications();
    return;
  }
  if (activeAdminPage === "dashboard" && page !== "dashboard") {
    dashboardOrganizationRole = document.getElementById("organizationCardRole")?.textContent || dashboardOrganizationRole;
    invalidateDashboardLoad();
  }
  activeAdminPage = page;
  adminSearchRequestSequence += 1;
  window.clearTimeout(adminSearchDebounceTimer);
  const globalSearchInput = document.getElementById("adminGlobalSearchInput");
  if (globalSearchInput) globalSearchInput.value = "";
  closeAdminSearch();
  closeAdminNotifications();
  refreshAdminNotifications();

  
async function renderSettingsPage(){
 location.hash="settings";document.getElementById("sidebar").classList.remove("open");releaseSettingsAvatarPreview();
 content.innerHTML=`
 <div class="settings-page-heading"><div><span class="reports-kicker">ACCOUNT &amp; ORGANIZATION</span><h2>Preferences &amp; System Settings</h2><p>Manage your own administrator profile and account security</p></div></div>
 <p class="settings-page-status" id="settingsLoadMessage" role="status" aria-live="polite">Loading your settings...</p><div class="settings-grid">
 <section class="card settings-card"><div class="settings-card-heading"><div><h3>Administrator Profile</h3><p>Only your own profile can be edited</p></div></div>
 <form id="settingsProfileForm" novalidate>
 <label for="settingsFullName">Full name</label><input id="settingsFullName" type="text" maxlength="80" autocomplete="name" required>
 <label for="settingsPhone">Phone number</label><input id="settingsPhone" type="tel" maxlength="20" autocomplete="tel" placeholder="+63 9XX XXX XXXX">
 <label>Profile photo</label><div class="settings-avatar-upload"><div class="settings-avatar-preview avatar" id="settingsAvatarPreview" role="img" aria-label="Administrator avatar preview">A</div>
 <div class="settings-avatar-actions"><button class="settings-primary-button" id="settingsAvatarChoose" type="button">Choose Image</button><button class="settings-secondary-button settings-remove-avatar" id="settingsAvatarRemove" type="button">Remove Photo</button>
 <input id="settingsAvatarFile" class="settings-avatar-file-input" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="Choose administrator avatar image" hidden></div></div>
 <small class="settings-help">JPG, PNG or WebP. Maximum 2 MB. Your photo is previewed before it is saved.</small>
 <p class="settings-form-message" id="settingsProfileMessage" role="status" aria-live="polite"></p><button class="settings-primary-button" id="settingsProfileSave" type="submit" disabled>Save Profile</button>
 </form></section>
 <section class="card settings-card"><div class="settings-card-heading"><div><h3>Account Security</h3><p>Verify your current password before changing it</p></div></div>
 <form id="settingsPasswordForm" novalidate>
 <label for="settingsCurrentPassword">Current password</label><input id="settingsCurrentPassword" type="password" autocomplete="current-password" required>
 <label for="settingsNewPassword">New password</label><input id="settingsNewPassword" type="password" autocomplete="new-password" required>
 <label for="settingsConfirmPassword">Confirm new password</label><input id="settingsConfirmPassword" type="password" autocomplete="new-password" required>
 <small class="settings-help">Use at least 8 characters. Supabase Auth enforces the project's configured password policy.</small>
 <p class="settings-form-message" id="settingsPasswordMessage" role="status" aria-live="polite"></p><button class="settings-primary-button" id="settingsPasswordSave" type="submit" disabled>Change Password</button>
 </form></section>
 <section class="card settings-card settings-organization-card"><div class="settings-card-heading"><div><h3>Organization Information</h3><p>Read-only details for your authorized organization</p></div><span class="settings-readonly-label">READ ONLY</span></div>
 <div class="settings-organization-grid"><div><small>Organization</small><strong id="settingsOrgName">—</strong></div><div><small>Organization Code</small><strong id="settingsOrgCode">—</strong></div><div><small>Status</small><strong id="settingsOrgStatus">—</strong></div><div class="settings-org-description"><small>Description</small><p id="settingsOrgDescription">—</p></div></div></section>
 <section class="card settings-card settings-inventory-card"><div><h3>Inventory Settings</h3><p>The low-stock alert threshold is managed in Inventory. No duplicate setting is created here.</p></div><button type="button" class="settings-secondary-button" id="settingsInventoryLink">Manage Inventory Threshold →</button></section></div>`;
 const load=document.getElementById("settingsLoadMessage"),pf=document.getElementById("settingsProfileForm"),pw=document.getElementById("settingsPasswordForm"),ps=document.getElementById("settingsProfileSave"),ws=document.getElementById("settingsPasswordSave"),pm=document.getElementById("settingsProfileMessage"),wm=document.getElementById("settingsPasswordMessage"),preview=document.getElementById("settingsAvatarPreview"),fileInput=document.getElementById("settingsAvatarFile"),choose=document.getElementById("settingsAvatarChoose"),remove=document.getElementById("settingsAvatarRemove");
 let user=null,savedAvatarUrl=null,selectedAvatarFile=null,removeAvatarRequested=false,selectionVersion=0;
 try{
  const{data:u,error:ue}=await supabase.auth.getUser();if(ue)throw ue;user=u.user;if(!user)throw new Error("Your session has expired. Please sign in again.");
  const[pr,mr]=await Promise.all([supabase.from("profiles").select("full_name, phone, avatar_url, role, is_active").eq("id",user.id).maybeSingle(),supabase.from("organization_memberships").select("role, status").eq("organization_id",ORG_ID).eq("user_id",user.id).eq("status","active").maybeSingle()]);
  if(pr.error)throw pr.error;if(mr.error)throw mr.error;const profile=pr.data;if(!profile||!profile.is_active)throw new Error("An active administrator profile is required to use Settings.");
  const superAdmin=profile.role==="super_admin",orgAdmin=profile.role==="organization_admin"&&mr.data?.role==="org_admin"&&mr.data?.status==="active";if(!superAdmin&&!orgAdmin)throw new Error("You do not have administrator access to this organization.");
  const{data:org,error:oe}=await supabase.from("organizations").select("name, organization_code, description, is_active").eq("id",ORG_ID).maybeSingle();if(oe)throw oe;if(!org)throw new Error("Your authorized organization could not be found.");
  savedAvatarUrl=profile.avatar_url||null;document.getElementById("settingsFullName").value=profile.full_name||"";document.getElementById("settingsPhone").value=profile.phone||"";
  setSettingsAvatarPreview(preview,profile.full_name||"Account",savedAvatarUrl);document.getElementById("settingsOrgName").textContent=org.name||"—";document.getElementById("settingsOrgCode").textContent=org.organization_code||"—";document.getElementById("settingsOrgStatus").textContent=org.is_active?"Active":"Inactive";document.getElementById("settingsOrgDescription").textContent=org.description||"—";
  ps.disabled=false;ws.disabled=false;load.textContent="Settings loaded.";load.classList.add("is-success");
 }catch(error){load.textContent=error.message||"Unable to load administrator settings.";load.classList.add("is-error");pf.querySelectorAll("input,button").forEach(x=>x.disabled=true);pw.querySelectorAll("input,button").forEach(x=>x.disabled=true);return;}
 function restoreAvatar(){selectionVersion++;selectedAvatarFile=null;removeAvatarRequested=false;fileInput.value="";releaseSettingsAvatarPreview();setSettingsAvatarPreview(preview,document.getElementById("settingsFullName").value||"Account",savedAvatarUrl);}
 function refreshAvatarPreview(){const name=document.getElementById("settingsFullName").value||"Account";if(removeAvatarRequested)setSettingsAvatarPreview(preview,name,null);else if(settingsAvatarPreviewObjectUrl)setSettingsAvatarPreview(preview,name,settingsAvatarPreviewObjectUrl,true);else setSettingsAvatarPreview(preview,name,savedAvatarUrl);}
 choose.addEventListener("click",()=>fileInput.click());
 fileInput.addEventListener("change",async()=>{
  const file=fileInput.files?.[0];fileInput.value="";if(!file)return;const version=++selectionVersion;
  try{validateAdminAvatarFile(file);pm.textContent="Checking the selected image...";pm.classList.remove("is-error","is-success");await verifyAdminAvatarImage(file);if(version!==selectionVersion)return;
   const url=URL.createObjectURL(file);releaseSettingsAvatarPreview();settingsAvatarPreviewObjectUrl=url;selectedAvatarFile=file;removeAvatarRequested=false;refreshAvatarPreview();pm.textContent="Image ready. Select Save Profile to upload it.";
  }catch(error){if(version!==selectionVersion)return;pm.textContent=error.message||"This image could not be used.";pm.classList.remove("is-success");pm.classList.add("is-error");}
 });
 remove.addEventListener("click",()=>{selectionVersion++;selectedAvatarFile=null;removeAvatarRequested=true;fileInput.value="";releaseSettingsAvatarPreview();refreshAvatarPreview();pm.textContent="Photo removal is pending. Select Save Profile to confirm.";pm.classList.remove("is-error","is-success");});
 document.getElementById("settingsFullName").addEventListener("input",refreshAvatarPreview);
 pf.addEventListener("submit",async ev=>{
  ev.preventDefault();if(pf.dataset.busy==="true"||!user)return;
  const fullName=document.getElementById("settingsFullName").value,phone=document.getElementById("settingsPhone").value;
  try{validateAdminProfileFields(fullName,phone,null);}catch(error){pm.textContent=error.message||"Check your profile details.";pm.classList.remove("is-success");pm.classList.add("is-error");return;}
  const photoWasChanged=Boolean(selectedAvatarFile||removeAvatarRequested);pf.dataset.busy="true";pf.querySelectorAll("input,button").forEach(x=>x.disabled=true);ps.textContent=selectedAvatarFile?"Uploading...":"Saving...";
  pm.textContent=selectedAvatarFile?"Uploading your new photo and saving your profile...":"Saving your profile.";pm.classList.remove("is-error","is-success");
  try{
   const result=await saveAdminAvatarProfile(supabase,user.id,selectedAvatarFile,removeAvatarRequested,fullName,phone,savedAvatarUrl),saved=result.saved;savedAvatarUrl=saved.avatar_url||null;updateAdminIdentity(saved);
   document.getElementById("settingsFullName").value=saved.full_name||"";document.getElementById("settingsPhone").value=saved.phone||"";restoreAvatar();
   pm.textContent=result.cleanupWarning||(photoWasChanged?"Profile and photo saved successfully.":"Profile saved successfully.");pm.classList.remove("is-error");pm.classList.add(result.cleanupWarning?"is-error":"is-success");
  }catch(error){restoreAvatar();pm.textContent=error.message||"Unable to save your profile. Your previous photo remains saved.";pm.classList.remove("is-success");pm.classList.add("is-error");}
  finally{pf.dataset.busy="false";pf.querySelectorAll("input,button").forEach(x=>x.disabled=false);ps.disabled=false;ps.textContent="Save Profile";}
 });
 pw.addEventListener("submit",async ev=>{
  ev.preventDefault();if(pw.dataset.busy==="true"||!user)return;wm.textContent="";
  let current=document.getElementById("settingsCurrentPassword").value,next=document.getElementById("settingsNewPassword").value,confirm=document.getElementById("settingsConfirmPassword").value;
  if(!current||!next||!confirm){wm.textContent="Complete all password fields.";wm.classList.add("is-error");return;}
  if(next.length<8){wm.textContent="New password must contain at least 8 characters.";wm.classList.add("is-error");return;}
  if(next!==confirm){wm.textContent="The new passwords do not match.";wm.classList.add("is-error");return;}
  if(next===current){wm.textContent="Choose a new password different from your current password.";wm.classList.add("is-error");return;}
  pw.dataset.busy="true";ws.disabled=true;ws.textContent="Verifying...";wm.textContent="Verifying your current password...";wm.classList.remove("is-error","is-success");
  try{await changeAdminPasswordWithReauth(supabase.auth,user,current,next);pw.reset();wm.textContent="Password changed successfully. Your password fields have been cleared.";wm.classList.add("is-success");}
  catch(error){wm.textContent=error.message||"Unable to change your password.";wm.classList.add("is-error");}
  finally{current="";next="";confirm="";pw.dataset.busy="false";ws.disabled=false;ws.textContent="Change Password";}
 });
 document.getElementById("settingsInventoryLink").addEventListener("click",()=>navigate("inventory"));
}


async function renderProductsPage() {
  location.hash = "products";
  document.getElementById("sidebar").classList.remove("open");

  content.innerHTML =
    "<div class='product-page-heading'><div><span class='reports-kicker'>FARM SUPPLIES &amp; EQUIPMENT</span><h2>Product Master Database</h2><p>Manage your product catalog, prices, and availability</p></div><button class='product-primary-btn' id='productAddBtn'><span>＋</span> Add Product</button></div>" +
    "<section class='product-toolbar'><div class='product-toolbar-left'><label class='product-search'><span>⌕</span><input id='productSearch' type='search' placeholder='Search products...' aria-label='Search products'></label><select id='productNameFilter' aria-label='Filter product'><option value='all'>Product: All Products</option></select><select id='productCategoryFilter' aria-label='Filter category'><option value='all'>Category: All Categories</option></select><select id='productStatusFilter' aria-label='Filter product status'><option value='active'>Status: Active</option><option value='archived'>Status: Archived</option><option value='all'>Status: All</option></select></div><span class='product-total' id='productTotal'>Loading products...</span></section>" +
    "<section class='card product-table-card'><div class='product-table-wrap'><table class='product-table'><thead><tr><th>PRODUCT ID</th><th>PRODUCT NAME</th><th>CATEGORY</th><th>PRICE</th><th>STOCK</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody id='productRows'><tr><td colspan='7'>Loading products...</td></tr></tbody></table></div><div class='product-pagination' id='productPagination'></div></section>";

  let products = [];
  let currentPage = 1;
  const pageSize = 8;
  let canManageProducts = false;
  const searchInput = document.getElementById("productSearch");
  const productFilter = document.getElementById("productNameFilter");
  const categoryFilter = document.getElementById("productCategoryFilter");
  const statusFilter = document.getElementById("productStatusFilter");
  const rowsElement = document.getElementById("productRows");
  const totalElement = document.getElementById("productTotal");
  const paginationElement = document.getElementById("productPagination");

  function stockState(product) {
    const rawQuantity = product.stock_quantity;
    if (rawQuantity === null || rawQuantity === undefined || rawQuantity === "" || !Number.isFinite(Number(rawQuantity))) return { label: "Unavailable", className: "out" };
    const quantity = Number(rawQuantity);
    if (quantity <= 0) return { label: "Out of Stock", className: "out" };
    if (quantity <= lowStockThreshold) return { label: "Low Stock", className: "low" };
    return { label: "In Stock", className: "in" };
  }

  function filteredProducts() {
    const term = searchInput.value.trim().toLowerCase();
    return products.filter(product => {
      const matchesTerm = !term ||
        [product.product_code, product.product_name, product.category]
          .some(value => String(value || "").toLowerCase().includes(term));
      const matchesProduct = productFilter.value === "all" ||
        String(product.id) === productFilter.value;
      const matchesCategory = categoryFilter.value === "all" ||
        product.category === categoryFilter.value;
      const matchesStatus = statusFilter.value === "all" ||
        (statusFilter.value === "active" && product.is_active) ||
        (statusFilter.value === "archived" && !product.is_active);
      return matchesTerm && matchesProduct && matchesCategory && matchesStatus;
    });
  }

  function renderRows() {
    const filtered = filteredProducts();
    const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
    currentPage = Math.min(currentPage, pageCount);
    const start = (currentPage - 1) * pageSize;
    const pageProducts = filtered.slice(start, start + pageSize);
    totalElement.textContent = filtered.length + (filtered.length === 1 ? " product" : " products");

    if (!pageProducts.length) {
      rowsElement.innerHTML = "<tr><td colspan='7' class='product-empty'>No products match your search or filters.</td></tr>";
    } else {
      rowsElement.innerHTML = pageProducts.map(product => {
        const stock = stockState(product);
        const status = product.is_active
          ? "<span class='product-status " + stock.className + "'>" + stock.label + "</span>"
          : "<span class='product-status archived'>Archived</span>";
        const actions = canManageProducts
          ? "<div class='product-row-actions'><button type='button' class='product-action-btn view' data-product-view='" + product.id + "'>View</button><button type='button' class='product-action-btn edit' data-product-edit='" + product.id + "'>Edit</button>" +
            (product.is_active
              ? "<button type='button' class='product-action-btn archive' data-product-archive='" + product.id + "'>Archive</button>"
              : "<button type='button' class='product-action-btn restore' data-product-restore='" + product.id + "'>Restore</button>") +
            "</div>"
          : "<button type='button' class='product-action-btn view' data-product-view='" + product.id + "'>View</button>";
        return "<tr>" +
          "<td><span class='product-code'>" + safeText(product.product_code) + "</span></td>" +
          "<td><span class='product-name'>" + safeText(product.product_name) + "</span></td>" +
          "<td>" + safeText(product.category || "—") + "</td>" +
          "<td class='product-price'>" + money(product.price) + "</td>" +
          "<td>" + (product.stock_quantity === null || product.stock_quantity === undefined || product.stock_quantity === "" ? "—" : Number(product.stock_quantity).toLocaleString("en-PH")) + " " + safeText(product.unit || "—") + "</td>" +
          "<td>" + status + "</td><td>" + actions + "</td></tr>";
      }).join("");
    }

    paginationElement.innerHTML =
      "<span>Showing " + (filtered.length ? start + 1 : 0) + "–" + Math.min(start + pageProducts.length, filtered.length) + " of " + filtered.length + "</span>" +
      "<div class='product-page-buttons'><button type='button' data-product-page='" + (currentPage - 1) + "' " + (currentPage <= 1 ? "disabled" : "") + ">Previous</button>" +
      "<span>Page " + currentPage + " of " + pageCount + "</span>" +
      "<button type='button' data-product-page='" + (currentPage + 1) + "' " + (currentPage >= pageCount ? "disabled" : "") + ">Next</button></div>";

    paginationElement.querySelectorAll("[data-product-page]").forEach(button => {
      button.addEventListener("click", () => {
        currentPage = Number(button.dataset.productPage);
        renderRows();
      });
    });
    rowsElement.querySelectorAll("[data-product-view]").forEach(button => {
      button.addEventListener("click", () => openProductDetails(products.find(item => item.id === button.dataset.productView)));
    });
    rowsElement.querySelectorAll("[data-product-edit]").forEach(button => {
      button.addEventListener("click", () => openProductForm(products.find(item => item.id === button.dataset.productEdit)));
    });
    rowsElement.querySelectorAll("[data-product-archive]").forEach(button => {
      button.addEventListener("click", () => archiveProduct(products.find(item => item.id === button.dataset.productArchive)));
    });
    rowsElement.querySelectorAll("[data-product-restore]").forEach(button => {
      button.addEventListener("click", () => restoreProduct(products.find(item => item.id === button.dataset.productRestore)));
    });
  }

  async function loadProducts() {
    rowsElement.innerHTML = "<tr><td colspan='7'>Loading products...</td></tr>";
    const { data, error } = await supabase.from("products")
      .select("id, organization_id, product_code, product_name, category, description, price, stock_quantity, unit, image_url, is_active, created_at, updated_at")
      .eq("organization_id", ORG_ID)
      .order("created_at", { ascending: false });
    if (error) throw error;
    products = data || [];
    const selectedProduct = productFilter.value;
    const selectedCategory = categoryFilter.value;
    const categories = [...new Set(products.map(product => product.category).filter(Boolean))].sort();
    productFilter.innerHTML = "<option value='all'>Product: All Products</option>" +
      [...products].sort((a,b) => String(a.product_name || "").localeCompare(String(b.product_name || ""))).map(product =>
        "<option value='" + safeText(product.id) + "'>" + safeText(product.product_name || "Unnamed product") + "</option>"
      ).join("");
    categoryFilter.innerHTML = "<option value='all'>Category: All Categories</option>" +
      categories.map(category => "<option value='" + safeText(category) + "'>" + safeText(category) + "</option>").join("");
    if ([...productFilter.options].some(option => option.value === selectedProduct)) productFilter.value = selectedProduct;
    if ([...categoryFilter.options].some(option => option.value === selectedCategory)) categoryFilter.value = selectedCategory;
    renderRows();
  }

  async function checkProductPermissions() {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) return false;
      const [profileResult, membershipResult] = await Promise.all([
        supabase.from("profiles").select("role").eq("id", userData.user.id).maybeSingle(),
        supabase.from("organization_memberships").select("role,status")
          .eq("organization_id", ORG_ID).eq("user_id", userData.user.id).eq("status", "active").maybeSingle()
      ]);
      if (profileResult.error) throw profileResult.error;
      if (membershipResult.error) throw membershipResult.error;
      return profileResult.data?.role === "super_admin" ||
        membershipResult.data?.role === "org_admin";
    } catch (error) {
      console.warn("Could not verify product management permissions:", error);
      return false;
    }
  }

  function closeProductModal(modal = document.querySelector(".product-modal")) {
    if (modal && modal.classList.contains("product-modal")) modal.remove();
  }

  function bindProductModalClose(modal) {
    modal.querySelectorAll(".product-modal-close").forEach(button => {
      button.type = "button";
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        closeProductModal(modal);
      });
    });
    modal.addEventListener("click", event => {
      if (event.target === modal) {
        event.preventDefault();
        closeProductModal(modal);
      }
    });
    modal.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeProductModal(modal);
      }
    });
  }

  function openProductDetails(product) {
    if (!product) return;
    closeProductModal();
    const modal = document.createElement("div");
    modal.className = "product-modal";
    modal.innerHTML =
      "<section class='product-modal-panel' role='dialog' aria-modal='true' aria-labelledby='productDetailsTitle'>" +
      "<div class='product-modal-heading'><div><span class='reports-kicker'>PRODUCT DETAILS</span><h3 id='productDetailsTitle'>" + safeText(product.product_name) + "</h3></div><button type='button' class='product-modal-close' aria-label='Close'>×</button></div>" +
      "<div class='product-details-grid'>" +
      "<div><small>Product ID</small><strong>" + safeText(product.product_code) + "</strong></div>" +
      "<div><small>Category</small><strong>" + safeText(product.category || "—") + "</strong></div>" +
      "<div><small>Price</small><strong>" + money(product.price) + "</strong></div>" +
      "<div><small>Stock</small><strong>" + (product.stock_quantity === null || product.stock_quantity === undefined || product.stock_quantity === "" ? "—" : Number(product.stock_quantity)) + " " + safeText(product.unit || "—") + "</strong></div>" +
      "<div><small>Catalog Status</small><strong>" + (product.is_active ? "Active" : "Archived") + "</strong></div>" +
      "<div><small>Stock Status</small><strong>" + stockState(product).label + "</strong></div>" +
      "<div class='wide'><small>Description</small><p>" + safeText(product.description || "—") + "</p></div>" +
      "</div><div class='product-modal-footer'><button type='button' class='product-secondary-btn product-modal-close'>Close</button></div></section>";
    content.appendChild(modal);
    bindProductModalClose(modal);
  }

  function generateNextProductCode() {
    const usedCodes = new Set(products.map(item => String(item.product_code || "").trim().toUpperCase()));
    let next = products.reduce((highest, item) => {
      const match = String(item.product_code || "").trim().match(/^FS-(\d+)$/i);
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0) + 1;
    let candidate = "FS-" + String(next).padStart(3, "0");
    while (usedCodes.has(candidate.toUpperCase())) {
      next += 1;
      candidate = "FS-" + String(next).padStart(3, "0");
    }
    return candidate;
  }

  function openProductForm(product) {
    if (!canManageProducts) {
      notify("Only organization administrators can manage products.");
      return;
    }
    closeProductModal();
    const editing = Boolean(product);
    const unitChoices = ["piece", "pair", "set", "pack", "box", "bag", "sack", "bottle", "can", "roll", "bundle", "bale", "meter", "kilogram", "gram", "liter", "milliliter", "gallon", "sheet", "length"];
    const selectedUnit = String(product?.unit || "piece");
    const unitOptions = [...new Set([...unitChoices, selectedUnit])].map(unit =>
      "<option value='" + safeText(unit) + "'" + (unit === selectedUnit ? " selected" : "") + ">" + safeText(unit) + "</option>"
    ).join("");
    const modal = document.createElement("div");
    modal.className = "product-modal";
    modal.innerHTML =
      "<section class='product-modal-panel product-form-panel' role='dialog' aria-modal='true' aria-labelledby='productFormTitle'>" +
      "<div class='product-modal-heading'><div><span class='reports-kicker'>" + (editing ? "EDIT PRODUCT" : "NEW PRODUCT") + "</span><h3 id='productFormTitle'>" + (editing ? "Edit Product" : "Add Product") + "</h3><p>Maintain product information for your catalog</p></div><button type='button' class='product-modal-close' aria-label='Close'>×</button></div>" +
      "<form id='productForm' class='product-form'>" +
      "<label>Product Code<input name='product_code' required maxlength='40' readonly aria-readonly='true' value='" + safeText(product?.product_code || generateNextProductCode()) + "'><small>Generated automatically. Product codes cannot be edited.</small></label>" +
      "<label>Product Name<input name='product_name' required maxlength='160' placeholder='Enter product name' value='" + safeText(product?.product_name || "") + "'></label>" +
      "<label>Category<select name='category' required><option value=''>Select a category</option>" + [...new Set(products.map(item => item.category).filter(Boolean))].sort().map(category => "<option value='" + safeText(category) + "'" + (product?.category === category ? " selected" : "") + ">" + safeText(category) + "</option>").join("") + "</select></label>" +
      "<label>Description<textarea name='description' rows='3' maxlength='1000' placeholder='Optional product description'>" + safeText(product?.description || "") + "</textarea></label>" +
      "<div class='product-form-two'><label>Price (PHP)<input name='price' type='number' min='0' step='0.01' required value='" + (product ? Number(product.price || 0) : "") + "' placeholder='0.00'></label>" +
      "<label>Unit<select name='unit' required><option value=''>Select unit</option>" + unitOptions + "</select></label></div>" +
      (editing
        ? "<label>Current Stock<input type='number' value='" + Number(product.stock_quantity || 0) + "' readonly><small>Use Inventory Management to record stock-in or stock-out.</small></label>"
        : "<label>Opening Stock<input name='stock_quantity' type='number' min='0' step='1' required value='0'><small>Initial stock for this new product.</small></label>") +
      "<label>Image URL (optional)<input name='image_url' type='url' maxlength='2000' value='" + safeText(product?.image_url || "") + "' placeholder='https://...'></label>" +
      "<div class='product-modal-footer'><button type='button' class='product-secondary-btn product-modal-close'>Cancel</button><button type='submit' class='product-primary-btn' id='productSaveBtn'>" + (editing ? "Save Changes" : "Add Product") + "</button></div></form></section>";
    content.appendChild(modal);
    bindProductModalClose(modal);
    modal.querySelector("#productForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = new FormData(form);
      const code = String(values.get("product_code") || "").trim();
      const name = String(values.get("product_name") || "").trim();
      const category = String(values.get("category") || "").trim();
      const price = Number(values.get("price"));
      const unit = String(values.get("unit") || "").trim();
      const stock = editing ? Number(product.stock_quantity || 0) : Number(values.get("stock_quantity"));
      if (!code || !name || !category || !unit || !Number.isFinite(price) || price < 0 ||
          !Number.isInteger(stock) || stock < 0) {
        notify("Please complete the required fields with valid price and stock values.");
        return;
      }
      const duplicate = products.find(item => item.product_code.toLowerCase() === code.toLowerCase() && item.id !== product?.id);
      if (duplicate) {
        notify("That product code is already in use. Please choose another code.");
        return;
      }
      const saveButton = document.getElementById("productSaveBtn");
      saveButton.disabled = true;
      saveButton.textContent = "Saving...";
      const payload = {
        organization_id: ORG_ID,
        product_code: code,
        product_name: name,
        category: category,
        description: String(values.get("description") || "").trim() || null,
        price: price,
        unit: unit,
        image_url: String(values.get("image_url") || "").trim() || null,
        is_active: product ? product.is_active : true
      };
      if (!editing) payload.stock_quantity = stock;
      try {
        let result;
        if (editing) {
          result = await supabase.from("products").update(payload)
            .eq("id", product.id).eq("organization_id", ORG_ID).select("id").single();
        } else {
          result = await supabase.from("products").insert(payload).select("id").single();
        }
        if (result.error) throw result.error;
        closeProductModal();
        notify(editing ? "Product updated successfully." : "Product added successfully.");
        await loadProducts();
      } catch (error) {
        console.error("Product save failed:", error);
        notify("Unable to save product: " + (error.message || "Check your permissions and try again."));
      } finally {
        if (saveButton.isConnected) {
          saveButton.disabled = false;
          saveButton.textContent = editing ? "Save Changes" : "Add Product";
        }
      }
    });
  }

  async function archiveProduct(product) {
    if (!product || !canManageProducts) return;
    if (!confirm("Archive " + product.product_name + "? It will no longer appear in the customer product catalog. You can restore it later.")) return;
    const { error } = await supabase.from("products").update({ is_active: false })
      .eq("id", product.id).eq("organization_id", ORG_ID);
    if (error) {
      notify("Unable to archive product: " + error.message);
      return;
    }
    notify("Product archived. It can be restored from the Archived filter.");
    await loadProducts();
    refreshAdminNotifications();
  }

  async function restoreProduct(product) {
    if (!product || !canManageProducts) return;
    const { error } = await supabase.from("products").update({ is_active: true })
      .eq("id", product.id).eq("organization_id", ORG_ID);
    if (error) {
      notify("Unable to restore product: " + error.message);
      return;
    }
    notify("Product restored to the active catalog.");
    await loadProducts();
    refreshAdminNotifications();
  }

  document.getElementById("productAddBtn").addEventListener("click", () => openProductForm(null));
  searchInput.addEventListener("input", () => { currentPage = 1; renderRows(); });
  productFilter.addEventListener("change", () => { currentPage = 1; renderRows(); });
  categoryFilter.addEventListener("change", () => { currentPage = 1; renderRows(); });
  statusFilter.addEventListener("change", () => { currentPage = 1; renderRows(); });

  try {
    canManageProducts = await checkProductPermissions();
    if (!canManageProducts) {
      document.getElementById("productAddBtn").disabled = true;
      document.getElementById("productAddBtn").title = "Organization administrator access required";
    }
    await loadProducts();
  } catch (error) {
    console.error("Product list load failed:", error);
    rowsElement.innerHTML = "<tr><td colspan='7' class='product-empty'>Unable to load products. Please refresh and try again.</td></tr>";
    notify("Unable to load products: " + (error.message || "Unknown error"));
  }
}

async function renderInventoryPage() {
  content.innerHTML =
    "<div class='inventory-bi-heading'><div><span class='reports-kicker'>WAREHOUSE &amp; STOCK OPERATIONS</span><h2>Warehouse &amp; Stock Operations</h2><p>Monitor product quantities and stock availability</p></div><button class='reports-refresh' id='inventoryRefresh'>↻ Refresh Stock</button></div>" +
    "<section class='grid inventory-bi-kpis'>" +
      "<article class='card stat'><div>Total Items</div><strong id='inventoryTotalItems'>—</strong><small>Total quantity across active products</small></article>" +
      "<article class='card stat'><div>In Stock</div><strong id='inventoryAvailableItems'>—</strong><small>Quantity available</small></article>" +
      "<article class='card stat'><div>Low Stock Alerts</div><strong id='inventoryLowAlerts'>—</strong><small>Products need restocking</small></article>" +
      "<article class='card stat'><div>Out of Stock</div><strong id='inventoryOutAlerts'>—</strong><small>Products with zero quantity</small></article>" +
    "</section>" +
    "<div class='inventory-bi-layout'>" +
      "<section class='card inventory-ledger'><div class='inventory-section-heading'><div><h3>Master Stock Ledger</h3><p>Current stock across active product catalog</p></div><span id='inventoryLedgerCount'>— products</span></div>" +
      "<form class='inventory-threshold-form' id='inventoryThresholdForm'><label for='inventoryThresholdInput'>Low-stock alert threshold</label><div class='inventory-threshold-controls'><input id='inventoryThresholdInput' type='number' min='1' max='100000' step='1' value='10' required><button type='submit' id='inventoryThresholdSave'>Save Threshold</button></div><small id='inventoryThresholdHelp'>Products with stock at or below this quantity are marked low stock.</small></form><div class='inventory-ledger-tools'><input id='inventorySearch' type='search' placeholder='Search product or SKU...' aria-label='Search products'><select id='inventoryFilter' aria-label='Filter stock status'><option value='all'>All Stock Status</option><option value='in'>In Stock</option><option value='low'>Low Stock</option><option value='out'>Out of Stock</option></select></div>" +
      "<div class='tablewrap'><table><thead><tr><th>PROD ID</th><th>PRODUCT NAME</th><th>CATEGORY</th><th>STOCK</th><th>STATUS</th></tr></thead><tbody id='inventoryRows'><tr><td colspan='5'>Loading stock ledger...</td></tr></tbody></table></div>" +
      "<p class='inventory-ledger-note'>Stock quantities shown here are read directly from your live products table.</p></section>" +
      "<aside class='inventory-adjust-column'><section class='card inventory-stock-link'><button type='button' id='inventoryStockView'>View Stock-In / Stock-Out</button></section>" +
      "<section class='card inventory-adjust-card'><div class='inventory-section-heading'><div><h3>Quick Stock Adjustment</h3><p>Prepare an inventory movement</p></div></div>" +
      "<form id='inventoryAdjustForm'><label>Target Product<select id='inventoryAdjustProduct' required><option value=''>Select a product</option></select></label>" +
      "<label>Adjustment Operation<select id='inventoryAdjustOperation' required><option value='in'>Stock In (Restock)</option><option value='out'>Stock Out (Remove)</option></select></label>" +
      "<label>Quantity to Adjust<input id='inventoryAdjustQuantity' type='number' min='1' step='1' placeholder='Enter quantity' required></label>" +
      "<label>Reason Code<select id='inventoryAdjustReason' required><option value=''>Select reason</option><option>Purchase / Restock Delivery</option><option>Damage / Expired</option><option>Return to Supplier</option><option>Correction / Physical Count</option><option>Other</option></select></label>" +
      "<label>Reference Number / PO<input id='inventoryAdjustReference' type='text' maxlength='80' placeholder='e.g. PO-2026-102'></label>" +
      "<label>Log Notes<textarea id='inventoryAdjustNotes' rows='3' maxlength='500' placeholder='Describe details about adjustment...'></textarea></label>" +
      "<button class='inventory-adjust-submit' type='submit'>Apply Adjustment</button><p class='inventory-adjust-safety'>Each saved adjustment updates stock and creates a movement record in one database transaction.</p></form></section></aside>" +
    "</div>";

  content.innerHTML +=
    "<section class='card inventory-history-card' id='inventoryMovementHistory' hidden><div class='inventory-section-heading'><div><h3>Stock-In / Stock-Out History</h3><p>Latest 100 recorded stock movements</p></div><div class='inventory-history-actions'><button class='reports-refresh' id='inventoryExportHistory'>Export CSV</button><button class='reports-refresh' id='inventoryHistoryRefresh'>↻ Refresh History</button></div></div>" +
    "<div class='inventory-history-filters'><label>Movement Type<select id='inventoryMovementType'><option value='all'>All Movements</option><option value='stock_in'>Stock In</option><option value='stock_out'>Stock Out</option><option value='order_deduction'>Customer Orders</option><option value='order_return'>Order Returns</option></select></label><label>From Date<input id='inventoryMovementFrom' type='date'></label><label>To Date<input id='inventoryMovementTo' type='date'></label><button class='reports-refresh' id='inventoryClearMovementFilters'>Clear Filters</button></div>" +
    "<div class='inventory-history-results' id='inventoryHistoryResults'>Showing latest 100 movements</div>" +
    "<div class='tablewrap'><table><thead><tr><th>DATE</th><th>PRODUCT</th><th>MOVEMENT</th><th>QUANTITY</th><th>STOCK BEFORE → AFTER</th><th>REASON / REFERENCE</th></tr></thead><tbody id='inventoryHistoryRows'><tr><td colspan='6'>Open history to load movements.</td></tr></tbody></table></div></section>";

  const refreshButton = document.getElementById("inventoryRefresh");
  const searchInput = document.getElementById("inventorySearch");
  const filterSelect = document.getElementById("inventoryFilter");
  const productSelect = document.getElementById("inventoryAdjustProduct");
  let products = [];

  const stockType = product => {
    const qty = Number(product.stock_quantity || 0);
    return qty <= 0 ? "out" : qty <= lowStockThreshold ? "low" : "in";
  };
  const statusLabel = type => type === "out" ? "Out of Stock" : type === "low" ? "Low Stock" : "In Stock";

  function drawInventoryRows() {
    const query = searchInput.value.trim().toLowerCase();
    const filter = filterSelect.value;
    const filtered = products.filter(product => {
      const matchesQuery = (product.product_name || "").toLowerCase().includes(query) ||
        (product.product_code || "").toLowerCase().includes(query);
      return matchesQuery && (filter === "all" || stockType(product) === filter);
    });
    document.getElementById("inventoryLedgerCount").textContent = filtered.length + " products";
    document.getElementById("inventoryRows").innerHTML = filtered.length
      ? filtered.map(product => {
          const type = stockType(product);
          const qty = Number(product.stock_quantity || 0);
          return "<tr class='inventory-ledger-row " + type + "'><td>" + safeText(product.product_code || "—") +
            "</td><td><strong>" + safeText(product.product_name || "Unnamed product") + "</strong></td><td>" +
            safeText(product.category || product.unit || "—") + "</td><td><strong>" + qty.toLocaleString("en-PH") +
            " " + safeText(product.unit || "—") + "</strong></td><td><span class='inventory-status " + type + "'>" +
            statusLabel(type) + "</span></td></tr>";
        }).join("")
      : "<tr><td colspan='5'>No products match your search.</td></tr>";
  }

  async function loadInventory() {
    refreshButton.disabled = true;
    refreshButton.textContent = "Loading...";
    try {
      const { data: inventorySettings, error: settingsError } = await supabase
        .from("organization_inventory_settings")
        .select("low_stock_threshold")
        .eq("organization_id", ORG_ID)
        .maybeSingle();
      if (settingsError) throw settingsError;
      lowStockThreshold = Number(inventorySettings?.low_stock_threshold ?? 10);
      document.getElementById("inventoryThresholdInput").value = String(lowStockThreshold);
      products = await fetchDashboardProducts();
      const totalItems = products.reduce((sum, product) => sum + Math.max(0, Number(product.stock_quantity || 0)), 0);
      const availableItems = products.filter(product => stockType(product) === "in")
        .reduce((sum, product) => sum + Number(product.stock_quantity || 0), 0);
      const low = products.filter(product => stockType(product) === "low").length;
      const out = products.filter(product => stockType(product) === "out").length;
      document.getElementById("inventoryTotalItems").textContent = totalItems.toLocaleString("en-PH");
      document.getElementById("inventoryAvailableItems").textContent = availableItems.toLocaleString("en-PH");
      document.getElementById("inventoryLowAlerts").textContent = low.toLocaleString("en-PH") + " items";
      document.getElementById("inventoryOutAlerts").textContent = out.toLocaleString("en-PH") + " items";
      productSelect.innerHTML = "<option value=''>Select a product</option>" + products.map(product =>
        "<option value='" + safeText(product.id) + "'>" + safeText((product.product_code || "SKU") + " — " + (product.product_name || "Product")) + "</option>"
      ).join("");
      drawInventoryRows();
    } catch (error) {
      console.error("Inventory loading error:", error);
      document.getElementById("inventoryRows").innerHTML =
        "<tr><td colspan='5'>Unable to load inventory. Please refresh or check your connection.</td></tr>";
      notify("Unable to load inventory: " + (error.message || "Unknown error"));
    } finally {
      refreshButton.disabled = false;
      refreshButton.textContent = "↻ Refresh Stock";
    }
  }

  document.getElementById("inventoryThresholdForm").addEventListener("submit", async event => {
    event.preventDefault();
    const input = document.getElementById("inventoryThresholdInput");
    const saveButton = document.getElementById("inventoryThresholdSave");
    const threshold = Number(input.value);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100000) {
      notify("Enter a whole-number threshold from 1 to 100000.");
      return;
    }
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const { error } = await supabase.from("organization_inventory_settings").upsert({
        organization_id: ORG_ID,
        low_stock_threshold: threshold,
        updated_at: new Date().toISOString(),
        updated_by: userData.user?.id || null
      }, { onConflict: "organization_id" });
      if (error) throw error;
      lowStockThreshold = threshold;
      await loadInventory();
      notify("Low-stock threshold saved: " + threshold + " units.");
    } catch (error) {
      console.error("Low-stock threshold save error:", error);
      notify("Unable to save threshold: " + (error.message || "Unknown error"));
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Save Threshold";
    }
  });

  searchInput.addEventListener("input", drawInventoryRows);
  filterSelect.addEventListener("change", drawInventoryRows);
  refreshButton.onclick = loadInventory;
  const historyPanel = document.getElementById("inventoryMovementHistory");
  const historyRows = document.getElementById("inventoryHistoryRows");
  const historyButton = document.getElementById("inventoryStockView");
  const historyRefresh = document.getElementById("inventoryHistoryRefresh");

  let loadedMovements = [];

  function renderMovementRows() {
    const type = document.getElementById("inventoryMovementType").value;
    const fromDate = document.getElementById("inventoryMovementFrom").value;
    const toDate = document.getElementById("inventoryMovementTo").value;
    const fromTime = fromDate ? new Date(fromDate + "T00:00:00").getTime() : null;
    const toTime = toDate ? new Date(toDate + "T23:59:59.999").getTime() : null;
    const filtered = loadedMovements.filter(movement => {
      const time = new Date(movement.created_at).getTime();
      return (type === "all" || movement.movement_type === type) &&
        (fromTime === null || time >= fromTime) &&
        (toTime === null || time <= toTime);
    });
    document.getElementById("inventoryHistoryResults").textContent =
      "Showing " + filtered.length + " of " + loadedMovements.length + " loaded movements";
    historyRows.innerHTML = filtered.length ? filtered.map(movement => {
      const product = Array.isArray(movement.product) ? movement.product[0] : movement.product;
      const change = Number(movement.quantity_change || 0);
      const labels = { stock_in: "Stock In", stock_out: "Stock Out", order_deduction: "Customer Order", order_return: "Order Return" };
      const reference = [movement.reason_code, movement.reference_number].filter(Boolean).join(" · ");
      const note = movement.notes ? "<small class='inventory-history-note'>" + safeText(movement.notes) + "</small>" : "";
      return "<tr><td>" + safeText(new Date(movement.created_at).toLocaleString("en-PH")) +
        "</td><td><strong>" + safeText(product?.product_name || movement.product_name_snapshot || "Product") + "</strong><small class='inventory-history-note'>" +
        safeText(product?.product_code || movement.product_code_snapshot || "") + "</small></td><td>" + safeText(labels[movement.movement_type] || movement.movement_type) +
        "</td><td><strong class='" + (change > 0 ? "inventory-change-positive" : "inventory-change-negative") + "'>" +
        (change > 0 ? "+" : "") + change.toLocaleString("en-PH") + " " + safeText(product?.unit || movement.unit_snapshot || "Unit") +
        "</strong></td><td>" + Number(movement.stock_before).toLocaleString("en-PH") + " → " +
        Number(movement.stock_after).toLocaleString("en-PH") + "</td><td>" + safeText(reference || "—") + note + "</td></tr>";
    }).join("") : "<tr><td colspan='6'>No movements match these filters.</td></tr>";
  }

  async function loadMovementHistory() {
    historyRefresh.disabled = true;
    historyRefresh.textContent = "Loading...";
    historyRows.innerHTML = "<tr><td colspan='6'>Loading stock movement history...</td></tr>";
    try {
      const { data, error } = await supabase
        .from("inventory_stock_movements")
        .select("id, movement_type, quantity, quantity_change, stock_before, stock_after, reason_code, reference_number, notes, product_name_snapshot, product_code_snapshot, unit_snapshot, created_at, product:products(product_code,product_name,unit)")
        .eq("organization_id", ORG_ID)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      loadedMovements = data || [];
      renderMovementRows();
    } catch (error) {
      console.error("Stock movement history error:", error);
      historyRows.innerHTML = "<tr><td colspan='6'>Unable to load stock movement history.</td></tr>";
      notify("Unable to load stock history: " + (error.message || "Unknown error"));
    } finally {
      historyRefresh.disabled = false;
      historyRefresh.textContent = "↻ Refresh History";
    }
  }

  ["inventoryMovementType", "inventoryMovementFrom", "inventoryMovementTo"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderMovementRows);
  });
  document.getElementById("inventoryClearMovementFilters").onclick = () => {
    document.getElementById("inventoryMovementType").value = "all";
    document.getElementById("inventoryMovementFrom").value = "";
    document.getElementById("inventoryMovementTo").value = "";
    renderMovementRows();
  };
  document.getElementById("inventoryExportHistory").onclick = () => {
    const type = document.getElementById("inventoryMovementType").value;
    const fromDate = document.getElementById("inventoryMovementFrom").value;
    const toDate = document.getElementById("inventoryMovementTo").value;
    const fromTime = fromDate ? new Date(fromDate + "T00:00:00").getTime() : null;
    const toTime = toDate ? new Date(toDate + "T23:59:59.999").getTime() : null;
    const rows = loadedMovements.filter(movement => {
      const time = new Date(movement.created_at).getTime();
      return (type === "all" || movement.movement_type === type) &&
        (fromTime === null || time >= fromTime) &&
        (toTime === null || time <= toTime);
    });
    const csvCell = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const headings = ["Date","Product Code","Product Name","Movement Type","Quantity Change","Stock Before","Stock After","Reason","Reference","Notes"];
    const csv = "\uFEFF" + [headings, ...rows.map(movement => {
      const product = Array.isArray(movement.product) ? movement.product[0] : movement.product;
      return [movement.created_at,product?.product_code || movement.product_code_snapshot,product?.product_name || movement.product_name_snapshot,movement.movement_type,
        movement.quantity_change,movement.stock_before,movement.stock_after,movement.reason_code,
        movement.reference_number,movement.notes];
    })].map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "inventory-stock-movements-" + new Date().toISOString().slice(0,10) + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Stock movement CSV exported.");
  };

  historyButton.onclick = async () => {
    historyPanel.hidden = !historyPanel.hidden;
    historyButton.textContent = historyPanel.hidden ? "View Stock-In / Stock-Out" : "Hide Stock-In / Stock-Out";
    if (!historyPanel.hidden) await loadMovementHistory();
  };
  historyRefresh.onclick = loadMovementHistory;

  document.getElementById("inventoryAdjustForm").addEventListener("submit", async event => {
    event.preventDefault();
    const productId = productSelect.value;
    const product = products.find(item => item.id === productId);
    const quantity = Number(document.getElementById("inventoryAdjustQuantity").value);
    const operation = document.getElementById("inventoryAdjustOperation").value;
    const reason = document.getElementById("inventoryAdjustReason").value;
    const reference = document.getElementById("inventoryAdjustReference").value.trim();
    const notes = document.getElementById("inventoryAdjustNotes").value.trim();
    const submit = document.getElementById("inventoryAdjustForm").querySelector("[type='submit']");

    if (!product || !Number.isInteger(quantity) || quantity < 1 || !reason) {
      notify("Select a product, valid whole-number quantity, and reason.");
      return;
    }
    if (operation === "out" && quantity > Number(product.stock_quantity || 0)) {
      notify("Stock-Out quantity cannot exceed available stock.");
      return;
    }

    submit.disabled = true;
    submit.textContent = "Saving Adjustment...";
    try {
      const { data, error } = await supabase.rpc("adjust_inventory_stock", {
        p_product_id: productId,
        p_operation: operation,
        p_quantity: quantity,
        p_reason_code: reason,
        p_reference_number: reference || null,
        p_notes: notes || null
      });
      if (error) throw error;
      event.target.reset();
      notify("Stock adjustment saved. New quantity: " + Number(data).toLocaleString("en-PH") + " " + (product.unit || "—"));
      await loadInventory();
      refreshAdminNotifications();
      if (!historyPanel.hidden) await loadMovementHistory();
    } catch (error) {
      console.error("Stock adjustment error:", error);
      notify("Unable to save stock adjustment: " + (error.message || "Unknown error"));
    } finally {
      submit.disabled = false;
      submit.textContent = "Apply Adjustment";
    }
  });
  await loadInventory();
}

document.querySelectorAll(".nav").forEach((nav) => {
    nav.classList.toggle("active", nav.dataset.page === page);
  });

  title.textContent = labels[page];

  if (page === "dashboard") {
    if (!options.fromLocation && location.hash) location.hash = "";
    content.innerHTML = dashboardMarkup;
    const roleElement = document.getElementById("organizationCardRole");
    if (roleElement) roleElement.textContent = dashboardOrganizationRole;
    document.getElementById("sidebar").classList.remove("open");
    bindDashboardControls();
    runAdminPageLoad(() => refreshDashboardData({ notifySuccess: false }), page);
    return;
  }

  if (page === "products") {
    runAdminPageLoad(renderProductsPage, page);
    return;
  }

  if (page === "inventory") {
    location.hash = "inventory";
    document.getElementById("sidebar").classList.remove("open");
    runAdminPageLoad(renderInventoryPage, page);
    return;
  }

  if (page === "reports") {
    location.hash = "reports";
    document.getElementById("sidebar").classList.remove("open");
    runAdminPageLoad(renderReportsPage, page);
    return;
  }

  if (page === "transactions") {
    location.hash = "transactions";
    document.getElementById("sidebar").classList.remove("open");
    selectedCustomerId = null;
    selectedOrderId = null;
    runAdminPageLoad(loadTransactionsPage, page);
    return;
  }

  if (page === "suppliers") {
    runAdminPageLoad(renderSuppliersPage, page);
    return;
  }

  if (page === "purchasing") {
    runAdminPageLoad(renderPurchasingPage, page);
    return;
  }

  if (page === "users") {
    runAdminPageLoad(renderOrgAUsersPage, page);
    return;
  }

  if (page === "settings") {
    runAdminPageLoad(renderSettingsPage, page);
    return;
  }

  if (page === "customers") {
    location.hash = "customers";

    document.getElementById("sidebar").classList.remove("open");

    runAdminPageLoad(loadOrganizationCustomerManagement, page);
    return;
  }

  runAdminPageLoad(() => {
  content.innerHTML = `
    <section class="card" style="padding:65px 20px;text-align:center">
      <div style="font-size:38px;color:#2d6a4f">♧</div>

      <h2 style="font:700 21px Outfit;color:#1b4332">
        ${labels[page]}
      </h2>

      <p style="color:#85877e;font-size:12px">
        This section is planned for the next development step.
        Database records and actions are not connected yet.
      </p>

      <button class="soft" id="back">
        ← Back to dashboard
      </button>
    </section>
  `;

  document.getElementById("back").onclick = () => {
    navigate("dashboard", { refreshIfCurrent: true });
  };

  location.hash = page;

  document.getElementById("sidebar").classList.remove("open");
  }, page);
}

document.querySelectorAll(".nav").forEach((nav) => {
  nav.addEventListener("click", () => {
    navigate(nav.dataset.page, { refreshIfCurrent: true });
  });
});

content.addEventListener("click", (event) => {
  const button = event.target.closest("[data-goto]");
  if (!button || !content.contains(button)) return;
  navigate(button.dataset.goto, { refreshIfCurrent: true });
});

document.getElementById("menu").onclick = () => {
  document.getElementById("sidebar").classList.toggle("open");
};



async function renderReportsPage() {
  content.innerHTML =
    "<div class='reports-heading'><div><span class='reports-kicker'>BUSINESS INTELLIGENCE</span><h2>Business Intelligence &amp; Product Sales</h2><p>Live performance overview for Farm Supplies &amp; Equipment</p><p class='sales-scope-note' role='note'>Sales figures combine paid online orders and completed POS sales.</p></div><button class='reports-export' id='reportExport'>Export Report ↓</button></div>" +
    "<nav class='reports-tabs'><button class='reports-tab active' data-report-tab='sales'>Sales Reports</button><button class='reports-tab' data-report-tab='inventory'>Inventory Reports</button><button class='reports-tab' data-report-tab='products'>Product Performance</button><button class='reports-tab' data-report-tab='customers'>Customer Insights</button><button class='reports-tab' data-report-tab='purchasing'>Purchasing Reports</button><button class='reports-tab' data-report-tab='audit'>Audit Trail</button><button class='reports-tab' data-report-tab='historical-records'>Historical Reports</button></nav>" +
    "<section class='grid reports-kpis' style='grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:16px'>" +
      "<article class='card stat'><div>Paid Sales <span class='ico green'>₱</span></div><strong id='reportPaidSales'>Loading...</strong><small>Paid, non-cancelled orders</small></article>" +
      "<article class='card stat'><div>Orders <span class='ico blue'>▤</span></div><strong id='reportOrderCount'>—</strong><small>Orders in selected period</small></article>" +
      "<article class='card stat'><div>Average Order Value <span class='ico gold'>↗</span></div><strong id='reportAverageOrder'>—</strong><small>Paid sales per paid order</small></article>" +
      "<article class='card stat reports-top-performer'><div>Top Performer <span class='ico green'>★</span></div><strong id='reportTopProduct'>Loading...</strong><small id='reportTopProductSales'>Highest sales by product</small></article>" +
    "</section>" +
    "<section class='card panel reports-panel' data-report-panel='sales' style='margin-bottom:16px'>" +
      "<div class='panelhead'><div><h3>Monthly Sales Report</h3><p>Paid order totals by month</p></div>" +
      "<select id='reportPeriod'><option value='6'>Last 6 months</option><option value='12'>Last 12 months</option></select></div>" +
      "<div class='reports-sales-chart' id='reportSalesChart'></div><div class='tablewrap'><table><thead><tr><th>MONTH</th><th>ORDERS</th><th>PAID SALES</th></tr></thead><tbody id='reportSalesRows'><tr><td colspan='3'>Loading report...</td></tr></tbody></table></div>" +
    "</section>" +
    "<section class='card panel reports-panel' data-report-panel='inventory'>" +
      "<div class='panelhead'><div><h3>Inventory &amp; Reorder Report</h3><p>Active products at or below the low-stock threshold</p></div><span class='count' id='reportStockCount'>—</span></div>" +
      "<div class='tablewrap'><table><thead><tr><th>PRODUCT</th><th>SKU</th><th>STOCK</th><th>UNIT</th><th>STOCK VALUE</th></tr></thead><tbody id='reportStockRows'><tr><td colspan='5'>Loading inventory...</td></tr></tbody></table></div>" +
    "</section>" +
    "<section class='card panel reports-panel' data-report-panel='products' hidden><div class='panelhead'><div><h3>Product Performance</h3><p>Top products by paid sales revenue in the selected period</p></div></div><div class='tablewrap'><table><thead><tr><th>PRODUCT</th><th>SKU</th><th>UNITS SOLD</th><th>SALES REVENUE</th></tr></thead><tbody id='reportProductRows'></tbody></table></div></section>" +
    "<section class='card panel reports-panel' data-report-panel='customers' hidden><div class='panelhead'><div><h3>Customer Insights</h3><p>Order activity in the selected period, grouped by customer name</p></div></div><div class='tablewrap'><table><thead><tr><th>CUSTOMER</th><th>ORDERS</th><th>ORDER TOTAL</th><th>PAID SALES</th></tr></thead><tbody id='reportCustomerRows'></tbody></table></div></section>" +
    "<section class='card panel reports-panel' data-report-panel='purchasing' hidden>" +
      "<div class='panelhead'><div><h3>Purchasing Overview</h3><p>Purchase orders, supplier totals, and goods received during the selected period</p></div></div>" +
      "<div class='grid reports-kpis purchasing-report-kpis' style='grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:16px'>" +
      "<article class='card stat'><div>Purchase Orders</div><strong id='reportPurchaseOrderCount'>—</strong></article>" +
      "<article class='card stat'><div>Ordered Value</div><strong id='reportPurchaseOrderedValue'>—</strong></article>" +
      "<article class='card stat'><div>Received Value</div><strong id='reportPurchaseReceivedValue'>—</strong></article>" +
      "<article class='card stat'><div>Outstanding Value</div><strong id='reportPurchaseOutstandingValue'>—</strong></article></div>" +
      "<h3>Purchases by Supplier</h3><div class='tablewrap'><table><thead><tr><th>SUPPLIER</th><th>PO COUNT</th><th>ORDERED VALUE</th><th>RECEIVED VALUE</th></tr></thead><tbody id='reportPurchasesBySupplier'><tr><td colspan='4'>Loading purchasing data...</td></tr></tbody></table></div>" +
      "<h3 style='margin-top:20px'>Ordered and Outstanding Items</h3><div class='tablewrap'><table><thead><tr><th>PRODUCT</th><th>ORDERED</th><th>RECEIVED</th><th>REMAINING</th><th>UNIT COST</th></tr></thead><tbody id='reportPurchasingItems'><tr><td colspan='5'>Loading purchase items...</td></tr></tbody></table></div>" +
    "</section>" +
    "<section class='card panel reports-panel audit-trail-panel' data-report-panel='audit' hidden>" +
      "<div class='panelhead'><div><h3>Organization Activity Log</h3><p>Review recorded changes made across Organization A</p></div><button class='reports-refresh' id='auditRefresh' type='button'>↻ Refresh Activity</button></div>" +
      "<div class='audit-trail-filters'>" +
        "<label>Search activity<input id='auditSearch' type='search' placeholder='Search user, action, record...'></label>" +
        "<label>Action<select id='auditActionFilter'><option value='all'>All actions</option><option value='INSERT'>Created</option><option value='UPDATE'>Updated</option></select></label>" +
        "<label>From<input id='auditFromDate' type='date'></label>" +
        "<label>To<input id='auditToDate' type='date'></label>" +
        "<button class='reports-refresh' id='auditClearFilters' type='button'>Clear Filters</button>" +
      "</div>" +
      "<div class='audit-trail-summary'><span id='auditResultCount'>Loading activity...</span><span>Latest 500 recorded events</span></div>" +
      "<div class='tablewrap'><table class='audit-trail-table'><thead><tr><th>DATE &amp; TIME</th><th>USER</th><th>ACTION</th><th>MODULE</th><th>RECORD</th><th>CHANGE DETAILS</th></tr></thead><tbody id='auditTrailRows'><tr><td colspan='6'>Loading audit history...</td></tr></tbody></table></div>" +
    "</section>" +
    "<section class='card panel reports-panel' data-report-panel='historical-records' hidden><div class='panelhead'><div><h3>Three-Year Historical Reports</h3><p>Separate sample history · January 2024 – December 10, 2026</p></div><div><select id='historyYear'><option value='all'>All years</option><option value='2024'>2024</option><option value='2025'>2025</option><option value='2026'>2026</option></select> <button class='reports-export' id='historyExport' type='button'>Export History CSV ↓</button></div></div><div id='orgAHistoryReportContent'><p>Loading historical records...</p></div></section>" +
    "<button class='soft' id='reportRefresh' style='margin-top:14px'>↻ Refresh Reports</button>";

  const period = document.getElementById("reportPeriod");
  const refresh = document.getElementById("reportRefresh");
  const start = new Date(new Date().getFullYear() - 1, 0, 1);

  try {
    const results = await Promise.all([
      fetchDashboardProducts(),
      fetchDashboardOrders(start),
      supabase.from("organization_inventory_settings")
        .select("low_stock_threshold")
        .eq("organization_id", ORG_ID)
        .maybeSingle(),
      supabase.from("organization_customers")
        .select("auth_user_id, full_name, business_name")
        .eq("organization_id", ORG_ID),
      supabase.from("customer_profiles")
        .select("id, full_name"),
      fetchDashboardPOSSales(start)
    ]);
    if (results[2].error) throw results[2].error;
    if (results[3].error) throw results[3].error;
    if (results[4].error) throw results[4].error;
    const customerDataForReport = results[3].data || [];
    const profileDataForReport = results[4].data || [];
    const posSalesForReport = results[5] || [];
    let purchasingSnapshot = null;
    try {
      purchasingSnapshot = await fetchPurchasingOverviewSnapshot();
    } catch (purchasingError) {
      console.warn('Purchasing report data could not be loaded:', purchasingError);
      const supplierRows = document.getElementById('reportPurchasesBySupplier');
      const itemRows = document.getElementById('reportPurchasingItems');
      if (supplierRows) supplierRows.innerHTML = "<tr><td colspan='4'>Purchasing data could not be loaded. Refresh to try again.</td></tr>";
      if (itemRows) itemRows.innerHTML = "<tr><td colspan='5'>Purchasing data could not be loaded. Refresh to try again.</td></tr>";
    }
    lowStockThreshold = Number(results[2].data?.low_stock_threshold ?? lowStockThreshold);
    const products = results[0] || [];
    const onlineOrders = results[1] || [];
    const posOrders = posSalesForReport.map(sale => ({
      id: "pos:" + sale.id,
      order_number: sale.sale_number,
      customer_id: sale.customer_id,
      customer_name: sale.customer_name,
      total_amount: sale.total_amount,
      order_status: "completed",
      payment_status: "paid",
      created_at: sale.created_at,
      source: "pos"
    }));
    const orders = onlineOrders.concat(posOrders);
    const paid = orders.filter(order =>
      order.payment_status === "paid" &&
      !["cancelled", "rejected"].includes(order.order_status)
    );
    let soldItems = [];
    let soldItemsUnavailable = false;
    if (paid.length) {
      const onlinePaidIds = paid.filter(order => order.source !== "pos").map(order => order.id);
      const [onlineItemsResult, posItemsResult] = await Promise.all([
        onlinePaidIds.length
          ? supabase.from("customer_order_items")
              .select("order_id, product_id, product_name, quantity, subtotal")
              .in("order_id", onlinePaidIds).limit(10000)
          : Promise.resolve({ data: [], error: null }),
        posSalesForReport.length
          ? supabase.from("pos_sale_items")
              .select("sale_id, product_id, product_name, quantity, line_total")
              .in("sale_id", posSalesForReport.map(sale => sale.id)).limit(10000)
          : Promise.resolve({ data: [], error: null })
      ]);
      if (onlineItemsResult.error || posItemsResult.error) {
        console.warn("Top performer report could not load all order/POS items:", onlineItemsResult.error || posItemsResult.error);
        soldItemsUnavailable = true;
      } else {
        soldItems = (onlineItemsResult.data || []).concat(
          (posItemsResult.data || []).map(item => ({
            order_id: "pos:" + item.sale_id,
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: item.quantity,
            subtotal: item.line_total
          }))
        );
      }
    }

    const topName = document.getElementById("reportTopProduct");
    const topSales = document.getElementById("reportTopProductSales");

    function drawMonthlyRows() {
      const months = Number(period.value || 6);
      const now = new Date();
      const reportPeriod = summarizeReportPeriod(orders, months, now);
      const firstMonth = reportPeriod.start;
      const periodEnd = reportPeriod.endExclusive;
      const relevantOrders = reportPeriod.orders;
      const paidInPeriod = reportPeriod.paidOrders;
      document.getElementById("reportPaidSales").textContent = money(reportPeriod.paidSalesTotal);
      document.getElementById("reportAverageOrder").textContent = money(reportPeriod.averageOrderValue);
      document.getElementById("reportOrderCount").textContent =
        relevantOrders.length.toLocaleString("en-PH");

      drawProductPerformance();
      drawCustomerInsights(relevantOrders);

      if (!paidInPeriod.length) {
        topName.textContent = "No sales yet";
        topName.removeAttribute("title");
        topSales.textContent = "No paid orders in selected period";
      } else if (soldItemsUnavailable) {
        topName.textContent = "Unavailable";
        topName.removeAttribute("title");
        topSales.textContent = "Could not load item sales";
      } else {
        const periodPaidIds = new Set(paidInPeriod.map(order => order.id));
        const top = getReportTopProduct(soldItems, periodPaidIds);
        if (top) {
          topName.textContent = top[0];
          topName.title = top[0];
          topSales.textContent = money(top[1].revenue) + " sales · " + top[1].quantity + " sold";
        } else {
          topName.textContent = "No sales yet";
          topName.removeAttribute("title");
          topSales.textContent = "No item sales recorded";
        }
      }

      const rows = [];
      const chartData = [];
      for (let offset = months - 1; offset >= 0; offset -= 1) {
        const monthStart = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const monthEnd = new Date(now.getFullYear(), now.getMonth() - offset + 1, 1);
        const monthOrders = paidInPeriod.filter(order => {
          const created = new Date(order.created_at);
          return created >= monthStart && created < monthEnd;
        });
        const total = monthOrders.reduce((sum, order) =>
          sum + Number(order.total_amount || 0), 0);
        chartData.push({ label: monthStart.toLocaleDateString("en-PH", { month: "short" }), total });
        rows.push("<tr><td>" +
          safeText(monthStart.toLocaleDateString("en-PH", { month: "long", year: "numeric" })) +
          "</td><td>" + monthOrders.length.toLocaleString("en-PH") +
          "</td><td>" + safeText(money(total)) + "</td></tr>");
      }
      document.getElementById("reportSalesRows").innerHTML = rows.join("");
      const chartMax = Math.max(1, ...chartData.map(item => item.total));
      document.getElementById("reportSalesChart").innerHTML = chartData.map(item =>
        "<div class='reports-chart-column' title='" + safeText(item.label + ": " + money(item.total)) +
        "'><b>" + safeText(compactPeso(item.total)) + "</b><i style='height:" +
        Math.max(item.total > 0 ? 4 : 0, item.total / chartMax * 112) +
        "px'></i><small>" + safeText(item.label) + "</small></div>").join("");
    }

    const restock = products.filter(product => Number(product.stock_quantity) <= lowStockThreshold)
      .sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity));
    document.getElementById("reportStockCount").textContent = restock.length + " products";
    document.getElementById("reportStockRows").innerHTML = restock.length
      ? restock.map(product => {
          const quantity = Number(product.stock_quantity || 0);
          const value = Number(product.price || 0) * quantity;
          return "<tr><td>" + safeText(product.product_name || "Product") +
            "</td><td>" + safeText(product.product_code || "—") +
            "</td><td><span class='" + (quantity === 0 ? "danger" : "warn") +
            "'>" + quantity + "</span></td><td>" +
            safeText(product.unit || "—") + "</td><td>" +
            safeText(money(value)) + "</td></tr>";
        }).join("")
      : "<tr><td colspan='5'>No products need restocking.</td></tr>";

    function drawProductPerformance() {
  const selectedReportPeriod = summarizeReportPeriod(orders, Number(period.value || 6), new Date());
  const selectedPaidOrderIds = new Set(selectedReportPeriod.paidOrders.map(order => order.id));
  const productCodeById = new Map(products.map(product => [String(product.id), product.product_code || "—"]));
  const reportProductSales = {};
  soldItems.filter(item => selectedPaidOrderIds.has(item.order_id)).forEach(item => {
    const key = String(item.product_id || item.product_name || "unknown");
    if (!reportProductSales[key]) {
      reportProductSales[key] = {
        name: item.product_name || "Unnamed product",
        sku: productCodeById.get(String(item.product_id)) || "—",
        quantity: 0,
        revenue: 0
      };
    }
    reportProductSales[key].quantity += Number(item.quantity || 0);
    reportProductSales[key].revenue += Number(item.subtotal || 0);
  });
  const topProducts = Object.values(reportProductSales)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 15);
  document.getElementById("reportProductRows").innerHTML = soldItemsUnavailable
    ? "<tr><td colspan='4'>Product sales details could not be loaded.</td></tr>"
    : topProducts.length
      ? topProducts.map(product =>
          "<tr><td>" + safeText(product.name) + "</td><td>" +
          safeText(product.sku) + "</td><td>" + product.quantity.toLocaleString("en-PH") +
          "</td><td>" + safeText(money(product.revenue)) + "</td></tr>").join("")
      : "<tr><td colspan='4'>No paid product sales in the selected period.</td></tr>";
    }
    function drawCustomerInsights(periodOrders) {
      const customerSummary = {};
      const customerNames = new Map();
      (customerDataForReport || []).forEach(customer => {
        if (customer.auth_user_id) customerNames.set(customer.auth_user_id, organizationCustomerDisplayName(customer));
      });
      (profileDataForReport || []).forEach(profile => {
        if (!customerNames.has(profile.id)) customerNames.set(profile.id, profile.full_name || "Registered customer");
      });
      (posSalesForReport || []).forEach(sale => {
        if (sale.customer_id && sale.customer_name && !customerNames.has(sale.customer_id))
          customerNames.set(sale.customer_id, sale.customer_name);
      });
      periodOrders.forEach(order => {
        const id = order.customer_id || "Unknown";
        if (!customerSummary[id]) customerSummary[id] = { count: 0, total: 0, paid: 0 };
        customerSummary[id].count++;
        customerSummary[id].total += Number(order.total_amount || 0);
        if (order.payment_status === "paid" && !["cancelled", "rejected"].includes(order.order_status))
          customerSummary[id].paid += Number(order.total_amount || 0);
      });
      document.getElementById("reportCustomerRows").innerHTML =
        Object.entries(customerSummary).sort((x, y) => y[1].total - x[1].total).slice(0, 20).map(([id, row]) =>
          "<tr><td>" + safeText(customerNames.get(id) || "Customer name unavailable") +
          "</td><td>" + row.count + "</td><td>" + safeText(money(row.total)) +
          "</td><td>" + safeText(money(row.paid)) + "</td></tr>").join("") ||
        "<tr><td colspan='4'>No customer orders found in the selected period.</td></tr>";
    }
    let auditLogs = [];
    const auditRows = document.getElementById("auditTrailRows");
    const auditSearch = document.getElementById("auditSearch");
    const auditActionFilter = document.getElementById("auditActionFilter");
    const auditFromDate = document.getElementById("auditFromDate");
    const auditToDate = document.getElementById("auditToDate");
    const auditResultCount = document.getElementById("auditResultCount");

    function renderAuditTrail() {
      if (!auditRows) return;
      const query = String(auditSearch?.value || "").trim().toLowerCase();
      const action = auditActionFilter?.value || "all";
      const fromValue = auditFromDate?.value || "";
      const toValue = auditToDate?.value || "";
      const filtered = auditLogs.filter(log => {
        if (action !== "all" && log.action !== action) return false;
        const created = new Date(log.created_at);
        if (fromValue && created < new Date(fromValue + "T00:00:00")) return false;
        if (toValue) {
          const endExclusive = new Date(toValue + "T00:00:00");
          endExclusive.setDate(endExclusive.getDate() + 1);
          if (created >= endExclusive) return false;
        }
        if (!query) return true;
        const searchable = [log.actor_name, log.action, log.entity_type, log.entity_label,
          log.description, JSON.stringify(log.changed_fields || {})].join(" ").toLowerCase();
        return searchable.includes(query);
      });
      auditResultCount.textContent = "Showing " + filtered.length.toLocaleString("en-PH") +
        " of " + auditLogs.length.toLocaleString("en-PH") + " activities";
      if (!filtered.length) {
        auditRows.innerHTML = "<tr><td colspan='6'>" +
          (auditLogs.length ? "No activities match these filters." : "No audit activity has been recorded yet.") +
          "</td></tr>";
        return;
      }
      auditRows.innerHTML = filtered.map(log => {
        const date = new Date(log.created_at);
        const dateLabel = date.toLocaleDateString("en-PH", {year:"numeric",month:"short",day:"2-digit"});
        const timeLabel = date.toLocaleTimeString("en-PH", {hour:"2-digit",minute:"2-digit"});
        const actionLabel = log.action === "INSERT" ? "Created" :
          log.action === "UPDATE" ? "Updated" : log.action === "DELETE" ? "Deleted" : log.action;
        const actionClass = log.action === "DELETE" ? "audit-action-delete" :
          log.action === "INSERT" ? "audit-action-create" : "audit-action-update";
        const changes = log.changed_fields && typeof log.changed_fields === "object"
          ? Object.entries(log.changed_fields) : [];
        const changeText = changes.length ? changes.map(([key, value]) => {
          const oldValue = value && Object.prototype.hasOwnProperty.call(value, "old") ? value.old : null;
          const newValue = value && Object.prototype.hasOwnProperty.call(value, "new") ? value.new : null;
          const detail = oldValue !== null && newValue !== null ? String(oldValue) + " → " + String(newValue) :
            newValue !== null ? "Set to " + String(newValue) : oldValue !== null ? "Was " + String(oldValue) : "Changed";
          return "<span class='audit-change-item'><b>" + safeText(key.replace(/_/g, " ")) +
            ":</b> " + safeText(detail) + "</span>";
        }).join("") : "<span class='audit-no-change'>No field-level details</span>";
        return "<tr><td><span class='audit-date'>" + safeText(dateLabel) +
          "</span><small class='audit-time'>" + safeText(timeLabel) + "</small></td><td>" +
          safeText(log.actor_name || "System / Automated") + "</td><td><span class='audit-action " +
          actionClass + "'>" + safeText(actionLabel) + "</span></td><td>" +
          safeText(String(log.entity_type || "").replace(/_/g, " ")) + "</td><td><b>" +
          safeText(log.entity_label || "—") + "</b><small class='audit-description'>" +
          safeText(log.description || "") + "</small></td><td><div class='audit-change-list'>" +
          changeText + "</div></td></tr>";
      }).join("");
    }

    async function loadAuditTrail() {
      if (auditRows) auditRows.innerHTML = "<tr><td colspan='6'>Loading audit history...</td></tr>";
      const {data,error} = await supabase.from("audit_logs")
        .select("id, actor_name, action, entity_type, entity_label, description, changed_fields, created_at")
        .eq("organization_id", ORG_ID).order("created_at", {ascending:false}).limit(500);
      if (error) {
        console.error("Audit trail load error:", error);
        auditLogs = [];
        auditResultCount.textContent = "Audit history could not be loaded";
        auditRows.innerHTML = "<tr><td colspan='6'>Unable to load audit history. Check administrator access and try again.</td></tr>";
        return;
      }
      auditLogs = data || [];
      renderAuditTrail();
    }

    [auditSearch,auditActionFilter,auditFromDate,auditToDate].forEach(control => {
      if (control) control.addEventListener("input",renderAuditTrail);
    });
    document.getElementById("auditClearFilters").onclick = () => {
      auditSearch.value = ""; auditActionFilter.value = "all";
      auditFromDate.value = ""; auditToDate.value = "";
      renderAuditTrail();
    };
    document.getElementById("auditRefresh").onclick = loadAuditTrail;
    loadAuditTrail();

    document.querySelectorAll("[data-report-tab]").forEach(tab => {
      tab.onclick = () => {
        document.querySelectorAll("[data-report-tab]").forEach(item => item.classList.toggle("active", item === tab));
        document.querySelectorAll("[data-report-panel]").forEach(panel => {
          panel.hidden = panel.dataset.reportPanel !== tab.dataset.reportTab;
        });
      };
    });
    const exportButton = document.getElementById("reportExport");
    if (exportButton) exportButton.onclick = () => {
      const rows = [["Month", "Paid Orders", "Paid Sales"]];
      const months = Number(period.value || 6);
      const now = new Date();
      for (let offset = months - 1; offset >= 0; offset--) {
        const from = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const to = new Date(now.getFullYear(), now.getMonth() - offset + 1, 1);
        const monthOrders = paid.filter(order => new Date(order.created_at) >= from && new Date(order.created_at) < to);
        rows.push([from.toLocaleDateString("en-PH", {month:"long",year:"numeric"}), monthOrders.length,
          monthOrders.reduce((sum, order) => sum + Number(order.total_amount || 0), 0).toFixed(2)]);
      }
      const csv = "\uFEFF" + rows.map(row => row.map(value => '"' + String(value).replace(/"/g, '""') + '"' ).join(",")).join("\r\n");
      const blob = new Blob([csv], {type:"text/csv;charset=utf-8"});
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = "farm-supplies-sales-report.csv"; document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    drawMonthlyRows();
    let historyRows = [];
    try {
      historyRows = await fetchOrgAHistory();
      const historyYear = document.getElementById("historyYear");
      const historyExport = document.getElementById("historyExport");
      const renderHistory = () => renderOrgAHistoryReports(historyRows, historyYear?.value || "all");
      if (historyYear) historyYear.onchange = renderHistory;
      if (historyExport) historyExport.onclick = () => exportOrgAHistory(historyRows, historyYear?.value || "all");
      renderHistory();
    } catch (historyError) {
      console.warn("Demo historical report data could not be loaded:", historyError);
      const historyContent = document.getElementById("orgAHistoryReportContent");
      if (historyContent) historyContent.innerHTML = "<p>Historical records are unavailable. Actual reports and exports remain unaffected.</p>";
    }
    if (purchasingSnapshot) renderPurchasingReport(purchasingSnapshot, Number(period.value || 6));
    period.onchange = () => {
      drawMonthlyRows();
      if (purchasingSnapshot) renderPurchasingReport(purchasingSnapshot, Number(period.value || 6));
    };
    refresh.onclick = () => renderReportsPage();
  } catch (error) {
    console.error("Reports loading error:", error);
    notify("Unable to load reports: " + error.message);
    document.getElementById("reportSalesRows").innerHTML =
      "<tr><td colspan='3'>Report data could not be loaded.</td></tr>";
    document.getElementById("reportStockRows").innerHTML =
      "<tr><td colspan='5'>Inventory data could not be loaded.</td></tr>";
    refresh.onclick = () => renderReportsPage();
  }
}

let dashboardProducts = [];
let dashboardCategoryProducts = [];
let dashboardOrders = [];
let dashboardPOSSales = [];
let dashboardCustomers = [];
let dashboardOrganizationCustomers = [];
let dashboardActiveCustomerCount = null;
let dashboardOrderItems = [];
let dashboardPOSSaleItems = [];
let dashboardProductSalesAvailable = true;

async function fetchDashboardProducts() {
  const size = 500;
  let rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase.from("products")
      .select("id, product_code, product_name, category, price, stock_quantity, unit, image_url")
      .eq("organization_id", ORG_ID).eq("is_active", true)
      .order("stock_quantity", { ascending: true })
      .range(from, from + size - 1);
    if (error) throw error;
    rows = rows.concat(data || []);
    if (!data || data.length < size) break;
  }
  return rows;
}

async function fetchDashboardCategoryProducts() {
  const size = 500;
  let rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase.from("products")
      .select("id, category")
      .eq("organization_id", ORG_ID)
      .range(from, from + size - 1);
    if (error) throw error;
    rows = rows.concat(data || []);
    if (!data || data.length < size) break;
  }
  return rows;
}

async function fetchDashboardOrders(startDate) {
  const size = 500;
  let rows = [];
  for (let from = 0; ; from += size) {
    const todayDateText = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila"
    }).format(new Date());
    const todayStart = new Date(todayDateText + "T00:00:00+08:00");
    const monthStart = getDashboardPhilippineMonthBounds().start;
    const paidHistoryStart = monthStart < todayStart ? monthStart : todayStart;
    const { data, error } = await supabase.from("customer_orders")
      .select("id, order_number, customer_id, total_amount, order_status, payment_status, created_at, paid_at")
      .eq("organization_id", ORG_ID)
      .or("created_at.gte." + startDate.toISOString() + ",paid_at.gte." + paidHistoryStart.toISOString())
      .order("created_at", { ascending: false })
      .range(from, from + size - 1);
    if (error) throw error;
    rows = rows.concat(data || []);
    if (!data || data.length < size) break;
  }
  return rows;
}

async function fetchDashboardPOSSales(startDate) {
  const size = 500;
  let rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase.from("pos_sales")
      .select("id, sale_number, customer_id, customer_name, total_amount, created_at")
      .eq("organization_id", ORG_ID)
      .gte("created_at", startDate.toISOString())
      .order("created_at", { ascending: false })
      .range(from, from + size - 1);
    if (error) throw error;
    rows = rows.concat(data || []);
    if (!data || data.length < size) break;
  }
  return rows;
}

async function fetchDashboardLineItems(table, parentColumn, parentIds, amountColumn) {
  const ids = Array.from(new Set(parentIds || []));
  const rows = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    for (let from = 0; ; from += 500) {
      const { data, error } = await supabase.from(table)
        .select(parentColumn + ", product_id, product_name, quantity, " + amountColumn)
        .in(parentColumn, batch).range(from, from + 499);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 500) break;
    }
  }
  return rows.map(item => ({ parent_id:item[parentColumn], product_id:item.product_id,
    product_name:item.product_name, quantity:item.quantity, revenue:item[amountColumn] }));
}

async function collectPurchasingPages(buildQuery,target) {
  for(let from=0;;from+=500) {
    const {data,error}=await buildQuery().range(from,from+499);
    if(error)throw error;
    const rows=data||[];target.push(...rows);
    if(rows.length<500)break;
  }
}
async function fetchPurchasingOverviewSnapshot() {
  const orders=[],items=[],receipts=[],receiptItems=[];
  await collectPurchasingPages(()=>supabase.from("purchase_orders").select("id,po_number,supplier_name_snapshot,order_date,expected_delivery_date,status,total_amount,created_at").eq("organization_id",ORG_ID).order("created_at",{ascending:false}),orders);
  const orderIds=orders.map(row=>row.id);
  for(let i=0;i<orderIds.length;i+=100){const ids=orderIds.slice(i,i+100);await collectPurchasingPages(()=>supabase.from("purchase_order_items").select("id,purchase_order_id,product_name_snapshot,product_code_snapshot,unit_snapshot,quantity,unit_cost,line_total").in("purchase_order_id",ids).order("created_at",{ascending:true}),items);}
  for(let i=0;i<orderIds.length;i+=100){const ids=orderIds.slice(i,i+100);await collectPurchasingPages(()=>supabase.from("purchase_order_receipts").select("id,purchase_order_id,receipt_number,received_at").eq("organization_id",ORG_ID).in("purchase_order_id",ids).order("received_at",{ascending:false}),receipts);}
  const receiptIds=receipts.map(row=>row.id);
  for(let i=0;i<receiptIds.length;i+=100){const ids=receiptIds.slice(i,i+100);await collectPurchasingPages(()=>supabase.from("purchase_order_receipt_items").select("id,receipt_id,purchase_order_id,purchase_order_item_id,product_name_snapshot,unit_snapshot,quantity_received").in("receipt_id",ids),receiptItems);}
  return {orders,items,receipts,receiptItems};
}
function purchasingSnapshotIndexes(snapshot) {
  const itemById=new Map(snapshot.items.map(item=>[item.id,item]));
  const receivedByLine=new Map(),receivedValueByReceipt=new Map();
  snapshot.receiptItems.forEach(row=>{
    receivedByLine.set(row.purchase_order_item_id,(receivedByLine.get(row.purchase_order_item_id)||0)+Number(row.quantity_received||0));
    const item=itemById.get(row.purchase_order_item_id);
    if(item)receivedValueByReceipt.set(row.receipt_id,(receivedValueByReceipt.get(row.receipt_id)||0)+Number(row.quantity_received||0)*Number(item.unit_cost||0));
  });
  return {itemById,receivedByLine,receivedValueByReceipt};
}
function renderPurchasingDashboard(snapshot) {
  const host=document.getElementById("dashboardPurchasingOverview");if(!host)return;
  const ix=purchasingSnapshotIndexes(snapshot),month=getDashboardPhilippineMonthBounds();
  const open=snapshot.orders.filter(row=>["pending","partially_received"].includes(row.status));
  const openIds=new Set(open.map(row=>row.id));
  const outstanding=snapshot.items.reduce((sum,item)=>openIds.has(item.purchase_order_id)?sum+Math.max(0,Number(item.quantity||0)-(ix.receivedByLine.get(item.id)||0)):sum,0);
  const monthReceipts=snapshot.receipts.filter(row=>{const d=new Date(row.received_at);return d>=month.start&&d<month.end;});
  const receivedValue=monthReceipts.reduce((sum,row)=>sum+(ix.receivedValueByReceipt.get(row.id)||0),0);
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  set("dashboardOpenPOCount",open.length.toLocaleString("en-PH"));
  set("dashboardAwaitingReceipt",outstanding.toLocaleString("en-PH"));
  set("dashboardReceiptsMonth",monthReceipts.length.toLocaleString("en-PH"));
  set("dashboardReceivedValueMonth",money(receivedValue));
  const rows=document.getElementById("dashboardRecentPurchaseOrders");if(!rows)return;
  const recent=snapshot.orders.slice(0,5);
  rows.innerHTML=recent.length?recent.map(row=>"<tr><td>"+safeText(row.po_number)+"</td><td>"+safeText(row.supplier_name_snapshot||"—")+"</td><td>"+safeText(formatDate(row.order_date))+"</td><td>"+safeText(({draft:"Draft",pending:"Pending",partially_received:"Partially Received",received:"Received",cancelled:"Cancelled"}[row.status]||row.status||"Unknown"))+"</td><td>"+safeText(money(row.total_amount))+"</td></tr>").join(""):"<tr><td colspan='5'>No purchase orders recorded yet.</td></tr>";
}
function renderPurchasingReport(snapshot,months) {
  const ix=purchasingSnapshotIndexes(snapshot),bounds=getReportPeriodBounds(months||6);
  const orders=snapshot.orders.filter(row=>{const d=new Date(String(row.order_date||row.created_at).slice(0,10)+"T00:00:00");return d>=bounds.start&&d<bounds.endExclusive;});
  const orderIds=new Set(orders.map(row=>row.id)),lines=snapshot.items.filter(row=>orderIds.has(row.purchase_order_id));
  const receipts=snapshot.receipts.filter(row=>{const d=new Date(row.received_at);return d>=bounds.start&&d<bounds.endExclusive;});
  const ordered=lines.reduce((sum,row)=>sum+Number(row.line_total||Number(row.quantity||0)*Number(row.unit_cost||0)),0);
  const openIds=new Set(snapshot.orders.filter(row=>["pending","partially_received"].includes(row.status)).map(row=>row.id));
  const outstandingLines=snapshot.items.filter(row=>openIds.has(row.purchase_order_id));
  const outstanding=outstandingLines.reduce((sum,row)=>sum+Math.max(0,Number(row.quantity||0)-(ix.receivedByLine.get(row.id)||0))*Number(row.unit_cost||0),0);
  const received=receipts.reduce((sum,row)=>sum+(ix.receivedValueByReceipt.get(row.id)||0),0);
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.textContent=value;};
  set("reportPurchaseOrderCount",orders.length.toLocaleString("en-PH"));set("reportPurchaseOrderedValue",money(ordered));set("reportPurchaseReceivedValue",money(received));set("reportPurchaseOutstandingValue",money(outstanding));
  const suppliers=new Map();
  orders.forEach(po=>{const name=po.supplier_name_snapshot||"Unspecified supplier";if(!suppliers.has(name))suppliers.set(name,{count:0,ordered:0,received:0});const row=suppliers.get(name);row.count++;row.ordered+=Number(po.total_amount||0);});
  receipts.forEach(receipt=>{const po=snapshot.orders.find(row=>row.id===receipt.purchase_order_id);if(!po)return;const name=po.supplier_name_snapshot||"Unspecified supplier";if(!suppliers.has(name))suppliers.set(name,{count:0,ordered:0,received:0});suppliers.get(name).received+=ix.receivedValueByReceipt.get(receipt.id)||0;});
  const supplierRows=document.getElementById("reportPurchasesBySupplier");
  if(supplierRows)supplierRows.innerHTML=suppliers.size?Array.from(suppliers.entries()).sort((a,b)=>b[1].ordered-a[1].ordered).map(([name,row])=>"<tr><td>"+safeText(name)+"</td><td>"+row.count.toLocaleString("en-PH")+"</td><td>"+safeText(money(row.ordered))+"</td><td>"+safeText(money(row.received))+"</td></tr>").join(""):"<tr><td colspan='4'>No purchasing records in this period.</td></tr>";
  const itemRows=document.getElementById("reportPurchasingItems");
  if(itemRows)itemRows.innerHTML=lines.length?lines.map(line=>{const got=ix.receivedByLine.get(line.id)||0;return "<tr><td>"+safeText(line.product_name_snapshot||"Unnamed product")+"</td><td>"+Number(line.quantity||0).toLocaleString("en-PH")+"</td><td>"+got.toLocaleString("en-PH")+"</td><td>"+Math.max(0,Number(line.quantity||0)-got).toLocaleString("en-PH")+"</td><td>"+safeText(money(line.unit_cost))+"</td></tr>";}).join(""):"<tr><td colspan='5'>No purchase items in the selected period.</td></tr>";
}

async function loadDashboardData(requestId) {
  const previousYearStart = new Date(new Date().getFullYear() - 1, 0, 1);
  const results = await Promise.all([
    fetchDashboardProducts(),
    supabase.from("organization_customers")
      .select("auth_user_id, full_name, business_name, created_at")
      .eq("organization_id", ORG_ID),
    fetchDashboardOrders(previousYearStart),
    fetchDashboardPOSSales(previousYearStart),
    supabase.from("organization_inventory_settings")
      .select("low_stock_threshold")
      .eq("organization_id", ORG_ID)
      .maybeSingle(),
    supabase.from("customer_profiles")
      .select("id, full_name")
  ]);
  if (results[1].error) throw results[1].error;
  if (results[4].error) throw results[4].error;
  if (results[5].error) throw results[5].error;
  if (!isDashboardRequestCurrent(requestId)) return false;
  lowStockThreshold = Number(results[4].data?.low_stock_threshold ?? 10);
  dashboardProducts = results[0] || [];
  try {
    dashboardCategoryProducts = await fetchDashboardCategoryProducts();
  } catch (categoryLookupError) {
    console.warn("Archived product categories could not be loaded:", categoryLookupError);
    dashboardCategoryProducts = dashboardProducts;
  }
  if (!isDashboardRequestCurrent(requestId)) return false;
  dashboardOrganizationCustomers = results[1].data || [];
  dashboardOrders = results[2] || [];
  dashboardPOSSales = results[3] || [];
  dashboardProductSalesAvailable = true;
  try {
    const [onlineItems, posItems] = await Promise.all([
      fetchDashboardLineItems("customer_order_items", "order_id",
        dashboardOrders.filter(isDashboardPaidSale).map(order => order.id), "subtotal"),
      fetchDashboardLineItems("pos_sale_items", "sale_id",
        dashboardPOSSales.map(sale => sale.id), "line_total")
    ]);
    if (!isDashboardRequestCurrent(requestId)) return false;
    dashboardOrderItems = onlineItems;
    dashboardPOSSaleItems = posItems;
  } catch (itemError) {
    console.warn("Dashboard product sales could not be loaded:", itemError);
    dashboardOrderItems = [];
    dashboardPOSSaleItems = [];
    dashboardProductSalesAvailable = false;
  }
  const customerNames = new Map();
  (results[1].data || []).forEach(customer => {
    if (customer.auth_user_id) customerNames.set(customer.auth_user_id, customer);
  });
  (results[5].data || []).forEach(profile => {
    if (!customerNames.has(profile.id)) customerNames.set(profile.id, {
      auth_user_id: profile.id, full_name: profile.full_name, business_name: null
    });
  });
  dashboardCustomers = Array.from(customerNames.values());
  dashboardActiveCustomerCount = null;
  try {
    const { data: accountDirectory, error: accountDirectoryError } =
      await supabase.functions.invoke("manage-user-accounts", { body: { action: "list" } });
    if (accountDirectoryError) throw accountDirectoryError;
    if (!Array.isArray(accountDirectory?.customers)) {
      throw new Error("The customer account directory returned an invalid response.");
    }
    dashboardActiveCustomerCount = accountDirectory.customers
      .filter(customer => customer.status === "active").length;
  } catch (accountDirectoryError) {
    console.warn("Dashboard active customer count could not be loaded:", accountDirectoryError);
  }
  if (!isDashboardRequestCurrent(requestId)) return false;
  renderDashboardSummary();
  renderDashboardSales();
  renderDashboardRecentOrders();
  renderDashboardLowStock();
  renderDashboardInsights();
  bindDashboardOlapControls();
  loadDashboardOlapData(requestId);
  try {
    const purchasingSnapshot = await fetchPurchasingOverviewSnapshot();
    if (isDashboardRequestCurrent(requestId)) renderPurchasingDashboard(purchasingSnapshot);
  } catch (purchasingError) {
    console.warn('Dashboard purchasing overview could not be loaded:', purchasingError);
    const rows = document.getElementById('dashboardRecentPurchaseOrders');
    if (rows) rows.innerHTML = "<tr><td colspan='5'>Purchasing overview could not be loaded. Refresh to try again.</td></tr>";
  }
  try {
    const historyRows = await fetchOrgAHistory();
    if (isDashboardRequestCurrent(requestId)) renderOrgAHistoryDashboard(historyRows);
  } catch (historyError) {
    console.warn("Historical dashboard data could not be loaded:", historyError);
    const historyHost = document.getElementById("orgAHistoryDashboard");
    if (historyHost) historyHost.innerHTML = "<p>Historical records are unavailable. Actual Dashboard data remains unaffected.</p>";
  }
  return true;
}


let dashboardOlapFacts = null;
let dashboardOlapLastRows = [];
const OLAP_GROUP_LABELS = {year:"Year",quarter:"Quarter",month:"Month",day:"Day",category:"Product Category",product:"Product",unit:"Product Unit",channel:"Sales Channel",payment:"Payment Method",customer_type:"Customer Type",fulfillment:"Fulfillment Method",order_status:"Order Status",payment_status:"Payment Status",staff:"Salesperson",movement:"Movement Type",reason:"Movement Reason",stock_status:"Stock Status",supplier:"Supplier",purchase_status:"Purchasing Record / Status"};
const OLAP_DIMENSIONS = {
  sales:["year","quarter","month","day","category","product","unit","channel","payment","customer_type","fulfillment","order_status","payment_status","staff"],
  products:["year","quarter","month","day","category","product","unit","channel","payment","customer_type"],
  customers:["year","quarter","month","day","customer_type","channel","payment","category","product","fulfillment","order_status","payment_status"],
  inventory:["year","quarter","month","day","category","product","unit","movement","reason","stock_status"],
  purchasing:["year","quarter","month","day","supplier","product","category","purchase_status"]
};
function configureOlapDimensions(dataset){
  const allowed=OLAP_DIMENSIONS[dataset]||OLAP_DIMENSIONS.sales;
  const group=document.getElementById("olapGroupBy"),pivot=document.getElementById("olapPivotBy");
  [group,pivot].forEach(select=>{
    if(!select)return;
    Array.from(select.options).forEach(option=>{option.hidden=option.value!=="none"&&!allowed.includes(option.value);option.disabled=option.hidden;});
    if(select.value!=="none"&&!allowed.includes(select.value))select.value=dataset==="inventory"?"movement":dataset==="products"?"category":dataset==="customers"?"customer_type":"year";
  });
}
const OLAP_TIME_LEVELS = ["year","quarter","month","day"];
async function fetchOlapTableRows(table, selection, orderColumn) {
  const all = [];
  for (let from=0; ; from+=500) {
    const {data,error}=await supabase.from(table).select(selection).eq("organization_id",ORG_ID).order(orderColumn||"created_at",{ascending:true}).range(from,from+499);
    if(error) throw error;
    all.push(...(data||[]));
    if(!data||data.length<500) break;
  }
  return all;
}
async function fetchOlapRowsByIds(table,parentColumn,parentIds,selection){
  const ids=Array.from(new Set(parentIds||[])),rows=[];
  for(let offset=0;offset<ids.length;offset+=100){
    const batch=ids.slice(offset,offset+100);
    for(let from=0;;from+=500){
      const {data,error}=await supabase.from(table).select(selection).in(parentColumn,batch).range(from,from+499);
      if(error)throw error;
      rows.push(...(data||[]));
      if(!data||data.length<500)break;
    }
  }
  return rows;
}
async function fetchOlapLineItems(table,parentColumn,parentIds,amountColumn) {
  const ids=Array.from(new Set(parentIds||[])), rows=[];
  for(let offset=0;offset<ids.length;offset+=100){
    const batch=ids.slice(offset,offset+100);
    for(let from=0;;from+=500){
      const {data,error}=await supabase.from(table).select(parentColumn+",product_id,product_name,quantity,"+amountColumn).in(parentColumn,batch).range(from,from+499);
      if(error) throw error;
      rows.push(...(data||[]));
      if(!data||data.length<500)break;
    }
  }
  return rows;
}
async function loadDashboardOlapData(requestId) {
  const status=document.getElementById("olapStatus");
  if(status)status.textContent="Loading operational records from Supabase...";
  try {
    const [onlineOrders,posSales,movements,customers,products]=await Promise.all([
      fetchOlapTableRows("customer_orders","id,order_number,customer_id,total_amount,order_status,payment_status,fulfillment_method,created_at,paid_at,payment_method","created_at"),
      fetchOlapTableRows("pos_sales","id,sale_number,customer_id,customer_name,total_amount,created_by,created_at,payment_method","created_at"),
      fetchOlapTableRows("inventory_stock_movements","id,product_id,movement_type,quantity,quantity_change,created_at,product_name_snapshot,product_code_snapshot,unit_snapshot,reason_code,reference_number","created_at"),
      fetchOlapTableRows("organization_customers","id,auth_user_id,customer_type,full_name,business_name,status","created_at"),
      fetchOlapTableRows("products","id,product_name,product_code,category,unit,stock_quantity","created_at")
    ]);
    const [profiles,inventorySettingsResult]=await Promise.all([
      posSales.some(row=>row.created_by)
        ? supabase.from("profiles").select("id,full_name").in("id",posSales.map(row=>row.created_by).filter(Boolean))
        : Promise.resolve({data:[],error:null}),
      supabase.from("organization_inventory_settings").select("low_stock_threshold").eq("organization_id",ORG_ID).maybeSingle()
    ]);
    if(profiles.error)throw profiles.error;
    if(inventorySettingsResult.error)throw inventorySettingsResult.error;
    const [purchaseOrders,purchaseReceipts]=await Promise.all([
      fetchOlapTableRows("purchase_orders","id,supplier_id,supplier_name_snapshot,po_number,order_date,status,total_amount,is_demo_record,created_at","created_at"),
      fetchOlapTableRows("purchase_order_receipts","id,purchase_order_id,receipt_number,received_at,is_demo_record,created_at","created_at")
    ]);
    const includedPurchaseOrders=purchaseOrders.filter(row=>!["cancelled","canceled","rejected"].includes(String(row.status||"").toLowerCase()));
    const includedPurchaseOrderIds=includedPurchaseOrders.map(row=>row.id);
    const [purchaseOrderItems,purchaseReceiptItems]=await Promise.all([
      fetchOlapRowsByIds("purchase_order_items","purchase_order_id",includedPurchaseOrderIds,"id,purchase_order_id,product_id,product_name_snapshot,product_code_snapshot,unit_snapshot,quantity,unit_cost,line_total"),
      fetchOlapRowsByIds("purchase_order_receipt_items","receipt_id",purchaseReceipts.map(row=>row.id),"id,receipt_id,purchase_order_id,purchase_order_item_id,product_id,product_name_snapshot,unit_snapshot,quantity_received")
    ]);
    const paidOrders=onlineOrders.filter(isDashboardPaidSale);
    const [onlineItems,posItems]=await Promise.all([
      fetchOlapLineItems("customer_order_items","order_id",paidOrders.map(row=>row.id),"subtotal"),
      fetchOlapLineItems("pos_sale_items","sale_id",posSales.map(row=>row.id),"line_total")
    ]);
    if(!isDashboardRequestCurrent(requestId))return;
    const productById=new Map(products.map(row=>[row.id,row]));
    const staffById=new Map((profiles?.data||[]).map(row=>[row.id,row.full_name||"Unassigned"]));
    const lowStockThreshold=Number(inventorySettingsResult?.data?.low_stock_threshold??10);
    const customerById=new Map();
    customers.forEach(row=>{customerById.set(row.id,row);if(row.auth_user_id)customerById.set(row.auth_user_id,row);});
    const onlineByParent=new Map(),posByParent=new Map();
    onlineItems.forEach(item=>{const key=item.order_id;if(!onlineByParent.has(key))onlineByParent.set(key,[]);onlineByParent.get(key).push(item);});
    posItems.forEach(item=>{const key=item.sale_id;if(!posByParent.has(key))posByParent.set(key,[]);posByParent.get(key).push(item);});
    const salesFacts=[];
    const appendSale=(sale,channel,items)=>{
      const customer=customerById.get(sale.customer_id);
      const list=items||[];
      if(list.length){
        list.forEach(item=>{
          const product=productById.get(item.product_id);
          salesFacts.push({date:channel==="Online"?(sale.paid_at||sale.created_at):sale.created_at,amount:Number(item.revenue??item.subtotal??item.line_total??0),quantity:Number(item.quantity||0),transaction:sale.id,reference:sale.order_number||sale.sale_number||"—",category:product?.category||"Uncategorized",product:item.product_name||product?.product_name||"Unnamed product",unit:product?.unit||"Unspecified",channel:channel,payment:sale.payment_method||"Unspecified",customer_type:customer?.customer_type||"Unclassified",fulfillment:sale.fulfillment_method||"Not applicable (POS)",order_status:sale.order_status||"Completed (POS)",payment_status:sale.payment_status||"Paid (POS)",staff:sale.created_by?(staffById.get(sale.created_by)||"Staff account"):channel==="Online"?"Online customer":"Unassigned",movement:null,reason:null,stock_status:null});
        });
      }else{
        salesFacts.push({date:channel==="Online"?(sale.paid_at||sale.created_at):sale.created_at,amount:Number(sale.total_amount||0),quantity:0,transaction:sale.id,reference:sale.order_number||sale.sale_number||"—",category:"Uncategorized",product:"Order total (item detail unavailable)",unit:"Unspecified",channel:channel,payment:sale.payment_method||"Unspecified",customer_type:customer?.customer_type||"Unclassified",fulfillment:sale.fulfillment_method||"Not applicable (POS)",order_status:sale.order_status||"Completed (POS)",payment_status:sale.payment_status||"Paid (POS)",staff:sale.created_by?(staffById.get(sale.created_by)||"Staff account"):channel==="Online"?"Online customer":"Unassigned",movement:null,reason:null,stock_status:null});
      }
    };
    paidOrders.forEach(row=>appendSale(row,"Online",onlineByParent.get(row.id)));
    posSales.forEach(row=>appendSale(row,"POS",posByParent.get(row.id)));
    const inventoryFacts=movements.map(row=>{
      const product=productById.get(row.product_id);
      const stock=Number(product?.stock_quantity);
      const stockStatus=!Number.isFinite(stock)?"Unknown":stock<=0?"Out of Stock":stock<=lowStockThreshold?"Low Stock":"In Stock";
      return {date:row.created_at,amount:0,quantity:Number(row.quantity_change??row.quantity??0),transaction:row.id,reference:row.reference_number||row.reason_code||"—",category:product?.category||"Uncategorized",product:row.product_name_snapshot||product?.product_name||"Unnamed product",unit:row.unit_snapshot||product?.unit||"Unspecified",channel:"Inventory",payment:null,customer_type:null,movement:row.movement_type||"Unspecified",reason:row.reason_code||"Unspecified",stock_status:stockStatus};
    });
    const receiptsByItem=new Map();
    purchaseReceiptItems.forEach(row=>{const key=row.purchase_order_item_id;if(!key)return;receiptsByItem.set(key,(receiptsByItem.get(key)||0)+Number(row.quantity_received||0));});
    const allPurchaseOrderById=new Map(purchaseOrders.map(row=>[row.id,row]));
    const includedPurchaseOrderById=new Map(includedPurchaseOrders.map(row=>[row.id,row]));
    const purchasingFacts=[];
    const itemsByOrder=new Map(),itemsById=new Map();
    purchaseOrderItems.forEach(row=>{itemsById.set(row.id,row);if(!itemsByOrder.has(row.purchase_order_id))itemsByOrder.set(row.purchase_order_id,[]);itemsByOrder.get(row.purchase_order_id).push(row);});
    const purchaseRecordStatus=order=>(order.is_demo_record===true?"Sample/Demo PO · ":"Operational PO · ")+(order.status||"Unspecified");
    includedPurchaseOrders.forEach(order=>{
      const items=itemsByOrder.get(order.id)||[];
      if(items.length){
        items.forEach(item=>{
          const ordered=Number(item.quantity||0),received=Math.min(ordered,receiptsByItem.get(item.id)||0);
          purchasingFacts.push({fact_type:"purchase_order",date:order.order_date||order.created_at,amount:Number(item.line_total??(Number(item.unit_cost||0)*ordered)),quantity:ordered,received_quantity:0,outstanding_quantity:Math.max(0,ordered-received),transaction:order.id,reference:order.po_number||"—",supplier:order.supplier_name_snapshot||"Supplier unavailable",product:item.product_name_snapshot||"Unnamed product",category:productById.get(item.product_id)?.category||"Uncategorized",purchase_status:purchaseRecordStatus(order),channel:"Purchasing"});
        });
      }else{
        purchasingFacts.push({fact_type:"purchase_order",date:order.order_date||order.created_at,amount:Number(order.total_amount||0),quantity:0,received_quantity:0,outstanding_quantity:0,transaction:order.id,reference:order.po_number||"—",supplier:order.supplier_name_snapshot||"Supplier unavailable",product:"Purchase order total (item detail unavailable)",category:"Uncategorized",purchase_status:purchaseRecordStatus(order),channel:"Purchasing"});
      }
    });
    const receiptItemsByReceipt=new Map();
    purchaseReceiptItems.forEach(row=>{if(!receiptItemsByReceipt.has(row.receipt_id))receiptItemsByReceipt.set(row.receipt_id,[]);receiptItemsByReceipt.get(row.receipt_id).push(row);});
    purchaseReceipts.forEach(receipt=>{
      const parent=receipt.purchase_order_id?allPurchaseOrderById.get(receipt.purchase_order_id):null;
      const qualifyingParent=receipt.purchase_order_id?includedPurchaseOrderById.get(receipt.purchase_order_id):null;
      const recordStatus=receipt.is_demo_record===true?"Sample/Demo Receipt":qualifyingParent&&qualifyingParent.is_demo_record!==true?"Operational Receipt":"Unlinked / Non-qualifying Receipt";
      const supplier=parent?.supplier_name_snapshot||"Supplier unavailable";
      const lines=receiptItemsByReceipt.get(receipt.id)||[];
      if(lines.length){
        lines.forEach(line=>{
          const poItem=itemsById.get(line.purchase_order_item_id),product=productById.get(line.product_id);
          purchasingFacts.push({fact_type:"receipt",date:receipt.received_at||receipt.created_at,amount:0,quantity:0,received_quantity:Number(line.quantity_received||0),outstanding_quantity:0,transaction:receipt.id,reference:receipt.receipt_number||"—",supplier,product:line.product_name_snapshot||poItem?.product_name_snapshot||product?.product_name||"Receipt line",category:product?.category||"Uncategorized",purchase_status:recordStatus,channel:"Purchasing"});
        });
      }else{
        purchasingFacts.push({fact_type:"receipt",date:receipt.received_at||receipt.created_at,amount:0,quantity:0,received_quantity:0,outstanding_quantity:0,transaction:receipt.id,reference:receipt.receipt_number||"—",supplier,product:"Receipt record (line detail unavailable)",category:"Uncategorized",purchase_status:recordStatus,channel:"Purchasing"});
      }
    });
    dashboardOlapFacts={sales:salesFacts,inventory:inventoryFacts,purchasing:purchasingFacts,loadedAt:new Date()};
    const categorySelect=document.getElementById("olapCategoryFilter");
    if(categorySelect){
      const previous=categorySelect.value;
      const categories=Array.from(new Set(salesFacts.concat(inventoryFacts).map(row=>row.category).filter(Boolean))).sort((a,b)=>a.localeCompare(b));
      categorySelect.innerHTML="<option value='all'>All categories</option>"+categories.map(value=>"<option value='"+safeText(value)+"'>"+safeText(value)+"</option>").join("");
      if(categories.includes(previous))categorySelect.value=previous;
    }
    renderDashboardOlap();
  } catch(error) {
    console.error("Dashboard OLAP data could not be loaded:",error);
    if(status)status.textContent="OLAP data could not be loaded. Refresh the Dashboard to try again.";
    const rows=document.getElementById("olapTableRows");
    if(rows)rows.innerHTML="<tr><td colspan='4'>Operational analysis is temporarily unavailable.</td></tr>";
  }
}
function olapDateParts(value){
  const d=new Date(value);
  if(!Number.isFinite(d.getTime()))return null;
  const y=d.getFullYear(),m=d.getMonth()+1,day=d.getDate();
  return {year:String(y),quarter:String(y)+"-Q"+(Math.floor((m-1)/3)+1),month:String(y)+"-"+String(m).padStart(2,"0"),day:String(y)+"-"+String(m).padStart(2,"0")+"-"+String(day).padStart(2,"0")};
}
function olapGroupValue(row,group){
  const date=olapDateParts(row.date);
  if(OLAP_TIME_LEVELS.includes(group))return date?date[group]:"Unknown date";
  return String(row[group]||"Unspecified");
}
function olapDateRangeStart(range){
  const now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  if(range==="year")return new Date(now.getFullYear(),0,1);
  if(range==="12m")return new Date(now.getFullYear(),now.getMonth()-11,1);
  if(range==="month")return new Date(now.getFullYear(),now.getMonth(),1);
  return null;
}
function olapNextTimeLevel(level){const i=OLAP_TIME_LEVELS.indexOf(level);return i>=0&&i<OLAP_TIME_LEVELS.length-1?OLAP_TIME_LEVELS[i+1]:null;}
function olapMatchesPath(row,path){
  const date=olapDateParts(row.date);if(!date)return !path.length;
  return path.every(part=>date[part.level]===part.key);
}
function olapCurrentFacts(state){
  const source=state.dataset==="inventory"?dashboardOlapFacts.inventory:state.dataset==="purchasing"?dashboardOlapFacts.purchasing:dashboardOlapFacts.sales;
  const start=olapDateRangeStart(document.getElementById("olapDateRange")?.value||"all");
  const category=document.getElementById("olapCategoryFilter")?.value||"all";
  const channel=document.getElementById("olapChannelFilter")?.value||"all";
  return source.filter(row=>{
    const d=new Date(row.date);
    if(start&&(!Number.isFinite(d.getTime())||d<start))return false;
    if(category!=="all"&&row.category!==category)return false;
    if(["sales","products","customers"].includes(state.dataset)&&channel!=="all"&&row.channel!==channel)return false;
    return olapMatchesPath(row,state.path||[]);
  });
}
function olapFormatGroupLabel(key,group){
  if(group==="quarter")return key.replace("-Q"," · Q");
  if(group==="month"){const d=new Date(key+"-01T00:00:00");return Number.isFinite(d.getTime())?d.toLocaleDateString("en-PH",{month:"long",year:"numeric"}):key;}
  if(group==="day"){const d=new Date(key+"T00:00:00");return Number.isFinite(d.getTime())?d.toLocaleDateString("en-PH",{day:"2-digit",month:"short",year:"numeric"}):key;}
  return key;
}
function renderDashboardOlap(){
  const host=document.getElementById("adminOlapPanel");if(!host||!dashboardOlapFacts)return;
  const state=host.__olapState||(host.__olapState={dataset:"sales",group:"year",pivot:"none",path:[]});
  const get=id=>document.getElementById(id);
  const dataset=get("olapDataset")?.value||state.dataset;
  configureOlapDimensions(dataset);
  const group=get("olapGroupBy")?.value||state.group;
  const pivot=get("olapPivotBy")?.value||state.pivot;
  if(dataset!==state.dataset){state.dataset=dataset;state.path=[];}
  if(group!==state.group){state.group=group;state.path=[];}
  state.dataset=dataset;state.group=group;state.pivot=pivot;
  const facts=olapCurrentFacts(state);
  const isInventory=dataset==="inventory",isPurchasing=dataset==="purchasing";
  const metricLabel=isInventory?"Net Stock Change":isPurchasing?"Ordered Purchase Value":"Sales Revenue";
  const totalAmount=facts.reduce((sum,row)=>sum+(isInventory?0:Number(row.amount||0)),0);
  const totalQuantity=facts.reduce((sum,row)=>sum+Number(row.quantity||0),0);
  const transactionCount=new Set(facts.map(row=>row.transaction)).size;
  const purchaseOrderCount=isPurchasing?new Set(facts.filter(row=>row.fact_type==="purchase_order").map(row=>row.transaction)).size:0;
  const receiptCount=isPurchasing?new Set(facts.filter(row=>row.fact_type==="receipt").map(row=>row.transaction)).size:0;
  const set=(id,value)=>{const el=get(id);if(el)el.textContent=value;};
  set("olapMetricOneLabel",metricLabel);set("olapMetricOne",isInventory?totalQuantity.toLocaleString("en-PH")+" units":money(totalAmount));
  set("olapMetricTwoLabel",isInventory?"Movement Events":isPurchasing?"Purchase Orders":"Transactions");set("olapMetricTwo",(isPurchasing?purchaseOrderCount:transactionCount).toLocaleString("en-PH"));
  set("olapMetricThreeLabel",isInventory?"Products Affected":isPurchasing?"Goods Received":"Units Sold");set("olapMetricThree",isInventory?new Set(facts.map(row=>row.product)).size.toLocaleString("en-PH"):isPurchasing?facts.reduce((sum,row)=>sum+Number(row.received_quantity||0),0).toLocaleString("en-PH"):totalQuantity.toLocaleString("en-PH"));
  set("olapMetricFourLabel",isPurchasing?"Outstanding Quantity": "Fact Records");set("olapMetricFour",isPurchasing?facts.reduce((sum,row)=>sum+Number(row.outstanding_quantity||0),0).toLocaleString("en-PH"):facts.length.toLocaleString("en-PH"));
  const pathText=(state.path||[]).map(p=>olapFormatGroupLabel(p.key,p.level));
  set("olapBreadcrumb",pathText.length?pathText.join("  /  "):"All available dates");
  set("olapStatus",isPurchasing?purchaseOrderCount+" purchase orders · "+receiptCount+" receipt records · operational, sample/demo, and non-qualifying receipts labelled · refreshed "+new Date(dashboardOlapFacts.loadedAt).toLocaleTimeString("en-PH"):facts.length.toLocaleString("en-PH")+" fact records · refreshed "+new Date(dashboardOlapFacts.loadedAt).toLocaleTimeString("en-PH"));
  const roll=get("olapRollUp");if(roll)roll.disabled=!(state.path||[]).length;
  const rowsMap=new Map(),pivotValues=new Set();
  facts.forEach(row=>{
    const key=olapGroupValue(row,group);
    if(!rowsMap.has(key))rowsMap.set(key,{key,revenue:0,quantity:0,received:0,transactions:new Set(),purchaseOrders:new Set(),records:0,pivot:new Map()});
    const bucket=rowsMap.get(key),pivotKey=pivot==="none"?"Total":String(row[pivot]||"Unspecified");
    bucket.revenue+=Number(row.amount||0);bucket.quantity+=Number(row.quantity||0);bucket.received+=Number(row.received_quantity||0);bucket.transactions.add(row.transaction);
    if(row.fact_type==="purchase_order")bucket.purchaseOrders.add(row.transaction);
    bucket.records++;
    bucket.pivot.set(pivotKey,(bucket.pivot.get(pivotKey)||0)+(isInventory?Number(row.quantity||0):Number(row.amount||0)));
    pivotValues.add(pivotKey);
  });
  const sorted=Array.from(rowsMap.values()).sort((a,b)=>OLAP_TIME_LEVELS.includes(group)?a.key.localeCompare(b.key):(isInventory||isPurchasing?b.quantity-a.quantity:b.revenue-a.revenue));
  dashboardOlapLastRows=sorted.map(row=>({label:row.key,transactions:isPurchasing?row.purchaseOrders.size:row.transactions.size,quantity:row.quantity,revenue:row.revenue,records:row.records}));
  const canDrill=OLAP_TIME_LEVELS.includes(group)&&!!olapNextTimeLevel(group);
  set("olapTableTitle",(OLAP_GROUP_LABELS[group]||"Operational")+" Summary");
  const head=get("olapTableHead"),body=get("olapTableRows");
  if(head)head.innerHTML="<tr><th>"+safeText(OLAP_GROUP_LABELS[group]||"GROUP")+"</th><th>"+(isInventory?"MOVEMENT EVENTS":isPurchasing?"PURCHASE ORDERS":"TRANSACTIONS")+"</th><th>"+(isInventory?"NET UNITS":isPurchasing?"ORDERED UNITS":"UNITS SOLD")+"</th>"+(isPurchasing?"<th>GOODS RECEIVED</th>":"")+"<th>"+(isInventory?"NET STOCK CHANGE":isPurchasing?"PURCHASE VALUE":"SALES VALUE")+"</th></tr>";
  if(body)body.innerHTML=sorted.length?sorted.map(row=>{
    const label=olapFormatGroupLabel(row.key,group),drill=canDrill?"<button type='button' class='olap-drill-link' data-olap-drill='"+safeText(row.key)+"' aria-label='Drill down into "+safeText(label)+"'>"+safeText(label)+" ↘</button>":safeText(label);
    return "<tr><td>"+drill+"</td><td>"+(isPurchasing?row.purchaseOrders.size:row.transactions.size).toLocaleString("en-PH")+"</td><td>"+row.quantity.toLocaleString("en-PH")+"</td>"+(isPurchasing?"<td>"+row.received.toLocaleString("en-PH")+"</td>":"")+"<td>"+(isInventory?safeText((row.quantity>0?"+":"")+row.quantity.toLocaleString("en-PH")+" units"):safeText(money(row.revenue)))+"</td></tr>";
  }).join(""):"<tr><td colspan='"+(isPurchasing?5:4)+"'>"+(isPurchasing?"No purchase orders or receipt records match the selected date range and filters.":"No records match the selected OLAP filters.")+"</td></tr>";
  const pivotHead=get("olapPivotHead"),pivotBody=get("olapPivotRows"),pivots=Array.from(pivotValues).sort((a,b)=>a.localeCompare(b));
  set("olapPivotCaption",pivot==="none"?"Choose a pivot column above to compare dimensions.":"Rows: "+(OLAP_GROUP_LABELS[group]||group)+" · Columns: "+(OLAP_GROUP_LABELS[pivot]||pivot));
  if(pivot==="none"){
    if(pivotHead)pivotHead.innerHTML="";
    if(pivotBody)pivotBody.innerHTML="<tr><td>Choose a pivot column to compare values across dimensions.</td></tr>";
  }else{
    if(pivotHead)pivotHead.innerHTML="<tr><th>"+safeText(OLAP_GROUP_LABELS[group]||group)+"</th>"+pivots.map(value=>"<th>"+safeText(value)+"</th>").join("")+"</tr>";
    if(pivotBody)pivotBody.innerHTML=sorted.length?sorted.map(row=>"<tr><td>"+safeText(olapFormatGroupLabel(row.key,group))+"</td>"+pivots.map(value=>{const amount=row.pivot.get(value)||0;return "<td>"+(isInventory?safeText(amount.toLocaleString("en-PH")):safeText(money(amount)))+"</td>";}).join("")+"</tr>").join(""):"<tr><td colspan='"+(pivots.length+1)+"'>No pivot data for this selection.</td></tr>";
  }
}
function bindDashboardOlapControls(){
  const host=document.getElementById("adminOlapPanel");if(!host||host.dataset.bound==="true")return;host.dataset.bound="true";
  ["olapDataset","olapGroupBy","olapPivotBy","olapDateRange","olapCategoryFilter","olapChannelFilter"].forEach(id=>document.getElementById(id)?.addEventListener("change",()=>{
    if(host.__olapState&&id==="olapDataset"){
      const defaults={sales:["year","none"],products:["category","channel"],customers:["customer_type","channel"],inventory:["movement","category"],purchasing:["supplier","purchase_status"]};
      const choice=defaults[document.getElementById("olapDataset").value]||defaults.sales;
      host.__olapState.group=choice[0];host.__olapState.pivot=choice[1];host.__olapState.path=[];
      const groupSelect=document.getElementById("olapGroupBy"),pivotSelect=document.getElementById("olapPivotBy");
      if(groupSelect)groupSelect.value=choice[0];if(pivotSelect)pivotSelect.value=choice[1];
    }else if(host.__olapState&&id==="olapGroupBy"){host.__olapState.path=[];host.__olapState.group=document.getElementById("olapGroupBy").value;}
    renderDashboardOlap();
  }));
  host.addEventListener("click",event=>{
    const drill=event.target.closest("[data-olap-drill]");
    if(drill){
      const state=host.__olapState;if(!state)return;
      const next=olapNextTimeLevel(state.group);if(!next)return;
      state.path.push({level:state.group,key:drill.dataset.olapDrill});
      state.group=next;
      const select=document.getElementById("olapGroupBy");if(select)select.value=next;
      renderDashboardOlap();return;
    }
    if(event.target.closest("#olapRollUp")){
      const state=host.__olapState;if(!state||!state.path.length)return;
      const previous=state.path.pop();state.group=previous.level;
      const select=document.getElementById("olapGroupBy");if(select)select.value=state.group;
      renderDashboardOlap();return;
    }
    if(event.target.closest("#olapReset")){
      const state=host.__olapState;if(state){state.path=[];state.group="year";state.dataset="sales";state.pivot="none";}
      [["olapDataset","sales"],["olapGroupBy","year"],["olapPivotBy","none"],["olapDateRange","all"],["olapCategoryFilter","all"],["olapChannelFilter","all"]].forEach(([id,value])=>{const el=document.getElementById(id);if(el)el.value=value;});
      renderDashboardOlap();return;
    }
    if(event.target.closest("#olapExport"))exportDashboardOlap();
  });
}
function exportDashboardOlap(){
  const host=document.getElementById("adminOlapPanel");if(!host||!dashboardOlapFacts)return;
  const state=host.__olapState||{dataset:"sales",group:"year",path:[]},facts=olapCurrentFacts(state);
  const rowsMap=new Map();
  facts.forEach(row=>{const key=olapGroupValue(row,state.group);if(!rowsMap.has(key))rowsMap.set(key,{count:new Set(),quantity:0,revenue:0});const b=rowsMap.get(key);b.count.add(row.transaction);b.quantity+=Number(row.quantity||0);b.revenue+=Number(row.amount||0);});
  const data=[["Group",state.dataset==="purchasing"?"Purchase Orders":state.dataset==="inventory"?"Movement Events":"Transactions",state.dataset==="purchasing"?"Ordered Units":state.dataset==="inventory"?"Net Stock Change":"Units Sold",state.dataset==="purchasing"?"Purchase Value":state.dataset==="inventory"?"Net Stock Value":"Sales Value","Analysis"]];
  Array.from(rowsMap.entries()).sort((a,b)=>a[0].localeCompare(b[0])).forEach(([key,value])=>data.push([key,value.count.size,value.quantity,value.revenue,state.dataset]));
  const csv="\uFEFF"+data.map(row=>row.map(value=>'"'+String(value??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),link=document.createElement("a");
  link.href=url;link.download="stpb-olap-"+state.dataset+"-"+state.group+".csv";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function isDashboardPaidSale(order) {
  return order.payment_status === "paid" &&
    !["cancelled", "rejected"].includes(order.order_status);
}

function dashboardStockQuantity(product) {
  const rawQuantity = Number(product?.stock_quantity ?? 0);
  return Number.isFinite(rawQuantity) ? rawQuantity : 0;
}

function dashboardStockStatus(product) {
  const quantity = dashboardStockQuantity(product);
  if (quantity <= 0) return "out";
  return quantity <= lowStockThreshold ? "low" : "in";
}

function dashboardStockRangeText() {
  return lowStockThreshold === 1 ? "1 unit" : "1–" + lowStockThreshold.toLocaleString("en-PH") + " units";
}

function getDashboardPhilippineMonthBounds(referenceDate = new Date()) {
  const dateText = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(referenceDate);
  const [year, month] = dateText.split("-").map(Number);
  return { start:new Date(Date.UTC(year, month - 1, 1) - 8 * 60 * 60 * 1000),
    end:new Date(Date.UTC(year, month, 1) - 8 * 60 * 60 * 1000) };
}

function renderDashboardInsights() {
  const topRows = document.getElementById("dashboardTopProducts");
  const bounds = getDashboardPhilippineMonthBounds();
  const paidOrders = dashboardOrders.filter(order => {
    const paidAt = new Date(order.paid_at || order.created_at);
    return paidAt >= bounds.start && paidAt < bounds.end && isDashboardPaidSale(order);
  });
  const paidOrderIds = new Set(paidOrders.map(order => order.id));
  const monthPosSales = dashboardPOSSales.filter(sale => {
    const created = new Date(sale.created_at);
    return created >= bounds.start && created < bounds.end;
  });
  const successfulCount = paidOrders.length + monthPosSales.length;
  const newCustomers = dashboardOrganizationCustomers.filter(customer => {
    const created = new Date(customer.created_at);
    return customer.created_at && created >= bounds.start && created < bounds.end;
  }).length;
  const setText = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
  setText("dashboardMonthlySuccessfulSales", successfulCount.toLocaleString("en-PH") + " Transactions");
  setText("dashboardMonthlyNewCustomers", newCustomers.toLocaleString("en-PH") + " Members");
  if (!topRows) return;
  if (!dashboardProductSalesAvailable) {
    topRows.innerHTML = "<tr><td colspan='4'>Product sales could not be loaded. Refresh to try again.</td></tr>";
    return;
  }
  const productsById = new Map(dashboardProducts.map(product => [product.id, product]));
  const totals = new Map();
  const addItem = (item, isOnline) => {
    if (isOnline && !paidOrderIds.has(item.parent_id)) return;
    const product = productsById.get(item.product_id);
    const name = item.product_name || product?.product_name || "Unnamed product";
    const key = item.product_id || name;
    if (!totals.has(key)) totals.set(key, {name,category:product?.category || "—",unit:product?.unit || "units",quantity:0,revenue:0});
    const total = totals.get(key);
    total.quantity += Number(item.quantity || 0);
    total.revenue += Number(item.revenue || 0);
    if (total.category === "—" && product?.category) total.category = product.category;
    if (total.unit === "units" && product?.unit) total.unit = product.unit;
  };
  dashboardOrderItems.forEach(item => addItem(item, true));
  const posIds = new Set(monthPosSales.map(sale => sale.id));
  dashboardPOSSaleItems.forEach(item => { if (posIds.has(item.parent_id)) addItem(item, false); });
  const topProducts = Array.from(totals.values()).filter(p => p.quantity > 0)
    .sort((a,b) => b.revenue-a.revenue || b.quantity-a.quantity).slice(0,5);
  if (!topProducts.length) {
    topRows.innerHTML = "<tr><td colspan='4'>No completed product sales recorded this month.</td></tr>";
    return;
  }
  topRows.innerHTML = topProducts.map(product =>
    "<tr><td>" + safeText(product.name) + "</td><td>" + safeText(product.category) +
    "</td><td>" + product.quantity.toLocaleString("en-PH") + " " + safeText(product.unit) +
    "</td><td class='dashboard-product-revenue'>" + safeText(money(product.revenue)) + "</td></tr>"
  ).join("");
}

function renderDashboardSummary() {
  const total = dashboardProducts.length;
  const stockCounts = dashboardProducts.reduce((counts, product) => {
    counts[dashboardStockStatus(product)] += 1;
    return counts;
  }, { in: 0, low: 0, out: 0 });
  const inStock = stockCounts.in;
  const lowStock = stockCounts.low;
  const outOfStock = stockCounts.out;
  const inventoryValue = dashboardProducts.reduce((sum, p) =>
    sum + Number(p.price || 0) * Number(p.stock_quantity || 0), 0);

  const monthBounds = getDashboardPhilippineMonthBounds();
  const monthlyOnlineSales = dashboardOrders.filter(order => {
    const paidAt = new Date(order.paid_at || order.created_at);
    return isDashboardPaidSale(order) && paidAt >= monthBounds.start && paidAt < monthBounds.end;
  }).reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  const monthlyPOSSales = dashboardPOSSales.filter(sale => {
    const created = new Date(sale.created_at);
    return created >= monthBounds.start && created < monthBounds.end;
  }).reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0);
  const monthlySales = monthlyOnlineSales + monthlyPOSSales;
  const productCategoryCount = new Set(dashboardProducts
    .map(product => String(product.category || "").trim().toLocaleLowerCase())
    .filter(Boolean)).size;

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  setText("monthlySalesValue", money(monthlySales));
  setText("inventoryValueValue", money(inventoryValue));
  setText("activeCustomersValue", dashboardActiveCustomerCount === null
    ? "—" : dashboardActiveCustomerCount.toLocaleString("en-PH"));
  setText("productCategoriesValue", productCategoryCount.toLocaleString("en-PH"));
  setText("inventoryTotalValue", total.toLocaleString("en-PH"));
  setText("inventoryInStock", inStock.toLocaleString("en-PH"));
  setText("inventoryLowStock", lowStock.toLocaleString("en-PH"));
  setText("inventoryOutStock", outOfStock.toLocaleString("en-PH"));
  setText("inventoryOutStockLabel", "Out of stock");
  setText("dashboardLowStockRange", dashboardStockRangeText());
  setText("inventoryInStockLabel", "In stock (>" + lowStockThreshold.toLocaleString("en-PH") + ")");
  setText("inventoryLowStockLabel", "Low stock (" + dashboardStockRangeText().replace(/ units?$/, "") + ")");
  setText("dashboardLowStockDescription", "Out of Stock or Low Stock (" + dashboardStockRangeText() + ")");

  const donut = document.getElementById("inventoryDonut");
  if (donut) {
    if (!total) {
      donut.style.background = "conic-gradient(#e5e1d8 0 100%)";
    } else {
      const a = inStock / total * 100;
      const b = a + lowStock / total * 100;
      donut.style.background = "conic-gradient(#397b55 0 " + a +
        "%,#e6bd59 " + a + "% " + b + "%,#d97970 " + b + "% 100%)";
    }
    donut.classList.remove("inventory-donut-animate");
    void donut.offsetWidth;
    donut.classList.add("inventory-donut-animate");
    const legend = donut.closest(".inventory-overview-body")?.querySelector(".legend");
    if (legend) {
      legend.classList.remove("inventory-legend-animate");
      void legend.offsetWidth;
      legend.classList.add("inventory-legend-animate");
    }
  }
}

function compactPeso(value) {
  const n = Number(value || 0);
  if (n >= 1000000) return "₱" + (n / 1000000).toFixed(1) + "M";
  if (n >= 1000) return "₱" + (n / 1000).toFixed(0) + "k";
  return "₱" + Math.round(n).toLocaleString("en-PH");
}

function getReportPeriodBounds(months, referenceDate = new Date()) {
  const monthCount = Math.max(1, Math.floor(Number(months) || 6));
  const currentMonthStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
  return {
    start: new Date(currentMonthStart.getFullYear(), currentMonthStart.getMonth() - monthCount + 1, 1),
    endExclusive: new Date(currentMonthStart.getFullYear(), currentMonthStart.getMonth() + 1, 1)
  };
}

function summarizeReportPeriod(orders, months, referenceDate = new Date()) {
  const { start, endExclusive } = getReportPeriodBounds(months, referenceDate);
  const ordersInPeriod = orders.filter(order => {
    const created = new Date(order.created_at);
    return created >= start && created < endExclusive;
  });
  const paidOrders = ordersInPeriod.filter(order =>
    order.payment_status === "paid" &&
    !["cancelled", "rejected"].includes(order.order_status)
  );
  const paidSalesTotal = paidOrders.reduce((sum, order) =>
    sum + Number(order.total_amount || 0), 0);
  return {
    start,
    endExclusive,
    orders: ordersInPeriod,
    paidOrders,
    paidSalesTotal,
    averageOrderValue: paidOrders.length ? paidSalesTotal / paidOrders.length : 0
  };
}

function getReportTopProduct(soldItems, paidOrderIds) {
  const productSales = {};
  soldItems.filter(item => paidOrderIds.has(item.order_id)).forEach(item => {
    const name = item.product_name || "Unnamed product";
    if (!productSales[name]) productSales[name] = { revenue: 0, quantity: 0 };
    productSales[name].revenue += Number(item.subtotal || 0);
    productSales[name].quantity += Number(item.quantity || 0);
  });
  return Object.entries(productSales).sort((x, y) => y[1].revenue - x[1].revenue)[0] || null;
}

function dashboardSalesBetween(start, end) {
  const online = dashboardOrders.filter(order => {
    const created = new Date(order.created_at);
    return isDashboardPaidSale(order) && created >= start && created < end;
  }).reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  const pos = dashboardPOSSales.filter(sale => {
    const created = new Date(sale.created_at);
    return created >= start && created < end;
  }).reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0);
  return online + pos;
}

function getDashboardCategorySalesPeriodBounds(referenceDate = new Date()) {
  const year = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", year: "numeric"
  }).format(referenceDate));
  return {
    start: new Date(Date.UTC(year - 1, 0, 1) - 8 * 60 * 60 * 1000),
    end: new Date(referenceDate)
  };
}

function renderDashboardSales() {
  const chart = document.getElementById("salesCategoryBars");
  if (!chart) return;
  const periodLabel = document.getElementById("dashboardSalesCategoryPeriod");
  const bounds = getDashboardCategorySalesPeriodBounds();
  const dateFormat = { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric" };
  if (periodLabel) {
    periodLabel.textContent = "Paid sales · " +
      new Intl.DateTimeFormat("en-PH", dateFormat).format(bounds.start) + " – " +
      new Intl.DateTimeFormat("en-PH", dateFormat).format(bounds.end) + " (Philippine time)";
  }
  if (!dashboardProductSalesAvailable) {
    chart.innerHTML = "<p class='category-sales-empty'>Product sales details could not be loaded. Refresh the dashboard to try again.</p>";
    return;
  }

  const paidOrdersInPeriod = dashboardOrders.filter(order => {
    const paidAt = new Date(order.paid_at || order.created_at);
    return isDashboardPaidSale(order) && paidAt >= bounds.start && paidAt <= bounds.end;
  });
  const paidOrderIds = new Set(paidOrdersInPeriod.map(order => String(order.id)));
  const posSalesInPeriod = dashboardPOSSales.filter(sale => {
    const createdAt = new Date(sale.created_at);
    return createdAt >= bounds.start && createdAt <= bounds.end;
  });
  const posSaleIds = new Set(posSalesInPeriod.map(sale => String(sale.id)));
  const productsById = new Map(dashboardCategoryProducts.map(product => [String(product.id), product]));
  const categoryTotals = new Map();

  const addItem = (item, isOnlineOrder) => {
    const parentId = String(item.parent_id || "");
    if (isOnlineOrder && !paidOrderIds.has(parentId)) return;
    if (!isOnlineOrder && !posSaleIds.has(parentId)) return;
    const product = productsById.get(String(item.product_id || ""));
    const category = String(product?.category || "Other / Uncategorized").trim() || "Other / Uncategorized";
    if (!categoryTotals.has(category)) categoryTotals.set(category, 0);
    categoryTotals.set(category, categoryTotals.get(category) + Number(item.revenue || 0));
  };

  dashboardOrderItems.forEach(item => addItem(item, true));
  dashboardPOSSaleItems.forEach(item => addItem(item, false));

  const ranked = Array.from(categoryTotals.entries())
    .filter(([, revenue]) => Number.isFinite(revenue) && revenue > 0)
    .sort((a, b) => b[1] - a[1]);

  if (!ranked.length) {
    chart.innerHTML = "<p class='category-sales-empty'>No paid product sales have been recorded by category in this period.</p>";
    return;
  }

  const visible = ranked.slice(0, 8);
  if (ranked.length > visible.length) {
    const otherRevenue = ranked.slice(8).reduce((sum, item) => sum + item[1], 0);
    visible.push(["Other Categories", otherRevenue]);
  }
  const maximum = Math.max(...visible.map(([, revenue]) => revenue), 1);
  chart.innerHTML = visible.map(([category, revenue]) => {
    const height = Math.max(4, revenue / maximum * 100);
    return "<div class='category-sales-bar' title='" + safeText(category) + ": " + safeText(money(revenue)) + "'>" +
      "<i style='height:" + height.toFixed(1) + "%'></i>" +
      "<small>" + safeText(category) + "</small></div>";
  }).join("");
  chart.classList.remove("sales-chart-animate");
  void chart.offsetWidth;
  chart.classList.add("sales-chart-animate");
}

function renderDashboardRecentOrders() {
  const tbody = document.getElementById("dashboardRecentOrders");
  if (!tbody) return;
  const recent = dashboardOrders.slice(0, 4);
  if (!recent.length) {
    tbody.innerHTML = "<tr><td colspan='5'>No customer orders yet.</td></tr>";
    return;
  }
  tbody.innerHTML = recent.map(order => {
    const customer = dashboardCustomers.find(c => c.auth_user_id === order.customer_id);
    const name = organizationCustomerDisplayName(customer);
    const date = order.created_at ? new Date(order.created_at).toLocaleDateString("en-PH", {
      year: "numeric", month: "short", day: "numeric"
    }) : "—";
    return "<tr><td class='ref'>" + safeText(order.order_number || "Order") +
      "</td><td>" + safeText(name) + "</td><td>" + safeText(date) +
      "</td><td>" + safeText(money(order.total_amount)) +
      "</td><td><span class='" + statusClass(order.order_status) + "'>" +
      safeText(statusText(order.order_status)) + "</span></td></tr>";
  }).join("");
}

function renderDashboardLowStock() {
  const container = document.getElementById("dashboardLowStockAlerts");
  const count = document.getElementById("lowStockAlertCount");
  if (!container || !count) return;

  const items = dashboardProducts.filter(product => {
    const status = dashboardStockStatus(product);
    return status === "out" || status === "low";
  }).sort((a, b) => {
    const aStatus = dashboardStockStatus(a);
    const bStatus = dashboardStockStatus(b);
    if (aStatus !== bStatus) return aStatus === "out" ? -1 : 1;
    return dashboardStockQuantity(a) - dashboardStockQuantity(b);
  });
  const shown = items.slice(0, 3);
  count.textContent = shown.length + " shown · " + items.length + " need attention";

  if (!shown.length) {
    container.innerHTML = "<p style='color:#267449;font-size:11px'>No Out of Stock or Low Stock products to review.</p>";
    return;
  }
  container.innerHTML = shown.map(p => {
    const quantity = dashboardStockQuantity(p);
    const status = dashboardStockStatus(p);
    const unit = p.unit || "units";
    const isOutOfStock = status === "out";
    const image = p.image_url
      ? "<img class='alert-product-image' src='" + safeText(p.image_url) + "' alt='' loading='lazy'>"
      : "<span class='alert-image-fallback' aria-hidden='true'>🌾</span>";
    return "<div class='alert'>" + image + "<div><b>" +
      safeText(p.product_name || "Product") + "</b><small>SKU: " +
      safeText(p.product_code || "—") + " · " + quantity.toLocaleString("en-PH") + " " +
      safeText(unit) + " left</small></div><strong class='alert-status" +
      (isOutOfStock ? " is-out" : "") + "'>" + (isOutOfStock ? "Out of Stock" : "Low Stock") + "</strong></div>";
  }).join("");
  container.querySelectorAll("img.alert-product-image").forEach(image => {
    image.addEventListener("error", () => {
      const fallback = document.createElement("span");
      fallback.className = "alert-image-fallback";
      fallback.setAttribute("aria-hidden", "true");
      fallback.textContent = "🌾";
      image.replaceWith(fallback);
    }, { once: true });
  });
}

function isDashboardRequestCurrent(requestId) {
  return activeAdminPage === "dashboard" && requestId === dashboardRequestSequence;
}

function invalidateDashboardLoad() {
  dashboardRequestSequence += 1;
  dashboardLoadPromise = null;
}

async function initializeDashboard() {
  if (activeAdminPage !== "dashboard") return false;
  if (dashboardLoadPromise) return dashboardLoadPromise;

  const requestId = ++dashboardRequestSequence;
  const currentLoad = (async () => {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (!isDashboardRequestCurrent(requestId)) return false;
      if (error || !data.session) return false;

      const { data: membership, error: membershipError } = await supabase
        .from("organization_memberships").select("id")
        .eq("organization_id", ORG_ID)
        .eq("user_id", data.session.user.id)
        .eq("status", "active").maybeSingle();

      if (!isDashboardRequestCurrent(requestId)) return false;
      if (membershipError) throw membershipError;
      if (!membership) return false;

      return await loadDashboardData(requestId);
    } catch (error) {
      if (isDashboardRequestCurrent(requestId) &&
          document.getElementById("totalProductsValue")) {
        console.error("Dashboard loading error:", error);
        notify("Dashboard data could not be loaded: " + (error.message || "Unknown error"));
      }
      return false;
    }
  })();

  dashboardLoadPromise = currentLoad;
  try {
    return await currentLoad;
  } finally {
    if (dashboardLoadPromise === currentLoad) dashboardLoadPromise = null;
  }
}

async function refreshDashboardData({ notifySuccess = true } = {}) {
  if (activeAdminPage !== "dashboard") return false;
  const button = document.getElementById("refresh");
  if (button?.disabled) return false;
  const originalText = button?.textContent;
  if (button) {
    button.disabled = true;
    button.textContent = "Refreshing...";
  }

  try {
    const refreshed = await initializeDashboard();
    if (refreshed && notifySuccess && activeAdminPage === "dashboard") {
      notify("Dashboard data refreshed.");
    }
    return refreshed;
  } finally {
    if (button && document.getElementById("refresh") === button) {
      button.disabled = false;
      button.textContent = originalText || "↻ Refresh data";
    }
  }
}

function bindDashboardControls() {
  bindDashboardOlapControls();
  const refreshButton = document.getElementById("refresh");
  if (refreshButton) {
    refreshButton.onclick = () => refreshDashboardData({ notifySuccess: true });
  }
}



/* =========================================
   LOAD CUSTOMER AND ORDER DATA
========================================= */

async function loadCustomerAndOrderData() {
  const [customerResult, orderResult, favoritesResult] = await Promise.all([
    supabase
      .from("customer_profiles")
      .select("id, full_name, phone")
      .order("full_name", { ascending: true }),

    supabase
      .from("customer_favorites")
      .select("id, customer_id, product_id, created_at, products(product_name, product_code)")
      .order("created_at", { ascending: false }),

    supabase
      .from("customer_orders")
.select(`
  id,
  order_number,
  created_at,
  customer_id,
  total_amount,
  payment_status,
  order_status,
  fulfillment_method,
  payment_method,
  payment_reference,
  delivery_address,
  customer_notes
`)
      .eq("organization_id", ORG_ID)
      .order("created_at", { ascending: false }),
  ]);

  if (customerResult.error) {
    throw customerResult.error;
  }

  if (orderResult.error) {
    throw orderResult.error;
  }

  if (favoritesResult.error) throw favoritesResult.error;

  customers = customerResult.data || [];
  orders = orderResult.data || [];
  customerFavorites = favoritesResult.data || [];

  // Add customers who have orders but whose profile
  // was not returned by the customer profile query.

  const knownCustomers = new Set(
    customers.map((customer) => customer.id)
  );

  orders.forEach((order) => {
    if (!knownCustomers.has(order.customer_id)) {
      customers.push({
        id: order.customer_id,
        full_name: "Customer",
        phone: null,
      });

      knownCustomers.add(order.customer_id);
    }
  });
}

function getCustomer(customerId) {
  return customers.find((customer) => {
    return customer.id === customerId;
  });
}

function getCustomerOrders(customerId) {
  return orders.filter((order) => {
    return order.customer_id === customerId;
  });
}

function getCustomerPaidTotal(customerId) {
  return getCustomerOrders(customerId)
    .filter((order) => order.payment_status === "paid")
    .reduce((total, order) => {
      return total + Number(order.total_amount || 0);
    }, 0);
}

/* =========================================
   CUSTOMER MANAGEMENT PAGE
========================================= */

function renderCustomerManagement() {
  title.textContent = "Customer Accounts & Orders";

  content.innerHTML = `
    <div class="sectiontitle">
      <div>
        <h2>Customer Accounts & Orders</h2>
        <p>
          Select a customer to view their account and order records.
        </p>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="outline" id="refreshCustomers">
          ↻ Refresh
        </button>
      </div>
    </div>

    <section class="grid organization-customer-layout"
      style="grid-template-columns:minmax(0,1.6fr) minmax(280px,1fr);align-items:stretch">

      <article class="card panel">
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:15px">
          <input
            id="customerPageSearch"
            placeholder="Search customers..."
            style="max-width:240px;margin:0;padding:9px 11px;border:1px solid #e5e1d8;border-radius:7px;background:#fff;font:12px DM Sans"
          >

          <span class="count" id="customerCount">
            Loading...
          </span>
        </div>

        <div class="tablewrap" style="margin-top:0">
          <table>
            <thead>
              <tr>
               <th>CUSTOMER NAME</th>
               <th>TYPE</th>
               <th>TOTAL SPENT</th>
               <th>STATUS</th>
              </tr>
            </thead>

            <tbody id="customerRows">
              <tr>
                <td colspan="4">Loading customers...</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>

      <article class="card panel">
        <div class="panelhead">
          <div>
            <h3>Customer Details</h3>
            <p>Select a customer from the list.</p>
          </div>
        </div>

        <div id="customerDetails" style="margin-top:18px;color:#85877e">
          Choose a customer to see their orders.
        </div>
      </article>
    </section>
  `;

  document.getElementById("refreshCustomers").onclick = async () => {
    await refreshCustomerData();
    renderCustomerManagement();
  };

  const searchInput = document.getElementById("customerPageSearch");

  searchInput.value = customerSearch;

  searchInput.addEventListener("input", () => {
    customerSearch = searchInput.value.trim().toLowerCase();
    renderCustomerRows();
  });

  renderCustomerRows();

  if (selectedCustomerId) {
    renderCustomerDetails();
  }
}

function renderCustomerRows() {
  const tbody = document.getElementById("customerRows");
  const count = document.getElementById("customerCount");

  if (!tbody || !count) return;

  const filteredCustomers = customers.filter((customer) => {
    const name = (customer.full_name || "").toLowerCase();
    const phone = (customer.phone || "").toLowerCase();

    return (
      !customerSearch ||
      name.includes(customerSearch) ||
      phone.includes(customerSearch)
    );
  });

  count.textContent = `${filteredCustomers.length} customers`;

  tbody.replaceChildren();

  if (!filteredCustomers.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4">No matching customers found.</td>
      </tr>
    `;

    return;
  }

  filteredCustomers.forEach((customer) => {
    const customerOrders = getCustomerOrders(customer.id);

    const row = document.createElement("tr");

    row.style.cursor = "pointer";

    if (customer.id === selectedCustomerId) {
      row.style.background = "#e8f5eb";
    }

row.innerHTML = `
  <td class="ref">
    ${safeText(customer.full_name || "—")}
  </td>

  <td>
    Customer
  </td>

  <td>
    ${money(getCustomerPaidTotal(customer.id))}
  </td>

  <td>
    ${customerOrders.length ? "Active" : "No Orders"}
  </td>
`;

    row.addEventListener("click", () => {
      selectedCustomerId = customer.id;

      renderCustomerRows();
      renderCustomerDetails();
    });

    tbody.appendChild(row);
  });
}

function renderCustomerDetails() {
  const container = document.getElementById("customerDetails");

  if (!container) return;

  const customer = getCustomer(selectedCustomerId);

  if (!customer) {
    container.textContent = "Choose a customer to see their orders.";
    return;
  }

  const customerOrders = getCustomerOrders(customer.id);

  const unpaidTotal = customerOrders
    .filter((order) => {
      return (
        order.payment_status === "unpaid" &&
        !["rejected", "cancelled"].includes(order.order_status)
      );
    })
    .reduce((total, order) => {
      return total + Number(order.total_amount || 0);
    }, 0);

  container.innerHTML = `
    <h2 style="font:700 18px Outfit;color:#1b4332;margin:0 0 6px">
      ${safeText(customer.full_name || "—")}
    </h2>

    <p style="color:#85877e;margin:0 0 15px;font-size:12px">
      Customer Account
    </p>

    <div class="meta" style="gap:18px;margin:0 0 18px">
      <div>
        <small>ORDERS</small>
        <b>${customerOrders.length}</b>
      </div>

      <div>
        <small>PAID TOTAL</small>
        <b>${money(getCustomerPaidTotal(customer.id))}</b>
      </div>

      <div>
        <small>UNPAID ORDERS</small>
        <b>${money(unpaidTotal)}</b>
      </div>
    </div>

    <p style="font-size:11px;margin:6px 0">
      <b>Phone:</b>
      ${safeText(customer.phone || "—")}
    </p>

    <hr style="border:0;border-top:1px solid #eee;margin:18px 0">

    <div class="panelhead">
      <div>
        <h3>Favorite Items</h3>
        <p>Products saved by this customer</p>
      </div>
    </div>
    <div id="customerFavoriteItems" style="margin-top:12px"></div>
    <hr style="border:0;border-top:1px solid #eee;margin:18px 0">
    <div class="panelhead">
      <div>
        <h3>Recent Orders</h3>
        <p>Customer's Organization A orders</p>
      </div>
    </div>

    <div id="customerRecentOrders" style="margin-top:12px"></div>
  `;

  const favoriteItems = document.getElementById("customerFavoriteItems");
  const customerFavoriteItems = customerFavorites.filter(favorite => favorite.customer_id === customer.id);
  if (!customerFavoriteItems.length) {
    favoriteItems.textContent = "This customer has not saved any favorite items yet.";
  } else {
    customerFavoriteItems.forEach(favorite => {
      const product = favorite.products;
      const item = document.createElement("div");
      item.style.padding = "10px 0";
      item.style.borderBottom = "1px solid #eee";
      item.innerHTML =
        '<b style="display:block;color:#1b4332">' + safeText(product?.product_name || "Product name unavailable") + '</b>' +
        '<small style="display:block;color:#85877e;margin-top:4px">' +
        safeText(product?.product_code || "Product code unavailable") +
        " · Saved " + dateText(favorite.created_at) + "</small>";
      favoriteItems.appendChild(item);
    });
  }

  const recentOrders = document.getElementById("customerRecentOrders");

  if (!customerOrders.length) {
    recentOrders.textContent =
      "This customer has no orders with this organization yet.";

    return;
  }

  customerOrders.slice(0, 5).forEach((order) => {
    const item = document.createElement("div");

    item.style.padding = "11px 0";
    item.style.borderBottom = "1px solid #eee";

    item.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:10px">
        <b class="ref">${safeText(order.order_number)}</b>
        <strong>${money(order.total_amount)}</strong>
      </div>

      <small style="display:block;color:#85877e;margin-top:5px">
        ${dateText(order.created_at)}
        · ${statusText(order.order_status)}
        · ${statusText(order.payment_status)}
      </small>
    `;

    recentOrders.appendChild(item);
  });
}

/* =========================================
   ORDER MANAGEMENT VIEW
========================================= */

async function loadTransactionsPage() {
  content.innerHTML = "<section class='card panel'><p>Loading all Organization A orders...</p></section>";
  const loaded = await fetchOrganizationCustomers();
  if (!loaded) {
    content.innerHTML = `
      <section class="card panel">
        <h2>Unable to load Transactions</h2>
        <p>Orders could not be retrieved. Check your connection and administrator access, then try again.</p>
        <button class="soft" id="retryTransactions">Try Again</button>
      </section>`;
    document.getElementById("retryTransactions").onclick = loadTransactionsPage;
    return;
  }
  try { await loadPosSalesIntoOrders(); }
  catch (error) {
    content.innerHTML = `
      <section class="card panel">
        <h2>Unable to load POS sales</h2>
        <p>${safeText(error.message || "Please try again.")}</p>
        <button class="soft" id="retryTransactions">Try Again</button>
      </section>`;
    document.getElementById("retryTransactions").onclick = loadTransactionsPage;
    return;
  }
  selectedCustomerId = null;
  if (selectedOrderId && !orders.some(order => order.id === selectedOrderId)) selectedOrderId = null;
  renderOrderManagement({ source: "transactions" });
}


function createPosIdempotencyKey() {
  if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes).map(function(v){return v.toString(16).padStart(2,"0");}).join("");
    return hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20);
  }
  throw new Error("A secure browser context is required to create a sale.");
}
async function loadPosReferenceData(force) {
  if (posReferenceLoadPromise && !force) return posReferenceLoadPromise;
  if (!force && posProducts.length && posCustomers.length) return true;
  posReferenceLoadPromise=(async function(){
    const rows=await Promise.all([
      fetchAllOrganizationRows("products","id, organization_id, product_code, product_name, category, price, stock_quantity, unit, is_active"),
      fetchAllOrganizationRows("organization_customers","id, organization_id, customer_type, full_name, business_name, status")
    ]);
    posProducts=(rows[0]||[]).filter(function(p){return p.is_active===true;});
    posCustomers=(rows[1]||[]).filter(function(c){return c.status==="active";});
    return true;
  })();
  try{return await posReferenceLoadPromise;}finally{posReferenceLoadPromise=null;}
}
async function loadPosSalesIntoOrders() {
  const rows=await fetchAllOrganizationRows("pos_sales","id, organization_id, sale_number, customer_id, customer_name, payment_method, total_amount, created_by, idempotency_key, created_at");
  posSales=rows||[];
  const online=(orders||[]).filter(function(o){return o.sales_channel!=="pos";});
  const pos=posSales.map(function(s){return {
    id:s.id,order_number:s.sale_number,customer_id:null,customer_name:s.customer_name||"Walk-in Customer",
    total_amount:Number(s.total_amount||0),order_status:"completed",payment_status:"paid",
    fulfillment_method:"in_store",payment_method:s.payment_method,created_at:s.created_at,
    sales_channel:"pos",created_by:s.created_by
  };});
  orders=online.concat(pos).sort(function(a,b){return new Date(b.created_at).getTime()-new Date(a.created_at).getTime();});
  return pos;
}
async function refreshOrderSourceData() {
  const loaded=await fetchOrganizationCustomers();
  if(!loaded)return false;
  if(orderManagementSource==="transactions")await loadPosSalesIntoOrders();
  return true;
}
function setTransactionPanelMode(mode) {
  if(orderManagementSource!=="transactions")return;
  const checkout=document.getElementById("posCheckoutPanel");
  const details=document.getElementById("orderDetails");
  const heading=document.getElementById("transactionPanelTitle");
  const description=document.getElementById("transactionPanelDescription");
  const showCheckout=mode!=="details";
  if(checkout)checkout.hidden=!showCheckout;
  if(details)details.hidden=showCheckout;
  if(heading)heading.textContent=showCheckout?"Checkout Operations":"Order Details";
  if(description)description.textContent=showCheckout?"Create a new in-store sale. Prices and stock are checked when saved.":"Selected invoice, receipt or order actions.";
}
function beginNewPosSale() {
  if(posSaleSubmissionInProgress)return;
  selectedOrderId=null;posBasket=[];posSaleIdempotencyKey=createPosIdempotencyKey();
  setTransactionPanelMode("checkout");renderOrderRows();renderPosCheckoutPanel();
}
async function renderPosCheckoutPanel() {
  const panel=document.getElementById("posCheckoutPanel");
  if(!panel||orderManagementSource!=="transactions")return;
  setTransactionPanelMode("checkout");
  panel.innerHTML="<p class='pos-loading'>Loading active products and customers...</p>";
  try {
    await loadPosReferenceData(false);
    if(!document.getElementById("posCheckoutPanel"))return;
    if(!posSaleIdempotencyKey)posSaleIdempotencyKey=createPosIdempotencyKey();
    const options=["<option value=''>Walk-in Customer</option>"].concat(posCustomers.map(function(c){
      return "<option value='"+safeText(c.id)+"'>"+safeText(organizationCustomerDisplayName(c))+"</option>";
    })).join("");
    panel.innerHTML="<div class='pos-checkout-panel'>"+
      "<div class='pos-checkout-field'><label for='posCustomerSelect'>Existing Customer (optional)</label><select id='posCustomerSelect' class='pos-input'>"+options+"</select></div>"+
      "<div class='pos-checkout-field'><label for='posNewCustomerName'>New Walk-in Customer Name (optional)</label><input id='posNewCustomerName' class='pos-input' type='text' maxlength='80' autocomplete='name' placeholder='Enter name for a new walk-in customer'></div>"+
      "<div class='pos-checkout-field'><label for='posNewCustomerPhone'>Phone Number (optional)</label><input id='posNewCustomerPhone' class='pos-input' type='tel' maxlength='20' autocomplete='tel' placeholder='09XX XXX XXXX'></div>"+
      "<p class='pos-empty-hint'>Leave the customer fields blank for an anonymous walk-in sale. A named customer is saved to the customer list.</p>"+
      "<div class='pos-checkout-field'><label for='posProductSearch'>Search Product</label><input id='posProductSearch' class='pos-input' type='search' placeholder='Search products by name or code...' autocomplete='off'><div id='posProductResults' class='pos-product-results' aria-live='polite'><p class='pos-empty-hint'>Start typing to search active products.</p></div></div>"+
      "<div class='pos-lines-heading'><strong>Active Lines</strong><span id='posLineCount'>0 products</span></div>"+
      "<div id='posActiveLines' class='pos-active-lines'><p class='pos-empty-hint'>No products added yet.</p></div>"+
      "<div class='pos-total-card'><div><span>Grand Total</span><strong id='posGrandTotal'>"+money(0)+"</strong></div><small>Preview only. The database re-reads prices and stock and calculates the saved total.</small></div>"+
      "<div class='pos-checkout-field'><label for='posPaymentMethod'>Payment Method</label><select id='posPaymentMethod' class='pos-input'><option value='cash'>Cash</option><option value='gcash'>GCash</option><option value='bank_transfer'>Bank Transfer</option></select></div>"+
      "<p id='posCheckoutMessage' class='pos-checkout-message' role='status'></p>"+
      "<div class='pos-checkout-actions'><button class='outline' id='posCancelSale' type='button'>Cancel</button><button class='soft' id='posCompleteSale' type='button' disabled>Complete Sale</button></div>"+
      "<p class='pos-receipt-disclaimer'>A simple sales record will be generated. It is not an official receipt.</p></div>";
    document.getElementById("posProductSearch").addEventListener("input",function(e){renderPosProductResults(e.target.value);});
    document.getElementById("posNewCustomerName").addEventListener("input",function(){posSaleIdempotencyKey=createPosIdempotencyKey();});
    document.getElementById("posNewCustomerPhone").addEventListener("input",function(){posSaleIdempotencyKey=createPosIdempotencyKey();});
    document.getElementById("posCustomerSelect").addEventListener("change",function(){posSaleIdempotencyKey=createPosIdempotencyKey();});
    document.getElementById("posCancelSale").onclick=function(){beginNewPosSale();setPosCheckoutMessage("Checkout cleared. No sale was saved.","success");};
    document.getElementById("posCompleteSale").onclick=completePosSale;
    renderPosActiveLines();
  } catch(error) {
    panel.innerHTML="<div class='pos-load-error'><p>Products and customers could not be loaded.</p><p>"+safeText(error.message||"Please try again.")+"</p><button class='outline' id='retryPosReferences' type='button'>Try Again</button></div>";
    document.getElementById("retryPosReferences").onclick=function(){posProducts=[];posCustomers=[];renderPosCheckoutPanel();};
  }
}
function setPosCheckoutMessage(message,kind) {
  const e=document.getElementById("posCheckoutMessage");if(!e)return;
  e.textContent=message||"";e.className="pos-checkout-message"+(message?" is-"+(kind||"error"):"");
}
function renderPosProductResults(searchTerm) {
  const results=document.getElementById("posProductResults");if(!results)return;
  results.replaceChildren();
  const term=String(searchTerm||"").trim().toLowerCase();
  if(!term){const p=document.createElement("p");p.className="pos-empty-hint";p.textContent="Start typing to search active products.";results.appendChild(p);return;}
  const matches=posProducts.filter(function(p){
    return String(p.product_name||"").toLowerCase().includes(term)||String(p.product_code||"").toLowerCase().includes(term)||String(p.category||"").toLowerCase().includes(term);
  }).slice(0,8);
  if(!matches.length){const p=document.createElement("p");p.className="pos-empty-hint";p.textContent="No active products match that search.";results.appendChild(p);return;}
  matches.forEach(function(product){
    const b=document.createElement("button");b.type="button";b.className="pos-product-result";b.disabled=Number(product.stock_quantity)<=0;
    const title=document.createElement("span");title.className="pos-product-result-title";title.textContent=product.product_name||"Unnamed product";
    const meta=document.createElement("small");meta.textContent=(product.product_code||"No code")+" · "+money(product.price)+" · Stock: "+Number(product.stock_quantity||0)+" "+(product.unit||"");
    b.append(title,meta);
    b.addEventListener("click",function(){
      const existing=posBasket.find(function(line){return line.productId===product.id;});
      const next=(existing?existing.quantity:0)+1;
      if(next>Number(product.stock_quantity||0)){setPosCheckoutMessage("Only "+Number(product.stock_quantity||0)+" "+(product.unit||"unit(s)")+" available for "+product.product_name+".");return;}
      if(existing)existing.quantity=next;else posBasket.push({productId:product.id,quantity:1});
      setPosCheckoutMessage("");renderPosActiveLines();
    });
    results.appendChild(b);
  });
}
function renderPosActiveLines() {
  const container=document.getElementById("posActiveLines"),totalElement=document.getElementById("posGrandTotal"),countElement=document.getElementById("posLineCount"),complete=document.getElementById("posCompleteSale");
  if(!container||!totalElement||!countElement||!complete)return;
  container.replaceChildren();
  if(!posBasket.length){const p=document.createElement("p");p.className="pos-empty-hint";p.textContent="No products added yet.";container.appendChild(p);}
  let total=0;
  posBasket.forEach(function(line){
    const product=posProducts.find(function(p){return p.id===line.productId;});if(!product)return;
    const price=Number(product.price||0);total+=price*line.quantity;
    const row=document.createElement("div");row.className="pos-active-line";
    const desc=document.createElement("div");desc.className="pos-active-line-description";
    const name=document.createElement("strong");name.textContent=product.product_name||"Product";
    const detail=document.createElement("small");detail.textContent=money(price)+" each · "+Number(product.stock_quantity||0)+" available";desc.append(name,detail);
    const controls=document.createElement("div");controls.className="pos-active-line-controls";
    const input=document.createElement("input");input.type="number";input.min="1";input.max=String(Number(product.stock_quantity||0));input.step="1";input.value=String(line.quantity);input.setAttribute("aria-label","Quantity for "+(product.product_name||"product"));
    input.addEventListener("change",function(){
      const next=Number(input.value);
      if(!Number.isInteger(next)||next<1||next>Number(product.stock_quantity||0)){input.value=String(line.quantity);setPosCheckoutMessage("Enter a whole quantity from 1 to "+Number(product.stock_quantity||0)+" for "+product.product_name+".");return;}
      line.quantity=next;setPosCheckoutMessage("");renderPosActiveLines();
    });
    const remove=document.createElement("button");remove.type="button";remove.className="pos-remove-line";remove.textContent="Remove";
    remove.addEventListener("click",function(){posBasket=posBasket.filter(function(item){return item.productId!==line.productId;});setPosCheckoutMessage("");renderPosActiveLines();});
    controls.append(input,remove);row.append(desc,controls);container.appendChild(row);
  });
  totalElement.textContent=money(total);countElement.textContent=posBasket.length+" "+(posBasket.length===1?"product":"products");complete.disabled=posBasket.length===0||posSaleSubmissionInProgress;
}
async function completePosSale() {
  if(posSaleSubmissionInProgress)return;
  if(!posBasket.length){setPosCheckoutMessage("Add at least one product before completing the sale.");return;}
  if(posBasket.some(function(line){return !Number.isInteger(Number(line.quantity))||Number(line.quantity)<=0;})){setPosCheckoutMessage("Every product quantity must be a positive whole number.");return;}
  const button=document.getElementById("posCompleteSale"),cancel=document.getElementById("posCancelSale"),customer=document.getElementById("posCustomerSelect"),payment=document.getElementById("posPaymentMethod");
  const newCustomerName=document.getElementById("posNewCustomerName"),newCustomerPhone=document.getElementById("posNewCustomerPhone");
  if(!button||!customer||!payment||!newCustomerName||!newCustomerPhone)return;
  if(newCustomerName.value.trim()&&customer.value){setPosCheckoutMessage("Choose an existing customer or enter a new walk-in customer, not both.");return;}
  if(newCustomerPhone.value.trim()&&!newCustomerName.value.trim()){setPosCheckoutMessage("Enter the walk-in customer name before adding a phone number.");return;}
  if(!posSaleIdempotencyKey)posSaleIdempotencyKey=createPosIdempotencyKey();
  posSaleSubmissionInProgress=true;button.disabled=true;button.textContent="Saving Sale...";if(cancel)cancel.disabled=true;
  setPosCheckoutMessage("Validating current prices and stock, then saving the sale...","loading");
  try {
    const result=await supabase.rpc("create_admin_pos_sale_with_customer",{
      p_organization_id:ORG_ID,p_customer_id:customer.value||null,
      p_customer_name:newCustomerName.value.trim()||null,p_customer_phone:newCustomerPhone.value.trim()||null,
      p_payment_method:payment.value,p_idempotency_key:posSaleIdempotencyKey,
      p_items:posBasket.map(function(line){return {product_id:line.productId,quantity:Number(line.quantity)};})
    });
    if(result.error)throw result.error;
    const data=result.data;
    if(!data||!data.sale_id||!data.sale_number)throw new Error("The database did not return a saved sale number. Refresh Transactions before retrying.");
    const saleId=data.sale_id;posBasket=[];posSaleIdempotencyKey=createPosIdempotencyKey();notify("Sale "+data.sale_number+" saved successfully.");
    selectedOrderId=saleId;await loadTransactionsPage();
    if(orders.some(function(o){return o.id===saleId;})){selectedOrderId=saleId;renderOrderRows();setTransactionPanelMode("details");await renderOrderDetails();}
  } catch(error) {
    console.error("POS sale error:",error);
    setPosCheckoutMessage(error.message||"The sale could not be confirmed. Your basket is kept; retrying will reuse the same submission key.","error");
  } finally {
    posSaleSubmissionInProgress=false;
    const current=document.getElementById("posCompleteSale"),cancelCurrent=document.getElementById("posCancelSale");
    if(current){current.disabled=posBasket.length===0;current.textContent="Complete Sale";}if(cancelCurrent)cancelCurrent.disabled=false;
  }
}
async function renderPosReceiptDetails(order,container) {
  const result=await supabase.from("pos_sale_items").select("product_name,quantity,unit_price,line_total")
    .eq("sale_id",order.id).order("created_at",{ascending:true}).order("id",{ascending:true});
  if(result.error){container.textContent="Unable to load POS receipt: "+result.error.message;return;}
  const labels={cash:"Cash",gcash:"GCash",bank_transfer:"Bank Transfer"};
  const lines=(result.data||[]).map(function(item){return "<div class='pos-receipt-line'><span>"+safeText(item.product_name)+" × "+Number(item.quantity)+"</span><strong>"+money(item.line_total)+"</strong><small>"+money(item.unit_price)+" each</small></div>";}).join("");
  container.innerHTML="<div class='pos-receipt-view'><div class='pos-receipt-notice'>NOT AN OFFICIAL RECEIPT</div>"+
    "<h2>"+safeText(order.order_number||"POS Sale")+"</h2>"+
    "<p>"+safeText(philippineDateLabel(order.created_at,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))+"</p>"+
    "<div class='pos-receipt-meta'><span>Customer</span><strong>"+safeText(order.customer_name||"Walk-in Customer")+"</strong></div>"+
    "<div class='pos-receipt-meta'><span>Payment</span><strong>"+safeText(labels[order.payment_method]||order.payment_method||"Not recorded")+"</strong></div>"+
    "<div class='pos-receipt-lines'>"+(lines||"<p>No sale items found.</p>")+"</div>"+
    "<div class='pos-receipt-total'><span>Total</span><strong>"+money(order.total_amount)+"</strong></div>"+
    "<p class='pos-receipt-footnote'>This is a simple sales record and is not an official receipt.</p></div>";
}

function isReportPaidSale(order) {
  return order.payment_status === "paid" &&
    !["cancelled", "rejected"].includes(order.order_status);
}

function philippineDateLabel(value, options = { year: "numeric", month: "short", day: "numeric" }) {
  if (!value) return "Date not available";
  return new Intl.DateTimeFormat("en-PH", { ...options, timeZone: "Asia/Manila" }).format(new Date(value));
}

function addPhilippineCalendarDay(dateValue) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return [next.getUTCFullYear(), String(next.getUTCMonth() + 1).padStart(2, "0"), String(next.getUTCDate()).padStart(2, "0")].join("-");
}

function isUnpaidOrder(order) {
  return ["unpaid", "pending"].includes(order.payment_status) &&
    !["cancelled", "rejected"].includes(order.order_status);
}

function orderPaymentMethodLabel(method) {
  const labels = { cash_on_delivery: "Cash on Delivery", pay_upon_pickup: "Pay upon Pickup", gcash_demo: "GCash", maya_demo: "Maya", bank_transfer_demo: "Bank Transfer", cash: "Cash", gcash: "GCash", bank_transfer: "Bank Transfer" };
  return labels[method] || String(method || "Not recorded").replace(/[_-]+/g, " ");
}

function isDemoPaymentMethod(method) {
  return ["gcash_demo", "maya_demo", "bank_transfer_demo"].includes(method);
}

function getOrderManagementFilteredOrders() {
  const term = orderManagementFilters.search.trim().toLowerCase();
  const startMs = orderManagementFilters.from ? Date.parse(orderManagementFilters.from + "T00:00:00+08:00") : null;
  const endExclusiveMs = orderManagementFilters.to ? Date.parse(addPhilippineCalendarDay(orderManagementFilters.to) + "T00:00:00+08:00") : null;
  return orders.filter(order => {
    if (orderManagementSource === "customers" && selectedCustomerId && order.customer_id !== selectedCustomerId) return false;
    const customer = getCustomer(order.customer_id);
    const matchesSearch = !term ||
      String(order.order_number || "").toLowerCase().includes(term) ||
      String(order.customer_name || customer?.full_name || "Customer").toLowerCase().includes(term);
    const matchesStatus = orderManagementFilters.status === "all" || order.order_status === orderManagementFilters.status;
    const matchesPayment = orderManagementFilters.payment === "all" ||
      (orderManagementFilters.payment === "unpaid" && isUnpaidOrder(order)) ||
      (orderManagementFilters.payment === "paid" && order.payment_status === "paid") ||
      (orderManagementFilters.payment === "failed" && order.payment_status === "failed");
    const matchesFulfillment = orderManagementFilters.fulfillment === "all" || order.fulfillment_method === orderManagementFilters.fulfillment;
    const created = new Date(order.created_at).getTime();
    const matchesFrom = startMs === null || (Number.isFinite(created) && created >= startMs);
    const matchesTo = endExclusiveMs === null || (Number.isFinite(created) && created < endExclusiveMs);
    return matchesSearch && matchesStatus && matchesPayment && matchesFulfillment && matchesFrom && matchesTo;
  });
}

function renderOrderManagement(options = {}) {
  orderManagementSource = options.source || "customers";
  title.textContent = orderManagementSource === "transactions" ? "Transactions & Sales" : "Order Management";
  orderManagementFilters = { search: "", status: "all", payment: "all", fulfillment: "all", from: "", to: "" };
  orderManagementPage = 1;

  const selectedCustomer = orderManagementSource === "customers" && selectedCustomerId ? getCustomer(selectedCustomerId) : null;
  const heading = orderManagementSource === "transactions"
    ? "Transactions & Sales"
    : selectedCustomer
      ? "Customer Order Management — " + organizationCustomerDisplayName(selectedCustomer)
      : "Customer Order Management";

  const transactionActionPanel = orderManagementSource === "transactions"
    ? "<article class='card panel pos-side-panel'><div class='panelhead'><div><h3 id='transactionPanelTitle'>Checkout Operations</h3><p id='transactionPanelDescription'>Create a new in-store sale.</p></div></div><div id='posCheckoutPanel' class='pos-checkout-mount'></div><div id='orderDetails' style='margin-top:16px;color:#85877e' hidden></div></article>"
    : "<article class='card panel'><div class='panelhead'><div><h3>Order Details</h3><p>Selected order and actions</p></div></div><div id='orderDetails' style='margin-top:16px;color:#85877e'>Select an order to view its details.</div></article>";

  content.innerHTML = `
    <div class="sectiontitle">
      <div><h2>${safeText(heading)}</h2><p>${orderManagementSource === "transactions" ? "Review all Organization A orders and sales." : selectedCustomer ? "Review and manage orders placed by this customer." : "Review and manage customer orders separately from the Transactions & Sales overview."}</p></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="outline" id="backToCustomers">${orderManagementSource === "transactions" ? "← Back to Dashboard" : "← Back to Customers"}</button>
        <button class="soft" id="refreshOrders">↻ Refresh Orders</button>
      </div>
    </div>
    <section class="stats" id="orderSummaryCards" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:16px"></section>
    <p style="font-size:11px;color:#85877e;margin:-5px 0 14px">${orderManagementSource === "transactions" ? "Summary cards show all authorized Organization A orders and are not changed by the filters below." : selectedCustomer ? "Summary cards and order list are limited to the selected customer." : "Summary cards show all authorized customer orders; select a customer first to narrow this view."}</p>
    <section class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));align-items:stretch">
      <article class="card panel">
        <div class="panelhead"><div><h3 id="orderListTitle">Customer Orders</h3><p>Search and filter the complete order list.</p></div><span class="count" id="orderCount"></span></div>
        <div class="order-management-filters" id="orderFilters">
          <input id="orderSearch" type="search" placeholder="Search order number or customer" aria-label="Search orders">
          <select id="orderStatusFilter" aria-label="Filter order status">
            <option value="all">All order statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="processing">Processing</option><option value="ready_for_pickup">Ready for Pickup</option><option value="out_for_delivery">Out for Delivery</option><option value="completed">Completed</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option>
          </select>
          <select id="orderPaymentFilter" aria-label="Filter payment status"><option value="all">All payment statuses</option><option value="unpaid">Pending / Unpaid (excluding cancelled/rejected)</option><option value="failed">Failed</option><option value="paid">Paid</option></select>
          <select id="orderFulfillmentFilter" aria-label="Filter fulfillment"><option value="all">All fulfillment methods</option><option value="delivery">Delivery</option><option value="pickup">Pickup</option><option value="in_store">In-store</option></select>
          <label style="font-size:10px;color:#66758a">From (Philippine date)<input id="orderDateFrom" type="date" aria-label="Start date" style="display:block;width:100%;margin-top:4px"></label>
          <label style="font-size:10px;color:#66758a">To (Philippine date)<input id="orderDateTo" type="date" aria-label="End date" style="display:block;width:100%;margin-top:4px"></label>
          <button class="outline" id="clearOrderFilters" type="button" style="grid-column:1/-1">Clear Filters</button>
        </div>
        <div class="tablewrap"><table><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>DATE</th><th>TOTAL</th><th>STATUS</th><th>PAYMENT</th></tr></thead><tbody id="orderRows"><tr><td colspan="6">Loading orders...</td></tr></tbody></table></div>
      </article>
      ${transactionActionPanel}
    </section>`;

  renderOrderManagementSummary();

  if (orderManagementSource === "transactions") {
    const actionButtons = document.getElementById("refreshOrders")?.parentElement;
    const newSaleButton = document.createElement("button");
    newSaleButton.className = "pos-new-sale-button";
    newSaleButton.id = "newPosSale";
    newSaleButton.type = "button";
    newSaleButton.textContent = "+ New Sale";
    newSaleButton.onclick = beginNewPosSale;
    if (actionButtons) actionButtons.insertBefore(newSaleButton, document.getElementById("refreshOrders"));
    setTransactionPanelMode("checkout");
    renderPosCheckoutPanel();
  }

  document.getElementById("backToCustomers").onclick = () => {
    if (orderManagementSource === "transactions") navigate("dashboard");
    else loadOrganizationCustomerManagement();
  };
  const bindFilter = (id, key, eventName) => {
    const element = document.getElementById(id);
    element.addEventListener(eventName, () => {
      orderManagementFilters[key] = element.value;
      renderOrderRows();
    });
  };
  bindFilter("orderSearch", "search", "input");
  bindFilter("orderStatusFilter", "status", "change");
  bindFilter("orderPaymentFilter", "payment", "change");
  bindFilter("orderFulfillmentFilter", "fulfillment", "change");
  bindFilter("orderDateFrom", "from", "change");
  bindFilter("orderDateTo", "to", "change");
  ["orderDateFrom", "orderDateTo"].forEach(id => {
    document.getElementById(id).addEventListener("change", () => {
      const from = document.getElementById("orderDateFrom").value;
      const to = document.getElementById("orderDateTo").value;
      if (from && to && from > to) {
        notify("The start date must be on or before the end date.");
        document.getElementById(id).value = "";
        orderManagementFilters[id === "orderDateFrom" ? "from" : "to"] = "";
        renderOrderRows();
      }
    });
  });
  document.getElementById("clearOrderFilters").onclick = () => {
    orderManagementFilters = { search: "", status: "all", payment: "all", fulfillment: "all", from: "", to: "" };
    ["orderSearch","orderStatusFilter","orderPaymentFilter","orderFulfillmentFilter","orderDateFrom","orderDateTo"].forEach(id => {
      const el = document.getElementById(id);
      el.value = ["orderStatusFilter","orderPaymentFilter","orderFulfillmentFilter"].includes(id) ? "all" : "";
    });
    renderOrderRows();
  };
  document.getElementById("refreshOrders").onclick = async () => {
    const button = document.getElementById("refreshOrders");
    if (!button || button.disabled) return;
    button.disabled = true;
    button.textContent = "Refreshing...";
    try {
      const refreshed = await refreshOrderSourceData();
      if (!refreshed) throw new Error("Orders could not be refreshed. Please try again.");
      if (selectedOrderId && !orders.some(order => order.id === selectedOrderId)) selectedOrderId = null;
      renderOrderManagementSummary();
      renderOrderRows();
      if (selectedOrderId) await renderOrderDetails();
      else document.getElementById("orderDetails").textContent = "Select an order to view its details.";
      notify("Orders refreshed.");
    } catch (error) {
      console.error("Order refresh error:", error);
      notify("Unable to refresh orders: " + (error.message || "Unknown error"));
      const details = document.getElementById("orderDetails");
      if (details) details.textContent = "Orders could not be refreshed. Your previous list is still shown.";
    } finally {
      button.disabled = false;
      button.textContent = "↻ Refresh Orders";
    }
  };
  renderOrderRows();
}

function renderOrderManagementSummary() {
  const container = document.getElementById("orderSummaryCards");
  if (!container) return;
  const scopedOrders = orderManagementSource === "customers" && selectedCustomerId
    ? orders.filter(order => order.customer_id === selectedCustomerId)
    : orders;
  const isCustomerView = orderManagementSource === "customers";
  const scopeLabel = isCustomerView && selectedCustomerId
    ? "Selected customer only"
    : orderManagementSource === "transactions"
      ? "All authorized Organization A orders and POS sales"
      : "All authorized Organization A customers";
  const totalCount = scopedOrders.length;
  const pendingCount = scopedOrders.filter(order => order.order_status === "pending").length;
  const unpaidCount = scopedOrders.filter(isUnpaidOrder).length;
  const paidSales = scopedOrders.filter(isReportPaidSale).reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  container.innerHTML = `
    <article class="card stat"><div>${orderManagementSource === "transactions" ? "Total Orders & Sales" : "Total Orders"} <span class="ico blue">▤</span></div><strong>${totalCount.toLocaleString("en-PH")}</strong><small>${scopeLabel}</small></article>
    <article class="card stat"><div>Pending Orders <span class="ico gold">◷</span></div><strong>${pendingCount.toLocaleString("en-PH")}</strong><small>${scopeLabel}</small></article>
    <article class="card stat"><div class="order-summary-label">Pending / Unpaid <span class="ico red">₱</span></div><strong>${unpaidCount.toLocaleString("en-PH")}</strong><small>${scopeLabel}</small></article>
    <article class="card stat"><div>Paid Sales <span class="ico green">↗</span></div><strong>${money(paidSales)}</strong><small>${orderManagementSource === "transactions" ? "Paid online orders and completed POS sales" : "Paid, non-cancelled/rejected orders · customer view"}</small></article>
  `;
}

function renderOrderRows() {
  const tbody = document.getElementById("orderRows");
  const count = document.getElementById("orderCount");
  if (!tbody || !count) return;
  const orderList = getOrderManagementFilteredOrders();
  const scopedTotal = orderManagementSource === "customers" && selectedCustomerId
    ? orders.filter(order => order.customer_id === selectedCustomerId).length
    : orders.length;
  count.textContent = `${orderList.length.toLocaleString("en-PH")} of ${scopedTotal.toLocaleString("en-PH")} orders`;
  const listTitle = document.getElementById("orderListTitle");
  if (listTitle && selectedCustomerId) {
    const customer = getCustomer(selectedCustomerId);
    listTitle.textContent = `Orders — ${customer?.full_name || "Customer"}`;
  } else if (listTitle) {
    listTitle.textContent = orderManagementSource === "transactions" ? "Transactions" : "Customer Orders";
  }
  tbody.replaceChildren();
  if (!orderList.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = orders.length ? "No orders match the current search or filters." : "No orders have been placed for this organization yet.";
    row.appendChild(cell);
    tbody.appendChild(row);
    return;
  }
  orderList.forEach(order => {
    const customer = getCustomer(order.customer_id);
    const customerName = order.sales_channel === "pos" ? (order.customer_name || "Walk-in Customer") : (customer?.full_name || "Customer");
    const row = document.createElement("tr");
    row.dataset.orderId = order.id;
    row.style.cursor = "pointer";
    if (order.id === selectedOrderId) row.style.background = "#e8f5eb";
    row.innerHTML = `
      <td class="ref">${safeText(order.order_number || order.id || "No Order ID")}</td>
      <td>${safeText(customerName)}</td>
      <td>${safeText(philippineDateLabel(order.created_at))}</td>
      <td>${money(order.total_amount)}</td>
      <td><span class="${statusClass(order.order_status)}">${statusText(order.order_status)}</span></td>
      <td><span class="${statusClass(order.payment_status)}">${statusText(order.payment_status)}</span></td>`;
    row.addEventListener("click", async () => {
      selectedOrderId = order.id;
      renderOrderRows();
      if (orderManagementSource === "transactions") setTransactionPanelMode("details");
      await renderOrderDetails();
    });
    tbody.appendChild(row);
  });
}

/* =========================================
   ORDER DETAILS AND STATUS ACTIONS
========================================= */

function allowedNextStatuses(order) {
  const statusOptions = {
    pending: ["approved", "rejected", "cancelled"],

    approved: ["processing", "rejected", "cancelled"],

    processing: [
      "ready_for_pickup",
      "out_for_delivery",
      "cancelled",
    ],

    ready_for_pickup: ["completed", "cancelled"],

    out_for_delivery: ["completed"],

    completed: [],
    rejected: [],
    cancelled: [],
  };

  let nextStatuses = statusOptions[order.order_status] || [];

  if (order.fulfillment_method === "pickup") {
    nextStatuses = nextStatuses.filter((status) => {
      return status !== "out_for_delivery";
    });
  } else {
    nextStatuses = nextStatuses.filter((status) => {
      return status !== "ready_for_pickup";
    });
  }

  return nextStatuses;
}

async function renderOrderDetails() {
  const container = document.getElementById("orderDetails");

  if (!container) return;

  const order = orders.find((item) => {
    return item.id === selectedOrderId;
  });

  if (!order) {
    container.textContent = "Select an order to view its details.";
    return;
  }

  const customer = getCustomer(order.customer_id);

  if (orderManagementSource === "transactions") setTransactionPanelMode("details");
  if (order.sales_channel === "pos") {
    container.textContent = "Loading POS receipt...";
    await renderPosReceiptDetails(order, container);
    return;
  }

  container.textContent = "Loading order items...";

  const { data: items, error } = await supabase
    .from("customer_order_items")
    .select("product_name, quantity, unit_price, subtotal")
    .eq("order_id", order.id);

  if (error) {
    container.textContent =
      "Unable to load order items: " + error.message;

    return;
  }

  const nextStatuses = allowedNextStatuses(order);

  const statusOptions = [
    order.order_status,
    ...nextStatuses,
  ]
    .map((status) => {
      return `
        <option value="${status}">
          ${statusText(status)}
        </option>
      `;
    })
    .join("");

  container.innerHTML = `
    <h2 style="font:700 17px Outfit;color:#1b4332;margin:0 0 5px">
      ${safeText(order.order_number)}
    </h2>

    <p style="font-size:12px;color:#85877e;margin:0 0 15px">
      ${dateText(order.created_at)}
    </p>

    <p style="font-size:11px">
      <b>Customer:</b>
      ${safeText(customer?.full_name || "Customer")}
    </p>

    <p style="font-size:11px">
      <b>Phone:</b>
      ${safeText(customer?.phone || "Not provided")}
    </p>

    <p style="font-size:11px">
      <b>Fulfillment:</b>
      ${order.fulfillment_method === "pickup" ? "Pickup" : "Delivery"}
    </p>

    <p style="font-size:11px"><b>Payment method:</b> ${safeText(orderPaymentMethodLabel(order.payment_method))}</p>
    <p style="font-size:11px"><b>Payment amount:</b> ${money(order.total_amount)}</p>
    <p style="font-size:11px"><b>Payment reference:</b> ${safeText(order.payment_reference || "Not applicable")}</p>

    ${
      order.delivery_address
        ? `
          <p style="font-size:11px">
            <b>Delivery address:</b>
            ${safeText(order.delivery_address)}
          </p>
        `
        : ""
    }

    ${
      order.customer_notes
        ? `
          <p style="font-size:11px">
            <b>Notes:</b>
            ${safeText(order.customer_notes)}
          </p>
        `
        : ""
    }

    <hr style="border:0;border-top:1px solid #eee;margin:16px 0">

    <h3 style="font:700 13px Outfit;margin:0 0 10px">
      Ordered Products
    </h3>

    <div id="orderItemList"></div>

    <h3 style="color:#1b4332">
      Total: ${money(order.total_amount)}
    </h3>

    <p style="font-size:11px">
      <b>Order Status:</b>
      <span class="${statusClass(order.order_status)}">
        ${statusText(order.order_status)}
      </span>
    </p>

    <p style="font-size:11px">
      <b>Payment Status:</b>
      <span class="${statusClass(order.payment_status)}">
        ${statusText(order.payment_status)}
      </span>
    </p>

    ${
      nextStatuses.length
        ? `
          <label style="display:block;font-size:11px;font-weight:bold;margin-top:14px">
            Update Order Status
          </label>

          <select
            id="orderStatusSelect"
            style="width:100%;padding:10px;border:1px solid #ddd;border-radius:7px;margin:8px 0"
          >
            ${statusOptions}
          </select>

          <button class="soft full" id="saveOrderStatus">
            Save Order Status
          </button>
        `
        : `
          <p style="font-size:11px;color:#85877e">
            This order is closed and cannot be changed.
          </p>
        `
    }

    ${
      ["unpaid", "pending", "failed"].includes(order.payment_status) &&
      !["rejected", "cancelled"].includes(order.order_status)
        ? `
          <button class="outline full" id="markOrderPaid" style="margin-top:10px">Mark as Paid</button>
          ${isDemoPaymentMethod(order.payment_method) && order.payment_status === "pending" ? '<button class="outline full" id="markOrderFailed" style="margin-top:8px">Mark as Failed</button>' : ""}
        `
        : ""
    }
  `;

  const itemList = document.getElementById("orderItemList");

  if (!items || !items.length) {
    itemList.textContent = "No order items found.";
  } else {
    items.forEach((item) => {
      const line = document.createElement("div");

      line.style.display = "flex";
      line.style.justifyContent = "space-between";
      line.style.gap = "10px";
      line.style.padding = "8px 0";
      line.style.borderBottom = "1px solid #eee";
      line.style.fontSize = "11px";

      line.innerHTML = `
        <span>
          ${safeText(item.product_name)} × ${item.quantity}
          <br>
          <small style="color:#85877e">
            ${money(item.unit_price)} each
          </small>
        </span>

        <b>${money(item.subtotal)}</b>
      `;

      itemList.appendChild(line);
    });
  }

  const saveButton = document.getElementById("saveOrderStatus");

  if (saveButton) {
    saveButton.onclick = async () => {
      if (orderUpdateInProgress) return;
      const newStatus =
        document.getElementById("orderStatusSelect").value;

      if (["rejected", "cancelled"].includes(newStatus)) {
        const confirmed = confirm(
          `Change this order to ${statusText(newStatus)}? ` +
          "Its ordered stock will be returned to inventory."
        );

        if (!confirmed) return;
      }

      await updateOrder(order, newStatus, null);
    };
  }

  const paidButton = document.getElementById("markOrderPaid");

  if (paidButton) {
    paidButton.onclick = async () => {
      if (orderUpdateInProgress) return;
      const confirmed = confirm(
        isDemoPaymentMethod(order.payment_method)
          ? "Record this simulated payment as Paid? No money will be transferred."
          : "Confirm that cash has been received for this order?"
      );

      if (!confirmed) return;

      await updateOrder(order, order.order_status, "paid");
    };
  }
  const failedButton = document.getElementById("markOrderFailed");
  if (failedButton) {
    failedButton.onclick = async () => {
      if (orderUpdateInProgress) return;
      if (!confirm("Record this simulated payment as Failed? No money will be transferred.")) return;
      await updateOrder(order, order.order_status, "failed");
    };
  }
}

/* =========================================
   UPDATE ORDER THROUGH SECURE RPC
========================================= */

async function updateOrder(order, newStatus, newPaymentStatus) {
  if (orderUpdateInProgress) return;
  const effectivePaymentStatus = newPaymentStatus || order?.payment_status;
  if (newStatus === "completed" && effectivePaymentStatus !== "paid") {
    const warning = "This order cannot be marked Completed until its payment is marked Paid. Mark the payment as Paid, then save the order status.";
    notify(warning);
    const details = document.getElementById("orderDetails");
    if (details) {
      let notice = details.querySelector(".order-payment-completion-warning");
      if (!notice) {
        notice = document.createElement("p");
        notice.className = "order-payment-completion-warning";
        notice.setAttribute("role", "alert");
        details.prepend(notice);
      }
      notice.textContent = warning;
    }
    return;
  }
  orderUpdateInProgress = true;
  const saveButton = document.getElementById("saveOrderStatus");
  const paidButton = document.getElementById("markOrderPaid");
  const failedButton = document.getElementById("markOrderFailed");
  if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Saving..."; }
  if (paidButton) { paidButton.disabled = true; paidButton.textContent = "Updating payment..."; }
  if (failedButton) { failedButton.disabled = true; failedButton.textContent = "Updating payment..."; }
  let updateSaved = false;
  try {
    const { error } = await supabase.rpc("admin_update_customer_order", {
      p_order_id: order.id,
      p_order_status: newStatus,
      p_payment_status: newPaymentStatus,
    });
    if (error) throw error;
    updateSaved = true;
    const refreshed = await refreshOrderSourceData();
    if (!refreshed) throw new Error("The update was saved, but the latest order list could not be reloaded. Refresh orders to verify.");
    renderOrderManagementSummary();
    renderOrderRows();
    if (orders.some(item => item.id === selectedOrderId)) await renderOrderDetails();
    else document.getElementById("orderDetails").textContent = "Select an order to view its details.";
    notify("Order updated successfully.");
    refreshAdminNotifications();
  } catch (error) {
    console.error("Order update error:", error);
    notify((updateSaved ? "Order saved, but refresh failed: " : "Could not update order: ") + (error.message || "Unknown error"));
    const details = document.getElementById("orderDetails");
    if (details) details.textContent = updateSaved
      ? "The update was saved. Refresh orders to confirm the latest details."
      : "The update could not be confirmed. Refresh orders before trying again.";
  } finally {
    orderUpdateInProgress = false;
    const currentSave = document.getElementById("saveOrderStatus");
    const currentPaid = document.getElementById("markOrderPaid");
    const currentFailed = document.getElementById("markOrderFailed");
    if (currentSave) { currentSave.disabled = false; currentSave.textContent = "Save Order Status"; }
    if (currentPaid) { currentPaid.disabled = false; currentPaid.textContent = "Mark as Paid"; }
    if (currentFailed) { currentFailed.disabled = false; currentFailed.textContent = "Mark as Failed"; }
  }
}

/* =========================================
   REFRESH AND INITIALIZE CUSTOMER PAGE
========================================= */

async function refreshCustomerData() {
  try {
    await loadCustomerAndOrderData();

    notify("Customer and order data refreshed.");
  } catch (error) {
    console.error("Customer data loading error:", error);

    notify("Unable to load data: " + error.message);
  }
}

async function loadCustomerManagement() {
  try {
    await loadCustomerAndOrderData();

    renderCustomerManagement();
  } catch (error) {
    console.error("Customer management loading error:", error);

    content.innerHTML = `
      <section class="card panel">
        <h2>Unable to load Customer Management</h2>

        <p>${safeText(error.message)}</p>

        <button class="soft" id="retryCustomerLoad">
          Try Again
        </button>
      </section>
    `;

    document.getElementById("retryCustomerLoad").onclick =
      loadCustomerManagement;
  }
}

/* =========================================
   OPEN PAGE FROM URL HASH
========================================= */

// Initial route is restored after all page modules and state are initialized.


/* =========================================
   ORGANIZATION CUSTOMER MANAGEMENT
========================================= */

let organizationCustomers = [];
let selectedOrganizationCustomerId = null;
let organizationCustomerPage = 1;
let organizationCustomerPageSize = 10;

async function loadOrganizationCustomerManagement() {
  title.textContent = "Customer Accounts & Orders";

  content.innerHTML = `
    <div class="sectiontitle">
      <div>
        <h2>Customer Accounts &amp; Orders</h2>
        <p>Manage individual and business customers.</p>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="outline" id="refreshOrganizationCustomers">
          ↻ Refresh
        </button>
        <button class="soft" id="addOrganizationCustomer">
          + Add Customer
        </button>
      </div>
    </div>

    <section class="grid organization-customer-layout"
      style="grid-template-columns:minmax(0,1.6fr) minmax(280px,1fr);align-items:stretch">

      <article class="card panel">
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:15px">
          <input id="organizationCustomerSearch"
            placeholder="Search customers..."
            style="max-width:240px;margin:0;padding:9px 11px;border:1px solid #e5e1d8;border-radius:7px;background:#fff;font:12px DM Sans">

<select id="organizationCustomerTypeFilter"
  style="padding:9px 11px;border:1px solid #e5e1d8;
  border-radius:7px;background:#fff;font:12px DM Sans">

  <option value="all">Type: All</option>
  <option value="individual">Individual</option>
  <option value="business">Business</option>
</select>

<select id="organizationCustomerStatusFilter" aria-label="Filter customer status"
  style="padding:9px 11px;border:1px solid #e5e1d8;border-radius:7px;background:#fff;font:12px DM Sans">
  <option value="all">Status: All</option>
  <option value="active">Active</option>
  <option value="inactive">Inactive</option>
</select>

<label class="organization-customer-page-size-label" for="organizationCustomerPageSize">
  Show <select id="organizationCustomerPageSize" aria-label="Customers per page">
    <option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option>
  </select>
</label>

          <span class="count" id="organizationCustomerCount">
            Loading...
          </span>
        </div>

        <div class="tablewrap" style="margin-top:0">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>CUSTOMER NAME</th>
                <th>TYPE</th>
                <th>TOTAL SPENT</th>
                <th>STATUS</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="organizationCustomerRows">
              <tr><td colspan="6">Loading customers...</td></tr>
            </tbody>
          </table>
        </div>
        <div class="organization-customer-pagination" id="organizationCustomerPagination" aria-label="Customer list pages"></div>
      </article>

      <article class="card panel organization-customer-details-panel">
        <button class="outline organization-customer-back" id="backToOrganizationCustomers" type="button">
          ← Back to Customers
        </button>
        <div class="panelhead">
          <div>
            <h3 id="organizationCustomerDetailsTitle">Customer Details</h3>
            <p id="organizationCustomerDetailsSubtitle">
              Select a customer or add a new one.
            </p>
          </div>
        </div>

        <div id="organizationCustomerDetails" style="margin-top:18px">
          <p style="color:#85877e">
            Customer information will appear here.
          </p>
        </div>
      </article>
    </section>
  `;

  document.getElementById("refreshOrganizationCustomers").onclick =
    loadOrganizationCustomerManagement;

  document.getElementById("addOrganizationCustomer").onclick = () => {
    document.querySelector(".organization-customer-layout")?.classList.add("is-detail-open");
    showOrganizationCustomerForm(null);
  };

  document.getElementById("backToOrganizationCustomers").onclick = () => {
    document.querySelector(".organization-customer-layout")?.classList.remove("is-detail-open");
  };

  const resetCustomerListPage = () => {
    organizationCustomerPage = 1;
    renderOrganizationCustomerRows();
  };
  document.getElementById("organizationCustomerSearch").oninput = resetCustomerListPage;
  document.getElementById("organizationCustomerTypeFilter").onchange = resetCustomerListPage;
  document.getElementById("organizationCustomerStatusFilter").onchange = resetCustomerListPage;

  const pageSizeSelect = document.getElementById("organizationCustomerPageSize");
  pageSizeSelect.value = String(organizationCustomerPageSize);
  pageSizeSelect.onchange = () => {
    const nextSize = Number(pageSizeSelect.value);
    organizationCustomerPageSize = [10, 25, 50, 100].includes(nextSize) ? nextSize : 10;
    resetCustomerListPage();
  };

  await fetchOrganizationCustomers();

  renderOrganizationCustomerRows();

  if (selectedOrganizationCustomerId) {
    renderOrganizationCustomerDetails();
  }
}

function getOrganizationCustomerPaidTotal(customer) {
  const onlineTotal = customer.auth_user_id
    ? orders.filter(order => order.customer_id === customer.auth_user_id && order.payment_status === "paid")
        .reduce((total, order) => total + Number(order.total_amount || 0), 0)
    : 0;
  const posTotal = posSales
    .filter(sale => sale.customer_id === customer.id)
    .reduce((total, sale) => total + Number(sale.total_amount || 0), 0);
  return onlineTotal + posTotal;
}

function organizationCustomerDisplayName(customer) {
  if (!customer) return "Customer";

  return customer.customer_type === "business"
    ? (customer.business_name || customer.full_name || "—")
    : (customer.full_name || customer.business_name || "—");
}

async function fetchAllOrganizationRows(tableName, columns) {
  const pageSize = 500;
  const allRows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(tableName).select(columns)
      .eq("organization_id", ORG_ID)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const page = data || [];
    allRows.push(...page);
    if (page.length < pageSize) break;
  }
  return allRows;
}

async function fetchOrganizationCustomers() {
  try {
    const [customerData, orderData, posSaleData, accountResult, favoritesResult] = await Promise.all([
      fetchAllOrganizationRows("organization_customers", `
        id, organization_id, auth_user_id, customer_type, full_name,
        business_name, email, phone, address, status, notes, created_at
      `),
      fetchAllOrganizationRows("customer_orders", `
        id, order_number, created_at, customer_id, total_amount,
        payment_status, order_status, fulfillment_method, payment_method,
        payment_reference, delivery_address, customer_notes
      `),
      fetchAllOrganizationRows("pos_sales", `
        id, organization_id, sale_number, customer_id, customer_name,
        payment_method, total_amount, created_by, idempotency_key,
        request_fingerprint, created_at
      `),
      supabase.functions.invoke("manage-user-accounts", { body: { action: "list" } }),
      supabase.from("customer_favorites")
        .select("id, customer_id, product_id, created_at, products(product_name, product_code)")
        .order("created_at", { ascending: false })
    ]);
    if (accountResult.error) throw accountResult.error;
    if (!Array.isArray(accountResult.data?.customers)) {
      throw new Error("The account service returned an invalid customer list.");
    }
    if (favoritesResult.error) throw favoritesResult.error;
    customerFavorites = favoritesResult.data || [];
    posSales = posSaleData || [];
    organizationCustomers = customerData || [];
    const registeredAccounts = accountResult.data.customers;
    const accountsByUserId = new Map(registeredAccounts.map(account => [account.id, account]));
    const knownAccounts = new Set(organizationCustomers.map(customer => customer.auth_user_id).filter(Boolean));
    organizationCustomers.forEach(customer => {
      const account = customer.auth_user_id ? accountsByUserId.get(customer.auth_user_id) : null;
      if (!account) return;
      customer.full_name = account.name || customer.full_name;
      customer.email = account.email || customer.email;
      customer.phone = account.phone || customer.phone;
      customer.status = account.status || customer.status;
      customer.is_registered_account = true;
    });
    registeredAccounts.forEach(account => {
      if (!knownAccounts.has(account.id)) {
        organizationCustomers.push({
          id: account.id,
          organization_id: ORG_ID,
          auth_user_id: account.id,
          customer_type: "individual",
          full_name: account.name || "",
          business_name: null,
          email: account.email || null,
          phone: account.phone || null,
          address: null,
          status: account.status || "inactive",
          notes: null,
          created_at: null,
          is_registered_account: true
        });
        knownAccounts.add(account.id);
      }
    });
    customers = organizationCustomers.filter(customer => customer.auth_user_id).map(customer => ({
      id: customer.auth_user_id,
      full_name: organizationCustomerDisplayName(customer),
      phone: customer.phone,
    }));
    orders = orderData || [];
    const knownCustomers = new Set(customers.map(customer => customer.id));
    orders.forEach(order => {
      if (!knownCustomers.has(order.customer_id)) {
        customers.push({ id: order.customer_id, full_name: "Customer name unavailable", phone: null });
        knownCustomers.add(order.customer_id);
      }
    });
    return true;
  } catch (error) {
    console.error("Organization customer/order loading error:", error);
    notify("Unable to load customer orders: " + (error.message || "Unknown error"));
    return false;
  }
}

function filterOrganizationCustomers(rows, searchTerm, typeFilter, statusFilter) {
  const term = String(searchTerm || "").trim().toLowerCase();
  return (Array.isArray(rows) ? rows : []).filter(customer => {
    const matchesSearch = [
      customer.full_name, customer.business_name, customer.email,
      customer.phone, customer.customer_type
    ].some(value => String(value || "").toLowerCase().includes(term));
    const matchesType = typeFilter === "all" || customer.customer_type === typeFilter;
    const matchesStatus = statusFilter === "all" || customer.status === statusFilter;
    return matchesSearch && matchesType && matchesStatus;
  });
}

function paginateOrganizationCustomers(rows, requestedPage, requestedPageSize) {
  const pageSize = [10, 25, 50, 100].includes(Number(requestedPageSize)) ? Number(requestedPageSize) : 10;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(Math.max(1, Number(requestedPage) || 1), pageCount);
  const start = (page - 1) * pageSize;
  return { page, pageCount, pageSize, start, rows: rows.slice(start, start + pageSize) };
}

function renderOrganizationCustomerRows() {
  const tbody = document.getElementById("organizationCustomerRows");
  const count = document.getElementById("organizationCustomerCount");
  const search = document.getElementById("organizationCustomerSearch");
  const typeSelect = document.getElementById("organizationCustomerTypeFilter");
  const statusSelect = document.getElementById("organizationCustomerStatusFilter");
  const pager = document.getElementById("organizationCustomerPagination");
  if (!tbody || !count || !search || !typeSelect || !statusSelect) return;

  const filtered = filterOrganizationCustomers(organizationCustomers, search.value, typeSelect.value, statusSelect.value);
  const pagination = paginateOrganizationCustomers(filtered, organizationCustomerPage, organizationCustomerPageSize);
  organizationCustomerPage = pagination.page;
  count.textContent = filtered.length + (filtered.length === 1 ? " customer" : " customers");
  tbody.replaceChildren();

  if (!pagination.rows.length) {
    tbody.innerHTML = "<tr><td colspan='6'>No customers match your search or filters. Click Add Customer to create one.</td></tr>";
  } else {
    pagination.rows.forEach(customer => {
      const row = document.createElement("tr");
      row.dataset.customerId = customer.id;
      if (customer.id === selectedOrganizationCustomerId) row.style.background = "#e8f5eb";
      row.innerHTML =
        '<td class="ref" data-label="Customer ID" title="' + safeText(customer.id) + '">' + safeText(customer.id.slice(-8).toUpperCase()) + '</td>' +
        '<td data-label="Customer Name">' + safeText(organizationCustomerDisplayName(customer)) + '</td>' +
        '<td data-label="Type">' + safeText(customer.customer_type) + '</td>' +
        '<td data-label="Total Spent">' + money(getOrganizationCustomerPaidTotal(customer)) + '</td>' +
        '<td data-label="Status"><span class="' + (customer.status === "active" ? "tag" : "pending") + '">' + safeText(customer.status) + '</span></td>' +
        '<td class="organization-customer-actions" data-label="Actions">' + (customer.is_registered_account ? '<span class="customer-account-label">Account</span>' : '<button class="link" type="button" aria-label="Edit customer" data-customer-edit="' + safeText(customer.id) + '">Edit</button>') + '</td>';
      row.style.cursor = "pointer";
      row.addEventListener("click", event => {
        if (event.target.closest("[data-customer-edit]")) return;
        selectedOrganizationCustomerId = customer.id;
        document.querySelector(".organization-customer-layout")?.classList.add("is-detail-open");
        renderOrganizationCustomerRows();
        renderOrganizationCustomerDetails();
      });
      tbody.appendChild(row);
    });
  }

  if (pager) {
    const first = filtered.length ? pagination.start + 1 : 0;
    const last = Math.min(pagination.start + pagination.rows.length, filtered.length);
    pager.innerHTML =
      "<span>Showing " + first + "–" + last + " of " + filtered.length + "</span>" +
      "<div class='organization-customer-page-controls'>" +
      "<button type='button' data-customer-page='" + (pagination.page - 1) + "'" + (pagination.page <= 1 ? " disabled" : "") + ">Previous</button>" +
      "<span>Page " + pagination.page + " of " + pagination.pageCount + "</span>" +
      "<button type='button' data-customer-page='" + (pagination.page + 1) + "'" + (pagination.page >= pagination.pageCount ? " disabled" : "") + ">Next</button></div>";
    pager.querySelectorAll("[data-customer-page]").forEach(button => {
      button.addEventListener("click", () => {
        if (button.disabled) return;
        organizationCustomerPage = Number(button.dataset.customerPage);
        renderOrganizationCustomerRows();
      });
    });
  }

  tbody.querySelectorAll("[data-customer-edit]").forEach(button => {
    button.onclick = event => {
      event.stopPropagation();
      const customer = organizationCustomers.find(item => item.id === button.dataset.customerEdit);
      if (customer) {
        document.querySelector(".organization-customer-layout")?.classList.add("is-detail-open");
        showOrganizationCustomerForm(customer);
      }
    };
  });
}

function renderOrganizationCustomerDetails() {
  const container = document.getElementById("organizationCustomerDetails");
  const customer = organizationCustomers.find(
    (item) => item.id === selectedOrganizationCustomerId
  );

  if (!container) return;

  if (!customer) {
    container.textContent = "Select a customer to view details.";
    return;
  }

  document.getElementById("organizationCustomerDetailsTitle").textContent =
    organizationCustomerDisplayName(customer);

  document.getElementById("organizationCustomerDetailsSubtitle").textContent =
    customer.is_registered_account ? "Registered Customer Account" :
      customer.customer_type === "business" ? "Business Account" : "Individual Account";

  const customerOrderRows = orders.filter(order => order.customer_id === customer.auth_user_id);
  container.innerHTML = `
    <div class="organization-customer-detail-grid">
      <div><small>Customer Name</small><b>${safeText(organizationCustomerDisplayName(customer))}</b></div>
      <div><small>Account Type</small><b>${customer.is_registered_account ? "Registered Account" : safeText(customer.customer_type || "—")}</b></div>
      <div><small>Email</small><b>${safeText(customer.email || "—")}</b></div>
      <div><small>Contact Number</small><b>${safeText(customer.phone || "—")}</b></div>
      <div class="wide"><small>Address</small><b>${safeText(customer.address || "—")}</b></div>
      <div><small>Status</small><b>${safeText(customer.status || "—")}</b></div>
      <div><small>Paid Total</small><b>${money(getOrganizationCustomerPaidTotal(customer))}</b></div>
      <div class="wide"><small>Recent Organization A Orders</small><span>${customerOrderRows.length ? customerOrderRows.slice(0,5).map(order => safeText(order.order_number) + " · " + safeText(money(order.total_amount))).join("<br>") : "No orders yet"}</span></div>
    </div>
    <div class="organization-customer-detail-grid" style="margin-top:12px">
      <div class="wide">
        <small>Favorite Items</small>
        <div id="organizationCustomerFavoriteItems" style="margin-top:8px"></div>
      </div>
    </div>
    ${customer.is_registered_account ? "<p class='customer-account-note'>This is a registered customer account. Edit personal account details from the Customer portal.</p>" : "<button class='soft full' id='editSelectedOrganizationCustomer'>Edit Customer</button>"}
  `;
  const favoriteContainer = document.getElementById("organizationCustomerFavoriteItems");
  const favoritesForCustomer = customerFavorites.filter(
    favorite => favorite.customer_id === customer.auth_user_id
  );
  if (favoriteContainer) {
    if (!favoritesForCustomer.length) {
      favoriteContainer.textContent = "No saved favorite items.";
    } else {
      favoritesForCustomer.forEach(favorite => {
        const product = favorite.products;
        const item = document.createElement("div");
        item.style.padding = "8px 0";
        item.style.borderBottom = "1px solid #e5e9e1";
        item.innerHTML =
          '<b style="display:block;color:#1b4332">' +
          safeText(product?.product_name || "Product name unavailable") + '</b>' +
          '<small style="display:block;color:#85877e;margin-top:3px">' +
          safeText(product?.product_code || "Product code unavailable") +
          " · Saved " + dateText(favorite.created_at) + "</small>";
        favoriteContainer.appendChild(item);
      });
    }
  }
  const editButton = document.getElementById("editSelectedOrganizationCustomer");
  if (editButton) editButton.onclick = () => showOrganizationCustomerForm(customer);
}

function showOrganizationCustomerForm(customer) {
  const container = document.getElementById("organizationCustomerDetails");

  if (!container) return;

  const editing = Boolean(customer);

  document.getElementById("organizationCustomerDetailsTitle").textContent =
    editing ? "Edit Customer" : "Add Customer";

  document.getElementById("organizationCustomerDetailsSubtitle").textContent =
    "Enter customer information.";

  container.innerHTML = `
    <form id="organizationCustomerForm" novalidate>
      <label class="auth-label">Customer Type</label>
      <select class="auth-input" id="orgCustomerType" required>
        <option value="individual">Individual</option>
        <option value="business">Business</option>
      </select>

      <label class="auth-label">Customer Name</label>
      <input class="auth-input" id="orgCustomerName"
        value="${safeText(customer?.full_name || "")}" required>

      <label class="auth-label">Business Name (if business)</label>
      <input class="auth-input" id="orgCustomerBusiness"
        value="${safeText(customer?.business_name || "")}">

      <label class="auth-label">Email</label>
      <input class="auth-input" id="orgCustomerEmail" type="email"
        value="${safeText(customer?.email || "")}">

      <label class="auth-label">Phone</label>
      <input class="auth-input" id="orgCustomerPhone"
        value="${safeText(customer?.phone || "")}">

      <label class="auth-label">Address</label>
      <textarea class="auth-input organization-customer-address-input" id="orgCustomerAddress" rows="2">${safeText(customer?.address || "")}</textarea>

      <label class="auth-label">Status</label>
      <select class="auth-input" id="orgCustomerStatus">
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
      </select>

      <label class="auth-label">Notes</label>
      <textarea class="auth-input" id="orgCustomerNotes" rows="3">${safeText(customer?.notes || "")}</textarea>

      <button class="soft full" type="submit" style="margin-top:12px">
        ${editing ? "Save Changes" : "Create Customer"}
      </button>

      <button class="outline full" type="button" id="cancelOrgCustomerForm"
        style="margin-top:8px">
        Cancel
      </button>

      <p id="orgCustomerFormMessage" class="auth-message" role="status"></p>
    </form>
  `;

  document.getElementById("orgCustomerType").value =
    customer?.customer_type || "individual";

  document.getElementById("orgCustomerStatus").value =
    customer?.status || "active";

  document.getElementById("cancelOrgCustomerForm").onclick = () => {
    if (customer) {
      renderOrganizationCustomerDetails();
    } else {
      document.getElementById("organizationCustomerDetailsTitle").textContent =
        "Customer Details";

      document.getElementById("organizationCustomerDetailsSubtitle").textContent =
        "Select a customer or add a new one.";

      container.innerHTML = `
        <p style="color:#85877e">Customer information will appear here.</p>
      `;
    }
  };

  document.getElementById("organizationCustomerForm").onsubmit =
    async (event) => {
      event.preventDefault();

      const message = document.getElementById("orgCustomerFormMessage");
      const submit = event.target.querySelector('[type="submit"]');
      const emailInput = document.getElementById("orgCustomerEmail");
      const emailValue = emailInput.value.trim();
      const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailValue);

      if (emailValue && !validEmail) {
        message.textContent = "Please enter a valid email address (example: name@example.com).";
        emailInput.setAttribute("aria-invalid", "true");
        emailInput.focus();
        return;
      }

      emailInput.removeAttribute("aria-invalid");
      submit.disabled = true;
      message.textContent = "Saving customer...";

      try {
        const { data: userResult, error: userError } =
          await supabase.auth.getUser();

        if (userError) throw userError;

        const user = userResult.user;

        if (!user) throw new Error("Please sign in again.");

        const customerType =
          document.getElementById("orgCustomerType").value;

        const fullName =
          document.getElementById("orgCustomerName").value.trim();

        const businessName =
          document.getElementById("orgCustomerBusiness").value.trim();

        if (!fullName) {
          throw new Error("Customer name is required.");
        }

        if (customerType === "business" && !businessName) {
          throw new Error("Please enter the business name.");
        }

        const payload = {
          organization_id: ORG_ID,
          customer_type: customerType,
          full_name: fullName,
          business_name: businessName || null,
          email: document.getElementById("orgCustomerEmail").value.trim() || null,
          phone: document.getElementById("orgCustomerPhone").value.trim() || null,
          address: document.getElementById("orgCustomerAddress").value.trim() || null,
          status: document.getElementById("orgCustomerStatus").value,
          notes: document.getElementById("orgCustomerNotes").value.trim() || null,
        };

        let result;

        if (editing) {
          result = await supabase
            .from("organization_customers")
            .update(payload)
            .eq("id", customer.id)
            .eq("organization_id", ORG_ID);
        } else {
          payload.created_by = user.id;

          result = await supabase
            .from("organization_customers")
            .insert(payload);
        }

        if (result.error) throw result.error;

        selectedOrganizationCustomerId = customer?.id || null;

        await fetchOrganizationCustomers();

        if (!editing) {
          const newest = organizationCustomers[0];
          selectedOrganizationCustomerId = newest?.id || null;
        }

        renderOrganizationCustomerRows();

        if (selectedOrganizationCustomerId) {
          renderOrganizationCustomerDetails();
        } else {
          showOrganizationCustomerForm(null);
        }

        notify(editing ? "Customer updated." : "Customer created.");
      } catch (error) {
        console.error("Customer save error:", error);
        message.textContent = error.message || "Could not save customer.";
        submit.disabled = false;
      }
    };
}


/* =========================================
   ADMIN GLOBAL SEARCH AND NOTIFICATIONS
========================================= */

function escapeAdminSearchTerm(value) {
  const normalized = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
  const escaped = normalized
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[%_*]/g, "\\$&");
  return '"%' + escaped + '%"';
}

function setAdminSearchMessage(message, kind = "") {
  const panel = document.getElementById("adminGlobalSearchResults");
  if (!panel) return;
  panel.replaceChildren();
  const status = document.createElement("p");
  status.className = "admin-search-message" + (kind ? " is-" + kind : "");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.textContent = message;
  panel.appendChild(status);
}

function positionAdminPopovers() {
  const topbar = document.querySelector(".topbar");
  if (!topbar) return;
  const bottom = Math.max(0, Math.ceil(topbar.getBoundingClientRect().bottom) + 6);
  document.documentElement.style.setProperty("--admin-popover-top", bottom + "px");
}

function closeAdminSearch(returnFocus = false) {
  const panel = document.getElementById("adminGlobalSearchResults");
  const input = document.getElementById("adminGlobalSearchInput");
  if (panel) panel.hidden = true;
  if (input) {
    input.setAttribute("aria-expanded", "false");
    if (returnFocus) input.focus();
  }
}

function closeAdminNotifications(returnFocus = false) {
  const panel = document.getElementById("adminNotificationPanel");
  const trigger = document.getElementById("adminNotificationTrigger");
  if (panel) panel.hidden = true;
  if (trigger) {
    trigger.setAttribute("aria-expanded", "false");
    if (returnFocus) trigger.focus();
  }
}

function waitForAdminElement(check, attempts = 100) {
  return new Promise(resolve => {
    let count = 0;
    const checkNow = () => {
      let value = null;
      try { value = check(); } catch {}
      if (value || count >= attempts) {
        resolve(value);
        return;
      }
      count += 1;
      window.setTimeout(checkNow, 50);
    };
    checkNow();
  });
}

async function openAdminRecord(type, record) {
  adminSearchRequestSequence += 1;
  window.clearTimeout(adminSearchDebounceTimer);
  const globalSearchInput = document.getElementById("adminGlobalSearchInput");
  if (globalSearchInput) globalSearchInput.value = "";
  closeAdminSearch();
  closeAdminNotifications();
  if (!record?.id) {
    notify("This record is no longer available.");
    return;
  }

  if (type === "product" || type === "stock") {
    navigate("products");
    const status = await waitForAdminElement(() => document.getElementById("productStatusFilter"));
    if (!status) {
      notify("Product Management could not be opened.");
      return;
    }
    const search = document.getElementById("productSearch");
    const category = document.getElementById("productCategoryFilter");
    if (search) {
      search.value = record.searchValue || "";
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (category) category.value = "all";
    status.value = "all";
    status.dispatchEvent(new Event("change", { bubbles: true }));
    const view = await waitForAdminElement(() =>
      [...document.querySelectorAll("[data-product-view]")]
        .find(button => button.dataset.productView === String(record.id))
    );
    if (!view) {
      notify("This product no longer exists or is no longer accessible.");
      return;
    }
    view.click();
    return;
  }

  if (type === "customer") {
    navigate("customers");
    const customerPage = await waitForAdminElement(() => {
      const body = document.getElementById("organizationCustomerRows");
      const count = document.getElementById("organizationCustomerCount");
      return body && count && !count.textContent.includes("Loading") ? body : null;
    });
    if (!customerPage) {
      notify("Customer Management could not be opened.");
      return;
    }
    // The rendered row ID is the authoritative selector; do not identify by a possibly duplicated name.
    const findRow = () => [...document.querySelectorAll("#organizationCustomerRows tr[data-customer-id]")]
      .find(row => row.dataset.customerId === String(record.id));
    let row = findRow();
    if (!row) {
      const search = document.getElementById("organizationCustomerSearch");
      const typeFilter = document.getElementById("organizationCustomerTypeFilter");
      const statusFilter = document.getElementById("organizationCustomerStatusFilter");
      if (search) search.value = "";
      if (typeFilter) typeFilter.value = "all";
      if (statusFilter) statusFilter.value = "all";
      if (typeof organizationCustomers !== "undefined") {
        const index = organizationCustomers.findIndex(item => item.id === record.id);
        if (index >= 0) {
          const size = Number(document.getElementById("organizationCustomerPageSize")?.value || organizationCustomerPageSize || 10);
          organizationCustomerPageSize = size;
          organizationCustomerPage = Math.floor(index / size) + 1;
          renderOrganizationCustomerRows();
          row = findRow();
        }
      }
    }
    if (!row) {
      notify("This customer no longer exists or is no longer accessible.");
      return;
    }
    row.click();
    return;
  }

  if (type === "order") {
    navigate("transactions");
    const rows = await waitForAdminElement(() => {
      const body = document.getElementById("orderRows");
      return body && body.querySelector("tr[data-order-id]") ? body : null;
    });
    if (!rows) {
      notify("Transactions could not be opened.");
      return;
    }
    const row = [...rows.querySelectorAll("tr[data-order-id]")]
      .find(item => item.dataset.orderId === String(record.id));
    if (!row) {
      notify("This order no longer exists or is no longer accessible.");
      return;
    }
    row.click();
  }
}

function renderAdminSearchResults(groups, term) {
  const panel = document.getElementById("adminGlobalSearchResults");
  const input = document.getElementById("adminGlobalSearchInput");
  if (!panel || !input) return;

  panel.replaceChildren();
  let visibleGroupCount = 0;
  const headings = { products: "Products", customers: "Customers", orders: "Orders" };

  groups.forEach(group => {
    if (!group.rows.length) return;
    visibleGroupCount += 1;
    const section = document.createElement("section");
    section.className = "admin-search-group";
    const heading = document.createElement("h3");
    heading.textContent = headings[group.type];
    section.appendChild(heading);

    group.rows.slice(0, 5).forEach(row => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "admin-search-result";
      button.dataset.searchType = group.type.slice(0, -1);
      button.dataset.searchId = row.id;
      const primary = document.createElement("strong");
      primary.textContent = row.label;
      const secondary = document.createElement("small");
      secondary.textContent = row.detail;
      button.append(primary, secondary);
      button.addEventListener("click", () => openAdminRecord(group.type.slice(0, -1), row));
      section.appendChild(button);
    });

    if (group.hasMore) {
      const more = document.createElement("p");
      more.className = "admin-search-more";
      more.textContent = "Showing first 5 matches. Refine your search to see other records.";
      section.appendChild(more);
    }
    panel.appendChild(section);
  });

  if (!visibleGroupCount) {
    setAdminSearchMessage('No matches found for "' + term + '".', "empty");
  }
  panel.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

async function runAdminGlobalSearch(term, requestId) {
  const panel = document.getElementById("adminGlobalSearchResults");
  if (!panel || requestId !== adminSearchRequestSequence) return;
  setAdminSearchMessage("Searching products, customers and orders...", "loading");
  panel.hidden = false;
  const pattern = escapeAdminSearchTerm(term);

  try {
    const [productResult, customerResult, orderResult] = await Promise.all([
      supabase.from("products")
        .select("id, product_code, product_name, category, is_active")
        .eq("organization_id", ORG_ID)
        .or("product_code.ilike." + pattern + ",product_name.ilike." + pattern + ",category.ilike." + pattern)
        .order("product_name", { ascending: true }).limit(6),
      supabase.from("organization_customers")
        .select("id, customer_type, full_name, business_name, email, phone, status")
        .eq("organization_id", ORG_ID)
        .or("full_name.ilike." + pattern + ",business_name.ilike." + pattern + ",email.ilike." + pattern + ",phone.ilike." + pattern)
        .order("full_name", { ascending: true }).limit(6),
      supabase.from("customer_orders")
        .select("id, order_number, order_status, created_at")
        .eq("organization_id", ORG_ID)
        .or("order_number.ilike." + pattern + ",order_status.ilike." + pattern)
        .order("created_at", { ascending: false }).limit(6)
    ]);

    if (requestId !== adminSearchRequestSequence ||
        document.getElementById("adminGlobalSearchInput")?.value.trim() !== term) return;
    const failed = [productResult, customerResult, orderResult].find(result => result.error);
    if (failed) throw failed.error;

    const products = productResult.data || [];
    const customers = customerResult.data || [];
    const orders = orderResult.data || [];
    const groups = [
      {
        type: "products",
        hasMore: products.length > 5,
        rows: products.slice(0, 5).map(row => ({
          id: row.id,
          label: (row.product_code || "Product") + " — " + (row.product_name || "Unnamed product"),
          searchValue: row.product_code || row.product_name || "",
          detail: (row.is_active ? "Active" : "Archived") + (row.category ? " · " + row.category : "")
        }))
      },
      {
        type: "customers",
        hasMore: customers.length > 5,
        rows: customers.slice(0, 5).map(row => ({
          id: row.id,
          label: row.customer_type === "business"
            ? (row.business_name || row.full_name || "Customer")
            : (row.full_name || row.business_name || "Customer"),
          detail: (row.customer_type === "business" ? "Business" : "Individual") +
            " · " + (row.status || "Status unavailable") +
            " · ID " + String(row.id).slice(0, 8).toUpperCase()
        }))
      },
      {
        type: "orders",
        hasMore: orders.length > 5,
        rows: orders.slice(0, 5).map(row => ({
          id: row.id,
          label: row.order_number || "Order",
          detail: String(row.order_status || "Status unavailable").replace(/_/g, " ")
        }))
      }
    ];
    renderAdminSearchResults(groups, term);
  } catch (error) {
    if (requestId !== adminSearchRequestSequence) return;
    console.error("Admin global search failed:", error);
    setAdminSearchMessage("Search failed. Please try again.", "error");
  }
}

function bindAdminGlobalSearch() {
  const input = document.getElementById("adminGlobalSearchInput");
  const panel = document.getElementById("adminGlobalSearchResults");
  if (!input || !panel || input.dataset.bound === "true") return;
  input.dataset.bound = "true";

  input.addEventListener("input", () => {
    const term = input.value.trim();
    const requestId = ++adminSearchRequestSequence;
    window.clearTimeout(adminSearchDebounceTimer);
    if (!term) {
      closeAdminSearch();
      panel.replaceChildren();
      return;
    }
    adminSearchDebounceTimer = window.setTimeout(() => runAdminGlobalSearch(term, requestId), 250);
  });

  input.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeAdminSearch();
      input.blur();
      return;
    }
    const buttons = [...panel.querySelectorAll(".admin-search-result")];
    const current = buttons.indexOf(document.activeElement);
    if (event.key === "ArrowDown" && buttons.length) {
      event.preventDefault();
      buttons[Math.min(current + 1, buttons.length - 1)].focus();
    } else if (event.key === "ArrowUp" && buttons.length) {
      event.preventDefault();
      if (current <= 0) input.focus();
      else buttons[current - 1].focus();
    } else if (event.key === "Enter" && buttons.length && document.activeElement === input) {
      event.preventDefault();
      buttons[0].click();
    }
  });

  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeAdminSearch(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = [...panel.querySelectorAll(".admin-search-result")];
      const current = buttons.indexOf(document.activeElement);
      if (current < 0) return;
      event.preventDefault();
      const next = event.key === "ArrowDown"
        ? Math.min(current + 1, buttons.length - 1)
        : Math.max(current - 1, 0);
      buttons[next]?.focus();
    }
  });

  document.addEventListener("click", event => {
    if (!event.target.closest("#adminGlobalSearch")) closeAdminSearch();
  });
}

function adminNotificationStorageKey(userId) {
  return "stpb-admin-notification-read:" + String(userId || "unknown");
}

function persistAdminNotificationReadIds() {
  if (!adminNotificationUserId) return;
  try {
    localStorage.setItem(adminNotificationStorageKey(adminNotificationUserId),
      JSON.stringify([...adminNotificationReadIds]));
  } catch (error) {
    console.warn("Notification read state could not be saved in this browser.", error);
  }
}

function renderAdminNotifications(message = "") {
  const badge = document.getElementById("adminNotificationBadge");
  const list = document.getElementById("adminNotificationList");
  const status = document.getElementById("adminNotificationMessage");
  const markAll = document.getElementById("adminMarkAllRead");
  if (!badge || !list || !status || !markAll) return;

  const unread = adminNotificationRows.filter(row => !adminNotificationReadIds.has(row.id)).length;
  badge.hidden = unread === 0;
  badge.textContent = unread > 99 ? "99+" : String(unread);
  badge.setAttribute("aria-label", unread + " unread notifications");
  markAll.disabled = unread === 0;
  list.replaceChildren();
  status.textContent = message || (adminNotificationRows.length ? "" : "You are all caught up.");

  if (!adminNotificationRows.length) {
    const empty = document.createElement("p");
    empty.className = "admin-notification-empty";
    empty.textContent = "No current stock alerts or pending orders.";
    list.appendChild(empty);
    return;
  }

  adminNotificationRows.forEach(row => {
    const wrapper = document.createElement("div");
    wrapper.className = "admin-notification-row";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "admin-notification-item" +
      (adminNotificationReadIds.has(row.id) ? " is-read" : " is-unread");
    open.setAttribute("aria-label", (adminNotificationReadIds.has(row.id) ? "Read: " : "Unread: ") +
      row.title + ". " + row.detail);
    open.textContent = row.title + " — " + row.detail;
    open.addEventListener("click", async () => {
      adminNotificationReadIds.add(row.id);
      persistAdminNotificationReadIds();
      renderAdminNotifications();
      await openAdminRecord(row.type, row.record);
    });
    wrapper.appendChild(open);

    if (!adminNotificationReadIds.has(row.id)) {
      const mark = document.createElement("button");
      mark.type = "button";
      mark.className = "admin-notification-mark-read";
      mark.textContent = "Mark as read";
      mark.setAttribute("aria-label", "Mark " + row.title + " as read");
      mark.addEventListener("click", () => {
        adminNotificationReadIds.add(row.id);
        persistAdminNotificationReadIds();
        renderAdminNotifications();
      });
      wrapper.appendChild(mark);
    }
    list.appendChild(wrapper);
  });
}

async function refreshAdminNotifications() {
  const requestId = ++adminNotificationRefreshSequence;
  const status = document.getElementById("adminNotificationMessage");
  if (status) status.textContent = "Refreshing notifications...";

  try {
    const { data: userResult, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    const userId = userResult.user?.id;
    if (!userId) {
      adminNotificationRows = [];
      adminNotificationReadIds.clear();
      renderAdminNotifications("Sign in to view administrator notifications.");
      return;
    }

    if (adminNotificationUserId !== userId) {
      adminNotificationUserId = userId;
      adminNotificationReadIds = new Set();
      try {
        const saved = JSON.parse(localStorage.getItem(adminNotificationStorageKey(userId)) || "[]");
        adminNotificationReadIds = new Set(Array.isArray(saved)
          ? saved.filter(value => typeof value === "string") : []);
      } catch {
        adminNotificationReadIds = new Set();
      }
    }

    const { data: settings, error: settingsError } = await supabase.from("organization_inventory_settings")
      .select("low_stock_threshold").eq("organization_id", ORG_ID).maybeSingle();
    if (settingsError) throw settingsError;
    lowStockThreshold = Number(settings?.low_stock_threshold ?? 10);

    const [products, pendingOrders] = await Promise.all([
      fetchDashboardProducts(),
      (async () => {
        const rows = [];
        for (let from = 0; ; from += 500) {
          const result = await supabase.from("customer_orders")
            .select("id, order_number, order_status, created_at")
            .eq("organization_id", ORG_ID).eq("order_status", "pending")
            .order("created_at", { ascending: false }).range(from, from + 499);
          if (result.error) throw result.error;
          rows.push(...(result.data || []));
          if (!result.data || result.data.length < 500) break;
        }
        return rows;
      })()
    ]);

    if (requestId !== adminNotificationRefreshSequence) return;
    const rows = [];
    (products || []).forEach(product => {
      const stockStatus = dashboardStockStatus(product);
      if (stockStatus !== "out" && stockStatus !== "low") return;
      rows.push({
        id: "stock:" + product.id + ":" + stockStatus,
        type: "stock",
        title: stockStatus === "out" ? "Out of Stock" : "Low Stock",
        detail: (product.product_code || "Product") + " — " +
          (product.product_name || "Unnamed product") + " · " +
          dashboardStockQuantity(product) + " " + (product.unit || "—"),
        record: { id: product.id, label: product.product_name || product.product_code, searchValue: product.product_code || product.product_name }
      });
    });
    (pendingOrders || []).forEach(order => {
      if (order.order_status !== "pending" || ["cancelled", "rejected"].includes(order.order_status)) return;
      rows.push({
        id: "order:" + order.id,
        type: "order",
        title: "New Pending Order",
        detail: order.order_number || "Order awaiting review",
        record: { id: order.id, label: order.order_number || "Order" },
        createdAt: order.created_at
      });
    });
    rows.sort((a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0));

    const validIds = new Set(rows.map(row => row.id));
    adminNotificationReadIds = new Set([...adminNotificationReadIds].filter(id => validIds.has(id)));
    persistAdminNotificationReadIds();
    adminNotificationRows = rows;
    renderAdminNotifications("Updated just now. Refreshes when opened, on page changes, and every 60 seconds.");
  } catch (error) {
    if (requestId !== adminNotificationRefreshSequence) return;
    console.error("Admin notifications failed:", error);
    if (status) status.textContent = "Notifications could not be loaded. Please try again.";
  }
}

function bindAdminNotifications() {
  const trigger = document.getElementById("adminNotificationTrigger");
  const panel = document.getElementById("adminNotificationPanel");
  const markAll = document.getElementById("adminMarkAllRead");
  if (!trigger || !panel || trigger.dataset.bound === "true") return;
  trigger.dataset.bound = "true";

  trigger.addEventListener("click", async () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    trigger.setAttribute("aria-expanded", String(opening));
    if (opening) {
      positionAdminPopovers();
      await refreshAdminNotifications();
    }
  });
  trigger.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      closeAdminNotifications(true);
    }
  });

  markAll.addEventListener("click", () => {
    adminNotificationRows.forEach(row => adminNotificationReadIds.add(row.id));
    persistAdminNotificationReadIds();
    renderAdminNotifications();
  });

  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAdminNotifications(true);
    }
  });

  document.addEventListener("click", event => {
    if (!event.target.closest("#adminNotifications")) closeAdminNotifications();
  });

  window.addEventListener("resize", positionAdminPopovers);
  window.addEventListener("scroll", positionAdminPopovers, true);
  if (!window.__stpbAdminNotificationTimer) {
    window.__stpbAdminNotificationTimer = window.setInterval(refreshAdminNotifications, 60000);
  }
}

bindAdminGlobalSearch();
bindAdminNotifications();

function syncAdminPageFromLocation(force = false) {
  const page = getAdminPageFromHash(location.hash);
  navigate(page, { force, fromLocation: true });
}

window.addEventListener("hashchange", () => syncAdminPageFromLocation());
window.addEventListener("popstate", () => syncAdminPageFromLocation());
window.addEventListener("stpb:admin-ready", () => {
  if (activeAdminPage === "dashboard" && !window.__stpbStaffMode) initializeDashboard();
});

// Restore the requested page on direct links and after a manual browser reload.
syncAdminPageFromLocation(true);

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_IN" && session && activeAdminPage === "dashboard" &&
      !window.__stpbAuthRouting && !window.__stpbStaffMode) {
    initializeDashboard();
  }
});
