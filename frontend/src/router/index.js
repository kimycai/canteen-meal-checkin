import { createRouter, createWebHistory } from "vue-router";
import EmployeeView from "../views/EmployeeView.vue";
import PublicView from "../views/PublicView.vue";
import AdminView from "../views/AdminView.vue";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: EmployeeView },
    { path: "/view", component: PublicView },
    { path: "/admin", component: AdminView },
    { path: "/:pathMatch(.*)*", redirect: "/" }
  ]
});

export default router;
