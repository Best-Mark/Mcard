import { createRouter, createWebHistory } from 'vue-router'
import api from '../api'
import { setAuth, showToast, siteConfig, ensureSiteConfig, bindPendingInvite, auth, authReady } from '../store'
import { isWeChat } from '../utils/save-image'
import { scheduleDefaultShare } from '../utils/wx-share'
import { isPC } from '../utils/device'

// 路由懒加载：按访问分块加载，减小首屏 JS 体积。
// 根路径按设备分流：PC 进大气搜索门户 /portal，H5 直接进集市 /market（底部导航正常显示）。
const PortalHome = () => import('../views/desktop/PortalHome.vue')
const CardView = () => import('../views/CardView.vue')
const Market = () => import('../views/Market.vue')
const Login = () => import('../views/Login.vue')
const WechatCallback = () => import('../views/WechatCallback.vue')
const WechatQrLogin = () => import('../views/WechatQrLogin.vue')
const WechatQrResult = () => import('../views/WechatQrResult.vue')
const Dashboard = () => import('../views/Dashboard.vue')
const Profile = () => import('../views/Profile.vue')
const AccountProfile = () => import('../views/AccountProfile.vue')
const CardEdit = () => import('../views/CardEdit.vue')
const CardStyle = () => import('../views/CardStyle.vue')
const CardMarket = () => import('../views/CardMarket.vue')
const H5Page = () => import('../views/H5Page.vue')
const H5List = () => import('../views/H5List.vue')
const H5Editor = () => import('../views/H5Editor.vue')
const Plans = () => import('../views/Plans.vue')
const PayResult = () => import('../views/PayResult.vue')
const Contacts = () => import('../views/Contacts.vue')
const Stats = () => import('../views/Stats.vue')
const PrintDesign = () => import('../views/PrintDesign.vue')
const Notifications = () => import('../views/Notifications.vue')
const MaterialView = () => import('../views/MaterialView.vue')
const BatchScan = () => import('../views/BatchScan.vue')
const Admin = () => import('../views/Admin.vue')
const PromoCenter = () => import('../views/PromoCenter.vue')
const WithdrawAccount = () => import('../views/WithdrawAccount.vue')
const WithdrawAccountEdit = () => import('../views/WithdrawAccountEdit.vue')

const routes = [
  // PC 门户首页；H5 访问 /portal 时也重定向回集市，避免移动端看到桌面宽屏布局
  { path: '/', redirect: () => (isPC.value ? '/portal' : '/market') },
  { path: '/portal', name: 'portal', component: PortalHome },
  { path: '/c/:slug', name: 'card', component: CardView },
  { path: '/m/:slug', name: 'material', component: MaterialView },
  { path: '/market', name: 'market', component: Market },
  { path: '/h5/:slug', name: 'h5-page', component: H5Page },
  { path: '/me/h5', name: 'h5-list', component: H5List, meta: { auth: true } },
  { path: '/me/h5/:id', name: 'h5-editor', component: H5Editor, meta: { auth: true } },
  { path: '/login', name: 'login', component: Login },
  { path: '/wechat/callback', name: 'wechat-callback', component: WechatCallback },
  { path: '/wechat/qr-login', name: 'wechat-qr-login', component: WechatQrLogin },
  { path: '/wechat/qr-result', name: 'wechat-qr-result', component: WechatQrResult },
  { path: '/me', name: 'dashboard', component: Dashboard, meta: { auth: true } },
  { path: '/me/profile', name: 'profile', component: Profile, meta: { auth: true } },
  { path: '/me/account', name: 'account-profile', component: AccountProfile, meta: { auth: true } },
  { path: '/me/card', name: 'card-edit', component: CardEdit, meta: { auth: true } },
  { path: '/me/card/style', name: 'card-style', component: CardStyle, meta: { auth: true } },
  { path: '/me/card/market', name: 'card-market', component: CardMarket, meta: { auth: true } },
  { path: '/me/plans', name: 'plans', component: Plans, meta: { auth: true } },
  { path: '/me/pay/:id', name: 'pay', component: PayResult, meta: { auth: true } },
  { path: '/me/print', name: 'print', component: PrintDesign, meta: { auth: true } },
  { path: '/me/contacts', name: 'contacts', component: Contacts, meta: { auth: true } },
  { path: '/me/stats', name: 'stats', component: Stats, meta: { auth: true } },
  { path: '/me/notifications', name: 'notifications', component: Notifications, meta: { auth: true } },
  { path: '/me/batch-scan', name: 'batch-scan', component: BatchScan, meta: { auth: true } },
  { path: '/me/promo', name: 'promo', component: PromoCenter, meta: { auth: true, promoter: true } },
  { path: '/me/withdraw-account', name: 'withdraw-account', component: WithdrawAccount, meta: { auth: true, promoter: true } },
  { path: '/me/withdraw-account-edit', name: 'withdraw-account-edit', component: WithdrawAccountEdit, meta: { auth: true, promoter: true } },
  { path: '/admin/login', name: 'admin-login', component: Admin },
  { path: '/admin', name: 'admin', component: Admin, meta: { admin: true } },
  { path: '/:pathMatch(.*)*', redirect: '/' }
]

