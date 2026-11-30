const express = require('express')
const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const db = require('../db')
const config = require('../config')
const settings = require('../utils/settings')
const { requestUrl } = require('../utils/origin')
const { ok, fail, wrap } = require('../utils/response')
const { sign, signBind, verifyBind, signShareTicket, verifyShareTicket, cleanShareTickets, authRequired } = require('../utils/auth')
const promo = require('../services/promo')
const plan = require('../services/plan')
const sms = require('../utils/sms')
const { createCaptcha, verifyCaptcha } = require('../utils/captcha')

const router = express.Router()
cleanShareTickets() // 自愈：清理过期残留的一次性登录凭证

// ---------- 微信网页授权（公众号 H5 快捷登录）----------
const STATE_TTL = 5 * 60 * 1000
const API = 'https://api.weixin.qq.com'
// 授权页用官方标准域名 open.weixin.qq.com（手机微信只对该域名渲染授权页；api 域名用于服务端接口）
const OAUTH_PAGE = 'https://open.weixin.qq.com'

function wxa() { return settings.wechatOauthConfig() }
function enabled() { return settings.wechatLoginEnabled() }

// 时序铁律：state 必须跨进程重启存活。后台自动更新 process.exit(0) 重启时，
// 用户在微信授权流程中拿到的 state 若只存内存会丢失，回调误判 err=state。
// 用 site_config 持久化（带 createdAt）；消费走「删除时确认命中」保证一次性防重放。
const STATE_PREFIX = 'wx_oauth_state_'
function saveState(state, meta = {}) {
  db.prepare("INSERT INTO site_config (key, value, updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')")
    .run(STATE_PREFIX + state, JSON.stringify({ createdAt: Date.now(), ...meta }))
}
function consumeState(state) {
  if (!state) return false
  const key = STATE_PREFIX + state
  const row = db.prepare('SELECT value FROM site_config WHERE key = ?').get(key)
  if (!row) return false
  db.prepare('DELETE FROM site_config WHERE key = ?').run(key) // 先删 = 原子消费，防重放
  try {
    const v = JSON.parse(row.value)
    return v && Date.now() - v.createdAt <= STATE_TTL ? v : false
  } catch { return false }
}
function cleanStates() {
  const cutoff = Date.now() - STATE_TTL
  const rows = db.prepare('SELECT key, value FROM site_config WHERE key LIKE ?').all(STATE_PREFIX + '%')
  const del = db.prepare('DELETE FROM site_config WHERE key = ?')
  for (const r of rows) {
    try { if (JSON.parse(r.value).createdAt < cutoff) del.run(r.key) } catch { del.run(r.key) }
  }
  cleanLoginCodes()
}

// ---------- 登录凭证一次性兑换（2026-11-27 加固）：JWT 不再进 URL ----------
// 旧做法回调 302 把 JWT+user 编进 hash（#token=...&user=...），授权瞬间地址栏含登录态，
// 复制/收藏该 URL 存在泄露窗口。现改为：回调只发 60 秒一次性兑换码（32hex），
// 前端拿 code 调 POST /wechat/exchange 原子兑换 token+user，URL 泄露面只剩短时效一次性码。
// 消费口径与 OAuth state 完全同款：先删后判 = 原子消费，防重放；重启不丢（DB 持久化）。
const EXCHANGE_PREFIX = 'wx_login_code_'
const EXCHANGE_TTL = 60 * 1000
function saveLoginCode(code, data) {
  db.prepare("INSERT INTO site_config (key, value, updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')")
    .run(EXCHANGE_PREFIX + code, JSON.stringify({ ...data, createdAt: Date.now() }))
}
function consumeLoginCode(code) {
  if (!/^[a-f0-9]{32}$/.test(String(code || ''))) return null
  const key = EXCHANGE_PREFIX + code
  const row = db.prepare('SELECT value FROM site_config WHERE key = ?').get(key)
  if (!row) return null
  db.prepare('DELETE FROM site_config WHERE key = ?').run(key) // 先删 = 原子消费
  try {
    const v = JSON.parse(row.value)
    return v && Date.now() - v.createdAt <= EXCHANGE_TTL ? v : null
  } catch { return null }
}
function cleanLoginCodes() {
  const cutoff = Date.now() - EXCHANGE_TTL
  const rows = db.prepare('SELECT key, value FROM site_config WHERE key LIKE ?').all(EXCHANGE_PREFIX + '%')
  const del = db.prepare('DELETE FROM site_config WHERE key = ?')
  for (const r of rows) {
    try { if (JSON.parse(r.value).createdAt < cutoff) del.run(r.key) } catch { del.run(r.key) }
  }
}
async function wxFetch(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) })
  return res.json()
}

