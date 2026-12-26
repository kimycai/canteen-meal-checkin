<script setup>
import { computed, onMounted, ref } from "vue";
import { api } from "../api/client.js";
import { businessDate, businessDateOffset } from "../utils/date.js";

const name = ref("");
const passcode = ref("");
const employee = ref(null);
const attendedMeals = ref([]);
const absenceMeals = ref([]);
const busy = ref(false);
const message = ref("");
const isError = ref(false);
const makeupDate = ref(businessDateOffset(-1));
const makeupMeal = ref("breakfast");
const makeupMinDate = businessDateOffset(-7);
const makeupMaxDate = businessDateOffset(-1);

const meals = [
  { id: "breakfast", label: "🌅 早餐" },
  { id: "lunch", label: "☀️ 午餐" },
  { id: "dinner", label: "🌙 晚餐" }
];

function localDate(offset = 0) {
  const value = offset === 0 ? businessDate() : businessDateOffset(offset);
  return value.replace(/^(\\d{4})-(\\d{2})-(\\d{2})$/, "$1年$2月$3日");
}

const todayText = computed(() => "日期：" + localDate());
const tomorrowText = computed(() => "报备日期：" + localDate(1) + "（只能提前一天提交）");

function notify(text, error = false) {
  message.value = text;
  isError.value = error;
}

async function refreshAttendance() {
  const data = await api("/api/me");
  attendedMeals.value = data.attendedMeals || [];
  absenceMeals.value = data.absenceMeals || [];
}

