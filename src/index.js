const encoder = new TextEncoder();
const MEALS = ["breakfast", "lunch", "dinner"];
function json(data, status = 200, headers = {}) { return Response.json(data, { status, headers }); }
function fail(message, status = 400) { return json({ ok: false, error: message }, status); }
function todayInZone(zone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function shiftDate(date, days) { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
function twoMonthsAgoIso() { const d=new Date(), day=d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()-2); const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(); d.setUTCDate(Math.min(day,last)); return d.toISOString(); }
function validDate(v) { return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")); }
function validMeal(v) { return MEALS.includes(v); }
function b64url(bytes) {
  let s = ""; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(v) {
  const s = v.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}
function safeEqual(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i=0;i<a.length;i++) d |= a[i] ^ b[i]; return d === 0; }
async function createSession(env, payload) {
  const days = Math.max(1, Math.min(180, Number(env.SESSION_DAYS || 90)));
  const body = b64url(encoder.encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now()/1000) + days*86400 })));
  return body + "." + b64url(await hmac(env.SESSION_SECRET, body));
}
async function readSession(request, env) {
  if (!env.SESSION_SECRET) return null;
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)meal_session=([^;]+)/);
  if (!m) return null;
  try {
    const p = m[1].split("."); if (p.length !== 2) return null;
    if (!safeEqual(await hmac(env.SESSION_SECRET, p[0]), fromB64url(p[1]))) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(p[0])));
    return data.exp > Date.now()/1000 ? data : null;
  } catch { return null; }
}
function cookie(token, age) { return "meal_session="+token+"; Path=/; HttpOnly; SameSite=Lax; Max-Age="+age; }
async function bodyJson(req) { try { return await req.json(); } catch { return null; } }
async function role(req, env, name) { const s = await readSession(req, env); return s && s.role === name ? s : null; }
async function hashPasscode(passcode, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(passcode), "PBKDF2", false, ["deriveBits"]);
  return b64url(await crypto.subtle.deriveBits({ name:"PBKDF2", salt:fromB64url(salt), iterations:100000, hash:"SHA-256" }, key, 256));
}
const STYLE = ":root{font-family:system-ui,-apple-system,\"Segoe UI\",sans-serif;color:#17221e;background:#f3f6f4}*{box-sizing:border-box}body{margin:0}.wrap{max-width:760px;margin:0 auto;padding:24px 16px 48px}header{margin-bottom:22px}h1{font-size:25px;margin:0 0 6px}h2{font-size:18px;margin:22px 0 12px}.muted{color:#66736d;font-size:14px}.card{background:#fff;border:1px solid #e1e9e4;border-radius:16px;padding:18px;margin:14px 0;box-shadow:0 3px 12px #163c2810}label{display:block;font-size:14px;margin:12px 0 6px;color:#42534a}input,select{width:100%;padding:12px;border:1px solid #cbd8d0;border-radius:10px;font-size:16px;background:white}button{border:0;border-radius:10px;padding:12px 16px;background:#176b55;color:white;font-size:16px;font-weight:600;cursor:pointer;margin:8px 6px 0 0}button[data-meal]:disabled{background:#e5e7eb;color:#6b7280;cursor:not-allowed}button.secondary{background:#e8f1ec;color:#176b55}button.danger{background:#a33c36}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.grid button{margin:0;padding:16px 6px}.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.row>*{flex:1}.status{padding:10px 12px;border-radius:9px;background:#edf5ef;margin:12px 0;white-space:pre-wrap}.error{background:#fff0ee;color:#8d2d26}.hidden{display:none!important}table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:9px 6px;border-bottom:1px solid #e7ece8}th{color:#617068}.stat{font-size:25px;font-weight:700}.small{font-size:13px}.name-preview{line-height:1.8;overflow-wrap:anywhere}.name-details{margin-top:5px}.name-details summary{color:#176b55;cursor:pointer;font-size:13px;font-weight:600;user-select:none}.name-full{margin-top:8px;padding:8px 10px;background:#f6f9f7;border:1px solid #e5ece7;border-radius:9px;max-height:220px;overflow:auto}.name-full div{padding:5px 0;border-bottom:1px solid #e5ece7}.name-full div:last-child{border-bottom:0}" + "@media(max-width:600px){\nbody:has(#app) .wrap{max-width:480px;padding:18px 14px 32px}\nbody:has(#app) header{text-align:center;margin-bottom:16px}\nbody:has(#app) h1{font-size:26px;letter-spacing:1px}\nbody:has(#app) #app.card{padding:20px 16px;border-radius:20px;margin:12px 0}\nbody:has(#app) #app>.row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center}\nbody:has(#app) #app>.row>div{min-width:0}\nbody:has(#app) #welcome{display:block;font-size:21px;line-height:1.4;overflow-wrap:anywhere}\nbody:has(#app) #logout{width:auto;margin:0;padding:10px 16px;white-space:nowrap}\nbody:has(#app) #app h2{font-size:19px;margin:24px 0 12px}\nbody:has(#app) #app .grid{grid-template-columns:1fr;gap:10px}\nbody:has(#app) #app .grid button{width:100%;min-height:58px;padding:15px 14px;font-size:18px;border-radius:13px;margin:0}\nbody:has(#app) #tomorrow{line-height:1.7}\nbody:has(#app) #app [data-absence]{min-height:54px}\nbody:has(#app) #msg{line-height:1.6}\n}";
const RESPONSIVE_STYLE = "@media(max-width:700px){\n"+
".wrap{width:100%;max-width:100%;padding:14px 12px 30px}\n"+
"header{margin-bottom:16px}h1{font-size:23px;line-height:1.35}h2{font-size:18px;margin:18px 0 10px}\n"+
".card{padding:14px;margin:10px 0;border-radius:14px;box-shadow:0 2px 8px #163c280c}\n"+
".row{gap:8px;align-items:stretch}.row>div{min-width:0;flex:1 1 180px}.row>button{flex:0 0 auto;width:auto;align-self:end}\n"+
"input,select{min-width:0;min-height:44px;font-size:16px;padding:11px 12px}\n"+
"input[type=month]{min-width:190px;white-space:nowrap}\n"+
"button{min-height:44px;padding:11px 14px;margin:7px 4px 0 0;font-size:15px;touch-action:manipulation}\n"+
".grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.grid>*{min-width:0}\n"+
"table{display:block;width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;white-space:nowrap;font-size:13px}\n"+
"td,th{padding:9px 8px} .stat{font-size:22px}\n"+
".name-full{max-height:180px}\n"+
"#monthlyDetailsView,#cDetailCard{padding:12px}\n"+
"#monthlyDetailsTitle,#cDetailTitle{min-width:0;overflow-wrap:anywhere}\n"+
"#adminLogin button,#login button{width:100%;margin-right:0}\n"+
"#dashboard>.row{align-items:center}#dashboard>.row>strong{flex:1 1 auto}\n"+
"#employeeManageList .row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center}\n"+
"#employeeManageList .row>div{min-width:0}#employeeManageList button{padding:9px 10px;font-size:13px}\n"+
"}\n"+
"@media(max-width:380px){.wrap{padding-left:9px;padding-right:9px}.card{padding:12px}.grid{grid-template-columns:1fr}#employeeManageList .row{grid-template-columns:minmax(0,1fr) auto}#employeeManageList .row button.danger{grid-column:2}}\n"+
"@media(max-width:700px){\n"+
"#dashboard>.row{padding:4px 2px 8px;gap:8px}#dashboard>.row strong{font-size:17px}\n"+
"#dashboard .card h2{line-height:1.4;overflow-wrap:anywhere}\n"+
"#dashboard .card .row{align-items:end}#dashboard .card .row>div{flex:1 1 150px}\n"+
"#dashboard .card .row>div:last-child{flex:0 1 125px}\n"+
"#dashboard .card .row>div:last-child button{width:100%;margin:0}\n"+
"#employeeManageList .row{grid-template-columns:minmax(0,1fr) auto auto;gap:6px!important}\n"+
"#employeeManageList .row>div{flex:1!important;overflow-wrap:anywhere}\n"+
"#employeeManageList .row button{width:auto;min-width:58px;margin:0;padding:9px 8px}\n"+
"#dashboard input,#dashboard select{max-width:100%}\n"+
"#dashboard #adminMsg{overflow-wrap:anywhere;line-height:1.6}\n"+
"#monthlyDetailsView .row{align-items:center}#monthlyDetailsView .row h2{flex:1 1 180px}\n"+
"#monthlyDetailsView .row button{flex:0 0 auto;margin:0}\n"+
"#monthlyResult,#monthlyDetailsResult,#cMonthly,#cDetailBody{min-width:0}\n"+
"#dashboard table td,#dashboard table th{vertical-align:top}\n"+
"}\n"+
"@media(max-width:380px){#employeeManageList .row{grid-template-columns:minmax(0,1fr) auto auto}#employeeManageList .row button{min-width:50px;font-size:12px;padding:8px 6px}#dashboard .card .row>div:last-child{flex-basis:100%}}\n";
RESPONSIVE_STYLE += "@media(max-width:700px){\n"+
"body:has(#dashboard) .wrap,body:has(#cMonthly) .wrap{max-width:100%;padding:12px 10px 28px}\n"+
"#dashboard>.card,#dashboard #monthlyDetailsView{border-radius:16px;padding:14px 12px;margin:12px 0}\n"+
"#dashboard>.row{position:sticky;top:0;z-index:5;background:#f3f6f4;padding:8px 2px}\n"+
"#dashboard>.card>h2{font-size:18px;line-height:1.4}\n"+
"#dashboard .card .row{gap:8px;flex-wrap:wrap}\n"+
"#dashboard .card .row>div{flex:1 1 150px;min-width:0}\n"+
"#dashboard button{min-height:46px;padding:11px 14px}\n"+
"#dashboard input,#dashboard select{min-height:46px}\n"+
"#dashboard #monthlyResult table,#cMonthly table{display:block;width:100%;overflow:visible;white-space:normal;border-collapse:separate;border-spacing:0 9px}\n"+
"#dashboard #monthlyResult thead,#cMonthly thead{display:none}\n"+
"#dashboard #monthlyResult tbody,#cMonthly tbody{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}\n"+
"#dashboard #monthlyResult tr,#cMonthly tr{display:flex;flex-direction:column;min-width:0;background:#f7faf8;border:1px solid #e3ebe5;border-radius:12px;padding:9px}\n"+
"#dashboard #monthlyResult td,#cMonthly td{display:flex;justify-content:space-between;align-items:center;gap:6px;border:0;padding:5px 2px;white-space:normal;overflow-wrap:anywhere}\n"+
"#dashboard #monthlyResult td:first-child,#cMonthly td:first-child{font-weight:700;font-size:15px;color:#176b55;border-bottom:1px solid #e3ebe5;padding-bottom:8px;margin-bottom:3px}\n"+
"#dashboard #monthlyResult td:nth-child(2):before,#cMonthly td:nth-child(2):before{content:'早餐'}\n"+
"#dashboard #monthlyResult td:nth-child(3):before,#cMonthly td:nth-child(3):before{content:'午餐'}\n"+
"#dashboard #monthlyResult td:nth-child(4):before,#cMonthly td:nth-child(4):before{content:'晚餐'}\n"+
"#dashboard #monthlyResult td:nth-child(5):before,#cMonthly td:nth-child(5):before{content:'详情'}\n"+
"#dashboard #monthlyResult td:before,#cMonthly td:before{font-size:12px;color:#66736d}\n"+
"#dashboard #monthlyResult td button,#cMonthly td button{min-height:36px;margin:0;padding:7px 12px}\n"+
"#dashboard #monthlyDetailsResult{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}\n"+
"#dashboard #monthlyDetailsResult table{display:table;width:max-content;min-width:100%;white-space:nowrap;overflow:visible}\n"+
"#employeeManageList{display:grid;grid-template-columns:1fr;gap:9px}\n"+
"#employeeManageList>.row{display:grid!important;grid-template-columns:minmax(0,1fr) auto auto!important;gap:7px!important;align-items:center;background:#f7faf8;border:1px solid #e3ebe5;border-radius:12px;padding:11px!important}\n"+
"#employeeManageList>.row>div{min-width:0;overflow-wrap:anywhere}\n"+
"#employeeManageList button{min-height:40px;padding:8px 10px!important;margin:0!important;font-size:13px!important}\n"+
"#dashboard #todayLabel,#dashboard #tomorrowLabel{display:inline-block}\n"+
"#dashboard>.card table{font-size:13px}\n"+
"#dashboard>.card table td,#dashboard>.card table th{padding:9px 6px}\n"+
"#dashboard #adminOperationLogs>div{padding:11px 2px!important;line-height:1.55}\n"+
"#cMonthly table{font-size:13px}\n"+
"#cDetailCard{margin-top:12px}\n"+
"#cDetailBody{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}\n"+
"#cDetailBody table{display:table;width:max-content;min-width:100%;white-space:nowrap;overflow:visible}\n"+
"#cDetailTitle>div{display:block;line-height:1.35}\n"+
"}\n"+
"@media(max-width:390px){\n"+
"#dashboard #monthlyResult tbody,#cMonthly tbody{grid-template-columns:1fr}\n"+
"#employeeManageList>.row{grid-template-columns:minmax(0,1fr) auto auto!important;gap:5px!important}\n"+
"#employeeManageList button{padding:8px 7px!important;font-size:12px!important}\n"+
"}\n";
RESPONSIVE_STYLE += "@media(max-width:700px){\n"+
"#dashboard .card:has(#todayBreakfastCount) table,#dashboard .card:has(#activeCount) table,body:has(#cToday) .card table{display:block;width:100%;overflow:visible;white-space:normal;border:0}\n"+
"#dashboard .card:has(#todayBreakfastCount) tbody,#dashboard .card:has(#activeCount) tbody,body:has(#cToday) .card:first-of-type tbody{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}\n"+
"#dashboard .card:has(#todayBreakfastCount) tr,#dashboard .card:has(#activeCount) tr,body:has(#cToday) .card:first-of-type tr{display:flex;flex-direction:column;min-width:0;background:#f7faf8;border:1px solid #e3ebe5;border-radius:12px;padding:10px 8px}\n"+
"#dashboard .card:has(#todayBreakfastCount) td,#dashboard .card:has(#activeCount) td,body:has(#cToday) .card:first-of-type td{display:block;border:0;padding:4px 1px;white-space:normal;overflow-wrap:anywhere}\n"+
"#dashboard .card:has(#todayBreakfastCount) td:first-child,body:has(#cToday) .card:first-of-type td:first-child{font-weight:700;color:#176b55;font-size:15px}\n"+
"#dashboard .card:has(#todayBreakfastCount) td:nth-child(2),#dashboard .card:has(#activeCount) td:nth-child(-n+3),body:has(#cToday) .card:first-of-type td:nth-child(2){font-size:23px;font-weight:700;color:#176b55}\n"+
"#dashboard .card:has(#todayBreakfastCount) td:last-child,body:has(#cToday) .card:first-of-type td:last-child{font-size:12px;color:#66736d;line-height:1.5}\n"+
"#dashboard .card:has(#activeCount) tbody{grid-template-columns:repeat(3,minmax(0,1fr))}\n"+
"#dashboard .card:has(#activeCount) td{font-size:20px;font-weight:700;color:#176b55}\n"+
"#dashboard .card:has(#activeCount) td:last-child{grid-column:1/-1;font-size:13px;font-weight:400;color:#42534a}\n"+
"body:has(#cToday) .card:nth-of-type(2) .grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}\n"+
"body:has(#cToday) .card:nth-of-type(2) .grid>div{background:#f7faf8;border:1px solid #e3ebe5;border-radius:12px;padding:12px 8px;text-align:center;min-width:0}\n"+
"body:has(#cToday) .card:nth-of-type(2) .grid strong{display:block;font-size:24px;color:#176b55;margin-top:5px}\n"+
"}\n";
function page(title, html, script) {
  return new Response("<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"theme-color\" content=\"#176b55\"><title>"+title+"</title><style>"+STYLE+RESPONSIVE_STYLE+"</style></head><body><main class=\"wrap\">"+html+"</main><script>"+script+"</script></body></html>", { headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"} });
}
const EMPLOYEE_HTML = "<header><h1>食堂三餐签到</h1><div class=\"muted\" id=\"today\"></div></header><section class=\"card\" id=\"login\"><h2>员工登录</h2><label>姓名</label><input id=\"name\" autocomplete=\"username\" placeholder=\"输入员工姓名\"><label>个人签到码</label><input id=\"passcode\" type=\"password\" inputmode=\"numeric\" autocomplete=\"current-password\" placeholder=\"输入个人签到码\"><button id=\"loginBtn\">登录</button><div class=\"muted small\">首次使用请联系管理员开通账号。</div><div class=\"row small\" style=\"margin-top:18px;justify-content:center;gap:22px\"><a href=\"/view\" style=\"color:#176b55;text-decoration:none;font-weight:600\">公开查看</a><a href=\"/admin\" style=\"color:#176b55;text-decoration:none;font-weight:600\">管理员入口</a></div></section><section class=\"card hidden\" id=\"app\"><div class=\"row\"><div><strong id=\"welcome\"></strong><div class=\"muted\">请选择今天的餐次进行现场签到</div></div><button class=\"secondary\" id=\"logout\">退出</button></div><h2>现场就餐签到</h2><div class=\"grid\"><button data-meal=\"breakfast\">🌅 早餐签到</button><button data-meal=\"lunch\">☀️ 午餐签到</button><button data-meal=\"dinner\">🌙 晚餐签到</button></div><h2>明日午餐不就餐报备</h2><div class=\"muted\" id=\"tomorrow\"></div><div class=\"grid\"><button class=\"secondary\" data-absence=\"lunch\">不吃午餐</button></div><div id=\"msg\" class=\"status hidden\"></div></section>";
const EMPLOYEE_SCRIPT = 'const $=id=>document.getElementById(id);const meals={breakfast:"🌅 早餐",lunch:"☀️ 午餐",dinner:"🌙 晚餐"};async function api(u,d){const r=await fetch(u,{method:d?"POST":"GET",headers:d?{"content-type":"application/json"}:{},body:d?JSON.stringify(d):undefined});const j=await r.json();if(!r.ok)throw Error(j.error||"请求失败");return j}function message(s,b){$("msg").textContent=s;$("msg").classList.remove("hidden","error");if(b)$("msg").classList.add("error")}$("today").textContent="日期："+new Date().toLocaleDateString("zh-CN");$("tomorrow").textContent="报备日期："+new Date(Date.now()+86400000).toLocaleDateString("zh-CN")+"（只能提前一天提交）";function show(u){$("login").classList.add("hidden");$("app").classList.remove("hidden");$("welcome").textContent=u.name+"，你好"}async function refreshAttendance(){const x=await api("/api/me");const done=new Set(x.attendedMeals||[]);document.querySelectorAll("[data-meal]").forEach(b=>{const m=b.dataset.meal;b.disabled=done.has(m);b.textContent=done.has(m)?meals[m]+"已签到":meals[m]+"签到"});const reported=new Set(x.absenceMeals||[]);document.querySelectorAll("[data-absence]").forEach(b=>{const m=b.dataset.absence;b.disabled=reported.has(m);b.textContent=reported.has(m)?"已报备不吃"+meals[m]:"不吃"+meals[m]})}$("loginBtn").onclick=async()=>{try{const x=await api("/api/employee/login",{name:$("name").value.trim(),passcode:$("passcode").value});show(x.employee);await refreshAttendance();message("登录成功")}catch(e){alert(e.message)}};$("logout").onclick=async()=>{await api("/api/logout",{});location.reload()};document.querySelectorAll("[data-meal]").forEach(b=>b.onclick=async()=>{try{await api("/api/checkin",{meal:b.dataset.meal});await refreshAttendance();message(meals[b.dataset.meal]+"签到成功！")}catch(e){message(e.message,true)}});document.querySelectorAll("[data-absence]").forEach(b=>b.onclick=async()=>{try{await api("/api/absence",{meal:b.dataset.absence});await refreshAttendance();message("已提交明日"+meals[b.dataset.absence]+"不就餐报备。")}catch(e){message(e.message,true)}});(async()=>{try{const x=await api("/api/me");if(x.employee){show(x.employee);await refreshAttendance()}}catch{}})();';

const COOKER_HTML = "<header><h1>食堂就餐信息</h1><div class=\"muted\">公开只读页面</div></header><section class=\"card\"><h2>今天签到 <span class=\"muted\" id=\"cToday\"></span></h2><table><thead><tr><th>餐次</th><th>签到人数</th><th>签到名单</th></tr></thead><tbody><tr><td>早餐</td><td id=\"cBCount\">-</td><td id=\"cBNames\">-</td></tr><tr><td>午餐</td><td id=\"cLCount\">-</td><td id=\"cLNames\">-</td></tr><tr><td>晚餐</td><td id=\"cDCount\">-</td><td id=\"cDNames\">-</td></tr></tbody></table></section><section class=\"card\"><h2>明日备餐信息 <span class=\"muted\" id=\"cTomorrow\"></span></h2><div class=\"grid\"><div><div class=\"muted\">在职员工</div><strong id=\"cActive\">-</strong></div><div><div class=\"muted\">午餐不就餐报备</div><strong id=\"cAbsence\">-</strong></div><div><div class=\"muted\">预计备餐人数</div><strong id=\"cExpected\">-</strong></div></div><h3>不就餐报备名单</h3><div id=\"cAbsenceNames\">-</div></section><section class=\"card\"><h2>月度就餐统计</h2><div class=\"row\"><div><label>统计月份</label><input type=\"month\" id=\"cMonth\"></div><div style=\"align-self:end\"><button id=\"cQuery\">查询统计</button></div></div><div id=\"cMonthly\" class=\"small muted\">请选择月份并查询。</div><div id=\"cDetailCard\" class=\"card hidden\"><div class=\"row\"><h2 id=\"cDetailTitle\">每日就餐明细</h2><button class=\"secondary\" id=\"cBack\">返回统计</button></div><div id=\"cDetailBody\"></div></div></section><div id=\"cMsg\" class=\"status hidden\"></div>";
const COOKER_SCRIPT = "const $=id=>document.getElementById(id);async function api(u){const r=await fetch(u,{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'请求失败');return d}function names(id,a){$(id).textContent=a&&a.length?a.map(x=>x.name).join('、'):'暂无'}function error(e){$('cMsg').textContent=e.message||String(e);$('cMsg').classList.remove('hidden')}async function overview(){const d=await api('/api/cooker/overview');$('cToday').textContent=d.today;$('cTomorrow').textContent=d.tomorrow;$('cActive').textContent=d.activeCount;[['breakfast','B'],['lunch','L'],['dinner','D']].forEach(([m,k])=>{$('c'+k+'Count').textContent=d.meals[m].attendanceCount;names('c'+k+'Names',d.meals[m].attendances)});$('cAbsence').textContent=d.meals.lunch.absenceCount;$('cExpected').textContent=d.meals.lunch.expectedCount;names('cAbsenceNames',d.meals.lunch.absences)}async function monthly(){const month=$('cMonth').value;if(!month)throw Error('请选择统计月份');const d=await api('/api/cooker/monthly-summary?month='+encodeURIComponent(month)),root=$('cMonthly');root.replaceChildren();$('cDetailCard').classList.add('hidden');root.classList.remove('hidden');if(!d.employees.length){root.textContent='暂无员工数据';return}const w=document.createElement('div'),t=document.createElement('table'),h=document.createElement('thead'),hr=document.createElement('tr'),b=document.createElement('tbody');w.style.overflowX='auto';['员工','早餐','午餐','晚餐','操作'].forEach(x=>{const th=document.createElement('th');th.textContent=x;hr.append(th)});h.append(hr);d.employees.forEach(e=>{const tr=document.createElement('tr');[e.name,e.breakfastCount||0,e.lunchCount||0,e.dinnerCount||0].forEach(x=>{const td=document.createElement('td');td.textContent=x;tr.append(td)});const td=document.createElement('td'),btn=document.createElement('button');btn.className='secondary';btn.textContent='明细';btn.style.cssText='margin:0;padding:7px 12px';btn.onclick=()=>details(month,e.id,e.name);td.append(btn);tr.append(td);b.append(tr)});t.append(h,b);w.append(t);root.append(w)}async function details(month,id,name){const root=$('cDetailBody');root.textContent='正在加载……';$('cDetailTitle').replaceChildren();const namePart=document.createElement('div');namePart.textContent=name;const monthPart=document.createElement('div');monthPart.textContent='· '+month;const suffixPart=document.createElement('div');suffixPart.textContent='每日就餐明细';$('cDetailTitle').append(namePart,monthPart,suffixPart);$('cMonthly').classList.add('hidden');$('cDetailCard').classList.remove('hidden');$('cDetailTitle').scrollIntoView({behavior:'smooth',block:'start'});try{const d=await api('/api/cooker/monthly-details?month='+encodeURIComponent(month)+'&employeeId='+id),e=d.employees[0];if(!e){root.textContent='未找到该员工';return}root.replaceChildren();const [y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate(),today=new Date().toLocaleDateString('en-CA'),a=new Map(d.attendance.map(x=>[x.employee_id+'|'+x.meal_date+'|'+x.meal_type,x])),z=new Map(d.absences.map(x=>[x.employee_id+'|'+x.meal_date+'|'+x.meal_type,x])),w=document.createElement('div'),t=document.createElement('table'),h=document.createElement('thead'),hr=document.createElement('tr'),b=document.createElement('tbody');w.style.overflowX='auto';t.style.minWidth='390px';['日期','早餐','午餐','晚餐'].forEach(x=>{const th=document.createElement('th');th.textContent=x;hr.append(th)});h.append(hr);for(let day=1;day<=n;day++){const date=month+'-'+String(day).padStart(2,'0'),tr=document.createElement('tr'),td=document.createElement('td');td.textContent=String(day).padStart(2,'0')+'日';tr.append(td);['breakfast','lunch','dinner'].forEach(meal=>{const c=document.createElement('td');if(date<=today){const k=e.id+'|'+date+'|'+meal,x=a.get(k),q=z.get(k);c.textContent=x?(x.source==='admin'?'管理员补录':'员工签到'):(q?'未就餐报备':'-')}tr.append(c)});b.append(tr)}t.append(h,b);w.append(t);root.append(w);if(!e.active){const note=document.createElement('div');note.className='muted small';note.textContent='该员工已停用，历史记录仍保留。';root.append(note)}$('cDetailCard').scrollIntoView({behavior:'smooth',block:'start'})}catch(e){root.textContent='明细加载失败：'+e.message;$('cDetailCard').scrollIntoView({behavior:'smooth',block:'start'})}}$('cQuery').onclick=()=>monthly().catch(error);$('cBack').onclick=()=>{$('cDetailCard').classList.add('hidden');$('cMonthly').classList.remove('hidden')};const now=new Date();$('cMonth').value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');overview().catch(error);";

const ADMIN_HTML = "<header><h1>食堂管理后台</h1><div class=\"muted\">今日签到与明日备餐一览</div></header><section class=\"card\" id=\"adminLogin\"><h2>管理员登录</h2><label>管理员密码</label><input id=\"adminPassword\" type=\"password\" autocomplete=\"current-password\"><button id=\"adminLoginBtn\">登录</button></section><section id=\"dashboard\" class=\"hidden\"><div class=\"row\"><strong>食堂运营总览</strong><button class=\"secondary\" id=\"adminLogout\">退出</button></div><div class=\"card\"><h2>月度就餐统计</h2><div class=\"muted\">按员工统计指定月份的实际签到次数，包含员工签到和管理员补录。</div><div class=\"row\"><div><label>统计月份</label><input type=\"month\" id=\"monthlyMonth\"></div><div style=\"align-self:end\"><button id=\"queryMonthly\">查询统计</button></div></div><div id=\"monthlyResult\" class=\"small muted\">请选择月份并查询。</div><div id=\"monthlyDetailsView\" class=\"card hidden\"><div class=\"row\"><h2 id=\"monthlyDetailsTitle\">员工每日就餐明细</h2><button class=\"secondary\" id=\"backMonthly\">返回月度统计</button></div><div class=\"muted\">按日期查看该员工早餐、午餐、晚餐的实际状态；员工签到、管理员补录和午餐不就餐报备分别显示。</div><div id=\"monthlyDetailsResult\" class=\"small muted\">正在加载明细……</div></div></div><div class=\"card\"><h2>今日签到统计 <span class=\"muted\" id=\"todayLabel\"></span></h2><div class=\"muted\">按餐次查看今天实际完成签到的员工。</div><table><thead><tr><th>餐次</th><th>签到人数</th><th>签到名单</th></tr></thead><tbody><tr><td>早餐</td><td id=\"todayBreakfastCount\">0</td><td id=\"todayBreakfastNames\">暂无</td></tr><tr><td>午餐</td><td id=\"todayLunchCount\">0</td><td id=\"todayLunchNames\">暂无</td></tr><tr><td>晚餐</td><td id=\"todayDinnerCount\">0</td><td id=\"todayDinnerNames\">暂无</td></tr></tbody></table></div><div class=\"card\"><h2>明日午餐备餐统计 <span class=\"muted\" id=\"tomorrowLabel\"></span></h2><div class=\"muted\">预计备餐 = 在职员工 - 午餐有效不就餐报备人数。</div><table><thead><tr><th>在职员工</th><th>午餐报备人数</th><th>预计备餐</th><th>报备名单</th></tr></thead><tbody><tr><td id=\"activeCount\">0</td><td id=\"tomorrowLunchAbsence\">0</td><td id=\"tomorrowLunchExpected\">0</td><td id=\"tomorrowLunchNames\">暂无</td></tr></tbody></table></div><div class=\"card\"><h2>新增员工</h2><label>员工姓名</label><input id=\"newName\" placeholder=\"姓名\"><label>个人签到码（至少4位）</label><input id=\"newCode\" type=\"password\" inputmode=\"numeric\"><button id=\"addEmployee\">创建员工</button></div><div class=\"card\"><h2>员工管理</h2><div class=\"muted\">可停用、恢复员工账号；删除仅允许没有历史记录的员工。</div><div id=\"employeeManageList\"><div class=\"muted\">正在加载员工列表……</div></div></div><div class=\"card\"><h2>管理员补录</h2><div class=\"muted\">选择日期和餐次，为员工补录实际签到；不就餐报备仅限午餐。</div><div class=\"row\"><div><label>日期</label><input type=\"date\" id=\"date\"></div><div><label>餐次</label><select id=\"meal\"><option value=\"breakfast\">早餐</option><option value=\"lunch\">午餐</option><option value=\"dinner\">晚餐</option></select></div></div><label>员工</label><select id=\"targetEmployee\"></select><button id=\"manualAttendance\">补录实际签到</button><button class=\"secondary\" id=\"manualAbsence\">补录午餐不就餐报备</button></div><div class=\"card\"><h2>补录历史记录</h2><div class=\"muted\">显示最近两个月管理员补录及取消报备的操作记录。</div><div id=\"adminOperationLogs\" class=\"small\">正在加载记录……</div></div><div class=\"card\"><h2>历史数据清理</h2><div class=\"muted\">保留当月和上个月的数据，清理上上个月及更早的签到、午餐报备和管理员操作记录。</div><p>清理截止日期：<strong id=\"cleanupCutoff\">尚未查询</strong></p><table><tbody><tr><td>签到记录</td><td id=\"cleanupAttendance\">-</td></tr><tr><td>午餐报备</td><td id=\"cleanupAbsence\">-</td></tr><tr><td>管理员操作记录</td><td id=\"cleanupLogs\">-</td></tr></tbody></table><button class=\"secondary\" id=\"previewCleanup\">刷新待清理数量</button><button class=\"danger\" id=\"executeCleanup\">确认清理历史数据</button><div class=\"muted small\">员工账号资料不会被清理。执行前会再次确认，清理后无法恢复，请确保重要数据已有备份。</div></div><div class=\"card\"><h2>一键清空签到数据</h2><div class=\"muted\">清空全部日期的早餐、午餐、晚餐签到记录（包括管理员补录）和午餐不就餐报备。保留员工资料、员工签到码、管理员账号、管理员操作记录及系统配置。</div><table><tbody><tr><td>三餐签到记录</td><td id=\"clearAttendanceCount\">-</td></tr><tr><td>午餐不就餐报备</td><td id=\"clearAbsenceCount\">-</td></tr></tbody></table><button class=\"secondary\" id=\"previewClearAttendance\">刷新当前数据数量</button><button class=\"danger\" id=\"clearAttendance\">一键清空签到数据</button><div class=\"muted small\">此操作会清空所有日期的签到和报备记录，无法撤销；员工账号及管理员操作日志不会删除。</div></div><div id=\"adminMsg\" class=\"status hidden\"></div></section>";
const ADMIN_SCRIPT = "const $=id=>document.getElementById(id);async function api(u,d){const r=await fetch(u,{method:d?\"POST\":\"GET\",cache:\"no-store\",headers:d?{\"content-type\":\"application/json\"}:{},body:d?JSON.stringify(d):undefined});const j=await r.json();if(!r.ok)throw Error(j.error||\"请求失败\");return j}function msg(s,b){$(\"adminMsg\").textContent=s;$(\"adminMsg\").classList.remove(\"hidden\",\"error\");if(b)$(\"adminMsg\").classList.add(\"error\")}function put(id,value){$(id).textContent=value}function renderNames(id,list){const el=$(id);el.replaceChildren();if(!list||!list.length){el.textContent='暂无';return}const preview=document.createElement('div');preview.className='name-preview';preview.textContent=list.slice(0,5).map(x=>x.name).join('、')+(list.length>5?' 等'+list.length+'人':'');el.append(preview);if(list.length>5){const details=document.createElement('details');details.className='name-details';const summary=document.createElement('summary');summary.textContent='展开全部（'+list.length+'人）';const full=document.createElement('div');full.className='name-full';list.forEach(x=>{const row=document.createElement('div');row.textContent=x.name;full.append(row)});details.append(summary,full);el.append(details)}}async function loadCleanupPreview(){const d=await api('/api/admin/cleanup/preview');put('cleanupCutoff',d.cutoffDate+'（该日期之前）');put('cleanupAttendance',d.attendanceCount+' 条');put('cleanupAbsence',d.absenceCount+' 条');put('cleanupLogs',d.operationLogCount+' 条')}async function loadClearAttendancePreview(){const d=await api('/api/admin/attendance/clear-preview');put('clearAttendanceCount',d.attendanceCount+' 条');put('clearAbsenceCount',d.absenceCount+' 条')}async function loadAdminLogs(){const d=await api('/api/admin/operation-logs');const root=$('adminOperationLogs');root.replaceChildren();if(!d.logs.length){root.textContent='暂无补录历史';return}d.logs.forEach(x=>{const row=document.createElement('div');row.style.cssText='padding:9px 0;border-bottom:1px solid #e7ece8';const title=document.createElement('strong');title.textContent=x.action_type+' · '+x.employee_name;const detail=document.createElement('div');detail.className='muted small';const meals={breakfast:'早餐',lunch:'午餐',dinner:'晚餐'};detail.textContent=x.record_date+' · '+(meals[x.meal_type]||x.meal_type)+' · 操作时间 '+new Date(x.created_at).toLocaleString('zh-CN');row.append(title,detail);root.append(row)})}async function loadEmployeeManagement(){const d=await api('/api/admin/employees/manage');const root=$('employeeManageList');root.replaceChildren();if(!d.employees.length){root.textContent='暂无员工';return}d.employees.forEach(e=>{const row=document.createElement('div');row.className='row';row.style.cssText='padding:10px 0;border-bottom:1px solid #e7ece8;gap:8px';const info=document.createElement('div');info.style.flex='2';const name=document.createElement('strong');name.textContent=e.name;const status=document.createElement('div');status.className='muted small';status.textContent=e.active?'在职':'已停用';info.append(name,status);const toggle=document.createElement('button');toggle.className=e.active?'secondary':'';toggle.textContent=e.active?'停用':'恢复';toggle.onclick=async()=>{const action=e.active?'停用':'恢复';if(!confirm('确定要'+action+'员工「'+e.name+'」吗？'))return;try{await api('/api/admin/employees/status',{employeeId:e.id,active:e.active?0:1});msg('员工'+action+'成功');await load()}catch(err){msg(err.message,true)}};const del=document.createElement('button');del.className='danger';del.textContent='删除';del.onclick=async()=>{if(!confirm('确定要删除员工「'+e.name+'」吗？删除后无法恢复；如果已有签到或报备历史，系统将拒绝删除。'))return;try{await api('/api/admin/employees/delete',{employeeId:e.id});msg('员工已删除');await load()}catch(err){msg(err.message,true)}};row.append(info,toggle,del);root.append(row)})}async function load(){try{const d=await api(\"/api/admin/overview\");put(\"todayLabel\",d.today);put(\"tomorrowLabel\",d.tomorrow);put(\"activeCount\",d.activeCount);for(const m of [\"breakfast\",\"lunch\",\"dinner\"]){const k=m[0].toUpperCase()+m.slice(1),x=d.meals[m];put(\"today\"+k+\"Count\",x.attendanceCount);renderNames(\"today\"+k+\"Names\",x.attendances)}const x=d.meals.lunch;put(\"tomorrowLunchAbsence\",x.absenceCount);put(\"tomorrowLunchExpected\",x.expectedCount);renderNames(\"tomorrowLunchNames\",x.absences);await loadEmployeeManagement();await loadAdminLogs();await loadCleanupPreview();await loadClearAttendancePreview();const e=await api(\"/api/admin/employees/list\");$(\"targetEmployee\").innerHTML=e.employees.map(x=>\"<option value=\\\"\"+x.id+\"\\\">\"+x.name.replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]))+\"</option>\").join(\"\")}catch(e){msg(e.message,true)}}\nasync function loadMonthly(){\n  const month=$('monthlyMonth').value;\n  if(!month){msg('请选择统计月份',true);return}\n  const d=await api('/api/admin/monthly-summary?month='+encodeURIComponent(month));\n  const root=$('monthlyResult');\n  root.replaceChildren();\n  $('monthlyDetailsView').classList.add('hidden');\n  root.classList.remove('hidden');\n  if(!d.employees||!d.employees.length){root.textContent='暂无员工数据';return}\n  const wrap=document.createElement('div');\n  wrap.style.overflowX='auto';\n  const table=document.createElement('table');\n  const thead=document.createElement('thead');\n  const hr=document.createElement('tr');\n  ['员工','早餐','午餐','晚餐','操作'].forEach(t=>{const th=document.createElement('th');th.textContent=t;hr.append(th)});\n  thead.append(hr);\n  const tbody=document.createElement('tbody');\n  d.employees.forEach(e=>{\n    const tr=document.createElement('tr');\n    [e.name,Number(e.breakfastCount||0),Number(e.lunchCount||0),Number(e.dinnerCount||0)].forEach(v=>{const td=document.createElement('td');td.textContent=v;tr.append(td)});\n    const action=document.createElement('td');\n    const button=document.createElement('button');\n    button.className='secondary';\n    button.textContent='明细';\n    button.style.cssText='margin:0;padding:7px 12px;font-size:13px;white-space:nowrap';\n    button.onclick=()=>openMonthlyDetails(e.id,e.name);\n    action.append(button);\n    tr.append(action);\n    tbody.append(tr);\n  });\n  table.append(thead,tbody);\n  wrap.append(table);\n  root.append(wrap);\n}\nasync function openMonthlyDetails(employeeId,employeeName){\n  const month=$('monthlyMonth').value;\n  if(!month){msg('请选择统计月份',true);return}\n  const root=$('monthlyDetailsResult');\n  root.textContent='正在加载明细……';\n  $('monthlyDetailsTitle').replaceChildren();const namePart=document.createElement('div');namePart.textContent=employeeName;const monthPart=document.createElement('div');monthPart.textContent='· '+month;const suffixPart=document.createElement('div');suffixPart.textContent='每日就餐明细';$('monthlyDetailsTitle').append(namePart,monthPart,suffixPart);\n  $('monthlyResult').classList.add('hidden');\n  $('monthlyDetailsView').classList.remove('hidden');\n  $('monthlyDetailsTitle').scrollIntoView({behavior:'smooth',block:'start'});\n  try{\n    const data=await api('/api/admin/monthly-details?month='+encodeURIComponent(month)+'&employeeId='+encodeURIComponent(employeeId));\n    const employee=data.employees.find(e=>String(e.id)===String(employeeId));\n    if(!employee){root.textContent='未找到该员工';return}\n    root.replaceChildren();\n    const [year,monthNumber]=month.split('-').map(Number);\n    const dayCount=new Date(Date.UTC(year,monthNumber,0)).getUTCDate();\n    const today=new Date().toLocaleDateString('en-CA');\n    const attendanceMap=new Map(data.attendance.map(x=>[x.employee_id+'|'+x.meal_date+'|'+x.meal_type,x]));\n    const absenceMap=new Map(data.absences.map(x=>[x.employee_id+'|'+x.meal_date+'|'+x.meal_type,x]));\n    const wrap=document.createElement('div');\n    wrap.style.overflowX='auto';\n    const table=document.createElement('table');\n    table.style.minWidth='390px';\n    const thead=document.createElement('thead');\n    const headRow=document.createElement('tr');\n    ['日期','早餐','午餐','晚餐'].forEach(label=>{const th=document.createElement('th');th.textContent=label;headRow.append(th)});\n    thead.append(headRow);\n    const tbody=document.createElement('tbody');\n    for(let day=1;day<=dayCount;day++){\n      const date=month+'-'+String(day).padStart(2,'0');\n      const tr=document.createElement('tr');\n      const dateCell=document.createElement('td');\n      dateCell.textContent=String(day).padStart(2,'0')+'日';\n      tr.append(dateCell);\n      ['breakfast','lunch','dinner'].forEach(meal=>{\n        const td=document.createElement('td');\n        if(date>today)td.textContent='';\n        else{\n          const key=employee.id+'|'+date+'|'+meal;\n          const attendance=attendanceMap.get(key);\n          const absence=absenceMap.get(key);\n          td.textContent=attendance?(attendance.source==='admin'?'管理员补录':attendance.source==='employee'?'员工签到':'实际签到'):(absence?'未就餐报备':'-');\n        }\n        tr.append(td);\n      });\n      tbody.append(tr);\n    }\n    table.append(thead,tbody);\n    wrap.append(table);\n    root.append(wrap);\n    if(!employee.active){\n      const note=document.createElement('div');\n      note.className='muted small';\n      note.style.marginTop='8px';\n      note.textContent='该员工目前已停用；此处仍保留其历史就餐记录。';\n      root.append(note);\n    }\n  }catch(error){\n    root.textContent='明细加载失败：'+error.message;\n  }\n}\n$('backMonthly').onclick=()=>{\n  $('monthlyDetailsView').classList.add('hidden');\n  $('monthlyResult').classList.remove('hidden');\n};\nconst monthNow=new Date();$('monthlyMonth').value=monthNow.getFullYear()+'-'+String(monthNow.getMonth()+1).padStart(2,'0');\n$('queryMonthly').onclick=async()=>{try{await loadMonthly()}catch(e){msg(e.message,true)}};\n$('previewCleanup').onclick=async()=>{try{await loadCleanupPreview();msg('待清理数量已刷新')}catch(e){msg(e.message,true)}};$('previewClearAttendance').onclick=async()=>{try{await loadClearAttendancePreview();msg('当前签到和报备数量已刷新')}catch(e){msg(e.message,true)}};$('clearAttendance').onclick=async()=>{try{const d=await api('/api/admin/attendance/clear-preview');const total=d.attendanceCount+d.absenceCount;if(!total){msg('当前没有签到或报备记录，无需清空');return}const detail='即将永久清空全部日期的数据：\\n三餐签到记录（含管理员补录）：'+d.attendanceCount+' 条\\n午餐不就餐报备：'+d.absenceCount+' 条\\n\\n员工资料、签到码、管理员账号及管理员操作日志均保留。此操作无法撤销，确定清空吗？';if(!confirm(detail))return;const r=await api('/api/admin/attendance/clear',{});msg('清空完成：签到记录 '+r.attendanceDeleted+' 条，午餐报备 '+r.absenceDeleted+' 条；员工资料未受影响。');await loadClearAttendancePreview();await load()}catch(e){msg(e.message,true)}};$('executeCleanup').onclick=async()=>{try{const d=await api('/api/admin/cleanup/preview');const total=d.attendanceCount+d.absenceCount+d.operationLogCount;if(!total){msg('没有需要清理的历史记录');return}const detail='清理截止日期：'+d.cutoffDate+'之前\\n签到记录：'+d.attendanceCount+'条\\n午餐报备：'+d.absenceCount+'条\\n管理员操作记录：'+d.operationLogCount+'条\\n\\n员工账号不会删除。此操作无法撤销，确定继续吗？';if(!confirm(detail))return;const r=await api('/api/admin/cleanup/execute',{});msg('清理完成：签到 '+r.attendanceDeleted+' 条，报备 '+r.absenceDeleted+' 条，操作记录 '+r.operationLogsDeleted+' 条');await loadCleanupPreview()}catch(e){msg(e.message,true)}};$(\"date\").value=new Date().toLocaleDateString(\"en-CA\");$(\"adminLoginBtn\").onclick=async()=>{try{await api(\"/api/admin/login\",{password:$(\"adminPassword\").value});$(\"adminLogin\").classList.add(\"hidden\");$(\"dashboard\").classList.remove(\"hidden\");await load()}catch(e){alert(e.message)}};$(\"adminLogout\").onclick=async()=>{await api(\"/api/logout\",{});location.reload()};$(\"addEmployee\").onclick=async()=>{try{await api(\"/api/admin/employees\",{name:$(\"newName\").value.trim(),passcode:$(\"newCode\").value});$(\"newName\").value=\"\";$(\"newCode\").value=\"\";msg(\"员工创建成功\");await load()}catch(e){msg(e.message,true)}};$(\"manualAttendance\").onclick=async()=>{try{await api(\"/api/admin/attendance\",{employeeId:Number($(\"targetEmployee\").value),date:$(\"date\").value,meal:$(\"meal\").value});msg(\"已补录签到\");await load()}catch(e){msg(e.message,true)}};$(\"manualAbsence\").onclick=async()=>{if($(\"meal\").value!==\"lunch\"){msg(\"不就餐报备仅支持午餐，请先将餐次切换为午餐。\",true);return}try{await api(\"/api/admin/absence\",{employeeId:Number($(\"targetEmployee\").value),date:$(\"date\").value,meal:\"lunch\"});msg(\"已补录午餐不就餐报备\");await load()}catch(e){msg(e.message,true)}};(async()=>{try{await api(\"/api/admin/overview\");$(\"adminLogin\").classList.add(\"hidden\");$(\"dashboard\").classList.remove(\"hidden\");await load()}catch{}})();";

export default {
  async fetch(request, env) {
    const url = new URL(request.url), zone = env.APP_TIMEZONE || "Asia/Shanghai";
    const today = todayInZone(zone), tomorrow = shiftDate(today, 1);
    if (url.pathname === "/health") return json({ ok:true, service:"canteen-meal-checkin", status:"ready", date:today });
    if (request.method === "GET" && url.pathname === "/") return page("食堂三餐签到", EMPLOYEE_HTML, EMPLOYEE_SCRIPT);
    if (request.method === "GET" && url.pathname === "/admin") return page("食堂管理后台", ADMIN_HTML, ADMIN_SCRIPT);
    if (request.method === "GET" && url.pathname === "/view") return page("食堂就餐信息", COOKER_HTML, COOKER_SCRIPT);
    if (request.method === "POST" && url.pathname === "/api/logout") return json({ok:true},200,{"set-cookie":cookie("",0)});
    if (request.method === "POST" && url.pathname === "/api/employee/login") {
      const d=await bodyJson(request); if(!d||typeof d.name!=="string"||typeof d.passcode!=="string") return fail("请填写姓名和签到码");
      const e=await env.DB.prepare("SELECT id,name,passcode_salt,passcode_hash,active FROM employees WHERE name=?").bind(d.name.trim()).first();
      if(!e||!e.active) return fail("员工不存在或账号已停用",401);
      const hash=await hashPasscode(d.passcode,e.passcode_salt);
      if(!safeEqual(encoder.encode(hash),encoder.encode(e.passcode_hash))) return fail("姓名或签到码不正确",401);
      const token=await createSession(env,{role:"employee",id:e.id,name:e.name});
      return json({ok:true,employee:{id:e.id,name:e.name}},200,{"set-cookie":cookie(token,Number(env.SESSION_DAYS||90)*86400)});
    }
    if (request.method === "POST" && url.pathname === "/api/admin/login") {
      const d=await bodyJson(request); if(!env.ADMIN_PASSWORD||!env.ADMIN_SECRET||!env.SESSION_SECRET) return fail("管理员密钥尚未配置",503);
      if(!d||typeof d.password!=="string") return fail("请输入管理员密码");
      if(!safeEqual(await hmac(env.ADMIN_SECRET,env.ADMIN_PASSWORD),await hmac(env.ADMIN_SECRET,d.password))) return fail("管理员密码错误",401);
      const token=await createSession(env,{role:"admin"});
      return json({ok:true},200,{"set-cookie":cookie(token,Number(env.SESSION_DAYS||90)*86400)});
    }
    if (request.method==="GET" && url.pathname==="/api/me") {
      const s=await role(request,env,"employee"); if(!s)return fail("请先登录",401);
      const [rows,absences]=await Promise.all([
        env.DB.prepare("SELECT meal_type FROM meal_attendance WHERE employee_id=? AND meal_date=?").bind(s.id,today).all(),
        env.DB.prepare("SELECT meal_type FROM meal_absences WHERE employee_id=? AND meal_date=? AND status='active'").bind(s.id,tomorrow).all()
      ]);
      return json({ok:true,employee:{id:s.id,name:s.name},attendedMeals:(rows.results||[]).map(x=>x.meal_type),absenceMeals:(absences.results||[]).map(x=>x.meal_type)});
    }
    if (request.method==="POST" && url.pathname==="/api/checkin") {
      const s=await role(request,env,"employee"); if(!s)return fail("请先登录",401);
      const d=await bodyJson(request); if(!d||!validMeal(d.meal))return fail("餐次无效");
      const old=await env.DB.prepare("SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type=?").bind(s.id,today,d.meal).first();
      if(old)return fail("这餐已经签到过了",409);
      try { await env.DB.batch([
        env.DB.prepare("UPDATE meal_absences SET status='overridden' WHERE employee_id=? AND meal_date=? AND meal_type=? AND status='active'").bind(s.id,today,d.meal),
        env.DB.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,'employee')").bind(s.id,today,d.meal,new Date().toISOString())
      ]); } catch { return fail("签到未成功，可能已经签到过，请刷新后查看",409); }
      return json({ok:true,date:today,meal:d.meal});
    }
    if (request.method==="POST" && url.pathname==="/api/absence") {
      const s=await role(request,env,"employee"); if(!s)return fail("请先登录",401);
      const d=await bodyJson(request); if(!d||d.meal!=="lunch")return fail("不就餐报备仅支持午餐");
      const attended=await env.DB.prepare("SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type=?").bind(s.id,tomorrow,d.meal).first();
      if(attended)return fail("该餐已有签到记录，不能报备不就餐");
      try { await env.DB.prepare("INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,'active','employee')").bind(s.id,tomorrow,d.meal,new Date().toISOString()).run(); }
      catch { return fail("明日该餐已经报备过了",409); }
      return json({ok:true,date:tomorrow,meal:d.meal});
    }

    // Public read-only APIs for the cooker page.
    if (request.method==="GET" && url.pathname==="/api/cooker/overview") {
      const [active,...rows]=await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM employees WHERE active=1").first(),
        ...MEALS.flatMap(m=>[
          env.DB.prepare("SELECT e.id,e.name FROM meal_attendance a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? ORDER BY e.name").bind(today,m).all(),
          env.DB.prepare("SELECT e.id,e.name FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? AND a.status='active' AND e.active=1 ORDER BY e.name").bind(tomorrow,m).all()
        ])
      ]);
      const activeCount=active.n||0,meals={};
      MEALS.forEach((m,i)=>{const attendances=rows[i*2].results||[],absences=rows[i*2+1].results||[];meals[m]={attendanceCount:attendances.length,attendances,absenceCount:absences.length,absences,expectedCount:Math.max(0,activeCount-absences.length)}});
      return json({ok:true,today,tomorrow,activeCount,meals});
    }
    if (request.method==="GET" && url.pathname==="/api/cooker/monthly-summary") {
      const month=url.searchParams.get("month")||today.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail("月份格式无效，请使用YYYY-MM");
      const [y,m]=month.split("-").map(Number),start=month+"-01",end=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
      const result=await env.DB.prepare("SELECT e.id,e.name,SUM(CASE WHEN a.meal_type='breakfast' THEN 1 ELSE 0 END) AS breakfastCount,SUM(CASE WHEN a.meal_type='lunch' THEN 1 ELSE 0 END) AS lunchCount,SUM(CASE WHEN a.meal_type='dinner' THEN 1 ELSE 0 END) AS dinnerCount,COUNT(a.id) AS totalCount FROM employees e LEFT JOIN meal_attendance a ON a.employee_id=e.id AND a.meal_date>=? AND a.meal_date<? GROUP BY e.id,e.name ORDER BY e.name").bind(start,end).all();
      return json({ok:true,month,employees:result.results||[]});
    }
    if (request.method==="GET" && url.pathname==="/api/cooker/monthly-details") {
      const month=url.searchParams.get("month")||today.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail("月份格式无效，请使用YYYY-MM");
      const p=url.searchParams.get("employeeId"),id=p===null||p===""?null:Number(p);
      if(id!==null&&(!Number.isSafeInteger(id)||id<1))return fail("员工编号无效");
      const [y,m]=month.split("-").map(Number),start=month+"-01",end=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
      const [employees,attendance,absences]=await Promise.all([
        env.DB.prepare("SELECT id,name,active FROM employees WHERE (? IS NULL OR id=?) ORDER BY name").bind(id,id).all(),
        env.DB.prepare("SELECT a.employee_id,e.name,a.meal_date,a.meal_type,a.checked_at,a.source FROM meal_attendance a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date>=? AND a.meal_date<? AND (? IS NULL OR a.employee_id=?) ORDER BY a.meal_date,a.meal_type,e.name").bind(start,end,id,id).all(),
        env.DB.prepare("SELECT a.employee_id,e.name,a.meal_date,a.meal_type,a.submitted_at,a.source FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date>=? AND a.meal_date<? AND a.status='active' AND (? IS NULL OR a.employee_id=?) AND NOT EXISTS (SELECT 1 FROM meal_attendance x WHERE x.employee_id=a.employee_id AND x.meal_date=a.meal_date AND x.meal_type=a.meal_type) ORDER BY a.meal_date,a.meal_type,e.name").bind(start,end,id,id).all()
      ]);
      return json({ok:true,month,employees:employees.results||[],attendance:attendance.results||[],absences:absences.results||[]});
    }
    if (url.pathname.startsWith("/api/admin/") && !(await role(request,env,"admin"))) return fail("请先以管理员身份登录",401);
    if (request.method==="GET" && url.pathname==="/api/admin/overview") {
      const [active, ...mealRows] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM employees WHERE active=1").first(),
        ...MEALS.flatMap(m => [
          env.DB.prepare("SELECT e.id,e.name FROM meal_attendance a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? ORDER BY e.name").bind(today,m).all(),
          env.DB.prepare("SELECT e.id,e.name FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? AND a.status='active' AND e.active=1 ORDER BY e.name").bind(tomorrow,m).all()
        ])
      ]);
      const activeCount=active.n||0, meals={};
      MEALS.forEach((m,i)=>{
        const attendances=mealRows[i*2].results||[], absences=mealRows[i*2+1].results||[];
        meals[m]={attendanceCount:attendances.length,attendances,absenceCount:absences.length,absences,expectedCount:Math.max(0,activeCount-absences.length)};
      });
      return json({ok:true,today,tomorrow,activeCount,meals});
    }
    if (request.method==="GET" && url.pathname==="/api/admin/monthly-summary") {
      const month=url.searchParams.get("month")||today.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail("月份格式无效，请使用YYYY-MM");
      const [year,monthNumber]=month.split("-").map(Number);
      const startDate=month+"-01";
      const endDate=new Date(Date.UTC(year,monthNumber,1)).toISOString().slice(0,10);
      const result=await env.DB.prepare(
        "SELECT e.id,e.name,"+
        "SUM(CASE WHEN a.meal_type='breakfast' THEN 1 ELSE 0 END) AS breakfastCount,"+
        "SUM(CASE WHEN a.meal_type='lunch' THEN 1 ELSE 0 END) AS lunchCount,"+
        "SUM(CASE WHEN a.meal_type='dinner' THEN 1 ELSE 0 END) AS dinnerCount,"+
        "COUNT(a.id) AS totalCount "+
        "FROM employees e LEFT JOIN meal_attendance a ON a.employee_id=e.id AND a.meal_date>=? AND a.meal_date<? "+
        "GROUP BY e.id,e.name ORDER BY e.name"
      ).bind(startDate,endDate).all();
      return json({ok:true,month,employees:result.results||[]});
    }

    if (request.method==="GET" && url.pathname==="/api/admin/monthly-details") {
      const month=url.searchParams.get("month")||today.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail("月份格式无效，请使用YYYY-MM");

      const employeeIdParam=url.searchParams.get("employeeId");
      const employeeId=employeeIdParam===null||employeeIdParam===""?null:Number(employeeIdParam);
      if(employeeId!==null&&(!Number.isSafeInteger(employeeId)||employeeId<1))return fail("员工编号无效");

      const [year,monthNumber]=month.split("-").map(Number);
      const startDate=month+"-01";
      const endDate=new Date(Date.UTC(year,monthNumber,1)).toISOString().slice(0,10);

      const [employees,attendance,absences]=await Promise.all([
        env.DB.prepare(
          "SELECT id,name,active FROM employees WHERE (? IS NULL OR id=?) ORDER BY name"
        ).bind(employeeId,employeeId).all(),

        env.DB.prepare(
          "SELECT a.employee_id,e.name,a.meal_date,a.meal_type,a.checked_at,a.source "+
          "FROM meal_attendance a JOIN employees e ON e.id=a.employee_id "+
          "WHERE a.meal_date>=? AND a.meal_date<? AND (? IS NULL OR a.employee_id=?) "+
          "ORDER BY a.meal_date,a.meal_type,e.name"
        ).bind(startDate,endDate,employeeId,employeeId).all(),

        env.DB.prepare(
          "SELECT a.employee_id,e.name,a.meal_date,a.meal_type,a.submitted_at,a.source "+
          "FROM meal_absences a JOIN employees e ON e.id=a.employee_id "+
          "WHERE a.meal_date>=? AND a.meal_date<? AND a.status='active' "+
          "AND (? IS NULL OR a.employee_id=?) "+
          "AND NOT EXISTS (SELECT 1 FROM meal_attendance x "+
          "WHERE x.employee_id=a.employee_id AND x.meal_date=a.meal_date AND x.meal_type=a.meal_type) "+
          "ORDER BY a.meal_date,a.meal_type,e.name"
        ).bind(startDate,endDate,employeeId,employeeId).all()
      ]);

      return json({
        ok:true,
        month,
        employees:employees.results||[],
        attendance:attendance.results||[],
        absences:absences.results||[]
      });
    }
    if (url.pathname==="/api/admin/attendance/clear-preview" && request.method==="GET") {
      const [attendance,absence]=await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_attendance").first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_absences").first()
      ]);
      return json({ok:true,attendanceCount:attendance.n||0,absenceCount:absence.n||0});
    }
    if (url.pathname==="/api/admin/attendance/clear" && request.method==="POST") {
      const results=await env.DB.batch([
        env.DB.prepare("DELETE FROM meal_attendance"),
        env.DB.prepare("DELETE FROM meal_absences")
      ]);
      return json({ok:true,attendanceDeleted:results[0].meta.changes,absenceDeleted:results[1].meta.changes});
    }
    if (url.pathname==="/api/admin/cleanup/preview" && request.method==="GET") {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)").run();
      const [year,month]=today.split("-").map(Number);
      const cutoffDate=new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,10);
      const [attendance,absence,logs]=await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_attendance WHERE meal_date<?").bind(cutoffDate).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_absences WHERE meal_date<?").bind(cutoffDate).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM admin_operation_logs WHERE record_date<?").bind(cutoffDate).first()
      ]);
      return json({ok:true,cutoffDate,attendanceCount:attendance.n||0,absenceCount:absence.n||0,operationLogCount:logs.n||0});
    }
    if (url.pathname==="/api/admin/cleanup/execute" && request.method==="POST") {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)").run();
      const [year,month]=today.split("-").map(Number);
      const cutoffDate=new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,10);
      const results=await env.DB.batch([
        env.DB.prepare("DELETE FROM meal_attendance WHERE meal_date<?").bind(cutoffDate),
        env.DB.prepare("DELETE FROM meal_absences WHERE meal_date<?").bind(cutoffDate),
        env.DB.prepare("DELETE FROM admin_operation_logs WHERE record_date<?").bind(cutoffDate)
      ]);
      return json({ok:true,cutoffDate,attendanceDeleted:results[0].meta.changes,absenceDeleted:results[1].meta.changes,operationLogsDeleted:results[2].meta.changes});
    }
    if (request.method==="GET" && url.pathname==="/api/admin/operation-logs") {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)").run();
      const cutoff=twoMonthsAgoIso();
      const logs=await env.DB.prepare("SELECT action_type,employee_name,record_date,meal_type,created_at FROM admin_operation_logs WHERE created_at>=? ORDER BY created_at DESC").bind(cutoff).all();
      return json({ok:true,logs:logs.results||[]});
    }
    if (request.method==="GET" && url.pathname==="/api/admin/employees/manage") {
      const employees=await env.DB.prepare("SELECT id,name,active FROM employees ORDER BY active DESC,name").all();
      return json({ok:true,employees:employees.results||[]});
    }
    if (request.method==="POST" && url.pathname==="/api/admin/employees/status") {
      const d=await bodyJson(request);
      if(!d||!Number.isInteger(d.employeeId)||![0,1].includes(d.active))return fail("员工编号或状态无效");
      const result=await env.DB.prepare("UPDATE employees SET active=? WHERE id=?").bind(d.active,d.employeeId).run();
      if(!result.meta.changes)return fail("员工不存在",404);
      return json({ok:true,active:d.active});
    }
    if (request.method==="POST" && url.pathname==="/api/admin/employees/delete") {
      const d=await bodyJson(request);
      if(!d||!Number.isInteger(d.employeeId))return fail("员工编号无效");
      const employee=await env.DB.prepare("SELECT id FROM employees WHERE id=?").bind(d.employeeId).first();
      if(!employee)return fail("员工不存在",404);
      const [attendance,absence]=await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_attendance WHERE employee_id=?").bind(d.employeeId).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM meal_absences WHERE employee_id=?").bind(d.employeeId).first()
      ]);
      if((attendance.n||0)+(absence.n||0)>0)return fail("该员工已有签到或报备历史，不能永久删除。建议停用账号，历史记录会继续保留。",409);
      await env.DB.prepare("DELETE FROM employees WHERE id=?").bind(d.employeeId).run();
      return json({ok:true});
    }
    if (request.method==="GET" && url.pathname==="/api/admin/employees/list") {
      const employees=await env.DB.prepare("SELECT id,name FROM employees WHERE active=1 ORDER BY name").all();
      return json({ok:true,employees:employees.results||[]});
    }
    if (request.method==="GET" && url.pathname==="/api/admin/summary") {
      const date=url.searchParams.get("date")||today, meal=url.searchParams.get("meal")||"breakfast";
      if(!validDate(date)||!validMeal(meal))return fail("日期或餐次无效");
      const [a,b,c,e]=await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS n FROM employees WHERE active=1").first(),
        env.DB.prepare("SELECT e.id,e.name FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? AND a.status='active' AND e.active=1 ORDER BY e.name").bind(date,meal).all(),
        env.DB.prepare("SELECT e.id,e.name FROM meal_attendance a JOIN employees e ON e.id=a.employee_id WHERE a.meal_date=? AND a.meal_type=? ORDER BY e.name").bind(date,meal).all(),
        env.DB.prepare("SELECT id,name FROM employees WHERE active=1 ORDER BY name").all()
      ]);
      const abs=b.results||[], att=c.results||[], n=a.n||0;
      return json({ok:true,date,meal,activeCount:n,absenceCount:abs.length,expectedCount:Math.max(0,n-abs.length),attendanceCount:att.length,absences:abs,attendances:att,employees:e.results||[]});
    }
    if (request.method==="POST" && url.pathname==="/api/admin/employees") {
      const d=await bodyJson(request); if(!d||typeof d.name!=="string"||!d.name.trim()||typeof d.passcode!=="string"||d.passcode.length<4||d.passcode.length>64)return fail("姓名不能为空，签到码长度须为4至64位");
      const salt=b64url(crypto.getRandomValues(new Uint8Array(16))), hash=await hashPasscode(d.passcode,salt);
      try { const r=await env.DB.prepare("INSERT INTO employees(name,passcode_salt,passcode_hash) VALUES(?,?,?)").bind(d.name.trim(),salt,hash).run(); return json({ok:true,id:r.meta.last_row_id}); }
      catch { return fail("员工姓名已存在",409); }
    }
    if (request.method==="POST" && url.pathname==="/api/admin/attendance") {
      const d=await bodyJson(request); if(!d||!Number.isInteger(d.employeeId)||!validDate(d.date)||!validMeal(d.meal))return fail("员工、日期或餐次无效");
      const employee=await env.DB.prepare("SELECT name FROM employees WHERE id=?").bind(d.employeeId).first();
      if(!employee)return fail("员工不存在",404);
      const createdAt=new Date().toISOString();
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)").run();
        await env.DB.batch([
          env.DB.prepare("UPDATE meal_absences SET status='overridden' WHERE employee_id=? AND meal_date=? AND meal_type=? AND status='active'").bind(d.employeeId,d.date,d.meal),
          env.DB.prepare("INSERT INTO meal_attendance(employee_id,meal_date,meal_type,checked_at,source) VALUES(?,?,?,?,'admin')").bind(d.employeeId,d.date,d.meal,createdAt),
          env.DB.prepare("INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('补录签到',?,?,?,?,?)").bind(d.employeeId,employee.name,d.date,d.meal,createdAt)
        ]);
        return json({ok:true});
      } catch { return fail("补录失败，可能已有签到记录",409); }
    }
    if (request.method==="POST" && url.pathname==="/api/admin/absence") {
      const d=await bodyJson(request); if(!d||!Number.isInteger(d.employeeId)||!validDate(d.date)||d.meal!=="lunch")return fail("员工或日期无效；不就餐报备仅支持午餐");
      const employee=await env.DB.prepare("SELECT name FROM employees WHERE id=?").bind(d.employeeId).first();
      if(!employee)return fail("员工不存在",404);
      const exists=await env.DB.prepare("SELECT id FROM meal_attendance WHERE employee_id=? AND meal_date=? AND meal_type=?").bind(d.employeeId,d.date,d.meal).first();
      if(exists)return fail("该员工已有实际签到记录");
      const createdAt=new Date().toISOString();
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)").run();
        await env.DB.batch([
          env.DB.prepare("INSERT INTO meal_absences(employee_id,meal_date,meal_type,submitted_at,status,source) VALUES(?,?,?,?,'active','admin')").bind(d.employeeId,d.date,d.meal,createdAt),
          env.DB.prepare("INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('补录午餐报备',?,?,?,?,?)").bind(d.employeeId,employee.name,d.date,d.meal,createdAt)
        ]);
        return json({ok:true});
      } catch { return fail("补录失败，可能已有有效报备",409); }
    }
    if (request.method==="POST" && url.pathname==="/api/admin/absence/cancel") {
      const d=await bodyJson(request); if(!d||!Number.isInteger(d.id))return fail("报备记录编号无效");
      const row=await env.DB.prepare("SELECT a.employee_id,e.name,a.meal_date,a.meal_type FROM meal_absences a JOIN employees e ON e.id=a.employee_id WHERE a.id=? AND a.status='active'").bind(d.id).first();
      if(!row)return fail("有效报备记录不存在",404);
      const createdAt=new Date().toISOString();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)").run();
      await env.DB.batch([
        env.DB.prepare("UPDATE meal_absences SET status='cancelled' WHERE id=? AND status='active'").bind(d.id),
        env.DB.prepare("INSERT INTO admin_operation_logs(action_type,employee_id,employee_name,record_date,meal_type,created_at) VALUES('取消午餐报备',?,?,?,?,?)").bind(row.employee_id,row.name,row.meal_date,row.meal_type,createdAt)
      ]);
      return json({ok:true});
    }
    return fail("接口不存在",404);
  },
  async scheduled(controller, env, ctx) {
    const cutoffIso = twoMonthsAgoIso();
    await env.DB.batch([
      env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_operation_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, action_type TEXT NOT NULL, employee_id INTEGER, employee_name TEXT NOT NULL, record_date TEXT NOT NULL, meal_type TEXT NOT NULL, created_at TEXT NOT NULL)"),
      env.DB.prepare("DELETE FROM meal_attendance WHERE checked_at < ?").bind(cutoffIso),
      env.DB.prepare("DELETE FROM meal_absences WHERE submitted_at < ?").bind(cutoffIso),
      env.DB.prepare("DELETE FROM admin_operation_logs WHERE created_at < ?").bind(cutoffIso)
    ]);
  }
};