// ---------- 微信 JS-SDK 分享签名（公开接口：公开名片页未登录也要显示分享卡片）----------
// 复用公众号网页授权配置（同一主体 appid），AppSecret 全程留在服务端。
// token/ticket 缓存 7000s（官方 7200s，留 200s 余量），失败不缓存、下次自动重试。
let jsTicketCache = { token: '', tokenAt: 0, ticket: '', ticketAt: 0 }
async function wxAccessToken(appId, secret) {
  if (jsTicketCache.token && Date.now() - jsTicketCache.tokenAt < 7000000) return jsTicketCache.token
  const r = await wxFetch(`${API}/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}`)
  if (!r.access_token) throw new Error(r.errmsg || '获取 access_token 失败')
  jsTicketCache.token = r.access_token; jsTicketCache.tokenAt = Date.now()
  return r.access_token
}
async function wxJsTicket(appId, secret) {
  if (jsTicketCache.ticket && Date.now() - jsTicketCache.ticketAt < 7000000) return jsTicketCache.ticket
  const token = await wxAccessToken(appId, secret)
  const r = await wxFetch(`${API}/cgi-bin/ticket/getticket?access_token=${encodeURIComponent(token)}&type=jsapi`)
  if (r.errcode) throw new Error(r.errmsg || '获取 jsapi_ticket 失败')
  jsTicketCache.ticket = r.ticket; jsTicketCache.ticketAt = Date.now()
  return r.ticket
}
// 签名 URL 必须与当前页面地址逐字一致（含 query、不含 hash），否则微信报 invalid signature。
router.get('/wechat/jssdk-sign', wrap(async (req, res) => {
  const c = wxa()
  if (!c.appId || !c.secret) return fail(res, 400, '公众号未配置，无法设置微信分享卡片')
  let u
  try { u = new URL(String(req.query.url || '')) } catch { return fail(res, 400, '分享地址无效') }
  const host = String(req.headers.host || '')
  if (u.host && host && u.host !== host) return fail(res, 400, '分享地址与当前站点不一致')
  const signUrl = `${u.origin}${u.pathname}${u.search}`
  try {
    const ticket = await wxJsTicket(c.appId, c.secret)
    const noncestr = crypto.randomBytes(8).toString('hex')
    const timestamp = Math.floor(Date.now() / 1000)
    const str = `jsapi_ticket=${ticket}&noncestr=${noncestr}&timestamp=${timestamp}&url=${signUrl}`
    const signature = crypto.createHash('sha1').update(str, 'utf8').digest('hex')
    ok(res, { appId: c.appId, timestamp, nonceStr: noncestr, signature })
  } catch (e) { fail(res, 500, e.message || '微信分享签名失败') }
}))

// ---------- 浏览器扫码登录：二维码会话（与微信内 OAuth 共用同一 openid 账号体系）----------
// 浏览器（非微信）拿 sid → 展示二维码 → 手机微信扫码打开落地页 → 落地页走公众号 OAuth →
// 回调把 token/user 写回 sid → 浏览器轮询 status 一次性兑换。全程不暴露 AppSecret。
const QR_SESSION_PREFIX = 'wx_qr_login_'
const QR_SESSION_TTL = 5 * 60 * 1000
function saveQrSession(sid, data) {
  db.prepare("INSERT INTO site_config (key,value,updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')")
    .run(QR_SESSION_PREFIX + sid, JSON.stringify(data))
}
function loadQrSession(sid) {
  if (!/^[a-f0-9]{32}$/.test(String(sid || ''))) return null
  const row = db.prepare('SELECT value, updated_at FROM site_config WHERE key = ?').get(QR_SESSION_PREFIX + sid)
  if (!row) return null
  const t = row.updated_at ? new Date(String(row.updated_at).replace(' ', 'T') + 'Z').getTime() : 0
  if (!t || Date.now() - t > QR_SESSION_TTL) { db.prepare('DELETE FROM site_config WHERE key = ?').run(QR_SESSION_PREFIX + sid); return null }
  try { return JSON.parse(row.value) } catch { return null }
}
// 扫码登录失败回写：手机端取消/授权失败时让电脑端立刻拿到明确失败，而不是空等 5 分钟
function failQrSession(sid, reason) {
  const s = loadQrSession(sid)
  if (s) saveQrSession(sid, { ...s, status: 'failed', reason: reason || 'cancelled' })
}
function cleanQrSessions() {
  try {
    const rows = db.prepare('SELECT key, updated_at FROM site_config WHERE key LIKE ?').all(QR_SESSION_PREFIX + '%')
    const del = db.prepare('DELETE FROM site_config WHERE key = ?')
    for (const r of rows) {
      const t = r.updated_at ? new Date(String(r.updated_at).replace(' ', 'T') + 'Z').getTime() : 0
      if (!t || Date.now() - t > QR_SESSION_TTL) del.run(r.key)
    }
  } catch { /* 自愈失败不影响主流程 */ }
}

// 浏览器点「微信扫码登录」：生成一次性会话 sid（二维码内容由前端拼落地页 URL）
router.post('/wechat/qr-session', wrap((req, res) => {
  if (!enabled()) return fail(res, 400, '微信快捷登录未配置或数据源不全')
  cleanQrSessions()
  const sid = crypto.randomBytes(16).toString('hex')
  saveQrSession(sid, { status: 'pending' })
  ok(res, { sid, ttl: QR_SESSION_TTL / 1000 })
}))

// 扫码二维码 SVG：内容是手机微信要打开的落地页（复用名片二维码生成器）
router.get('/wechat/qr-image', wrap((req, res) => {
  const sid = String(req.query.sid || '')
  if (!/^[a-f0-9]{32}$/.test(sid)) return fail(res, 400, '会话无效')
  const url = `${requestUrl(req, '/wechat/qr-login')}?sid=${encodeURIComponent(sid)}`
  res.set('Content-Type', 'image/svg+xml; charset=utf-8').set('Cache-Control', 'no-store')
  res.send(require('../services/qrcode').svg(url, { size: 260, logo: false }))
}))

// 手机微信扫码落地页上报「已扫描」，让电脑端从「等待扫码」切到「请在手机确认」
router.post('/wechat/qr-scanned', wrap((req, res) => {
  const sid = String(req.body?.sid || '')
  const s = loadQrSession(sid)
  if (s && s.status === 'pending') saveQrSession(sid, { ...s, status: 'scanned' })
  ok(res, { ok: true })
}))

// 手机端点「确认登录」后才推进到 confirmed 并发起 OAuth；未确认的二维码不会自动登录
router.post('/wechat/qr-confirm', wrap((req, res) => {
  const sid = String(req.body?.sid || '')
  const s = loadQrSession(sid)
  // 允许 pending：手机扫码上报若延迟/失败，确认动作仍能把会话推进到 confirmed
  if (!s || !['pending', 'scanned', 'confirmed'].includes(s.status)) return fail(res, 400, '二维码已过期，请在电脑端重新扫码')
  saveQrSession(sid, { ...s, status: 'confirmed' }) // 重复点确认幂等，凭证仍是一次性的 OAuth state
  ok(res, { ok: true })
}))

