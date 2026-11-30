import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import api from './api'
import { ensureSiteConfig, setAuth, auth, bindPendingInvite, markAuthReady } from './store'
import { initAppTheme } from './utils/app-theme'
import './styles/global.css'
createApp(App).use(router).mount('#app')

// Vite 预加载资源（含动态 import 的 chunk/CSS）拉取失败的自愈：发新构建后，停留已久的
// 老页面按旧 hash 清单拉资源必 404，整页刷新一次拿最新 index.html 即恢复。
// 10 秒时间窗防死循环：刷新后仍失败（产物真缺失）就不再重复刷，交控制台输出。
window.addEventListener('vite:preloadError', () => {
  try {
    const K = 'mcard_preload_reload'
    if (Date.now() - Number(sessionStorage.getItem(K) || 0) < 10000) return
    sessionStorage.setItem(K, String(Date.now()))
  } catch { /* 隐私模式等场景忽略，仍刷新一次 */ }
  window.location.reload()
})

// 收掉首屏加载层（index.html 里 #boot-loader，参照 MShop 的形态）：首次导航就绪后淡出移除，
// 8 秒兜底强制撤掉——路由卡在重定向里也不能让用户对着加载动画干等。失败同样交出界面。
function dismissBootLoader() {
  const boot = document.getElementById('boot-loader')
  if (!boot) return
  boot.classList.add('bl-hide')
  setTimeout(() => boot.remove(), 220)
}
const bootFallback = setTimeout(dismissBootLoader, 8000)
router.isReady().then(() => {
  clearTimeout(bootFallback)
  dismissBootLoader()
}).catch(() => {
  clearTimeout(bootFallback)
  dismissBootLoader()
})
// 性能（2026-11-29）：模板/桌面样式（card-sheet + palettes + thumbs + desktop 共约 100KB+）
// 不在首屏关键路径上（集市首屏完全用不到），改异步加载不阻塞 first paint。
// async import 由 Vite 拆成独立 CSS chunk，挂载后立即拉取，/me 页打开前基本已就绪。
import('./styles/desktop.css')
import('./styles/card-template-palettes.css')
import('./styles/template-thumbs.css')
import('./styles/card-sheet.css')

// 性能：页面转入后台时暂停所有 CSS 无限动画（扫光/呼吸光晕等），不空耗 CPU/电量
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('app-hidden', document.visibilityState === 'hidden')
})
ensureSiteConfig(api)
initAppTheme()

// 自愈：已登录用户刷新后静默拉取权威用户态，同步推广员等后台可变的身份标记。
// 失败保留 localStorage 旧值，不影响主流程。
if (auth.token) {
  api.get('/api/auth/me').then(async ({ data }) => {
    if (data?.data?.id) setAuth(auth.token, data.data)
    await bindPendingInvite(api)
  }).catch(() => {}).finally(() => markAuthReady())
} else {
  markAuthReady()
}

// 健壮：图片加载失败统一兜底（捕获阶段可拦住 Vue 模板里所有 <img>，无需逐处加 @error）
// 自愈：先重试一次（清缓存重取），仍失败才换占位，避免偶发网络抖动留下破图
const IMG_PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#eef2f7"/><text x="60" y="68" text-anchor="middle" font-size="40" fill="#94a3b8">▤</text></svg>'
)
window.addEventListener('error', e => {
  const el = e.target
  if (!el || el.tagName !== 'IMG' || el.dataset.imgFallback) return
  const src = el.getAttribute('src') || ''
  if (!src || src.startsWith('data:')) return
  if (!el.dataset.imgRetry) {
    el.dataset.imgRetry = '1'
    el.dataset.imgOriginal = src
    el.src = ''
    setTimeout(() => { if (el.isConnected) el.src = src }, 300)
    return
  }
  el.dataset.imgFallback = '1'
  el.src = IMG_PLACEHOLDER
}, true)

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
