<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { api } from "../api/client.js";
import { businessDate, businessDateOffset } from "../utils/date.js";

const name = ref("");
const passcode = ref("");
const employee = ref(null);
const attendedMeals = ref([]);
const absenceMeals = ref([]);
const records = ref([]);
const busy = ref(false);
const message = ref("");
const isError = ref(false);
const activeTab = ref("home");
const makeupDate = ref(businessDateOffset(-1));
const makeupMeal = ref("breakfast");
const makeupMinDate = businessDateOffset(-7);
const makeupMaxDate = businessDateOffset(-1);
const absenceStartDate = ref(businessDateOffset(1));
const absenceEndDate = ref(businessDateOffset(1));
const selectedAbsenceDates = ref([]);
const weekdayNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const meals = [
  { id: "breakfast", label: "早餐", time: "07:00 - 08:30", icon: "☀️", tone: "amber" },
  { id: "lunch", label: "午餐", time: "11:30 - 13:00", icon: "🍱", tone: "green" },
  { id: "dinner", label: "晚餐", time: "17:30 - 19:00", icon: "🌙", tone: "blue" }
];

const todayText = computed(() => {
  const d = new Date(businessDate() + "T12:00:00");
  return d.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" });
});
const attendedCount = computed(() => attendedMeals.value.length);
const absenceDateOptions = computed(() => {
  if (!absenceStartDate.value || !absenceEndDate.value || absenceEndDate.value < absenceStartDate.value) return [];
  const start = new Date(absenceStartDate.value + "T12:00:00Z");
  const end = new Date(absenceEndDate.value + "T12:00:00Z");
  const count = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  if (!Number.isFinite(count) || count < 1 || count > 366) return [];
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start.getTime() + index * 86400000);
    const weekday = date.getUTCDay();
    return { date: date.toISOString().slice(0, 10), weekday: weekdayNames[weekday], isWeekend: weekday === 0 || weekday === 6 };
  });
});

watch([absenceStartDate, absenceEndDate], () => {
  selectedAbsenceDates.value = absenceDateOptions.value.filter(day => !day.isWeekend).map(day => day.date);
}, { immediate: true });