// 手机端点「取消」：显式回写失败，电脑端立即提示并允许刷新，不再空等到超时
router.post('/wechat/qr-cancel', wrap((req, res) => {
  const sid = String(req.body?.sid || '')
  failQrSession(sid, 'cancelled')
  ok(res, { ok: true })
}))

// 浏览器轮询：pending / scanned / confirmed / done（done 原子消费，凭证只能兑换一次）/ failed / expired
router.get('/wechat/qr-status', wrap((req, res) => {
  const sid = String(req.query.sid || '')
  const s = loadQrSession(sid)
  if (!s) return ok(res, { status: 'expired' })
  if (s.status === 'done' && s.token) {
    db.prepare('DELETE FROM site_config WHERE key = ?').run(QR_SESSION_PREFIX + sid) // 先删 = 原子消费
    return ok(res, { status: 'done', token: s.token, user: s.user })
  }
  if (s.status === 'failed' || s.status === 'cancelled') return ok(res, { status: 'failed', reason: s.reason || 'cancelled' })
  // scanned 与 confirmed 都属于「已扫待授权」，电脑端必须继续轮询，直到 done / failed / expired
  ok(res, { status: ['scanned', 'confirmed'].includes(s.status) ? 'scanned' : 'pending' })
}))

// ---------- 微信内「打开页面即登录」：snsapi_base 静默授权 ----------
// snsapi_base 不弹授权页、只换 openid（拿不到昵称头像）；显式一键登录仍走 snsapi_userinfo。
// state 沿用同一套 DB 持久化 + 原子消费（跨 pm2 重启不丢、一次性防重放），并编入回跳路径。
const b64url = s => Buffer.from(String(s), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = s => { try { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8') } catch { return '' } }
function safeReturnPath(raw) {
  const s = String(raw || '')
  // 只接受站内相对路径，拒绝协议相对 //、反斜杠、换行（防开放重定向 / 头注入）
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\') || /[\r\n]/.test(s)) return '/market'
  return s.slice(0, 200)
}
const withQuery = (url, key, val) => `${url}${url.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(val)}`

router.get('/wechat/silent-url', wrap((req, res) => {
  if (!enabled()) return fail(res, 400, '微信快捷登录未配置或数据源不全')
  cleanStates()
  const c = wxa()
  const target = safeReturnPath(req.query.redirect)
  const state = `auto_${crypto.randomBytes(8).toString('hex')}_${b64url(target)}`
  saveState(state)
  const redirectUri = requestUrl(req, '/api/auth/wechat/callback')
  const url = `${OAUTH_PAGE}/connect/oauth2/authorize?appid=${encodeURIComponent(c.appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=snsapi_base&state=${encodeURIComponent(state)}#wechat_redirect`
  ok(res, { url })
}))

// 前端点「微信快捷登录」：拿到授权跳转地址（AppSecret 全程留在服务端）。
// 回跳地址编进 state（rt_<8hex>_<base64url(target)>）：登录成功后直接回原页面——
// 否则回跳固定落 /wechat/callback，redirect 丢失，登录后一律落到 /me（访客点开分享名片
// 被要求登录后看到的是自己的工作台，而不是那张名片，2026-11-26 实锤故障）。
router.get('/wechat/url', wrap((req, res) => {
  if (!enabled()) return fail(res, 400, '微信快捷登录未配置或数据源不全')
  cleanStates()
  const c = wxa()
  let state = crypto.randomBytes(16).toString('hex')
  // 扫码登录：把 sid 编进 state（32hex sid + 分隔符 + 随机态），回调时识别并写回会话
  const sid = String(req.query.sid || '')
  if (/^[a-f0-9]{32}$/.test(sid)) state = `qr_${sid}_${crypto.randomBytes(8).toString('hex')}`
  else {
    const target = safeReturnPath(req.query.redirect)
    if (target && target !== '/market') state = `rt_${crypto.randomBytes(8).toString('hex')}_${b64url(target)}`
  }
  saveState(state)
  const redirectUri = requestUrl(req, '/api/auth/wechat/callback')
  const url = `${OAUTH_PAGE}/connect/oauth2/authorize?appid=${encodeURIComponent(c.appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=snsapi_userinfo&state=${encodeURIComponent(state)}#wechat_redirect`
  ok(res, { url })
}))

// 提现账户绑定专用授权：给「当前已登录账号」补 wx_openid，绝不新建/切换账号。
// state 绑定 userId 且落库持久化（重启不丢），回调只回写身份不签 token。
router.get('/wechat-bind/url', authRequired, wrap((req, res) => {
  if (!enabled()) return fail(res, 400, '微信快捷登录未配置或数据源不全')
  cleanStates()
  const c = wxa()
  const target = safeReturnPath(req.query.redirect || '/me/withdraw-account-edit')
  const state = `bind_${req.user.id}_${crypto.randomBytes(8).toString('hex')}`
  saveState(state, { kind: 'bind', userId: req.user.id, redirect: target })
  const redirectUri = requestUrl(req, '/api/auth/wechat/callback')
  const url = `${OAUTH_PAGE}/connect/oauth2/authorize?appid=${encodeURIComponent(c.appId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=snsapi_userinfo&state=${encodeURIComponent(state)}#wechat_redirect`
  ok(res, { url })
}))

// 回跳 helper：登录成功 302 回前端，hash 只带 60s 一次性兑换码（login=<code>），JWT 不进 URL
const loginBack = (req, res, target, jwt, pub) => {
  const code = crypto.randomBytes(16).toString('hex')
  saveLoginCode(code, { token: jwt, user: pub })
  return res.redirect(`${requestUrl(req, target)}#login=${code}`)
}

// 微信回调：校验 state → code 换 openid + 昵称头像 → 建号/登录 → 302 回前端（hash 只带一次性兑换码）
// 扫码登录（state 带 qr_<sid>_）：不把 token 塞进微信内 URL，而是写回 sid 会话，
// 手机端只显示「扫码成功，回电脑完成登录」，凭证由电脑端轮询一次性兑换。
router.get('/wechat/callback', wrap(async (req, res) => {
  cleanStates()
  const state = String(req.query.state || '')
  const m = state.match(/^qr_([a-f0-9]{32})_/)
  const qrSid = m ? m[1] : ''
  // 静默登录 state：auto_<8hex>_<base64url(回跳路径)>。回跳路径二次校验，只认站内相对路径。
  const autoM = state.match(/^auto_([a-f0-9]{16})_([A-Za-z0-9_-]+)$/)
  const autoTarget = autoM ? safeReturnPath(unb64url(autoM[2])) : ''
  // 显式快捷登录 state：rt_<8hex>_<base64url(回跳路径)>——登录后直接回原页面（与 auto_ 同规）
  const rtM = state.match(/^rt_([a-f0-9]{16})_([A-Za-z0-9_-]+)$/)
  const rtTarget = rtM ? safeReturnPath(unb64url(rtM[2])) : ''
  // 原子消费 DB 中的 state（一次性防重放）。state 随机且 DB 命中即证明本服务发起，
  // 不依赖 cookie —— 手机微信回调不保证带回 cookie，也不该被并发登录覆盖的 cookie 误伤。
  const valid = consumeState(state)
  const qrFail = msg => {
    if (qrSid) failQrSession(qrSid, msg) // 授权失败也要让电脑端停止等待
    return res.redirect(`${requestUrl(req, '/wechat/qr-result')}?err=${encodeURIComponent(msg)}`)
  }
  // 静默登录失败：回原页面并带 wx_err，前端守卫看到后不再自动重试（防授权失败死循环）。
  // 显式快捷登录失败：回登录页，但带上原回跳地址（redirect），登录成功后仍回原页面。
  const failBack = msg => {
    if (qrSid) return qrFail(msg)
    if (autoTarget) return res.redirect(withQuery(requestUrl(req, autoTarget), 'wx_err', msg))
    if (rtTarget) return res.redirect(`${requestUrl(req, '/login')}?redirect=${encodeURIComponent(rtTarget)}&err=${encodeURIComponent(msg)}`)
    return res.redirect(`${requestUrl(req, '/login')}?err=${encodeURIComponent(msg)}`)
  }
  if (!valid) return failBack('state')
  const code = String(req.query.code || '')
  const bindBack = (msg, okFlag) => {
    const target = valid?.kind === 'bind' ? safeReturnPath(valid.redirect || '/me/withdraw-account-edit') : (autoTarget || '/login')
    return res.redirect(withQuery(requestUrl(req, target), okFlag || 'wx_bind_err', msg))
  }
  if (!code) return valid?.kind === 'bind' ? bindBack('denied') : failBack('denied')
  // 会话在授权途中过期：不能再跳「扫码成功」骗手机端，电脑端也会读到 expired
  if (qrSid && !loadQrSession(qrSid)) return qrFail('expired')

  const c = wxa()
  try {
    const token = await wxFetch(`${API}/sns/oauth2/access_token?appid=${encodeURIComponent(c.appId)}&secret=${encodeURIComponent(c.secret)}&code=${encodeURIComponent(code)}&grant_type=authorization_code`)
    if (!token.openid) throw new Error(token.errmsg || '换取 openid 失败')
    // snsapi_base 没有 userinfo 权限，调用只会报错；静默登录只用 openid/unionid，绝不覆盖已有昵称头像。
    const info = autoTarget ? {} : await wxFetch(`${API}/sns/userinfo?access_token=${encodeURIComponent(token.access_token)}&openid=${encodeURIComponent(token.openid)}&lang=zh_CN`)

    const openid = String(token.openid).slice(0, 128)
    const unionid = String(token.unionid || info.unionid || '').slice(0, 128)
    const nickname = String(info.nickname || '').slice(0, 30)
    const avatar = String(info.headimgurl || '').slice(0, 500)

    // 快照模式（is_snapshotuser=1）：微信对「未完成完整授权」的会话只给虚拟数据——随机 openid、
    // 昵称「微信用户」、灰头像。拿它建号会造出永远登不回的幽灵账号、写昵称会污染账户层，
    // 一律拒绝并引导重新完整授权（用户在微信快照页点「使用完整服务」再授权即为完整数据）。
    if (Number(info.is_snapshotuser) === 1 || Number(token.is_snapshotuser) === 1) {
      return valid?.kind === 'bind' ? bindBack('snapshot') : failBack('snapshot')
    }

    // 提现账户绑定：只给 state 里记录的当前账号补微信身份，不签新 token、不新建账号。
    if (valid?.kind === 'bind') {
      const uid = Number(valid.userId)
      const owner = db.prepare('SELECT id FROM users WHERE id = ?').get(uid)
      if (!owner) return bindBack('account')
      const occupied = db.prepare('SELECT id FROM users WHERE wx_openid = ? AND id <> ?').get(openid, uid)
      if (occupied) return bindBack('occupied')
      db.prepare("UPDATE users SET wx_openid=?, wx_unionid=COALESCE(wx_unionid,?), wx_avatar=COALESCE(NULLIF(wx_avatar,''),?), avatar=COALESCE(NULLIF(avatar,''),?), auth_source='wechat', updated_at=datetime('now') WHERE id=?")
        .run(openid, unionid, avatar, avatar, uid)
      return bindBack('bound', 'wx_bound')
    }

    let user = db.prepare('SELECT * FROM users WHERE wx_openid = ?').get(openid)
    if (!user && unionid) user = db.prepare('SELECT * FROM users WHERE wx_unionid = ? AND wx_unionid IS NOT NULL').get(unionid) // unionid 兜底：同开放平台下换公众号仍认同一人
    if (user) {
      if (user.status !== 'active') return failBack('disabled')
      // 静默登录只补微信身份：snsapi_base 拿不到昵称头像，绝不把空串写进 users（账户层唯一真相源）
      if (autoTarget) db.prepare("UPDATE users SET auth_source='wechat', wx_openid=COALESCE(wx_openid,?), updated_at=datetime('now') WHERE id=?").run(openid, user.id)
      // 显式授权拿到昵称/头像（2026-11-28 定稿）：微信昵称/头像只作「默认值」——未自定义才写入，
      // 自定义永久生效、后续登录绝不覆盖（判定与写入统一走 fillWechatDefaults）
      else {
        fillWechatDefaults(user.id, nickname, avatar)
        db.prepare("UPDATE users SET auth_source='wechat', wx_openid=COALESCE(wx_openid,?), updated_at=datetime('now') WHERE id=?").run(openid, user.id)
      }
      user = db.prepare('SELECT id, phone, nickname, role, status, avatar, wx_avatar, is_promoter, ui_theme FROM users WHERE id = ?').get(user.id)
      const jwt = sign(user)
      const pub = publicUser(user)
      if (qrSid) {
        if (!loadQrSession(qrSid)) return qrFail('expired')
        saveQrSession(qrSid, { status: 'done', token: jwt, user: pub })
        return res.redirect(`${requestUrl(req, '/wechat/qr-result')}?ok=1`)
      }
      if (autoTarget) return loginBack(req, res, autoTarget, jwt, pub)
      // 显式快捷登录：state 里带了回跳地址就直接回原页面（与静默登录同规）
      if (rtTarget) return loginBack(req, res, rtTarget, jwt, pub)
      return loginBack(req, res, '/wechat/callback', jwt, pub)
    }

    // 新用户：按配置决定是否必须先绑定手机号（绑定凭据短 TTL 签名，防伪造 openid）
    if (c.bindPhone) {
      const ticket = signBind({ openid, unionid, nickname: autoTarget ? '微信用户' : nickname, avatar, qrSid })
      // 静默授权拿不到昵称头像，新用户仍需一次手机号绑定；带 target 让绑完回到原来那页
      if (autoTarget) return res.redirect(`${requestUrl(req, '/login')}?redirect=${encodeURIComponent(autoTarget)}#bind=${encodeURIComponent(ticket)}`)
      // 显式快捷登录新用户：同样把回跳地址带给登录页，绑定手机号完成后回到原页面
      if (rtTarget) return res.redirect(`${requestUrl(req, '/login')}?redirect=${encodeURIComponent(rtTarget)}#bind=${encodeURIComponent(ticket)}`)
      return qrSid
        ? res.redirect(`${requestUrl(req, '/wechat/qr-result')}?bind=${encodeURIComponent(ticket)}&sid=${encodeURIComponent(qrSid)}&nickname=${encodeURIComponent(nickname)}&avatar=${encodeURIComponent(avatar)}`)
        : res.redirect(`${requestUrl(req, '/login')}#bind=${encodeURIComponent(ticket)}&nickname=${encodeURIComponent(nickname)}&avatar=${encodeURIComponent(avatar)}`)
    }
    // wx_nickname 记录微信昵称原值（拿不到为 NULL）：此后登录按「未自定义才刷新默认」处理（fillWechatDefaults）
    const r = db.prepare("INSERT INTO users (phone, password_hash, nickname, avatar, wx_avatar, wx_nickname, wx_openid, wx_unionid, auth_source) VALUES (?,?,?,?,?,?,?,?, 'wechat')")
      .run(null, bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10), autoTarget ? '微信用户' : (nickname || '微信用户'), avatar, avatar, nickname || null, openid, unionid)
    user = db.prepare('SELECT id, phone, nickname, role, status, avatar, wx_avatar, is_promoter, ui_theme FROM users WHERE id = ?').get(r.lastInsertRowid)
    // 注册即送 PRO 试用（失败不影响登录主流程；还没建卡会先记账，建卡时兑现）
    try { plan.grantRegisterTrial(user.id) } catch (e) { console.error('[Plan] 注册赠送失败', e.message) }
    const jwt = sign(user)
    const pub = publicUser(user)
    if (qrSid) {
      if (!loadQrSession(qrSid)) return qrFail('expired')
      saveQrSession(qrSid, { status: 'done', token: jwt, user: pub })
      return res.redirect(`${requestUrl(req, '/wechat/qr-result')}?ok=1`)
    }
    if (autoTarget) return loginBack(req, res, autoTarget, jwt, pub)
    if (rtTarget) return loginBack(req, res, rtTarget, jwt, pub)
    return loginBack(req, res, '/wechat/callback', jwt, pub)
  } catch (e) {
    console.error('[WechatOAuth]', e.message)
    if (valid?.kind === 'bind') return bindBack('oauth')
    return failBack('oauth')
  }
}))

// 前端拿回调 302 带回的一次性兑换码换登录态：原子消费（先删后判防重放），60 秒过期。
// JWT 从此不进任何 URL；兑换失败只能重新走授权，无法重放旧 code。
router.post('/wechat/exchange', wrap((req, res) => {
  const v = consumeLoginCode(String(req.body?.code || ''))
  if (!v) return fail(res, 400, '登录凭证无效或已过期，请重新登录')
  ok(res, { token: v.token, user: v.user })
}))

// 微信授权后新用户绑定手机号（凭据 10 分钟有效，一次性使用）
router.post('/wechat/bind', wrap((req, res) => {
  const { phone, password, ticket } = req.body || {}
  if (!/^1\d{10}$/.test(String(phone || ''))) return fail(res, 400, '请输入 11 位手机号')
  if (String(password || '').length < 6) return fail(res, 400, '密码至少 6 位')
  const payload = verifyBind(ticket)
  if (!payload?.openid) return fail(res, 400, '绑定凭证无效或已过期，请重新授权')
  const openid = String(payload.openid).slice(0, 128)
  const unionid = String(payload.unionid || '').slice(0, 128)
  const avatar = String(payload.avatar || '').slice(0, 500)
  const bound = db.prepare('SELECT id FROM users WHERE wx_openid = ?').get(openid)
  if (bound) return fail(res, 400, '该微信已绑定账号，请直接登录')

  let user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
  if (user) {
    // 老账号：密码校验通过则把微信身份绑上去（用密码证明是本人）
    if (!bcrypt.compareSync(String(password), user.password_hash)) return fail(res, 400, '手机号或密码不正确')
    if (user.status !== 'active') return fail(res, 403, '账号已被停用')
    // 微信昵称/头像只作默认值（2026-11-28 定稿）：未自定义才写入，自定义永久生效（见 fillWechatDefaults）
    fillWechatDefaults(user.id, String(payload.nickname || '').slice(0, 30), avatar)
    db.prepare("UPDATE users SET wx_openid=?, wx_unionid=?, auth_source='wechat', updated_at=datetime('now') WHERE id=?")
      .run(openid, unionid, user.id)
  } else {
    const r = db.prepare("INSERT INTO users (phone, password_hash, nickname, avatar, wx_avatar, wx_nickname, wx_openid, wx_unionid, auth_source) VALUES (?,?,?,?,?,?,?,?, 'wechat')")
      .run(phone, bcrypt.hashSync(String(password), 10), String(payload.nickname || '微信用户').slice(0, 30) || '微信用户', avatar, avatar, String(payload.nickname || '').slice(0, 30) || null, openid, unionid)
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid)
    // 注册即送 PRO 试用（失败不影响绑定主流程）
    try { plan.grantRegisterTrial(user.id) } catch (e) { console.error('[Plan] 注册赠送失败', e.message) }
  }
  const jwt = sign(user)
  const pub = publicUser(user)
  // 扫码登录的新用户绑定成功后：会话必须仍在，才写回凭证让电脑端登录
  const qrSid = /^[a-f0-9]{32}$/.test(String(payload.qrSid || '')) ? payload.qrSid : ''
  if (qrSid) {
    if (!loadQrSession(qrSid)) return fail(res, 400, '登录会话已过期，请在电脑端重新扫码')
    saveQrSession(qrSid, { status: 'done', token: jwt, user: pub })
  }
  ok(res, { token: jwt, user: pub })
}))

// 小程序快捷登录：前端 uni.login() 拿一次性 code → 服务端 code2session 换 openid → 建号/登录。
// openid 只从服务端换取，绝不信前端传值；code 一次性，失败必须让前端重新 login 取新 code。
// 小程序 openid 本身就是稳定身份，不强制绑手机（快捷登录语义）；邀请归因照常一次性绑定。
router.post('/miniapp-login', wrap(async (req, res) => {
  const code = String(req.body?.code || '').trim()
  if (!code) return fail(res, 400, '缺少微信登录凭证，请重试')
  const invite = String(req.body?.invite || '').trim()
  let openid
  try {
    openid = await require('../services/payment').miniOpenidByCode(code)
  } catch (e) {
    // invalid code 绝大多数是「拿 code 的小程序」与「后端配的 AppID」不是同一个。
    // 回显后端 AppID 前 8 位供对照（不泄露 Secret），让排查不用去翻服务器配置。
    const configured = String(settings.get('miniapp_wx_appid', '') || '')
    const hint = /invalid code/i.test(e.message) && configured
      ? `（后端配置的小程序 AppID：${configured.slice(0, 8)}…，须与开发者工具/当前小程序的 AppID 完全一致）`
      : ''
    // code 已消费/过期必须让前端重新 uni.login，不能重试同一个 code
    return fail(res, 400, `微信登录失败：${e.message}${hint}。请确认 AppID 一致后重新点击快捷登录`)
  }
  let user = db.prepare('SELECT * FROM users WHERE wx_openid = ?').get(openid)
  let created = false
  if (user) {
    if (user.status !== 'active') return fail(res, 403, '账号已被停用')
  } else {
    try {
      const r = db.prepare("INSERT INTO users (phone, password_hash, nickname, wx_openid, auth_source) VALUES (?,?,?,?, 'miniapp')")
        .run(null, bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10), '微信用户', openid)
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid)
      created = true
      try { promo.bindInvite(user.id, invite) } catch (e) { console.error('[Promo] 小程序登录归因失败', e.message) }
      // 注册即送 PRO 试用（失败不影响登录主流程）
      try { plan.grantRegisterTrial(user.id) } catch (e) { console.error('[Plan] 注册赠送失败', e.message) }
    } catch (e) {
      // 并发兜底：两个请求同时以同一 openid 首次登录，唯一索引会让其中一个插入失败，回查已建账号即可
      user = db.prepare('SELECT * FROM users WHERE wx_openid = ?').get(openid)
      if (!user) throw e
    }
  }
  ok(res, { token: sign(user), user: publicUser(user), created })
}))