const router = createRouter({ history: createWebHistory(), routes, scrollBehavior: () => ({ top: 0 }) })

// 微信内「打开页面即登录」（snsapi_base 静默授权）回调后回原页面：hash 只带 60s 一次性兑换码
//（login=<code>），POST /wechat/exchange 原子换 token——JWT 不进任何 URL（2026-11-27 加固）。
// 任意页面都要能消费；显式登录的 /wechat/callback 刻意跳过，由 WechatCallback.vue 独占处理，
// 避免两边抢同一份 hash（一次性凭证被先到者消费导致对方误报失败）。
async function consumeAuthHash(to) {
  if (to.path === '/wechat/callback') return
  const p = new URLSearchParams(location.hash.replace(/^#/, ''))
  const code = p.get('login') || ''
  const oldToken = p.get('token') || '' // 升级过渡：旧版回调 hash 里的裸 JWT 兼容消费
  const raw = p.get('user') || ''
  if (!code && !(oldToken && raw)) return
  try {
    let token = oldToken, user
    if (code) {
      const { data } = await api.post('/api/auth/wechat/exchange', { code })
      token = data.data?.token || ''
      user = data.data?.user || null
    } else {
      user = JSON.parse(raw)
    }
    if (!token || !user || typeof user !== 'object' || !user.id) return
    setAuth(token, user)
    bindPendingInvite(api) // 静默登录场景的邀请归因兜底
  } catch { /* 兑换失败按未登录继续走，不让一次性码卡死导航 */ }
  history.replaceState(null, '', location.pathname + location.search) // 无论成败都清 hash，防刷新重放/泄露
}

// 不触发自动登录的路径：登录/回调/扫码链路与后台（后台是独立管理员 token 体系）。
const SILENT_SKIP = ['/login', '/wechat/callback', '/wechat/qr-login', '/wechat/qr-result', '/admin']
const SILENT_COOLDOWN = 10 * 60 * 1000
let silentStarted = false
async function maybeWechatSilentLogin(to) {
  if (silentStarted || !isWeChat()) return false
  if (localStorage.getItem('mcard_token')) return false
  // 服务端回调失败带 wx_err 回来：本轮不再重试，避免授权失败时来回跳死循环
  if (to.query.wx_err) return false
  if (new URLSearchParams(location.hash.replace(/^#/, '')).has('login') || new URLSearchParams(location.hash.replace(/^#/, '')).has('token')) return false
  if (SILENT_SKIP.some(p => to.path === p || to.path.startsWith(p + '/'))) return false
  const last = Number(localStorage.getItem('wx_silent_attempt_at') || 0)
  if (last && Date.now() - last < SILENT_COOLDOWN) return false
  await ensureSiteConfig(api)
  if (!siteConfig.wechat_login_enabled) return false
  try {
    const target = String(to.fullPath || '/').split('#')[0] || '/'
    // 性能：短超时（4s）。这层守卫每次导航都会走，弱网下不能陪着 axios 默认 20s 超时把导航冻结
    const { data } = await api.get('/api/auth/wechat/silent-url', { params: { redirect: target }, timeout: 4000 })
    const url = data?.data?.url
    if (!url) return false
    // 先记账再跳：微信授权页报错返回时靠冷却时间兜底，绝不无限重跳
    localStorage.setItem('wx_silent_attempt_at', String(Date.now()))
    silentStarted = true
    location.replace(url)
    return true
  } catch {
    // 性能：拉授权地址失败（弱网/网关抖动）同样记短冷却（60s），否则每次切页都重试一次网络请求，
    // 用户感受就是「点了切页过一会才有反应」
    localStorage.setItem('wx_silent_attempt_at', String(Date.now() - SILENT_COOLDOWN + 60 * 1000))
    return false
  }
}

// 微信内 → 外部浏览器免二次登录：外部浏览器打开带 wx_ticket 的 URL 时，
// 用一次性凭证换登录态，成功后立即从 URL 清除 ticket（防泄露/防刷新重放）。
let ticketHandled = false
router.beforeEach(async (to, _from, next) => {
  // 邀请归因零丢失：任何页面带邀请参数都落地保存，登录成功后由各登录入口回传绑定。
  const inv = to.query.invite || to.query.invite_code || to.query.ref
  if (inv) localStorage.setItem('mcard_invite', String(inv).slice(0, 20))
  await consumeAuthHash(to)
  // 门户首页仅 PC 形态可见；H5/小程序 web-view 内访问一律回集市
  if (to.path === '/portal' && !isPC.value) return next('/market')
  const ticket = to.query.wx_ticket
  // 只在外部浏览器兑换；微信内保留 ticket 在 URL，供「在浏览器中打开」带出去
  if (ticket && !ticketHandled && !isWeChat()) {
    ticketHandled = true
    try {
      const { data } = await api.post('/api/auth/share-ticket/exchange', { ticket })
      setAuth(data.data.token, data.data.user)
      // 清除 URL 中的 ticket，保留其余 query 与目标路径
      const query = { ...to.query }
      delete query.wx_ticket
      return next({ path: to.path, query, replace: true })
    } catch (e) {
      showToast('登录凭证已失效，请重新登录', 'error')
      const query = { ...to.query }
      delete query.wx_ticket
      return next({ path: to.path, query, replace: true })
    }
  }
  if (await maybeWechatSilentLogin(to)) return next(false) // 已整页跳微信授权，当前导航取消
  if (to.meta.auth && !localStorage.getItem('mcard_token')) return next({ path: '/login', query: { redirect: to.fullPath } })
  // 推广员身份可能由后台变更：刷新后等 /api/auth/me 权威身份落地再判，避免误弹推广员。
  if (to.meta.promoter && auth.token) await authReady
  if (to.meta.promoter && !auth.isPromoter) return next('/me')
  if (to.meta.admin && !localStorage.getItem('mcard_admin_token')) return next('/admin/login')
  next()
})

// 全局分享兜底：本页 900ms 内没有页面自己配置卡片，就用素材池随机配一张默认卡片。
// 解决大量未接入分享的页面转发出去是「网址 + 空白封面」裸链接的问题（对齐 MShop）。
router.afterEach(() => scheduleDefaultShare(api))

// 异步路由 chunk 动态 import 失败兜底（参照 MShop 同款）：最常见于「服务端发了新构建，
// 停留已久的老页面仍持有旧 hash 清单，点导航拉旧 chunk 时 404、SPA 兜底回 index.html
// （MIME text/html）→ 模块加载失败、点击无响应」。强刷一次拉最新 index.html 即自愈；
// 刷新后仍失败说明产物真缺失，不再重复刷新，放行给控制台输出。
let chunkReloaded = false
router.onError((error) => {
  const msg = error && error.message ? error.message : ''
  const isChunkLoad = /(Loading chunk .* failed|Failed to fetch dynamically imported module|Importing a module script failed)/i.test(msg)
  if (isChunkLoad && !chunkReloaded) {
    chunkReloaded = true
    window.location.reload()
  }
})
export default router
