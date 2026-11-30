// 套餐到期统一处理（2026-11-27）：此前到期只靠查询惰性隐藏（集市过滤 + cardPlanActive 实时算），
// 名片 status 一直挂着 'active'，用户没有任何「到期/被下架」的感知。
// 每小时任务把刚过期的名片真实重置：
//   status: active → expired（与后台手动状态口径一致），market_opt_in → 0（集市真实下架），
// 并发站内通知（type=plan_expired）告知到期、下架与恢复方式。
// 2026-11-30 用户定稿补充：到期前 3 天起提前提醒（每名片每天至多一条），
// 提醒/到期通知都带「图片空间将释放、资料可能丢失」话术（商业口径，文案按用户要求直写）。
// 幂等：置过 expired 的行不再命中扫描，无需通知去重键；各查询处的惰性过滤保留作为宕机兜底。
const db = require('../db')
const notify = require('./notify')
const { NOTIFY_TYPES } = require('../utils/constants')

let timer = null
let running = false

const parseExpiry = v => {
  const t = new Date(String(v).replace(' ', 'T') + 'Z').getTime()
  return Number.isFinite(t) ? t : null
}

function activeCardsWithExpiry() {
  return db.prepare("SELECT id, user_id, expires_at FROM cards WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <> ''").all()
    .map(r => ({ ...r, t: parseExpiry(r.expires_at) }))
    .filter(r => r.t !== null)
}

// 即将到期提醒：剩 ≤3 天的 active 名片，每名片每 24 小时至多一条（created_at 滚动窗口去重）；
// 续费后 expires_at 后移自然退出提醒窗口，无需额外状态。
function remindExpiringCards() {
  const now = Date.now()
  const horizon = now + 3 * 86400000
  const rows = activeCardsWithExpiry().filter(r => r.t > now && r.t <= horizon)
  let sent = 0
  for (const r of rows) {
    try {
      const dup = db.prepare(`SELECT 1 FROM notifications WHERE user_id=? AND type=? AND card_id=? AND created_at >= datetime('now','-24 hours') LIMIT 1`)
        .get(r.user_id, NOTIFY_TYPES.PLAN_EXPIRING, r.id)
      if (dup) continue
      const days = Math.max(1, Math.ceil((r.t - now) / 86400000))
      notify.push(r.user_id, NOTIFY_TYPES.PLAN_EXPIRING, '套餐即将到期',
        `您的套餐将在 ${days} 天后到期：到期后图片空间将会释放，资料有可能丢失。续费后时长自动叠加，请及时续费。`,
        '/me/plans', r.id)
      sent++
    } catch (e) {
      console.warn(`[PlanExpiry] 名片 #${r.id} 到期提醒失败：${e.message}`)
    }
  }
  return sent
}

function resetExpiredCards() {
  if (running) return 0
  running = true
  try {
    const now = Date.now()
    const rows = activeCardsWithExpiry().filter(r => r.t <= now)
    for (const r of rows) {
      try {
        // 带状态条件重置：与后台手动操作并发时绝不错杀刚续费的名片
        const changed = db.prepare("UPDATE cards SET status = 'expired', market_opt_in = 0, updated_at = datetime('now') WHERE id = ? AND status = 'active'").run(r.id)
        if (!changed.changes) continue
        // 套餐名取该用户最近一笔已支付订单，让通知能说清是哪个套餐
        const pkg = db.prepare(`SELECT p.name FROM orders o JOIN packages p ON p.id = o.package_id
          WHERE o.user_id = ? AND o.status = 'paid' ORDER BY o.id DESC LIMIT 1`).get(r.user_id)
        notify.push(r.user_id, NOTIFY_TYPES.PLAN_EXPIRED, '套餐已到期',
          `您的${pkg?.name ? `「${pkg.name}」` : ''}套餐已到期：上架集市已下架；到期后图片空间将会释放，资料有可能丢失。续费后立即恢复使用，集市需重新上架。`,
          '/me/plans', r.id)
        console.log(`[PlanExpiry] 已重置过期名片 #${r.id}（user ${r.user_id}）`)
      } catch (e) {
        // 单张失败不阻断整轮，下一小时再来
        console.warn(`[PlanExpiry] 名片 #${r.id} 重置失败：${e.message}`)
      }
    }
    return rows.length
  } finally {
    running = false
  }
}

function startPlanExpiryLoop() {
  if (timer) return
  const run = () => {
    try { resetExpiredCards() } catch (e) { console.error('[PlanExpiry]', e.message) }
    try { remindExpiringCards() } catch (e) { console.error('[PlanExpiry] 到期提醒', e.message) }
  }
  timer = setInterval(run, 60 * 60 * 1000)
  timer.unref()
  setTimeout(run, 30 * 1000).unref() // 启动 30 秒后先跑一轮，兜住停机期间过期的名片
}

module.exports = { resetExpiredCards, remindExpiringCards, startPlanExpiryLoop }