router.post('/register', wrap((req, res) => {
  const { phone, password, nickname, invite } = req.body || {}
  if (!/^1\d{10}$/.test(phone || '')) return fail(res, 400, '请输入 11 位手机号')
  if (!password || String(password).length < 6) return fail(res, 400, '密码至少 6 位')
  if (db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)) return fail(res, 400, '该手机号已注册')
  const result = db.prepare('INSERT INTO users (phone, password_hash, nickname) VALUES (?,?,?)')
    .run(phone, bcrypt.hashSync(String(password), 10), String(nickname || '').slice(0, 30))
  const userId = result.lastInsertRowid
  // 注册即送 PRO 试用（失败不影响注册主流程；还没建卡会先记账，建卡时兑现）
  try { plan.grantRegisterTrial(userId) } catch (e) { console.error('[Plan] 注册赠送失败', e.message) }
  // 邀请归因：注册成功后一次性绑定邀请人（失败不影响注册主流程）。
  // 归因成功会给邀请人返套餐时长（全平台）；推广佣金仍只在推广员的付费订单产生（见 services/orders.js）。
  try { promo.bindInvite(userId, invite) } catch (e) { console.error('[Promo] 注册归因失败', e.message) }
  const user = db.prepare('SELECT id, phone, nickname, role, status, is_promoter FROM users WHERE id = ?').get(userId)
  ok(res, { token: sign(user), user: publicUser(user) })
}))

