<script setup>
import { computed, onMounted, ref } from "vue";
import { api } from "../api/client.js";
import { businessDate, businessMonth } from "../utils/date.js";

const authenticated = ref(false);
const password = ref("");
const busy = ref(false);
const message = ref("");
const isError = ref(false);
const overview = ref(null);
const employees = ref([]);
const activeEmployees = ref([]);
const logs = ref([]);
const manualAbsences = ref([]);
const newName = ref("");
const newPasscode = ref("");
const manualDate = ref(businessDate());
const manualMeal = ref("breakfast");
const targetEmployeeId = ref("");
const month = ref(businessMonth());
const monthlyEmployees = ref([]);
const selectedEmployee = ref(null);
const detailData = ref(null);
const cleanupPreview = ref(null);
const clearPreview = ref(null);
const loadingMonthly = ref(false);
const meals = [
  { id: "breakfast", label: "早餐" },
  { id: "lunch", label: "午餐" },
  { id: "dinner", label: "晚餐" }
];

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
    const cells = meals.map(meal => {
      if (date > today) return "";
      const key = employeeId + "|" + date + "|" + meal.id;
      const record = attendance.get(key);
      if (record) return record.source === "admin" ? "管理员补录" : record.source === "employee_makeup" ? "员工补签" : "员工签到";
      return absences.has(key) ? "未就餐报备" : "-";
    });
    return { date: String(day).padStart(2, "0") + "日", cells };
  });
});

