import { createRouter, createWebHistory } from "vue-router";

const PlaceholderPage = (title, description) => ({
  props: {},
  template: `
    <section class="page-panel">
      <p class="eyebrow">系统改造中</p>
      <h1>${title}</h1>
      <p class="muted">${description}</p>
      <p class="notice">这是前后端分离版的页面骨架。现有线上页面和业务接口暂不受影响，功能会按模块逐步迁移。</p>
    </section>
  `
});

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      component: PlaceholderPage("员工签到", "员工登录、三餐签到和次日午餐不就餐报备。")
    },
    {
      path: "/admin",
      component: PlaceholderPage("管理员后台", "员工管理、签到补录、统计和历史记录管理。")
    },
    {
      path: "/view",
      component: PlaceholderPage("食堂公开查看", "今天签到、明日备餐和月度就餐统计。")
    },
    {
      path: "/:pathMatch(.*)*",
      redirect: "/"
    }
  ]
});

export default router;
