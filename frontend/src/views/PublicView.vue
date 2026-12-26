<script setup>
import { computed, onMounted, ref } from "vue";
import { api } from "../api/client.js";
import { businessDate, businessMonth } from "../utils/date.js";

const overview = ref(null);
const month = ref(businessMonth());
const monthlyEmployees = ref([]);
const selectedEmployee = ref(null);
const detailData = ref(null);
const loading = ref(false);
const errorMessage = ref("");

const mealRows = computed(() => {
  if (!overview.value) return [];
  return [
    { key: "breakfast", label: "早餐" },
    { key: "lunch", label: "午餐" },
    { key: "dinner", label: "晚餐" }
  ].map(meal => ({ ...meal, ...overview.value.meals[meal.key] }));
});

const detailDays = computed(() => {
  if (!detailData.value || !selectedEmployee.value) return [];
  const [year, monthNumber] = month.value.split("-").map(Number);
  const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const today = overview.value?.today || businessDate();
  const employeeId = selectedEmployee.value.id;
  const attendance = new Map(detailData.value.attendance.map(item => [
    item.employee_id + "|" + item.meal_date + "|" + item.meal_type, item
  ]));
  const absences = new Map(detailData.value.absences.map(item => [
    item.employee_id + "|" + item.meal_date + "|" + item.meal_type, item
  ]));

  return Array.from({ length: dayCount }, (_, index) => {
    const day = index + 1;
    const date = month.value + "-" + String(day).padStart(2, "0");
    const cells = ["breakfast", "lunch", "dinner"].map(meal => {
      if (date > today) return "";
      const key = employeeId + "|" + date + "|" + meal;
      const record = attendance.get(key);
      if (record) return record.source === "admin" ? "管理员补录" : record.source === "employee_makeup" ? "员工补签" : "员工签到";
      return absences.has(key) ? "未就餐报备" : "-";
    });
    return { date: String(day).padStart(2, "0") + "日", cells };
  });
});

async function loadOverview() {
  overview.value = await api("/api/cooker/overview");
}

async function loadMonthly() {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month.value)) {
    throw new Error("请选择有效的统计月份");
  }
  loading.value = true;
  errorMessage.value = "";
  selectedEmployee.value = null;
  detailData.value = null;
  try {
    const data = await api("/api/cooker/monthly-summary?month=" + encodeURIComponent(month.value));
    monthlyEmployees.value = data.employees || [];
  } finally {
    loading.value = false;
  }
}