router.post('/login', wrap((req, res) => {
  const { phone, password } = req.body || {}
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(String(phone || '').trim())
  if (!user || !user.phone || !bcrypt.compareSync(String(password || ''), user.password_hash)) return fail(res, 400, '手机号或密码不正确')
  if (user.status !== 'active') return fail(res, 403, '账号已被停用')
  ok(res, { token: sign(user), user: publicUser(user) })
}))

// ---------- 密码管理：短信发送 / 忘记密码重置 / 已登录修改 ----------
// 短信验证码只服务于「忘记密码」场景（注册/登录仍为手机号+密码方式，口径不变）。

// 发短信前的人机验证：本地算式题（弹出式滑块/手填，前端 CaptchaQuiz 组件消费）。
// 轻量 IP 桶限流：取题接口匿名可调，限 60 秒 30 次，防脚本批量囤题。
const _capBuckets = new Map()
setInterval(() => { _capBuckets.clear() }, 10 * 60 * 1000).unref()
function capIpBucket(req, res, next) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'unknown'
  const now = Date.now()
  const b = _capBuckets.get(ip)
  if (!b || now - b.start > 60000) { _capBuckets.set(ip, { start: now, count: 1 }); return next() }
  if (b.count >= 30) return fail(res, 429, '请求太频繁，请稍后再试')
  b.count++
  next()
}

