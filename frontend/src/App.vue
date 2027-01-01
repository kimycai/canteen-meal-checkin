<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
const route = useRoute();
const isEmployee = computed(() => route.path === "/");
</script>

<template>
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
