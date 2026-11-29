// 全站配色主题 —— 复用名片主题色板（utils/themes.js 的 THEMES），一处定义两端共享。
// 点工作台顶栏品牌位循环切换：把主题 accent 写到 documentElement 的 --primary/--primary-2/--primary-rgb，
// 全站所有吃 var(--primary) 的 UI（按钮/tab/抽屉/PC 壳）即时跟随；选择按账号保存服务端（用户定义），
// localStorage 只作本机即时兜底；名片本身的配色（cards.theme/accent）不受影响——这是工作台 chrome 的主题。
import { THEMES } from './themes'

const APP_THEME_KEY = 'mcard_app_theme'
const ORDER = Object.keys(THEMES)
// 默认主题 = tang（与 global.css :root 同源），未保存选择时从它的下一套开始循环
const DEFAULT_KEY = 'tang'

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return [166, 43, 43]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// 主色加深一档当渐变收尾色（≈ global.css 里 tang 的 #a62b2b→#7a1e15 比例）
function darken(hex, f) {
  const [r, g, b] = hexToRgb(hex)
  const c = v => Math.max(0, Math.min(255, Math.round(v * f)))
  return '#' + [c(r), c(g), c(b)].map(v => v.toString(16).padStart(2, '0')).join('')
}

function apply(key) {
  const t = THEMES[key]
  if (!t) return
  const root = document.documentElement
  root.style.setProperty('--primary', t.accent)
  root.style.setProperty('--primary-2', darken(t.accent, .72))
  const [r, g, b] = hexToRgb(t.accent)
  root.style.setProperty('--primary-rgb', `${r},${g},${b}`)
}

function readSaved() {
  try { return localStorage.getItem(APP_THEME_KEY) || '' } catch (e) { return '' }
}

// 启动时恢复上次选择（main.js 调用）；没存过不打 CSS，保持 :root 默认唐红
export function initAppTheme() {
  const saved = readSaved()
  if (saved && THEMES[saved]) apply(saved)
}

// 循环切到下一套（按 THEMES 定义顺序），返回 {key,label} 供 toast 提示。
// 每次切换静默落库为用户定义（按账号保存，跨设备/清缓存后下次访问自动恢复；未登录/失败只影响本机）
export function cycleAppTheme() {
  const saved = readSaved()
  const curIdx = saved && THEMES[saved] ? ORDER.indexOf(saved) : ORDER.indexOf(DEFAULT_KEY)
  const next = ORDER[(curIdx + 1) % ORDER.length] || DEFAULT_KEY
  try { localStorage.setItem(APP_THEME_KEY, next) } catch (e) { /* 隐私模式等存不了就只当次生效 */ }
  apply(next)
  import('../api').then(({ api }) => api.put('/api/auth/ui-theme', { theme: next })).catch(() => {})
  return { key: next, label: THEMES[next].label }
}

// 服务端账号级主题落地：登录/刷新拿到权威用户态（setAuth）后调用；
// 服务端有保存值且与本地不同才改写本地（服务端 = 账号级真相源，本地 cycling 即时生效不受影响）
export function syncAppThemeFromServer(key) {
  if (!key || !THEMES[key] || readSaved() === key) return
  try { localStorage.setItem(APP_THEME_KEY, key) } catch (e) { /* 忽略 */ }
  apply(key)
}
