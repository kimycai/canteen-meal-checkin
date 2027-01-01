const demoEmployee = { id: 1, name: "张晓明", team_name: "运行一班", work_mode: "shift", active: 1 };
const demoEmployees = [
  { id: 1, name: "张晓明", team_name: "运行一班", work_mode: "shift", active: 1 },
  { id: 2, name: "李文静", team_name: "运行一班", work_mode: "shift", active: 1 },
  { id: 3, name: "王建国", team_name: "检修班", work_mode: "day", active: 1 },
  { id: 4, name: "陈思远", team_name: "综合班", work_mode: "day", active: 0 }
];
const demoLogs = [
  { id: 1, operator_name: "管理员", action: "补录签到", detail: "为王建国补录午餐签到", created_at: new Date().toISOString() },
  { id: 2, operator_name: "管理员", action: "员工状态调整", detail: "停用员工陈思远", created_at: new Date(Date.now() - 3600000).toISOString() }
];
const today = () => new Date().toISOString().slice(0, 10);
const offset = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const demoState = {
  employees: demoEmployees.map(item => ({ ...item })),
  attendance: [
    { id: 1, employee_id: 1, name: "张晓明", meal_date: today(), meal_type: "breakfast", source: "employee", checked_at: new Date().toISOString() },
    { id: 2, employee_id: 2, name: "李文静", meal_date: today(), meal_type: "breakfast", source: "employee", checked_at: new Date().toISOString() },
    { id: 3, employee_id: 3, name: "王建国", meal_date: today(), meal_type: "lunch", source: "admin", checked_at: new Date().toISOString() }
  ],
  absences: [{ id: 1, employee_id: 2, name: "李文静", meal_date: offset(1), meal_type: "lunch", source: "employee", status: "active", submitted_at: new Date().toISOString() }],
  logs: demoLogs.map(item => ({ ...item }))
};
const ok = data => ({ ok: true, ...data });
const mealIds = ["breakfast", "lunch", "dinner"];
function overview() {
  const activeCount = demoState.employees.filter(item => item.active).length;
  const meals = Object.fromEntries(mealIds.map(meal => {
    const attendance = demoState.attendance.filter(item => item.meal_date === today() && item.meal_type === meal);
    const absences = demoState.absences.filter(item => item.meal_date === today() && item.meal_type === meal && item.status === "active");
    return [meal, { attendanceCount: attendance.length, absenceCount: absences.length, expectedCount: Math.max(0, activeCount - absences.length), attendances: attendance, absences }];
  }));
  return { today: today(), tomorrow: offset(1), activeCount, meals };
}
function monthlyEmployees() {
  const counts = new Map();
  for (const employee of demoState.employees) counts.set(employee.id, { id: employee.id, name: employee.name, active: employee.active, breakfastCount: 0, lunchCount: 0, dinnerCount: 0 });
  for (const record of demoState.attendance) {
    const item = counts.get(record.employee_id);
    if (item) item[record.meal_type + "Count"]++;
  }
  return [...counts.values()];
}
function monthDetails(employeeId) {
  return {
    attendance: demoState.attendance.filter(item => item.employee_id === Number(employeeId)),
    absences: demoState.absences.filter(item => item.employee_id === Number(employeeId)),
    employees: demoState.employees.filter(item => item.id === Number(employeeId))
  };
}
function demoRequest(path, options = {}) {
  const method = options.method || "GET";
  const body = options.body || {};
  const url = new URL(path, window.location.origin);
  const route = url.pathname;
  if (route === "/api/me") {
    const employee = { ...demoEmployee };
    return ok({ employee, attendedMeals: demoState.attendance.filter(item => item.employee_id === 1 && item.meal_date === today()).map(item => item.meal_type), absenceMeals: demoState.absences.filter(item => item.employee_id === 1 && item.meal_date === today() && item.status === "active").map(item => item.meal_type) });
  }
  if (route === "/api/employee/login" && method === "POST") return ok({ employee: { ...demoEmployee, name: body.name || demoEmployee.name } });
  if (route === "/api/employee/records") return ok({ records: [...demoState.attendance.filter(item => item.employee_id === 1).map(item => ({ ...item, record_kind: "attendance", status: "completed" })), ...demoState.absences.filter(item => item.employee_id === 1).map(item => ({ ...item, record_kind: "absence" }))].sort((a,b) => b.meal_date.localeCompare(a.meal_date)) });
  if (route === "/api/checkin" && method === "POST") {
    if (!demoState.attendance.some(item => item.employee_id === 1 && item.meal_date === today() && item.meal_type === body.meal)) demoState.attendance.push({ id: Date.now(), employee_id: 1, name: demoEmployee.name, meal_date: today(), meal_type: body.meal, source: "employee", checked_at: new Date().toISOString() });
    return ok({});
  }
  if (route === "/api/employee/makeup" && method === "POST") {
    demoState.attendance.push({ id: Date.now(), employee_id: 1, name: demoEmployee.name, meal_date: body.date, meal_type: body.meal, source: "employee_makeup", checked_at: new Date().toISOString() });
    return ok({});
  }
  if (route === "/api/absence/bulk" && method === "POST") {
    const created = [];
    const skipped = [];
    for (const date of body.dates || []) {
      if (demoState.attendance.some(item => item.employee_id === 1 && item.meal_date === date && item.meal_type === "lunch")) skipped.push({ date, reason: "已签到" });
      else if (demoState.absences.some(item => item.employee_id === 1 && item.meal_date === date && item.meal_type === "lunch" && item.status === "active")) skipped.push({ date, reason: "已有有效报备" });
      else { demoState.absences.push({ id: Date.now() + created.length, employee_id: 1, name: demoEmployee.name, meal_date: date, meal_type: "lunch", source: "employee", status: "active", submitted_at: new Date().toISOString() }); created.push({ date }); }
    }
    return ok({ created, skipped });
  }
  if (route === "/api/admin/login" && method === "POST") return ok({});
  if (route === "/api/admin/overview" || route === "/api/cooker/overview") return ok(overview());
  if (route === "/api/admin/employees/manage") return ok({ employees: demoState.employees });
  if (route === "/api/admin/employees/list") return ok({ employees: demoState.employees.filter(item => item.active) });
  if (route === "/api/admin/operation-logs") return ok({ logs: demoState.logs });
  if (route === "/api/admin/absences") return ok({ absences: demoState.absences.filter(item => item.meal_date === (url.searchParams.get("date") || today()) && item.status === "active") });
  if (route === "/api/admin/cleanup/preview") return ok({ cutoffDate: offset(-60), attendanceCount: 0, absenceCount: 0, operationLogCount: 0 });
  if (route === "/api/admin/attendance/clear-preview") return ok({ attendanceCount: demoState.attendance.length, absenceCount: demoState.absences.length });
  if (route === "/api/admin/monthly-summary" || route === "/api/cooker/monthly-summary") return ok({ employees: monthlyEmployees() });
  if (route === "/api/admin/monthly-details" || route === "/api/cooker/monthly-details") return ok(monthDetails(url.searchParams.get("employeeId")));
  if (route === "/api/admin/employees" && method === "POST") {
    const employee = { id: Date.now(), name: body.name, team_name: "未分配班组", work_mode: "shift", active: 1 };
    demoState.employees.push(employee);
    return ok({ employee });
  }
  if (route === "/api/admin/employees/status" && method === "POST") {
    const employee = demoState.employees.find(item => item.id === Number(body.employeeId));
    if (employee) employee.active = body.active;
    return ok({});
  }
  if (route === "/api/admin/employees/delete" && method === "POST") {
    demoState.employees = demoState.employees.filter(item => item.id !== Number(body.employeeId));
    return ok({});
  }
  if (route === "/api/admin/attendance" && method === "POST") {
    const employee = demoState.employees.find(item => item.id === Number(body.employeeId));
    if (employee) demoState.attendance.push({ id: Date.now(), employee_id: employee.id, name: employee.name, meal_date: body.date, meal_type: body.meal, source: "admin", checked_at: new Date().toISOString() });
    return ok({});
  }
  if (route === "/api/admin/absence" && method === "POST") {
    const employee = demoState.employees.find(item => item.id === Number(body.employeeId));
    if (employee) demoState.absences.push({ id: Date.now(), employee_id: employee.id, name: employee.name, meal_date: body.date, meal_type: "lunch", source: "admin", status: "active", submitted_at: new Date().toISOString() });
    return ok({});
  }
  if (route === "/api/admin/absence/cancel" && method === "POST") {
    const item = demoState.absences.find(record => record.id === Number(body.id));
    if (item) item.status = "cancelled";
    return ok({});
  }
  if (route === "/api/admin/cleanup/execute" && method === "POST") return ok({ attendanceDeleted: 0, absenceDeleted: 0, operationLogsDeleted: 0 });
  if (route === "/api/admin/attendance/clear" && method === "POST") {
    const attendanceDeleted = demoState.attendance.length;
    const absenceDeleted = demoState.absences.length;
    demoState.attendance = [];
    demoState.absences = [];
    return ok({ attendanceDeleted, absenceDeleted });
  }
  if (route === "/api/logout" && method === "POST") return ok({});
  if (route === "/api/cooker/monthly-summary") return ok({ employees: monthlyEmployees() });
  return ok({});
}
export async function api(path, options = {}) {
  if (import.meta.env.VITE_DEMO_MODE === "true") return demoRequest(path, options);
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers
    },
    body: options.body && typeof options.body !== "string"
      ? JSON.stringify(options.body)
      : options.body
  });
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    const message = data && typeof data === "object" ? data.error : null;
    throw new Error(message || `请求失败（HTTP ${response.status}）`);
  }
  return data;
}