async function showDetails(employee) {
  loading.value = true;
  errorMessage.value = "";
  try {
    const query = "/api/cooker/monthly-details?month=" + encodeURIComponent(month.value)
      + "&employeeId=" + encodeURIComponent(employee.id);
    detailData.value = await api(query);
    selectedEmployee.value = employee;
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

async function queryMonthly() {
  try {
    await loadMonthly();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

function backToSummary() {
  selectedEmployee.value = null;
  detailData.value = null;
}

onMounted(async () => {
  try {
    await loadOverview();
    await loadMonthly();
  } catch (error) {
    errorMessage.value = error.message;
  }
});
</script>

<template>
  <section class="public-view">
    <header class="view-heading">
      <h2>食堂就餐信息</h2>
      <p class="muted">公开只读页面</p>
    </header>

    <p v-if="errorMessage" class="view-error" role="alert">{{ errorMessage }}</p>

    <section class="view-section">
      <h3>今天签到 <span class="muted">{{ overview?.today || "加载中…" }}</span></h3>
      <div class="table-scroll">
        <table>
          <thead><tr><th>餐次</th><th>签到人数</th><th>签到名单</th></tr></thead>
          <tbody>
            <tr v-for="meal in mealRows" :key="meal.key">
              <td>{{ meal.label }}</td>
              <td>{{ meal.attendanceCount ?? "-" }}</td>
              <td>{{ meal.attendances?.length ? meal.attendances.map(item => item.name).join("、") : "暂无" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="view-section">
      <h3>明日备餐信息 <span class="muted">{{ overview?.tomorrow || "" }}</span></h3>
      <div class="prep-summary">
        <div><span class="muted">在职员工</span><strong>{{ overview?.activeCount ?? "-" }}</strong></div>
        <div><span class="muted">午餐不就餐报备</span><strong>{{ overview?.meals?.lunch?.absenceCount ?? "-" }}</strong></div>
        <div><span class="muted">预计备餐人数</span><strong>{{ overview?.meals?.lunch?.expectedCount ?? "-" }}</strong></div>
      </div>
      <h4>不就餐报备名单</h4>
      <p>{{ overview?.meals?.lunch?.absences?.length ? overview.meals.lunch.absences.map(item => item.name).join("、") : "暂无" }}</p>
    </section>

    <section class="view-section">
      <div class="section-title-row">
        <h3>月度就餐统计</h3>
        <div class="month-query">
          <label for="public-month">统计月份</label>
          <input id="public-month" v-model="month" type="month" />
          <button type="button" @click="queryMonthly" :disabled="loading">查询统计</button>
        </div>
      </div>

      <template v-if="!selectedEmployee">
        <p v-if="loading" class="muted">正在加载统计…</p>
        <div v-else class="table-scroll">
          <table>
            <thead><tr><th>员工</th><th>早餐</th><th>午餐</th><th>晚餐</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="employee in monthlyEmployees" :key="employee.id">
                <td>{{ employee.name }}</td>
                <td>{{ employee.breakfastCount || 0 }}</td>
                <td>{{ employee.lunchCount || 0 }}</td>
                <td>{{ employee.dinnerCount || 0 }}</td>
                <td><button class="text-button" type="button" @click="showDetails(employee)" :disabled="loading">明细</button></td>
              </tr>
              <tr v-if="!monthlyEmployees.length"><td colspan="5">暂无员工数据</td></tr>
            </tbody>
          </table>
        </div>
      </template>

      <template v-else>
        <div class="detail-heading">
          <h4>{{ selectedEmployee.name }} · {{ month }} 每日就餐明细</h4>
          <button class="text-button" type="button" @click="backToSummary">返回统计</button>
        </div>
        <p v-if="!detailData" class="muted">正在加载明细…</p>
        <div v-else class="table-scroll">
          <table class="detail-table">
            <thead><tr><th>日期</th><th>早餐</th><th>午餐</th><th>晚餐</th></tr></thead>
            <tbody>
              <tr v-for="day in detailDays" :key="day.date">
                <td>{{ day.date }}</td>
                <td v-for="(cell, index) in day.cells" :key="index">{{ cell }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="detailData?.employees?.[0]?.active === 0" class="muted small">该员工已停用，历史记录仍保留。</p>
      </template>
    </section>
  </section>
</template>

<style scoped>

.public-view { max-width: 1040px; margin: 0 auto; }
.view-heading { margin-bottom: 20px; }
.view-heading h2 { margin: 0 0 6px; color: #183d30; font-size: 25px; }
.view-heading p { margin: 0; }
.view-section { margin: 16px 0; padding: 21px 23px; border: 1px solid #e3eae5; border-radius: 14px; background: #fff; box-shadow: 0 6px 20px #173d2b06; }
.view-section h3 { margin: 0 0 15px; color: #263b31; font-size: 17px; }
.view-section h4 { margin: 18px 0 8px; color: #354b40; font-size: 14px; }
.table-scroll { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 12px 11px; border-bottom: 1px solid #edf1ee; text-align: left; vertical-align: top; }
th { background: #f7faf8; color: #65756c; font-size: 12px; font-weight: 700; white-space: nowrap; }
tbody tr:last-child td { border-bottom: 0; }
.prep-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.prep-summary div { display: grid; gap: 7px; padding: 15px; border: 1px solid #e5eee8; border-radius: 10px; background: #f8fbf9; }
.prep-summary strong { color: #176b55; font-size: 26px; font-weight: 750; }
.section-title-row, .detail-heading { display: flex; justify-content: space-between; align-items: end; gap: 14px; flex-wrap: wrap; }
.month-query { display: flex; align-items: end; gap: 8px; flex-wrap: wrap; }
.month-query label { color: #617068; font-size: 13px; }
.month-query input { min-height: 40px; padding: 8px 10px; border: 1px solid #d5dfd8; border-radius: 8px; }
.month-query button, .text-button { min-height: 38px; padding: 8px 13px; border: 1px solid #d7e7dd; border-radius: 8px; background: #edf5f0; color: #176b55; font-weight: 650; cursor: pointer; }
.text-button:disabled, .month-query button:disabled { opacity: .5; cursor: not-allowed; }
.detail-table { min-width: 390px; }
.view-error { padding: 12px 14px; border: 1px solid #f0d7d4; border-radius: 9px; background: #fff4f2; color: #8d2d26; }
.small { font-size: 13px; }
@media (max-width: 600px) {
  .view-section { padding: 17px 14px; }
  .prep-summary { grid-template-columns: 1fr; gap: 8px; }
  .prep-summary div { grid-template-columns: 1fr auto; align-items: center; padding: 12px; }
  .prep-summary strong { font-size: 21px; }
  .month-query { width: 100%; }
  .month-query input { flex: 1; min-width: 120px; }
  th, td { padding: 10px 8px; }
}
</style>