router.get('/captcha', capIpBucket, wrap((req, res) => {
  ok(res, createCaptcha()) // { id, svg, text, options }；answer 绝不下发
}))

// 发送验证码（scene 预留扩展；当前仅 reset 忘记密码用）
router.post('/sms/send', wrap(async (req, res) => {
  const { phone, scene, captcha_id, captcha_code } = req.body || {}
  if (!/^1\d{10}$/.test(String(phone || ''))) return fail(res, 400, '请输入 11 位手机号')
  if (scene !== 'reset') return fail(res, 400, '不支持的验证码用途')
  // 人机验证必过：一次性校验，错 5 次题作废，通过后题目作废
  if (!verifyCaptcha(captcha_id, captcha_code)) return fail(res, 400, '安全验证未通过或已过期，请重试')
  const user = db.prepare('SELECT id, status FROM users WHERE phone = ?').get(phone)
  if (!user) return fail(res, 400, '该手机号未注册，无法找回密码')
  if (user.status !== 'active') return fail(res, 403, '账号已被停用')
  await sms.sendCode(phone) // 未启用/频控/上游失败的错误文案已在 sms.js 翻译好，直接透传
  ok(res, { sent: true })
}))

// 忘记密码：手机号 + 短信验证码 + 新密码（不返回 token，重置完走正常登录）
router.post('/reset-password', wrap((req, res) => {
  const { phone, code, password } = req.body || {}
  if (!/^1\d{10}$/.test(String(phone || ''))) return fail(res, 400, '请输入 11 位手机号')
  if (!password || String(password).length < 6) return fail(res, 400, '密码至少 6 位')
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone)
  if (!user) return fail(res, 400, '该手机号未注册，无法找回密码')
  if (!sms.verifyCode(phone, String(code || '').trim())) return fail(res, 400, '短信验证码错误或已过期')
  if (user.status !== 'active') return fail(res, 403, '账号已被停用')
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(password), 10), user.id)
  ok(res, { reset: true })
}))