function notify(text, error = false) {
  message.value = text;
  isError.value = error;
}
function mealLabel(id) {
  return meals.find(item => item.id === id)?.label || id;
}
function attendanceNames(list) {
  return list?.length ? list.map(item => item.name).join("、") : "暂无";
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function loadOverview() {
  overview.value = await api("/api/admin/overview");
}
async function loadEmployees() {
  const data = await api("/api/admin/employees/manage");
  employees.value = data.employees || [];
  const active = await api("/api/admin/employees/list");
  activeEmployees.value = active.employees || [];
  if (!targetEmployeeId.value && activeEmployees.value.length) {
    targetEmployeeId.value = String(activeEmployees.value[0].id);
  }
  if (targetEmployeeId.value && !activeEmployees.value.some(item => String(item.id) === String(targetEmployeeId.value))) {
    targetEmployeeId.value = activeEmployees.value.length ? String(activeEmployees.value[0].id) : "";
  }
}
async function loadLogs() {
  const data = await api("/api/admin/operation-logs");
  logs.value = data.logs || [];
}
async function loadManualAbsences() {
  if (!manualDate.value) { manualAbsences.value = []; return; }
  const data = await api("/api/admin/absences?date=" + encodeURIComponent(manualDate.value));
  manualAbsences.value = data.absences || [];
}
async function cancelManualAbsence(absence) {
  if (!window.confirm("确定取消「" + absence.name + "」" + absence.meal_date + "的午餐不就餐报备吗？")) return;
  busy.value = true;
  try {
    await api("/api/admin/absence/cancel", { method: "POST", body: { id: absence.id } });
    notify("已取消午餐不就餐报备");
    await Promise.all([loadManualAbsences(), loadLogs(), loadOverview()]);
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function loadCleanupPreview() {
  cleanupPreview.value = await api("/api/admin/cleanup/preview");
}
async function loadClearPreview() {
  clearPreview.value = await api("/api/admin/attendance/clear-preview");
}
async function refreshDashboard() {
  try {
    await Promise.all([
      loadOverview(),
      loadEmployees(),
      loadLogs(),
      loadManualAbsences(),
      loadCleanupPreview(),
      loadClearPreview()
    ]);
  } catch (error) {
    notify(error.message, true);
    if (/请先以管理员身份登录/.test(error.message)) authenticated.value = false;
  }
}
async function login() {
  if (busy.value) return;
  busy.value = true;
  try {
    await api("/api/admin/login", { method: "POST", body: { password: password.value } });
    password.value = "";
    authenticated.value = true;
    notify("管理员登录成功");
    await refreshDashboard();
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
    authenticated.value = false;
    overview.value = null;
    employees.value = [];
    activeEmployees.value = [];
    logs.value = [];
    notify("已退出管理员登录");
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function addEmployee() {
  if (busy.value) return;
  busy.value = true;
  try {
    await api("/api/admin/employees", {
      method: "POST",
      body: { name: newName.value.trim(), passcode: newPasscode.value }
    });
    newName.value = "";
    newPasscode.value = "";
    notify("员工创建成功");
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function changeEmployeeStatus(employee) {
  const action = employee.active ? "停用" : "恢复";
  if (!window.confirm("确定要" + action + "员工「" + employee.name + "」吗？")) return;
  busy.value = true;
  try {
    await api("/api/admin/employees/status", {
      method: "POST",
      body: { employeeId: employee.id, active: employee.active ? 0 : 1 }
    });
    notify("员工" + action + "成功");
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function deleteEmployee(employee) {
  if (!window.confirm("确定要删除员工「" + employee.name + "」吗？删除后无法恢复；如果已有签到或报备历史，系统将拒绝删除。")) return;
  busy.value = true;
  try {
    await api("/api/admin/employees/delete", { method: "POST", body: { employeeId: employee.id } });
    notify("员工已删除");
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function submitManualAttendance() {
  if (!targetEmployeeId.value) return notify("请先选择员工", true);
  busy.value = true;
  try {
    await api("/api/admin/attendance", {
      method: "POST",
      body: { employeeId: Number(targetEmployeeId.value), date: manualDate.value, meal: manualMeal.value }
    });
    notify("已补录签到");
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function submitManualAbsence() {
  if (manualMeal.value !== "lunch") return notify("不就餐报备仅支持午餐，请先将餐次切换为午餐。", true);
  if (!targetEmployeeId.value) return notify("请先选择员工", true);
  busy.value = true;
  try {
    await api("/api/admin/absence", {
      method: "POST",
      body: { employeeId: Number(targetEmployeeId.value), date: manualDate.value, meal: "lunch" }
    });
    notify("已补录午餐不就餐报备");
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function queryMonthly() {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month.value)) return notify("请选择有效的统计月份", true);
  loadingMonthly.value = true;
  selectedEmployee.value = null;
  detailData.value = null;
  try {
    const data = await api("/api/admin/monthly-summary?month=" + encodeURIComponent(month.value));
    monthlyEmployees.value = data.employees || [];
    notify("月度统计已更新");
  } catch (error) {
    notify(error.message, true);
  } finally {
    loadingMonthly.value = false;
  }
}
async function showMonthlyDetails(employee) {
  loadingMonthly.value = true;
  try {
    const query = "/api/admin/monthly-details?month=" + encodeURIComponent(month.value)
      + "&employeeId=" + encodeURIComponent(employee.id);
    detailData.value = await api(query);
    selectedEmployee.value = employee;
  } catch (error) {
    notify(error.message, true);
  } finally {
    loadingMonthly.value = false;
  }
}
function backToMonthly() {
  selectedEmployee.value = null;
  detailData.value = null;
}
async function refreshCleanupPreview() {
  try {
    await loadCleanupPreview();
    notify("待清理数量已刷新");
  } catch (error) {
    notify(error.message, true);
  }
}
async function executeCleanup() {
  busy.value = true;
  try {
    const preview = await api("/api/admin/cleanup/preview");
    const total = preview.attendanceCount + preview.absenceCount + preview.operationLogCount;
    if (!total) {
      notify("没有需要清理的历史记录");
      return;
    }
    const detail = "清理截止日期：" + preview.cutoffDate + "之前\n"
      + "签到记录：" + preview.attendanceCount + "条\n"
      + "午餐报备：" + preview.absenceCount + "条\n"
      + "管理员操作记录：" + preview.operationLogCount + "条\n\n"
      + "员工账号不会删除。此操作无法撤销，确定继续吗？";
    if (!window.confirm(detail)) return;
    const result = await api("/api/admin/cleanup/execute", { method: "POST", body: {} });
    notify("清理完成：签到 " + result.attendanceDeleted + " 条，报备 " + result.absenceDeleted + " 条，操作记录 " + result.operationLogsDeleted + " 条");
    await loadCleanupPreview();
    await loadLogs();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}
async function refreshClearPreview() {
  try {
    await loadClearPreview();
    notify("当前签到和报备数量已刷新");
  } catch (error) {
    notify(error.message, true);
  }
}
async function clearAttendance() {
  busy.value = true;
  try {
    const preview = await api("/api/admin/attendance/clear-preview");
    const total = preview.attendanceCount + preview.absenceCount;
    if (!total) {
      notify("当前没有签到或报备记录，无需清空");
      return;
    }
    const detail = "即将永久清空全部日期的数据：\n"
      + "三餐签到记录（含管理员补录）：" + preview.attendanceCount + " 条\n"
      + "午餐不就餐报备：" + preview.absenceCount + " 条\n\n"
      + "员工资料、签到码、管理员账号及管理员操作日志均保留。此操作无法撤销，确定清空吗？";
    if (!window.confirm(detail)) return;
    const result = await api("/api/admin/attendance/clear", { method: "POST", body: {} });
    notify("清空完成：签到记录 " + result.attendanceDeleted + " 条，午餐报备 " + result.absenceDeleted + " 条；员工资料未受影响。");
    await loadClearPreview();
    await refreshDashboard();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  try {
    await api("/api/admin/overview");
    authenticated.value = true;
    await refreshDashboard();
  } catch (error) {
    authenticated.value = false;
    if (!/请先以管理员身份登录/.test(error.message)) notify(error.message, true);
  }
});
</script>

<template>
  <section class="admin-page">
    <header class="admin-heading">
      <h2>食堂管理后台</h2>
      <p class="muted">今日签到与明日备餐一览</p>
    </header>

    <section v-if="!authenticated" class="admin-panel login-panel">
      <h3>管理员登录</h3>
      <form @submit.prevent="login">
        <label for="admin-password">管理员密码</label>
        <input id="admin-password" v-model="password" type="password" autocomplete="current-password" required />
        <button type="submit" :disabled="busy">{{ busy ? "正在登录…" : "登录" }}</button>
      </form>
    </section>

    <template v-else>
      <div class="admin-toolbar">
        <div><strong>食堂运营总览</strong><span class="admin-date">{{ overview?.today || "" }}</span></div>
        <button class="secondary" type="button" @click="logout" :disabled="busy">退出登录</button>
      </div>

      <section class="admin-stats" aria-label="运营数据概览">
        <article class="admin-stat stat-green"><span>在职员工</span><strong>{{ overview?.activeCount ?? 0 }}</strong><small>当前有效账号</small></article>
        <article class="admin-stat stat-blue"><span>早餐签到</span><strong>{{ overview?.meals?.breakfast?.attendanceCount ?? 0 }}</strong><small>{{ overview?.today || "" }}</small></article>
        <article class="admin-stat stat-orange"><span>午餐签到</span><strong>{{ overview?.meals?.lunch?.attendanceCount ?? 0 }}</strong><small>含员工补签与管理员补录</small></article>
        <article class="admin-stat stat-violet"><span>晚餐签到</span><strong>{{ overview?.meals?.dinner?.attendanceCount ?? 0 }}</strong><small>今日实际签到</small></article>
      </section>
      <nav class="admin-module-nav" aria-label="后台功能模块">
        <a href="#monthly">月度统计</a><a href="#today">今日签到</a><a href="#prep">明日备餐</a>
        <a href="#employees">员工管理</a><a href="#records">补录管理</a><a href="#logs">操作日志</a><a href="#maintenance">数据维护</a>
      </nav>

      <section id="monthly" class="admin-panel">
        <h3>月度就餐统计</h3>
        <p class="muted">按员工统计指定月份的实际签到次数，包含员工正常签到、员工补签和管理员补录。</p>
        <div class="query-row">
          <label for="admin-month">统计月份</label>
          <input id="admin-month" v-model="month" type="month" />
          <button type="button" @click="queryMonthly" :disabled="loadingMonthly">查询统计</button>
        </div>
        <p v-if="loadingMonthly" class="muted">正在加载统计…</p>
        <template v-else-if="!selectedEmployee">
          <div class="table-scroll">
            <table>
              <thead><tr><th>员工</th><th>早餐</th><th>午餐</th><th>晚餐</th><th>操作</th></tr></thead>
              <tbody>
                <tr v-for="employee in monthlyEmployees" :key="employee.id">
                  <td>{{ employee.name }}</td>
                  <td>{{ employee.breakfastCount || 0 }}</td>
                  <td>{{ employee.lunchCount || 0 }}</td>
                  <td>{{ employee.dinnerCount || 0 }}</td>
                  <td><button class="text-button" type="button" @click="showMonthlyDetails(employee)" :disabled="loadingMonthly">明细</button></td>
                </tr>
                <tr v-if="!monthlyEmployees.length"><td colspan="5">请选择月份并查询，或暂无员工数据。</td></tr>
              </tbody>
            </table>
          </div>
        </template>
        <template v-else>
          <div class="detail-toolbar">
            <h4>{{ selectedEmployee.name }} · {{ month }} 每日就餐明细</h4>
            <button class="secondary" type="button" @click="backToMonthly">返回月度统计</button>
          </div>
          <div class="table-scroll" v-if="detailData">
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
          <p v-if="detailData?.employees?.[0]?.active === 0" class="muted small">该员工目前已停用；此处仍保留其历史就餐记录。</p>
        </template>
      </section>

      <section id="today" class="admin-panel">
        <h3>今日签到统计 <span class="muted">{{ overview?.today }}</span></h3>
        <p class="muted">按餐次查看今天实际完成签到的员工。</p>
        <div class="table-scroll">
          <table>
            <thead><tr><th>餐次</th><th>签到人数</th><th>签到名单</th></tr></thead>
            <tbody>
              <tr v-for="meal in meals" :key="meal.id">
                <td>{{ meal.label }}</td>
                <td>{{ overview?.meals?.[meal.id]?.attendanceCount ?? 0 }}</td>
                <td>{{ attendanceNames(overview?.meals?.[meal.id]?.attendances) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="prep" class="admin-panel">
        <h3>明日午餐备餐统计 <span class="muted">{{ overview?.tomorrow }}</span></h3>
        <p class="muted">预计备餐 = 在职员工 - 午餐有效不就餐报备人数。</p>
        <div class="table-scroll">
          <table>
            <tbody>
              <tr><th>在职员工</th><th>午餐报备人数</th><th>预计备餐</th></tr>
              <tr>
                <td>{{ overview?.activeCount ?? 0 }}</td>
                <td>{{ overview?.meals?.lunch?.absenceCount ?? 0 }}</td>
                <td>{{ overview?.meals?.lunch?.expectedCount ?? 0 }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="muted">不就餐报备名单：{{ attendanceNames(overview?.meals?.lunch?.absences) }}</p>
      </section>

      <section class="admin-panel">
        <h3>新增员工</h3>
        <form @submit.prevent="addEmployee">
          <label for="new-employee-name">员工姓名</label>
          <input id="new-employee-name" v-model="newName" placeholder="姓名" required />
          <label for="new-employee-code">个人签到码（至少4位）</label>
          <input id="new-employee-code" v-model="newPasscode" type="password" inputmode="numeric" minlength="4" maxlength="64" required />
          <button type="submit" :disabled="busy">创建员工</button>
        </form>
      </section>

      <section id="employees" class="admin-panel">
        <h3>员工管理</h3>
        <p class="muted">可停用、恢复员工账号；删除仅允许没有历史记录的员工。</p>
        <div class="employee-list">
          <div v-for="employee in employees" :key="employee.id" class="employee-row">
            <div class="employee-info">
              <strong>{{ employee.name }}</strong>
              <span class="muted small">{{ employee.active ? "在职" : "已停用" }}</span>
            </div>
            <button class="secondary compact" type="button" @click="changeEmployeeStatus(employee)" :disabled="busy">{{ employee.active ? "停用" : "恢复" }}</button>
            <button class="danger compact" type="button" @click="deleteEmployee(employee)" :disabled="busy">删除</button>
          </div>
          <p v-if="!employees.length" class="muted">暂无员工</p>
        </div>
      </section>

      <section id="records" class="admin-panel">
        <h3>管理员补录</h3>
        <p class="muted">选择日期和餐次，为员工补录实际签到；不就餐报备仅限午餐。</p>
        <div class="form-grid">
          <div><label for="manual-date">日期</label><input id="manual-date" v-model="manualDate" type="date" @change="loadManualAbsences" /></div>
          <div><label for="manual-meal">餐次</label><select id="manual-meal" v-model="manualMeal"><option v-for="meal in meals" :key="meal.id" :value="meal.id">{{ meal.label }}</option></select></div>
        </div>
        <label for="manual-employee">员工</label>
        <select id="manual-employee" v-model="targetEmployeeId">
          <option value="" disabled>请选择员工</option>
          <option v-for="employee in activeEmployees" :key="employee.id" :value="String(employee.id)">{{ employee.name }}</option>
        </select>
        <div class="action-row">
          <button type="button" @click="submitManualAttendance" :disabled="busy || !targetEmployeeId">补录实际签到</button>
          <button class="secondary" type="button" @click="submitManualAbsence" :disabled="busy || !targetEmployeeId">补录午餐不就餐报备</button>
        </div>
        <div class="manual-absence-list">
          <h4>{{ manualDate }} 有效午餐不就餐报备</h4>
          <div v-for="absence in manualAbsences" :key="absence.id" class="absence-row">
            <span>{{ absence.name }}</span>
            <button class="danger compact" type="button" @click="cancelManualAbsence(absence)" :disabled="busy">取消报备</button>
          </div>
          <p v-if="!manualAbsences.length" class="muted small">该日期暂无有效午餐报备。</p>
        </div>
      </section>

      <section id="logs" class="admin-panel">
        <h3>补录及补签历史记录</h3>
        <p class="muted">显示最近两个月管理员补录、员工补签及取消报备的操作记录。</p>
        <div class="operation-logs">
          <div v-for="(log, index) in logs" :key="log.created_at + index" class="log-row">
            <strong>{{ log.action_type }} · {{ log.employee_name }}</strong>
            <span class="muted small">{{ log.record_date }} · {{ mealLabel(log.meal_type) }} · 操作时间 {{ new Date(log.created_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }) }}</span>
          </div>
          <p v-if="!logs.length" class="muted">暂无补录历史</p>
        </div>
      </section>

      <section id="maintenance" class="admin-panel">
        <h3>历史数据清理</h3>
        <p class="muted">保留当月和上个月的数据，清理上上个月及更早的签到、午餐报备和管理员操作记录。</p>
        <p>清理截止日期：<strong>{{ cleanupPreview?.cutoffDate || "尚未查询" }}</strong>（该日期之前）</p>
        <div class="table-scroll">
          <table><tbody>
            <tr><td>签到记录</td><td>{{ cleanupPreview?.attendanceCount ?? "-" }} 条</td></tr>
            <tr><td>午餐报备</td><td>{{ cleanupPreview?.absenceCount ?? "-" }} 条</td></tr>
            <tr><td>管理员操作记录</td><td>{{ cleanupPreview?.operationLogCount ?? "-" }} 条</td></tr>
          </tbody></table>
        </div>
        <div class="action-row">
          <button class="secondary" type="button" @click="refreshCleanupPreview" :disabled="busy">刷新待清理数量</button>
          <button class="danger" type="button" @click="executeCleanup" :disabled="busy">确认清理历史数据</button>
        </div>
        <p class="muted small">员工账号资料不会被清理。执行前会再次确认，清理后无法恢复，请确保重要数据已有备份。</p>
      </section>

      <section class="admin-panel">
        <h3>一键清空签到数据</h3>
        <p class="muted">清空全部日期的早餐、午餐、晚餐签到记录（包括管理员补录）和午餐不就餐报备。保留员工资料、员工签到码、管理员账号、管理员操作记录及系统配置。</p>
        <div class="table-scroll">
          <table><tbody>
            <tr><td>三餐签到记录</td><td>{{ clearPreview?.attendanceCount ?? "-" }} 条</td></tr>
            <tr><td>午餐不就餐报备</td><td>{{ clearPreview?.absenceCount ?? "-" }} 条</td></tr>
          </tbody></table>
        </div>
        <div class="action-row">
          <button class="secondary" type="button" @click="refreshClearPreview" :disabled="busy">刷新当前数据数量</button>
          <button class="danger" type="button" @click="clearAttendance" :disabled="busy">一键清空签到数据</button>
        </div>
        <p class="muted small">此操作会清空所有日期的签到和报备记录，无法撤销；员工账号及管理员操作日志不会删除。</p>
      </section>
    </template>

    <p v-if="message" class="feedback" :class="{ error: isError }" role="status">{{ message }}</p>
  </section>
</template>

<style scoped>
.admin-page { max-width:1180px; margin:0 auto; color:#243a30; }
.admin-heading { display:flex; align-items:end; justify-content:space-between; gap:20px; margin:4px 0 24px; }
.admin-heading h2 { margin:0 0 6px; color:#173d2e; font-size:28px; letter-spacing:-.5px; }
.admin-heading p { margin:0; color:#809087; font-size:13px; }
.admin-toolbar { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:18px 21px; border:1px solid #e1eae3; border-radius:15px; background:linear-gradient(110deg,#f0f7f2,#fff); }
.admin-toolbar>div { display:flex; align-items:center; gap:13px; }.admin-toolbar strong { color:#234434; font-size:16px; }.admin-date { color:#84938a; font-size:12px; }
.admin-stats { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:13px; margin:17px 0; }
.admin-stat { display:grid; gap:7px; padding:18px 19px; border:1px solid #e3eae5; border-radius:14px; background:#fff; box-shadow:0 7px 22px #173d2b07; }
.admin-stat span { color:#718078; font-size:12px; font-weight:650; }.admin-stat strong { color:#244638; font-size:30px; line-height:1.1; }.admin-stat small { color:#97a39c; font-size:10px; }
.stat-green { border-top:3px solid #4b9b73; }.stat-blue { border-top:3px solid #7092d0; }.stat-orange { border-top:3px solid #d5a35b; }.stat-violet { border-top:3px solid #9985c5; }
.admin-module-nav { position:sticky; top:8px; z-index:4; display:flex; gap:5px; flex-wrap:wrap; margin:18px 0; padding:7px; border:1px solid #e2eae4; border-radius:13px; background:#ffffffed; box-shadow:0 5px 16px #173d2b09; backdrop-filter:blur(12px); }
.admin-module-nav a { padding:9px 13px; border-radius:8px; color:#607168; font-size:12px; font-weight:650; text-decoration:none; white-space:nowrap; }.admin-module-nav a:hover { background:#eaf4ed; color:#176b55; }
.admin-panel { margin:16px 0; padding:22px 24px; border:1px solid #e3eae5; border-radius:15px; background:#fff; box-shadow:0 7px 24px #173d2b06; scroll-margin-top:90px; }
.admin-panel h3 { margin:0 0 8px; padding-bottom:12px; border-bottom:1px solid #edf1ee; color:#2b4437; font-size:16px; }.admin-panel h4 { margin:18px 0 9px; color:#43594d; font-size:13px; }
.admin-panel>p.muted { margin:8px 0 14px; color:#839188; font-size:12px; line-height:1.7; }
.admin-panel form { display:grid; gap:8px; max-width:480px; }.admin-panel label { margin-top:7px; color:#596b61; font-size:12px; font-weight:650; }
.admin-panel input,.admin-panel select { width:100%; min-height:43px; padding:9px 12px; border:1px solid #dce5de; border-radius:9px; background:#fff; color:#2d4337; }
.admin-panel button,.admin-toolbar button { min-height:39px; padding:9px 15px; border:1px solid #176b55; border-radius:9px; background:#176b55; color:#fff; font-size:12px; font-weight:700; cursor:pointer; }
.admin-panel button:hover:not(:disabled),.admin-toolbar button:hover:not(:disabled) { background:#125640; }.admin-panel button:disabled,.admin-toolbar button:disabled { opacity:.5; cursor:not-allowed; }
.admin-panel button.secondary,.admin-toolbar button.secondary { border-color:#dce9e0; background:#eff6f1; color:#176b55; }.admin-panel button.danger { border-color:#f0d9d6; background:#fff4f2; color:#a33c36; }
.admin-panel button.compact { min-height:32px; padding:6px 10px; font-size:11px; }.admin-panel button.text-button { min-height:32px; padding:6px 11px; border-color:#dce9e0; background:#eff6f1; color:#176b55; }
.query-row { display:flex; align-items:center; gap:10px; margin:14px 0; }.query-row label { margin:0; }.query-row input { width:auto; min-width:155px; }
.table-scroll { width:100%; overflow-x:auto; -webkit-overflow-scrolling:touch; border:1px solid #edf1ee; border-radius:10px; }
table { width:100%; border-collapse:collapse; font-size:12px; }th,td { padding:12px 13px; border-bottom:1px solid #edf1ee; text-align:left; vertical-align:middle; }th { background:#f7faf8; color:#74847a; font-size:11px; font-weight:750; white-space:nowrap; }tbody tr:last-child td { border-bottom:0; }tbody tr:hover td { background:#fbfdfb; }
.detail-toolbar { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:15px 0; }.detail-toolbar h4 { margin:0; }.detail-table { min-width:430px; }
.employee-list { margin-top:8px; }.employee-row { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; gap:10px; padding:13px 2px; border-bottom:1px solid #edf1ee; }.employee-info { display:grid; gap:4px; min-width:0; }.employee-info strong { color:#30483b; font-size:13px; }.muted { color:#839188; font-size:12px; }.small { font-size:11px; }
.form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }.action-row { display:flex; gap:8px; flex-wrap:wrap; margin-top:13px; }.manual-absence-list { margin-top:18px; padding-top:14px; border-top:1px solid #edf1ee; }.absence-row { display:flex; align-items:center; justify-content:space-between; padding:9px 0; border-bottom:1px solid #f0f3f1; font-size:12px; }
.operation-logs { display:grid; gap:0; }.log-row { display:grid; gap:5px; padding:13px 0; border-bottom:1px solid #edf1ee; }.log-row strong { color:#354b40; font-size:12px; }.feedback { margin-top:15px; padding:13px 15px; border:1px solid #d7e9dd; border-radius:10px; background:#f0f7f2; color:#285d43; white-space:pre-wrap; line-height:1.6; font-size:12px; }.feedback.error { border-color:#f0d7d4; background:#fff4f2; color:#8d2d26; }
@media(max-width:760px) { .admin-heading { align-items:flex-start; flex-direction:column; }.admin-stats { grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; }.admin-stat { padding:14px; }.admin-stat strong { font-size:25px; }.admin-module-nav { position:static; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }.admin-module-nav a { background:#f7faf8; text-align:center; }.admin-panel { padding:18px 15px; }.query-row { align-items:stretch; flex-wrap:wrap; }.query-row label { width:100%; }.query-row input { flex:1; width:auto; }.form-grid { grid-template-columns:1fr; }.action-row { display:grid; grid-template-columns:1fr; }.action-row button { width:100%; }.employee-row { grid-template-columns:minmax(0,1fr) auto auto; gap:6px; }.employee-row button { padding:7px 6px; font-size:10px; } }
@media(max-width:390px) { .admin-stat { padding:12px 10px; }.admin-stat strong { font-size:22px; }.admin-panel { padding:15px 11px; }.employee-row button { padding:6px 5px; font-size:10px; } }
</style>