async function login() {
  if (busy.value) return;
  busy.value = true;
  try {
    const data = await api("/api/employee/login", {
      method: "POST",
      body: { name: name.value.trim(), passcode: passcode.value }
    });
    employee.value = data.employee;
    await refreshAttendance();
    notify("登录成功");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}

async function checkin(meal) {
  if (busy.value) return;
  busy.value = true;
  try {
    await api("/api/checkin", { method: "POST", body: { meal } });
    await refreshAttendance();
    const label = meals.find(item => item.id === meal)?.label || "餐次";
    notify(label + "签到成功！");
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
    await api("/api/employee/makeup", {
      method: "POST",
      body: { date: makeupDate.value, meal: makeupMeal.value }
    });
    notify(makeupDate.value + " " + (meals.find(item => item.id === makeupMeal.value)?.label || "餐次") + "补签成功，已计入就餐统计。");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}

async function reportLunchAbsence() {
  if (busy.value) return;
  busy.value = true;
  try {
    await api("/api/absence", { method: "POST", body: { meal: "lunch" } });
    await refreshAttendance();
    notify("已提交明日午餐不就餐报备。");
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
    passcode.value = "";
    notify("");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  try {
    const data = await api("/api/me");
    if (data.employee) {
      employee.value = data.employee;
      await refreshAttendance();
    }
  } catch {
    // 未登录时显示登录表单。
  }
});
</script>

<template>
  <section class="employee-page">
    <header class="employee-heading">
      <h2>食堂三餐签到</h2>
      <p class="muted">{{ todayText }}</p>
    </header>

    <section v-if="!employee" class="employee-panel">
      <h3>员工登录</h3>
      <form @submit.prevent="login">
        <label for="employee-name">姓名</label>
        <input id="employee-name" v-model="name" autocomplete="username" placeholder="输入员工姓名" required />
        <label for="employee-passcode">个人签到码</label>
        <input id="employee-passcode" v-model="passcode" type="password" inputmode="numeric" autocomplete="current-password" placeholder="输入个人签到码" required />
        <button type="submit" :disabled="busy">{{ busy ? "正在登录…" : "登录" }}</button>
      </form>
      <p class="muted small">首次使用请联系管理员开通账号。</p>
      <nav class="employee-links">
        <RouterLink to="/view">公开查看</RouterLink>
        <RouterLink to="/admin">管理员入口</RouterLink>
      </nav>
    </section>

    <section v-else class="employee-panel">
      <div class="employee-toolbar">
        <div>
          <strong class="employee-welcome">{{ employee.name }}，你好</strong>
          <p class="muted">请选择今天的餐次进行现场签到</p>
        </div>
        <button class="secondary" type="button" @click="logout" :disabled="busy">退出</button>
      </div>

      <h3>现场就餐签到</h3>
      <div class="meal-actions">
        <button
          v-for="meal in meals"
          :key="meal.id"
          type="button"
          :disabled="busy || attendedMeals.includes(meal.id)"
          @click="checkin(meal.id)"
        >
          {{ attendedMeals.includes(meal.id) ? meal.label + "已签到" : meal.label + "签到" }}
        </button>
      </div>

      <h3>补签历史就餐</h3>
      <p class="muted">仅可补签最近7天内（不含今天）漏签的记录，提交后立即生效。</p>
      <form class="makeup-form" @submit.prevent="submitMakeup">
        <label for="makeup-date">漏签日期</label>
        <input id="makeup-date" v-model="makeupDate" type="date" :min="makeupMinDate" :max="makeupMaxDate" required />
        <label for="makeup-meal">漏签餐次</label>
        <select id="makeup-meal" v-model="makeupMeal" required>
          <option v-for="meal in meals" :key="meal.id" :value="meal.id">{{ meal.label }}</option>
        </select>
        <button type="submit" :disabled="busy">确认补签</button>
      </form>

      <h3>明日午餐不就餐报备</h3>
      <p class="muted">{{ tomorrowText }}</p>
      <button
        class="secondary absence-action"
        type="button"
        :disabled="busy || absenceMeals.includes('lunch')"
        @click="reportLunchAbsence"
      >
        {{ absenceMeals.includes("lunch") ? "已报备不吃午餐" : "不吃午餐" }}
      </button>
    </section>

    <p v-if="message" class="feedback" :class="{ error: isError }" role="status">{{ message }}</p>
  </section>
</template>

<style scoped>

.employee-page { max-width: 760px; margin: 0 auto; }
.employee-heading { margin: 0 0 20px; }
.employee-heading h2 { margin: 0 0 6px; color: #183d30; font-size: 25px; letter-spacing: .2px; }
.employee-heading p, .employee-panel p { margin: 6px 0; }
.employee-panel {
  padding: 26px; background: #fff; border: 1px solid #e3eae5; border-radius: 16px;
  box-shadow: 0 8px 26px #173d2b08;
}
.employee-panel h3 { margin: 22px 0 13px; padding-bottom: 10px; border-bottom: 1px solid #edf1ee; color: #243a30; font-size: 17px; }
.employee-panel h3:first-child { margin-top: 0; }
.employee-panel form { display: grid; gap: 10px; }
.makeup-form { max-width: 460px; margin-bottom: 22px; }
.makeup-form select, .employee-panel input {
  width: 100%; min-height: 46px; padding: 11px 13px; border: 1px solid #d5dfd8;
  border-radius: 9px; background: #fff; color: #263a30;
}
.employee-panel label { margin-top: 5px; color: #52645a; font-size: 13px; font-weight: 650; }
.employee-panel button {
  min-height: 44px; padding: 10px 16px; border: 1px solid #176b55; border-radius: 9px;
  background: #176b55; color: #fff; font-weight: 650; cursor: pointer;
}
.employee-panel button:hover:not(:disabled) { background: #125640; box-shadow: 0 4px 12px #176b5524; }
.employee-panel button:disabled { opacity: .48; cursor: not-allowed; }
.employee-panel button.secondary { border-color: #d7e7dd; background: #edf5f0; color: #176b55; }
.employee-panel .small { margin-top: 12px; font-size: 13px; }
.employee-links { display: flex; justify-content: flex-start; gap: 24px; margin-top: 20px; }
.employee-links a { color: #176b55; text-decoration: none; font-size: 14px; font-weight: 650; }
.employee-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 14px; padding-bottom: 14px; border-bottom: 1px solid #edf1ee; }
.employee-welcome { overflow-wrap: anywhere; color: #183d30; font-size: 20px; }
.meal-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.meal-actions button { min-width: 0; min-height: 58px; font-size: 16px; }
.meal-actions button:disabled { border-color: #dce8e0; background: #edf4ef; color: #668174; opacity: 1; }
.absence-action { width: 100%; }
.feedback { margin-top: 16px; padding: 13px 15px; border: 1px solid #d7e9dd; border-radius: 10px; background: #f0f7f2; color: #285d43; white-space: pre-wrap; line-height: 1.6; }
.feedback.error { border-color: #f0d7d4; background: #fff4f2; color: #8d2d26; }
@media (max-width: 560px) {
  .employee-panel { padding: 19px 16px; border-radius: 13px; }
  .meal-actions { grid-template-columns: 1fr; gap: 9px; }
  .meal-actions button { min-height: 50px; }
  .employee-toolbar { align-items: flex-start; }
  .employee-toolbar button { flex: 0 0 auto; }
}
</style>
