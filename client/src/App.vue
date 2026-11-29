<template>
  <router-view v-slot="{ Component }">
    <DesktopShell v-if="useShell">
      <DesktopOverview v-if="isDesktopHome" />
      <!-- 性能（2026-11-29）：集市/工作台是高频往返页，KeepAlive 缓存实例切页秒开；
           页内各自用 onActivated 做「URL 筛选变化重拉 + 超时静默刷新」，数据不会陈旧 -->
      <KeepAlive v-else :include="KEEP_ALIVE">
        <component :is="Component" />
      </KeepAlive>
    </DesktopShell>
    <KeepAlive v-else :include="KEEP_ALIVE">
      <component :is="Component" />
    </KeepAlive>
  </router-view>
  <!-- 配色风格 / 名片集市 / 资料编辑是独立设计页，自带底部功能条与保存收敛，不再叠原来的 tabbar -->
  <MemberNav v-if="!isPC && !hideMemberNav" />
  <div v-if="toast.text" class="toast" :class="toast.type">{{ toast.text }}</div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { toast } from './store'
import MemberNav from './components/MemberNav.vue'
import DesktopShell from './layouts/DesktopShell.vue'
import DesktopOverview from './views/desktop/DesktopOverview.vue'
import { isPC } from './utils/device'

const route = useRoute()
// 独立设计/编辑页自带底部功能条与「完成」保存收敛，全局 tabbar 隐藏：
// 配色风格 / 名片集市 / 资料编辑 / 宣传页编辑器。其余 /me 子页靠底部 tab 导航，不显示返回。
// ⚠️ 2026-11-27 实修：宣传页编辑器 /me/h5/:id 的 dock 是 sticky z-index:20，
// 全局 tabbar 是 fixed z-index:110，不隐藏会把「编辑块/页面/配色/发布」四个按钮整个盖住、完全点不到。
// 列表页 /me/h5 仍需 tabbar 导航，所以只精确匹配带 id 的编辑器路径。
const HIDE_NAV_PAGES = ['/me/card/style', '/me/card/market', '/me/card', '/me/withdraw-account', '/me/withdraw-account-edit']
const hideMemberNav = computed(() => HIDE_NAV_PAGES.includes(route.path) || /^\/me\/h5\/[^/]+\/?$/.test(route.path))
// PC 首页用专属多栏概览（H5 的 /me 仍走原 Dashboard，路由表不变）
const isDesktopHome = computed(() => route.path === '/me')
// 桌面壳只套「工作台类」页面：/me 系列与 /market。
// 公开名片页 /c/:slug、登录/微信回调、后台 /admin 保持原样（后台本身已是桌面布局）。
// 宣传页预览（?preview=1）是访客视角全屏，也不套壳（2026-11-28 用户定稿）。
const useShell = computed(() => {
  if (!isPC.value) return false
  if (route.query.preview === '1') return false
  const p = route.path
  return p === '/market' || (p.startsWith('/me') && !p.startsWith('/me/pay'))
})
// KeepAlive 白名单（与组件 defineOptions name 对应）：只缓存高频往返、无脏数据风险的页面。
// 名片公开页 /c/:slug 绝不缓存（owner/访客双态 + slug 复用），编辑类页面每次都要新实例。
const KEEP_ALIVE = ['Market', 'Dashboard']
</script>

<style scoped>
.toast {
  position: fixed; left: 50%; bottom: 88px; transform: translateX(-50%);
  background: #0f172a; color: #fff; padding: 10px 18px; border-radius: 24px;
  font-size: 13px; z-index: 9999; box-shadow: 0 8px 30px rgba(0,0,0,.25);
  max-width: min(86vw, 420px); text-align: center; line-height: 1.5;
}
.toast.error { background: #b91c1c; }
.toast.success { background: #047857; }
</style>