// 已登录修改密码：旧密码校验（从没设过密码的账号允许直接设置，旧密码留空）
router.put('/password', authRequired, wrap((req, res) => {
  const { old_password, new_password } = req.body || {}
  if (!new_password || String(new_password).length < 6) return fail(res, 400, '密码至少 6 位')
  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user.id)
  const hasOld = !!user.password_hash
  if (hasOld && !bcrypt.compareSync(String(old_password || ''), user.password_hash)) return fail(res, 400, '旧密码不正确')
  if (!hasOld && String(old_password || '') !== '') return fail(res, 400, '该账号尚未设置过密码，旧密码请留空')
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(new_password), 10), user.id)
  ok(res, { changed: true })
}))

function publicUser(u) {
  return {
    id: u.id, phone: u.phone, nickname: u.nickname, role: u.role, status: u.status,
    avatar: u.avatar || '', auth_source: u.auth_source || 'password',
    is_promoter: !!u.is_promoter,
    ui_theme: u.ui_theme || ''
  }
}

router.get('/me', authRequired, (req, res) => ok(res, req.user))

// 工作台品牌位循环的全站配色主题（用户定义）：按账号保存，登录后跨设备恢复。
// localStorage 只是本机即时兜底，服务端值 = 账号级真相源；'' = 未自定义。
// 白名单与 client/src/utils/themes.js 的 THEMES 键一致（11 套）。
const UI_THEMES = new Set(['tang', 'ocean', 'ink', 'sunset', 'mint', 'royal', 'vanna', 'phantom', 'lava', 'star', 'alas'])
router.put('/ui-theme', authRequired, wrap((req, res) => {
  const theme = String(req.body?.theme || '')
  if (!UI_THEMES.has(theme)) return fail(res, 400, '无效的主题')
  db.prepare("UPDATE users SET ui_theme=?, updated_at=datetime('now') WHERE id=?").run(theme, req.user.id)
  ok(res, { theme })
}))