function notify(text, error = false) {
  message.value = text;
  isError.value = error;
}
function mealLabel(id) {
  return meals.find(item => item.id === id)?.label || id;
}
function formatDate(value) {
  if (!value) return "";
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$1年$2月$3日");
}
function sourceLabel(record) {
  if (record.record_kind === "absence") {
    if (record.status === "overridden") return "已被签到覆盖";
    if (record.status === "cancelled") return "已取消";
    return "午餐不就餐报备";
  }
  if (record.source === "admin") return "管理员补录";
  if (record.source === "employee_makeup") return "员工补签";
  return "现场签到";
}
function sourceClass(record) {
  if (record.record_kind === "absence") return record.status === "active" ? "status-absence" : "status-muted";
  if (record.source === "employee_makeup") return "status-makeup";
  if (record.source === "admin") return "status-admin";
  return "status-success";
}
async function refreshAttendance() {
  const data = await api("/api/me");
  attendedMeals.value = data.attendedMeals || [];
  absenceMeals.value = data.absenceMeals || [];
}
async function loadRecords() {
  const data = await api("/api/employee/records");
  records.value = data.records || [];
}
async function login() {
  if (busy.value) return;
  busy.value = true;
  try {
    const data = await api("/api/employee/login", { method: "POST", body: { name: name.value.trim(), passcode: passcode.value } });
    employee.value = data.employee;
    await Promise.all([refreshAttendance(), loadRecords()]);
    passcode.value = "";
    activeTab.value = "home";
    notify("登录成功，欢迎使用食堂签到");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function checkin(meal) {
  if (busy.value || attendedMeals.value.includes(meal)) return;
  busy.value = true;
  try {
    await api("/api/checkin", { method: "POST", body: { meal } });
    await Promise.all([refreshAttendance(), loadRecords()]);
    notify(mealLabel(meal) + "签到成功！");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function submitMakeup() {
  if (busy.value) return;
  if (makeupDate.value < makeupMinDate || makeupDate.value > makeupMaxDate) {
    notify("只能补签最近7天内（不含今天）的就餐记录", true);
    return;
  }
  busy.value = true;
  try {
    await api("/api/employee/makeup", { method: "POST", body: { date: makeupDate.value, meal: makeupMeal.value } });
    await Promise.all([refreshAttendance(), loadRecords()]);
    notify(formatDate(makeupDate.value) + " " + mealLabel(makeupMeal.value) + "补签成功，已计入就餐统计。");
    activeTab.value = "records";
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function reportLunchAbsence() {
  if (busy.value) return;
  if (!selectedAbsenceDates.value.length) return notify("请至少选择一个午餐报备日期", true);
  busy.value = true;
  try {
    const result = await api("/api/absence/bulk", { method: "POST", body: { dates: selectedAbsenceDates.value } });
    await Promise.all([refreshAttendance(), loadRecords()]);
    const lines = ["成功报备 " + result.created.length + " 天午餐不就餐。"];
    if (result.skipped?.length) lines.push("未重复创建：" + result.skipped.map(item => item.date + "（" + item.reason + "）").join("；"));
    notify(lines.join("\n"), result.created.length === 0);
    activeTab.value = "records";
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function logout() {
  if (busy.value) return;
  busy.value = true;
  try {
    await api("/api/logout", { method: "POST", body: {} });
    employee.value = null;
    attendedMeals.value = [];
    absenceMeals.value = [];
    records.value = [];
    passcode.value = "";
    activeTab.value = "home";
    notify("");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function openTab(tab) {
  activeTab.value = tab;
  if (tab === "records" && employee.value) {
    try { await loadRecords(); } catch (error) { notify(error.message, true); }
  }
}
onMounted(async () => {
  try {
    const data = await api("/api/me");
    if (data.employee) {
      employee.value = data.employee;
      await Promise.all([refreshAttendance(), loadRecords()]);
    }
  } catch {
    // 未登录时显示登录表单。
  }
});
</script>

<template>
  <section class="employee-app">
    <template v-if="!employee">
      <div class="login-brand">
        <div class="login-mark">食</div>
        <span class="login-kicker">CANTEEN CHECK-IN</span>
        <h1>食堂签到</h1>
        <p>便捷记录每一餐，让就餐安排更简单</p>
      </div>
      <section class="employee-card login-card">
        <div class="card-heading"><div><span class="section-kicker">WELCOME BACK</span><h2>员工登录</h2></div><span class="heading-icon">↗</span></div>
        <form @submit.prevent="login">
          <label for="employee-name">员工姓名</label>
          <input id="employee-name" v-model="name" autocomplete="username" placeholder="请输入姓名" required />
          <label for="employee-passcode">个人签到码</label>
          <input id="employee-passcode" v-model="passcode" type="password" inputmode="numeric" autocomplete="current-password" placeholder="请输入个人签到码" required />
          <button class="primary-button login-submit" type="submit" :disabled="busy">{{ busy ? "正在登录…" : "登录系统" }} <span>→</span></button>
        </form>
        <p class="login-hint">首次使用请联系食堂管理员开通账号</p>
      </section>
      <div class="login-links"><RouterLink to="/view">公开就餐信息</RouterLink><RouterLink to="/admin">管理员入口</RouterLink></div>
    </template>

    <template v-else>
      <header class="employee-topbar">
        <div class="employee-brand"><div class="brand-symbol">食</div><div><strong>食堂签到</strong><small>MEAL CHECK-IN</small></div></div>
        <button class="avatar-button" type="button" @click="logout" :disabled="busy" title="退出登录">{{ employee.name.slice(0,1) }}</button>
      </header>

      <template v-if="activeTab === 'home'">
        <section class="welcome-block">
          <div><span class="section-kicker">TODAY'S MEAL PLAN</span><h1>{{ employee.name }}，早上好</h1><p>{{ todayText }}</p></div>
          <div class="welcome-art" aria-hidden="true">🍃</div>
        </section>
        <section class="progress-card">
          <div class="progress-copy"><div><span>今日签到进度</span><strong>{{ attendedCount }}<small> / 3 餐</small></strong></div><span class="progress-percent">{{ Math.round(attendedCount / 3 * 100) }}%</span></div>
          <div class="progress-track"><span :style="{ width: (attendedCount / 3 * 100) + '%' }"></span></div>
          <p>{{ attendedCount === 3 ? "今天的三餐签到已全部完成，辛苦了！" : "完成每一餐签到，记得不要遗漏哦" }}</p>
        </section>
        <div class="section-title-row"><div><span class="section-kicker">DAILY CHECK-IN</span><h2>今日就餐签到</h2></div><span class="today-chip">今天</span></div>
        <section class="meal-grid">
          <article v-for="meal in meals" :key="meal.id" class="meal-card" :class="['meal-' + meal.tone, { 'meal-done': attendedMeals.includes(meal.id) }]">
            <div class="meal-card-top"><span class="meal-icon">{{ meal.icon }}</span><span v-if="attendedMeals.includes(meal.id)" class="done-mark">✓ 已签到</span><span v-else class="meal-time">{{ meal.time }}</span></div>
            <h3>{{ meal.label }}</h3><p>{{ attendedMeals.includes(meal.id) ? "本餐已完成，感谢配合" : "请在用餐时段完成签到" }}</p>
            <button type="button" :class="attendedMeals.includes(meal.id) ? 'done-button' : 'meal-button'" :disabled="busy || attendedMeals.includes(meal.id)" @click="checkin(meal.id)">{{ attendedMeals.includes(meal.id) ? "签到已完成" : "立即签到" }} <span v-if="!attendedMeals.includes(meal.id)">→</span></button>
          </article>
        </section>
        <section class="quick-actions">
          <button type="button" @click="openTab('makeup')"><span class="quick-icon makeup-icon">↻</span><span><strong>补签申请</strong><small>补录最近7天漏签记录</small></span><b>→</b></button>
          <button type="button" @click="openTab('absence')"><span class="quick-icon absence-icon">☷</span><span><strong>午餐不就餐报备</strong><small>提前提交多日午餐报备</small></span><b>→</b></button>
        </section>
      </template>

      <template v-else-if="activeTab === 'makeup'">
        <section class="page-intro"><span class="section-kicker">ATTENDANCE MAKEUP</span><h1>补签记录</h1><p>补录最近7天内（不含今天）漏签的就餐记录，提交后立即生效。</p></section>
        <section class="employee-card form-card">
          <div class="form-step"><span>01</span><div><strong>选择漏签日期</strong><small>仅支持最近7天，不含今天</small></div></div>
          <label for="makeup-date">就餐日期</label><input id="makeup-date" v-model="makeupDate" type="date" :min="makeupMinDate" :max="makeupMaxDate" required />
          <div class="form-step"><span>02</span><div><strong>选择漏签餐次</strong><small>请选择需要补签的餐次</small></div></div>
          <div class="meal-choice-grid"><button v-for="meal in meals" :key="meal.id" type="button" :class="{ selected: makeupMeal === meal.id }" @click="makeupMeal = meal.id"><span>{{ meal.icon }}</span>{{ meal.label }}<i v-if="makeupMeal === meal.id">✓</i></button></div>
          <div class="notice-box"><span>ⓘ</span><p>补签提交后立即生效，并计入当月就餐统计。已签到的日期和餐次不能重复补签。</p></div>
          <button class="primary-button full-button" type="button" :disabled="busy || !makeupDate" @click="submitMakeup">{{ busy ? "提交中…" : "确认补签" }} <span>→</span></button>
        </section>
      </template>

      <template v-else-if="activeTab === 'records'">
        <section class="page-intro"><span class="section-kicker">MY ATTENDANCE</span><h1>我的记录</h1><p>查看近期签到、补签及午餐报备情况。</p></section>
        <section class="record-summary"><div><span>实际签到</span><strong>{{ records.filter(r => r.record_kind === 'attendance').length }}</strong></div><div><span>午餐报备</span><strong>{{ records.filter(r => r.record_kind === 'absence' && r.status === 'active').length }}</strong></div></section>
        <section class="employee-card records-card">
          <div class="records-heading"><h2>近期记录</h2><span>近两个月</span></div>
          <div v-if="!records.length" class="empty-state"><span>▤</span><strong>暂无记录</strong><p>完成签到或提交报备后，记录会显示在这里。</p></div>
          <div v-for="(record, index) in records" :key="record.record_kind + record.meal_date + record.meal_type + index" class="record-row">
            <div class="record-date"><strong>{{ record.meal_date.slice(8,10) }}</strong><span>{{ record.meal_date.slice(0,7) }}</span></div>
            <div class="record-main"><strong>{{ mealLabel(record.meal_type) }}{{ record.record_kind === 'absence' ? "不就餐报备" : "签到" }}</strong><small>{{ formatDate(record.meal_date) }}</small></div>
            <span class="record-status" :class="sourceClass(record)">{{ sourceLabel(record) }}</span>
          </div>
        </section>
      </template>

      <template v-else-if="activeTab === 'absence'">
        <section class="page-intro"><span class="section-kicker">LUNCH ABSENCE</span><h1>午餐不就餐报备</h1><p>一次选择连续日期，提交多日午餐不就餐安排。</p></section>
        <section class="employee-card form-card">
          <div class="notice-box"><span>ⓘ</span><p>仅影响午餐，不影响早餐和晚餐。默认勾选工作日，周末可根据调休上班情况手动选择。</p></div>
          <div class="date-range-grid"><div><label for="absence-start">开始日期</label><input id="absence-start" v-model="absenceStartDate" type="date" :min="businessDateOffset(1)" required /></div><div><label for="absence-end">结束日期</label><input id="absence-end" v-model="absenceEndDate" type="date" :min="absenceStartDate || businessDateOffset(1)" required /></div></div>
          <div class="date-list-heading"><strong>选择报备日期</strong><span>{{ selectedAbsenceDates.length }} 天已选</span></div>
          <p v-if="absenceEndDate < absenceStartDate" class="field-error">结束日期不能早于开始日期。</p>
          <p v-else-if="!absenceDateOptions.length" class="field-error">日期范围无效或超过366天，请重新选择。</p>
          <div v-else class="absence-date-list">
            <label v-for="day in absenceDateOptions" :key="day.date" class="absence-date-option"><input v-model="selectedAbsenceDates" type="checkbox" :value="day.date" /><span><strong>{{ day.date }}</strong><small>{{ day.weekday }}{{ day.isWeekend ? " · 周末，可手动选择" : "" }}</small></span><i>{{ selectedAbsenceDates.includes(day.date) ? "✓" : "" }}</i></label>
          </div>
          <p class="form-footnote">已签到或已有有效报备的日期会自动跳过，不会重复创建。</p>
          <button class="primary-button full-button" type="button" :disabled="busy || selectedAbsenceDates.length === 0 || absenceEndDate < absenceStartDate" @click="reportLunchAbsence">{{ busy ? "提交中…" : "确认提交报备" }} <span>→</span></button>
        </section>
      </template>

      <p v-if="message" class="feedback" :class="{ error: isError }" role="status">{{ message }}</p>
      <nav class="employee-bottom-nav" aria-label="员工功能导航">
        <button type="button" :class="{ active: activeTab === 'home' }" @click="openTab('home')"><span>⌂</span><small>首页</small></button>
        <button type="button" :class="{ active: activeTab === 'makeup' }" @click="openTab('makeup')"><span>↻</span><small>补签</small></button>
        <button type="button" :class="{ active: activeTab === 'records' }" @click="openTab('records')"><span>▤</span><small>记录</small></button>
        <button type="button" :class="{ active: activeTab === 'absence' }" @click="openTab('absence')"><span>☷</span><small>午餐报备</small></button>
      </nav>
    </template>
  </section>
</template>

<style scoped>
.employee-app { width: min(100%, 980px); margin: 0 auto; padding: 4px 0 30px; color: #23392f; }
.employee-topbar { display:flex; align-items:center; justify-content:space-between; margin-bottom:30px; }
.employee-brand { display:flex; align-items:center; gap:11px; }
.brand-symbol,.login-mark { display:grid; place-items:center; width:44px; height:44px; border-radius:14px; background:#176b55; color:#fff; font-size:22px; font-weight:800; box-shadow:0 7px 18px #176b5525; }
.employee-brand div:last-child { display:grid; gap:2px; }
.employee-brand strong { font-size:17px; letter-spacing:.3px; }
.employee-brand small,.section-kicker,.login-kicker { color:#779084; font-size:10px; font-weight:800; letter-spacing:1.6px; }
.avatar-button { width:40px; height:40px; border:0; border-radius:50%; background:#e8f2ed; color:#176b55; font-weight:800; cursor:pointer; }
.welcome-block { display:flex; justify-content:space-between; align-items:center; min-height:150px; padding:28px 32px; border-radius:20px; background:linear-gradient(115deg,#eaf5ee 0%,#f4f8f2 60%,#e4f0e8 100%); overflow:hidden; }
.welcome-block h1,.page-intro h1,.login-brand h1 { margin:8px 0 7px; color:#183d30; font-size:29px; letter-spacing:-.5px; }
.welcome-block p,.page-intro p,.login-brand p { margin:0; color:#718078; font-size:14px; }
.welcome-art { display:grid; place-items:center; width:94px; height:94px; border-radius:50%; background:#ffffff88; font-size:48px; }
.progress-card { margin:18px 0 28px; padding:20px 23px; border:1px solid #e3eae5; border-radius:16px; background:#fff; box-shadow:0 8px 24px #173d2b08; }
.progress-copy { display:flex; justify-content:space-between; align-items:center; }
.progress-copy>div { display:grid; gap:4px; color:#6b7e73; font-size:13px; }
.progress-copy strong { color:#176b55; font-size:26px; }
.progress-copy strong small { color:#8a9a91; font-size:13px; font-weight:500; }
.progress-percent { color:#176b55; font-size:13px; font-weight:750; }
.progress-track { height:7px; margin:12px 0 9px; border-radius:9px; background:#edf2ee; overflow:hidden; }
.progress-track span { display:block; height:100%; border-radius:9px; background:linear-gradient(90deg,#2c9873,#75bd8c); transition:width .25s ease; }
.progress-card p { margin:0; color:#829188; font-size:12px; }
.section-title-row { display:flex; align-items:end; justify-content:space-between; margin-bottom:14px; }
.section-title-row h2,.records-heading h2 { margin:4px 0 0; color:#243b30; font-size:19px; }
.today-chip { padding:5px 11px; border-radius:20px; background:#e8f2ed; color:#176b55; font-size:12px; font-weight:700; }
.meal-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px; }
.meal-card { min-width:0; padding:19px; border:1px solid #e3eae5; border-radius:16px; background:#fff; box-shadow:0 7px 22px #173d2b06; }
.meal-card-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.meal-icon { display:grid; place-items:center; width:42px; height:42px; border-radius:13px; background:#fff5e6; font-size:22px; }
.meal-lunch .meal-icon { background:#eaf5ee; }.meal-dinner .meal-icon { background:#edf1fb; }
.meal-time,.done-mark { color:#8a9a91; font-size:10px; white-space:nowrap; }.done-mark { color:#23815e; font-weight:750; }
.meal-card h3 { margin:17px 0 5px; color:#263d32; font-size:18px; }.meal-card p { min-height:34px; margin:0 0 15px; color:#849188; font-size:12px; line-height:1.6; }
.meal-button,.done-button { width:100%; min-height:42px; padding:9px 12px; border:0; border-radius:9px; background:#176b55; color:#fff; font-size:13px; font-weight:700; cursor:pointer; }.meal-button span { float:right; }.done-button { background:#edf5f0; color:#398061; cursor:default; }
.meal-amber.meal-done .meal-icon,.meal-green.meal-done .meal-icon,.meal-blue.meal-done .meal-icon { background:#e8f2ed; }
.quick-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:17px; }
.quick-actions button { display:flex; align-items:center; gap:12px; padding:16px; border:1px solid #e3eae5; border-radius:14px; background:#fff; text-align:left; cursor:pointer; }.quick-actions button>span:nth-child(2) { display:grid; gap:4px; flex:1; }.quick-actions strong { color:#31483c; font-size:13px; }.quick-actions small { color:#8a9990; font-size:11px; }.quick-actions b { color:#7b9185; }
.quick-icon { display:grid; place-items:center; width:38px; height:38px; border-radius:11px; font-size:20px; }.makeup-icon { background:#eaf0fb; color:#5478bd; }.absence-icon { background:#f2f4e9; color:#7c8b52; }
.page-intro { margin:8px 0 22px; }.page-intro h1 { font-size:27px; }.page-intro p { line-height:1.7; }
.employee-card { padding:24px; border:1px solid #e3eae5; border-radius:17px; background:#fff; box-shadow:0 8px 26px #173d2b08; }.form-card { max-width:680px; }
.employee-card label { display:block; margin:13px 0 7px; color:#53665b; font-size:13px; font-weight:650; }
.employee-card input:not([type=checkbox]) { width:100%; min-height:46px; padding:11px 13px; border:1px solid #d8e2db; border-radius:10px; background:#fff; color:#263a30; }
.form-step { display:flex; align-items:center; gap:12px; margin:4px 0 18px; }.form-step:not(:first-child) { margin-top:26px; }.form-step>span { display:grid; place-items:center; width:31px; height:31px; border-radius:10px; background:#eaf3ed; color:#176b55; font-size:12px; font-weight:800; }.form-step div { display:grid; gap:3px; }.form-step strong { color:#30473b; font-size:14px; }.form-step small { color:#89978f; font-size:11px; }
.meal-choice-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:9px; }.meal-choice-grid button { position:relative; display:grid; justify-items:center; gap:7px; min-height:82px; padding:12px 8px; border:1px solid #e1e9e3; border-radius:11px; background:#fbfcfb; color:#52655a; font-size:13px; cursor:pointer; }.meal-choice-grid button>span { font-size:22px; }.meal-choice-grid button.selected { border-color:#6eae8b; background:#f0f7f2; color:#176b55; font-weight:750; }.meal-choice-grid i { position:absolute; top:6px; right:8px; font-size:12px; font-style:normal; }
.notice-box { display:flex; gap:10px; margin:19px 0; padding:13px 14px; border:1px solid #dcebe0; border-radius:10px; background:#f4f9f5; color:#4d765d; }.notice-box>span { font-size:16px; }.notice-box p { margin:0; font-size:12px; line-height:1.7; }
.primary-button { display:flex; align-items:center; justify-content:space-between; gap:15px; min-height:47px; padding:11px 17px; border:0; border-radius:10px; background:#176b55; color:#fff; font-weight:750; cursor:pointer; box-shadow:0 5px 13px #176b5524; }.primary-button:hover:not(:disabled) { background:#125640; }.primary-button:disabled { opacity:.5; cursor:not-allowed; }.full-button { width:100%; margin-top:8px; }.login-submit { width:100%; margin-top:12px; }
.date-range-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:13px; }.date-list-heading,.records-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:23px 0 12px; }.date-list-heading strong { color:#354b40; font-size:14px; }.date-list-heading span,.records-heading>span { color:#779084; font-size:12px; }
.absence-date-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; max-height:360px; overflow:auto; }.absence-date-option { display:flex!important; align-items:center; gap:10px; margin:0!important; padding:10px 11px; border:1px solid #e5ece7; border-radius:10px; background:#fbfcfb; cursor:pointer; }.absence-date-option input { width:16px; height:16px; accent-color:#176b55; }.absence-date-option span { display:grid; gap:3px; flex:1; }.absence-date-option strong { color:#40564a; font-size:12px; }.absence-date-option small { color:#91a096; font-size:10px; font-weight:500; }.absence-date-option i { color:#218267; font-style:normal; }.form-footnote { color:#89978f; font-size:11px; line-height:1.6; }.field-error { color:#a33c36; font-size:12px; }
.record-summary { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-bottom:15px; }.record-summary div { display:flex; justify-content:space-between; align-items:center; padding:17px 19px; border:1px solid #e3eae5; border-radius:13px; background:#fff; }.record-summary span { color:#75877c; font-size:12px; }.record-summary strong { color:#176b55; font-size:23px; }
.records-card { padding-top:5px; }.records-heading h2 { font-size:16px; }.record-row { display:flex; align-items:center; gap:13px; padding:14px 0; border-top:1px solid #edf1ee; }.record-date { display:grid; justify-items:center; min-width:43px; padding:5px 4px; border-radius:9px; background:#f1f6f2; }.record-date strong { color:#176b55; font-size:19px; }.record-date span { color:#8b9b91; font-size:9px; }.record-main { display:grid; gap:4px; flex:1; min-width:0; }.record-main strong { color:#344a3e; font-size:13px; }.record-main small { color:#8b9990; font-size:11px; }.record-status { padding:5px 8px; border-radius:20px; font-size:10px; white-space:nowrap; }.status-success { background:#eaf5ee; color:#287c58; }.status-makeup { background:#edf2fc; color:#5275b7; }.status-admin { background:#f0edfa; color:#7762a6; }.status-absence { background:#fbf4e7; color:#9b7438; }.status-muted { background:#f0f2f0; color:#849188; }
.empty-state { display:grid; justify-items:center; padding:42px 12px; color:#87968d; text-align:center; }.empty-state>span { font-size:30px; }.empty-state strong { margin-top:9px; color:#506359; font-size:14px; }.empty-state p { font-size:12px; }
.employee-bottom-nav { position:sticky; bottom:10px; z-index:5; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; width:min(100%,560px); margin:28px auto 0; padding:8px; border:1px solid #e2eae4; border-radius:17px; background:#ffffffed; box-shadow:0 8px 28px #173d2b14; backdrop-filter:blur(14px); }.employee-bottom-nav button { display:grid; justify-items:center; gap:3px; min-height:48px; padding:5px 2px; border:0; border-radius:11px; background:transparent; color:#8a9990; cursor:pointer; }.employee-bottom-nav button span { font-size:20px; line-height:1.1; }.employee-bottom-nav button small { font-size:10px; }.employee-bottom-nav button.active { background:#eaf4ed; color:#176b55; font-weight:750; }
.login-brand { display:grid; justify-items:center; margin:35px 0 25px; text-align:center; }.login-mark { width:58px; height:58px; margin-bottom:14px; border-radius:18px; font-size:28px; }.login-brand h1 { margin:7px 0 5px; font-size:29px; }.login-brand p { font-size:13px; }.login-card { max-width:440px; margin:0 auto; padding:27px; }.card-heading { display:flex; align-items:center; justify-content:space-between; margin-bottom:19px; }.card-heading h2 { margin:5px 0 0; color:#294236; font-size:19px; }.heading-icon { color:#9bb5a6; font-size:23px; }.login-card form { display:grid; }.login-card label { margin:12px 0 7px; color:#53665b; font-size:13px; font-weight:650; }.login-card input { width:100%; min-height:46px; padding:11px 13px; border:1px solid #d8e2db; border-radius:10px; }.login-hint { margin:16px 0 0; color:#8b9990; font-size:11px; text-align:center; }.login-links { display:flex; justify-content:center; gap:24px; margin-top:20px; }.login-links a { color:#4d8065; font-size:12px; text-decoration:none; }
.feedback { margin:18px 0 0; padding:13px 15px; border:1px solid #d7e9dd; border-radius:10px; background:#f0f7f2; color:#285d43; white-space:pre-wrap; line-height:1.6; font-size:13px; }.feedback.error { border-color:#f0d7d4; background:#fff4f2; color:#8d2d26; }
@media(max-width:720px) { .employee-app { padding:0 0 20px; }.employee-topbar { margin-bottom:22px; }.welcome-block { min-height:130px; padding:22px 19px; }.welcome-block h1 { font-size:23px; }.welcome-art { width:66px; height:66px; font-size:34px; }.meal-grid { grid-template-columns:1fr; gap:10px; }.meal-card { padding:16px; }.meal-card h3 { margin:11px 0 4px; }.meal-card p { min-height:0; margin-bottom:12px; }.meal-card-top { justify-content:flex-start; }.meal-time,.done-mark { margin-left:auto; }.quick-actions { grid-template-columns:1fr; }.employee-card { padding:19px 16px; }.date-range-grid,.absence-date-list { grid-template-columns:1fr; }.record-row { gap:8px; }.record-status { font-size:9px; padding:5px 6px; }.employee-bottom-nav { bottom:7px; margin-top:22px; }.page-intro h1 { font-size:24px; } }
</style>
