<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
const route = useRoute();
const isEmployee = computed(() => route.path === "/");
const isPreview = import.meta.env.VITE_DEMO_MODE === "true";
</script>

<template>
  <div v-if="isPreview" class="preview-banner">
    <span class="preview-dot"></span>
    <strong>静态演示预览</strong>
    <span>演示数据 · 操作仅在当前页面模拟，不会连接或修改正式数据库</span>
  </div>
  <main class="app-shell" :class="{ 'employee-shell': isEmployee }">
    <header v-if="!isEmployee" class="app-header">
      <RouterLink class="brand" to="/" aria-label="返回员工签到首页">
        <span class="brand-mark" aria-hidden="true">食</span>
        <span class="brand-copy">
          <span class="eyebrow">CANTEEN MANAGEMENT</span>
          <strong>企业食堂三餐签到系统</strong>
          <span class="brand-subtitle">企业内部就餐管理平台</span>
        </span>
      </RouterLink>
      <nav class="main-nav" aria-label="系统页面">
        <RouterLink to="/">员工签到</RouterLink>
        <RouterLink to="/view">公开查看</RouterLink>
        <RouterLink to="/admin">管理员入口</RouterLink>
      </nav>
    </header>
    <RouterView />
    <footer v-if="!isEmployee" class="app-footer">企业食堂三餐签到系统 · 内部管理平台</footer>
  </main>
</template>

<style>
.preview-banner {
  position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: center;
  gap: 9px; min-height: 38px; padding: 8px 14px; background: #fff7e8; border-bottom: 1px solid #f1dfbd;
  color: #80602d; font-size: 12px; text-align: center;
}
.preview-banner strong { font-weight: 800; }
.preview-dot { width: 7px; height: 7px; border-radius: 50%; background: #d69a3c; }
@media(max-width:600px) { .preview-banner { align-items:flex-start; flex-wrap:wrap; gap:5px 8px; font-size:10px; } }
</style>
