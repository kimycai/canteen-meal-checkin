<template>
  <main class="app-shell">
    <header class="app-header">
      <div>
        <p class="eyebrow">CANTEEN MANAGEMENT</p>
        <h1>企业食堂三餐签到系统</h1>
        <p class="muted">前后端分离版 · Vue 3</p>
      </div>
      <nav class="main-nav" aria-label="系统页面">
        <RouterLink to="/">员工签到</RouterLink>
        <RouterLink to="/view">公开查看</RouterLink>
        <RouterLink to="/admin">管理员入口</RouterLink>
      </nav>
    </header>
    <RouterView />
    <footer class="app-footer">系统功能正在分模块迁移，原有业务数据保持不变。</footer>
  </main>
</template>