// ===== 账户层接口（users 表）——强制约定：与名片层 cards 彻底独立 =====
// 2026-11-25 用户定稿（强调两遍）：账户资料 nickname/phone/avatar 只写 users 表；
// 名片资料 name/title/company/avatar/logo 只写 cards 表。任何接口不得混写两层。
// 账户头像唯一真相源 = users.avatar；名片展示头像在 /api/cards/avatar，互不影响。
// URL 由 /api/upload 生成，白名单只接受本站媒体路径。
function normalizeAvatar(v) {
  const s = String(v || '').trim()
  if (!s) return ''
  if (!/^\/(uploads|media)\//.test(s) && !/^https?:\/\//.test(s)) return null
  return s.slice(0, 500)
}

// 微信昵称/头像只在登录/绑定时取来当「默认值」（2026-11-28 定稿）：
// ① 仅当未自定义才写入——昵称为空/「微信用户」占位/仍等于 wx_nickname；头像为空/仍等于 wx_avatar；
// ② 自定义永久生效，此后任何登录/绑定绝不覆盖；
// ③ wx_nickname/wx_avatar 留存微信原值作「仍是默认」判定基准，wx_nickname 为 NULL = 已自定义
//    （PUT /profile 保存后置 NULL）或历史未知，此后不再跟随微信昵称。
function fillWechatDefaults(userId, nickname, avatar) {
  const cur = db.prepare('SELECT avatar, wx_avatar, nickname, wx_nickname FROM users WHERE id = ?').get(userId)
  if (!cur) return
  const fillAvatar = !!(avatar && (!cur.avatar || cur.avatar === cur.wx_avatar))
  const fillNick = !!(nickname && (!cur.nickname || cur.nickname === '微信用户' || (cur.wx_nickname != null && cur.nickname === cur.wx_nickname)))
  // 跟随基准：未自定义则记住最新微信昵称；已自定义/历史未知保持 NULL（锁定不再跟随）
  const wxNick = (cur.wx_nickname == null && cur.nickname && cur.nickname !== '微信用户') ? null : (nickname || cur.wx_nickname || '')
  db.prepare("UPDATE users SET avatar=COALESCE(?,avatar), wx_avatar=COALESCE(?,wx_avatar), nickname=COALESCE(?,nickname), wx_nickname=?, updated_at=datetime('now') WHERE id=?")
    .run(fillAvatar ? avatar : null, avatar || null, fillNick ? nickname : null, wxNick, userId)
}
router.get('/avatar', authRequired, wrap((req, res) => {
  const u = db.prepare('SELECT avatar, wx_avatar FROM users WHERE id = ?').get(req.user.id)
  ok(res, { avatar: u?.avatar || '', wxAvatar: u?.wx_avatar || '' })
}))
// 自定义上传头像（2026-11-28 定稿）：自定义永久取代登录时的微信默认头像；
// 「使用微信头像」入口已下线，本接口只接受上传图片地址。
router.put('/avatar', authRequired, wrap((req, res) => {
  const avatar = normalizeAvatar(req.body?.avatar)
  if (avatar === null) return fail(res, 400, '头像地址不合法')
  if (!avatar) return fail(res, 400, '请选择头像')
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, req.user.id)
  ok(res, { avatar })
}))

// 账户资料（与名片资料完全独立）：昵称只写 users.nickname，绝不碰 cards 表任何字段。
// 名片姓名/职位/公司等在 /api/cards 改，两者不是一个概念。
router.put('/profile', authRequired, wrap((req, res) => {
  const nickname = String(req.body?.nickname ?? '').trim().slice(0, 30)
  if (!nickname) return fail(res, 400, '昵称不能为空')
  // 保存即标记「已自定义」：wx_nickname 置 NULL，此后微信登录不再拿微信昵称覆盖（2026-11-28 定稿）
  db.prepare('UPDATE users SET nickname = ?, wx_nickname = NULL WHERE id = ?').run(nickname, req.user.id)
  const u = db.prepare('SELECT id, phone, nickname, role, status, avatar, is_promoter FROM users WHERE id = ?').get(req.user.id)
  ok(res, { user: publicUser(u) })
}))

// 微信内已登录 → 生成一次性凭证，前端把它拼到当前 URL，引导「在浏览器中打开」后免二次登录
router.post('/share-ticket', authRequired, wrap((req, res) => {
  ok(res, { ticket: signShareTicket(req.user.id) })
}))

// 外部浏览器用 ticket 换登录态（ticket 一次性消费，10 分钟有效）
router.post('/share-ticket/exchange', wrap((req, res) => {
  const uid = verifyShareTicket(req.body?.ticket)
  if (!uid) return fail(res, 400, '登录凭证无效或已过期，请重新登录')
  const user = db.prepare('SELECT id, phone, nickname, role, status, avatar, is_promoter FROM users WHERE id = ?').get(uid)
  if (!user || user.status !== 'active') return fail(res, 400, '账号不可用')
  ok(res, { token: sign(user), user })
}))

module.exports = router
