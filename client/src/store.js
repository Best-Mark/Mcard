import { reactive } from 'vue'
import { syncAppThemeFromServer } from './utils/app-theme'

const read = key => { try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null } }
const cachedUser = read('mcard_user')

// 身份是否恢复完成：刷新后 /api/auth/me 异步拉取推广员等后台可变身份，
// 路由守卫的 promoter 判断必须等它落地，否则推广员刷新深链会被误判弹回 /me。
let resolveAuthReady = null
export const authReady = new Promise(resolve => { resolveAuthReady = resolve })
export function markAuthReady() { if (resolveAuthReady) { resolveAuthReady(); resolveAuthReady = null } }

export const auth = reactive({
  token: localStorage.getItem('mcard_token') || '',
  user: cachedUser,
  isAdmin: !!cachedUser && ['admin', 'super_admin'].includes(cachedUser.role),
  isPromoter: !!cachedUser && !!cachedUser.is_promoter
})

export const adminAuth = reactive({
  token: localStorage.getItem('mcard_admin_token') || '',
  user: read('mcard_admin_user')
})

// 会员区全局导航状态：右侧抽屉由各页顶部的菜单图标开合，底部三栏常驻 /me 系列页面
export const ui = reactive({ drawerOpen: false })
export function openDrawer() { ui.drawerOpen = true }
export function closeDrawer() { ui.drawerOpen = false }
export function toggleDrawer() { ui.drawerOpen = !ui.drawerOpen }

export function setAuth(token, user) {
  // 切换账号后邀请码可能变化（含非推广员→空码），清缓存让下次分享重新拉取
  import('./utils/invite').then(m => m.clearInviteCache()).catch(() => {})
  auth.token = token || ''
  auth.user = user || null
  auth.isAdmin = !!user && ['admin', 'super_admin'].includes(user.role)
  auth.isPromoter = !!user && !!user.is_promoter
  localStorage.setItem('mcard_token', auth.token)
  localStorage.setItem('mcard_user', JSON.stringify(auth.user))
  // 账号级全站配色（用户定义）：登录/刷新拿到权威用户态即按服务端保存值恢复，跨设备一致
  if (user && user.ui_theme) syncAppThemeFromServer(user.ui_theme)
}

// 关键事件后同步权威身份（2026-11-30）：支付激活可能触发「消费满额自动成为推广员」等后台身份变化，
// 本会话内的 auth.isPromoter 若不同步，推广中心入口/路由守卫一直是旧身份，要整页刷新才对。
// 支付结果页确认 paid 后调用；失败静默（下次启动 /auth/me 自愈兜底）。
export async function refreshAuthMe(api) {
  try {
    const { data } = await api.get('/api/auth/me')
    if (data?.data?.id) setAuth(auth.token, data.data)
  } catch { /* 静默 */ }
}

// 邀请归因统一出口：登录后回传本地落地的邀请码，成功即清除。失败不阻断登录，下次仍可重试。
// 传 api 参数避免 store ↔ api 循环依赖（api 顶层 import 了本模块）。
export async function bindPendingInvite(api) {
  const invite = localStorage.getItem('mcard_invite') || ''
  if (!invite || !auth.token) return
  try {
    await api.post('/api/promo/bind-invite', { invite })
    localStorage.removeItem('mcard_invite')
  } catch { /* 归因兜底失败不影响登录，localStorage 保留待下次重试 */ }
}

export function setAdminAuth(token, user) {
  adminAuth.token = token || ''
  adminAuth.user = user || null
  localStorage.setItem('mcard_admin_token', adminAuth.token)
  localStorage.setItem('mcard_admin_user', JSON.stringify(adminAuth.user))
}

export function logout() {
  setAuth('', null)
}

export function adminLogout() {
  setAdminAuth('', null)
}

export const toast = reactive({ text: '', type: '' })
let timer = null
export function showToast(text, type = '') {
  toast.text = text
  toast.type = type
  clearTimeout(timer)
  timer = setTimeout(() => { toast.text = '' }, 3200)
}

export const siteConfig = reactive({ site_name: 'MCard 电子名片', site_logo: '', site_desc: '一扫即存，永久有效', wechat_login_enabled: false })
// 把站点配置应用到浏览器身份层：标题 / meta 描述 / favicon / 首屏加载层品牌。
// index.html 里写死的只是兜底默认值，后台「站点基础」改过之后全站跟随。
function applySiteIdentity() {
  if (typeof document === 'undefined') return
  const name = siteConfig.site_name || 'MCard 电子名片'
  // 标题带副题（站点简介）：「唐笺电子名片 - 一扫即存，永久有效」；名片页/宣传页有自己的动态标题，进页后覆盖
  const desc = siteConfig.site_desc || ''
  document.title = desc && desc !== name ? `${name} - ${desc}` : name
  const descEl = document.querySelector('meta[name="description"]')
  if (descEl && siteConfig.site_desc) descEl.setAttribute('content', siteConfig.site_desc)
  const logo = siteConfig.site_logo
  if (logo) {
    const link = document.querySelector('link[rel="icon"]')
    if (link) {
      const ext = ((logo.match(/\.(\w+)(?:\?|$)/) || [])[1] || 'png').toLowerCase()
      link.setAttribute('type', ext === 'svg' ? 'image/svg+xml' : ext === 'ico' ? 'image/x-icon' : 'image/' + ext)
      link.setAttribute('href', logo)
    }
    // 首屏加载层此刻若还在，品牌也一并跟随
    const bootLogo = document.getElementById('boot-logo')
    if (bootLogo && bootLogo.getAttribute('src') !== logo) bootLogo.setAttribute('src', logo)
  }
  const bootName = document.getElementById('boot-name')
  if (bootName) bootName.textContent = name + ' · ' + (siteConfig.site_desc || '')
}
export async function loadSiteConfig(api) {
  try {
    const { data } = await api.get('/api/public/config')
    Object.assign(siteConfig, data.data || {})
    applySiteIdentity()
    return true
  } catch { return false /* 使用默认值 */ }
}
// 微信静默登录需要在路由守卫里等到权威配置；与 main.js 挂载加载共用同一份 in-flight Promise，
// 失败则清空缓存由下一次导航重试（自愈），绝不把「加载失败」永久固化为「未开启」。
let siteConfigPromise = null
export function ensureSiteConfig(api) {
  if (!siteConfigPromise) {
    siteConfigPromise = loadSiteConfig(api).then(ok => {
      if (!ok) siteConfigPromise = null
      return ok
    })
  }
  return siteConfigPromise
}
