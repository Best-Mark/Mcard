// 通知统一出口：所有站内通知都从这里写，避免各处散落 INSERT。
// 文案模板在后台「配置中心 → 消息通知」维护（唯一真相源 settings.js NOTIFY_TEMPLATE_DEFAULTS），
// 本文件只负责渲染 {actorName}/{cardName}/{summary} 占位符并写库。
const db = require('../db')
const settings = require('../utils/settings')
const { NOTIFY_TYPES } = require('../utils/constants')

// 单条写入。link 为前端路由（如 /c/slug、/me/contacts），前端点击可跳转。
function push(userId, type, title, body, link = '', cardId = null) {
  if (!userId) return null
  const r = db.prepare(`INSERT INTO notifications (user_id, type, card_id, title, body, link)
    VALUES (?,?,?,?,?,?)`).run(userId, type, cardId, String(title || '').slice(0, 80),
    String(body || '').slice(0, 200), String(link || '').slice(0, 200))
  return Number(r.lastInsertRowid)
}

// 占位符渲染：{actorName} 操作者、{cardName} 名片名、{summary} 变更摘要。
// 未提供的变量留空，避免 undefined 漏进用户可见文案。
function render(tpl, vars = {}) {
  return String(tpl || '').replace(/\{(actorName|cardName|summary)\}/g, (_, k) => String(vars[k] ?? ''))
}

// 名片资料变更后，通知所有关注者：收藏过我名片的人 + 与我交换过名片的人（对端卡片的持有者）。
// 去重：同一 user 只通知一次；不通知自己；名额封顶防止异常数据刷屏。
const WATCHERS_SQL = `
  SELECT DISTINCT u.id AS user_id, u.nickname FROM users u WHERE u.id IN (
    SELECT f.user_id FROM card_favorites f WHERE f.card_id = ?
    UNION
    SELECT c2.user_id FROM card_exchanges e
      JOIN cards c1 ON c1.id = e.from_card_id
      JOIN cards c2 ON c2.id = e.to_card_id
      WHERE e.from_card_id = ? AND e.status = 'accepted'
    UNION
    SELECT c1.user_id FROM card_exchanges e
      JOIN cards c1 ON c1.id = e.from_card_id
      JOIN cards c2 ON c2.id = e.to_card_id
      WHERE e.to_card_id = ? AND e.status = 'accepted'
  ) LIMIT 200`

// 当天日期（本地时区 YYYY-MM-DD）：日汇总的记账粒度
function localDay(d = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
// 本地时间戳串（YYYY-MM-DD HH:MM:SS）：汇总记账的首次记录时刻，供「满 X 小时」到期判定。
// 不用 SQLite datetime('now')（UTC），与 localDay 的本地时区口径保持一致。
function localStamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${localDay(d)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
// 汇总间隔（小时）：后台「配置中心 → 消息通知」notify_update_digest_hours，正整数，默认 24
function digestHours() {
  const t = settings.notifyView()
  return Math.max(1, parseInt(t.notify_update_digest_hours, 10) || 24)
}

// 资料变更记账（2026-11-30 用户定稿「不要过于频繁」）：不再每次保存立刻推送，
// 而是按「名片 + 当天」合并记一行（字段名去重累计）；跨天或满后台配置的小时数后，
// 由 updateDigest 定时任务把记录一次性发给收藏/交换者——间隔内最多收到一条「名片有更新」。
const DIGEST_LABEL_CAP = 20
function recordCardUpdate(card, changedLabels) {
  if (!card?.id || !changedLabels?.length) return
  const day = localDay()
  const row = db.prepare('SELECT labels FROM card_update_digest WHERE card_id = ? AND day = ?').get(card.id, day)
  const merged = JSON.parse(row?.labels || '[]')
  for (const l of changedLabels) if (!merged.includes(l) && merged.length < DIGEST_LABEL_CAP) merged.push(l)
  db.prepare(`INSERT INTO card_update_digest (card_id, day, labels, created_at, updated_at)
    VALUES (?,?,?,?,datetime('now'))
    ON CONFLICT(card_id, day) DO UPDATE SET labels = excluded.labels, updated_at = datetime('now')`)
    .run(card.id, day, JSON.stringify(merged), localStamp())
}

// 冲账：把到期记录发出（每名片每关注者一条），发完即删。到期 = 记账日已跨天（0 点后必发）
// 或账龄满后台配置小时数（notify_update_digest_hours，默认 24）。宕机/重启后补跑同样命中，不漏发。
function flushCardUpdateDigest() {
  const today = localDay()
  const hours = digestHours()
  const dueMs = hours * 3600 * 1000
  const nowMs = Date.now()
  const isDue = r => {
    if (r.day < today) return true
    if (!r.created_at) return false // 存量行无记账时刻：只按跨天口径
    const t = new Date(String(r.created_at).replace(' ', 'T')).getTime()
    return Number.isFinite(t) && nowMs - t >= dueMs
  }
  const rows = db.prepare('SELECT card_id, day, labels, created_at FROM card_update_digest ORDER BY day, card_id').all().filter(isDue)
  let sent = 0
  for (const r of rows) {
    try {
      const card = db.prepare('SELECT id, user_id, slug, name FROM cards WHERE id = ?').get(r.card_id)
      const labels = JSON.parse(r.labels || '[]')
      // 名片已删除：直接清账，无收件对象
      if (!card || !labels.length) {
        db.prepare('DELETE FROM card_update_digest WHERE card_id = ? AND day = ?').run(r.card_id, r.day)
        continue
      }
      const summary = labels.slice(0, 3).join('、') + (labels.length > 3 ? ' 等' : '')
      const t = settings.notifyView()
      const title = render(t.notify_update_title, { cardName: card.name })
      const body = render(t.notify_update_body, { cardName: card.name || '未命名', summary })
      for (const w of db.prepare(WATCHERS_SQL).all(card.id, card.id, card.id)) {
        if (w.user_id === card.user_id) continue
        push(w.user_id, NOTIFY_TYPES.CARD_UPDATE, title, body, `/c/${card.slug}`, card.id)
        sent++
      }
      db.prepare('DELETE FROM card_update_digest WHERE card_id = ? AND day = ?').run(r.card_id, r.day)
    } catch (e) {
      // 单张失败不阻断整轮，下一轮再来
      console.warn(`[UpdateDigest] 名片 #${r.card_id} ${r.day} 汇总发送失败：${e.message}`)
    }
  }
  return { batches: rows.length, sent }
}

// 名片被收藏 / 被交换时提醒名片主人（节流由调用方负责，如 Exchange 本身有 UNIQUE 约束）
function notifyOwner(card, type, actorName) {
  const t = settings.notifyView()
  const isFav = type === NOTIFY_TYPES.NEW_FAVORITE
  const title = render(isFav ? t.notify_favorite_title : t.notify_exchange_title, { actorName })
  const body = render(isFav ? t.notify_favorite_body : t.notify_exchange_body, { actorName: actorName || '有人' })
  return push(card.user_id, type, title, body, '/me/contacts', card.id)
}

// 有人查看了我的名片：仅登录访客访问他人名片时触发（匿名浏览无法识别身份）；
// 同一访客同一名片 24 小时内只提醒一次，避免刷新/重复打开刷屏。可在后台关闭。
const VIEW_DEDUP_HOURS = 24
function notifyViewed(card, viewer) {
  if (!card || !viewer || viewer.id === card.user_id) return null
  const t = settings.notifyView()
  if (t.notify_view_enabled === 'false') return null
  const since = new Date(Date.now() - VIEW_DEDUP_HOURS * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)
  const dup = db.prepare(`SELECT 1 FROM notifications WHERE user_id=? AND type=? AND card_id=? AND created_at>=? LIMIT 1`)
    .get(card.user_id, NOTIFY_TYPES.NEW_VIEW, card.id, since)
  if (dup) return null
  const actorName = viewer.nickname || viewer.phone || '有人'
  const title = render(t.notify_view_title, { actorName, cardName: card.name })
  const body = render(t.notify_view_body, { actorName, cardName: card.name || '你的名片' })
  return push(card.user_id, NOTIFY_TYPES.NEW_VIEW, title, body, '/me/notifications', card.id)
}

module.exports = { push, recordCardUpdate, flushCardUpdateDigest, notifyOwner, notifyViewed, notifyExchangeRequest, notifyExchangeDecided, notifyPromoPublished }

// 交换请求提醒（2026-11-29 交换需确认）：文案直写不进模板表——提示必须按当前功能口径
// 列出可执行动作（同意互换/仅收下/拒绝），老库模板不会回填新口径，故不走 settings 渲染
function notifyExchangeRequest(ownerCard, actorName) {
  return push(ownerCard.user_id, NOTIFY_TYPES.NEW_EXCHANGE,
    `${actorName} 请求与你交换名片`,
    '同意后双方名片互通；婉拒则仅收下对方名片。可在本条消息或「名片夹」处理',
    '/me/contacts', ownerCard.id)
}

// 交换结果通知发起方：同意=互通；婉拒=对方留了你的名片但未互换
function notifyExchangeDecided(row, status) {
  const to = db.prepare('SELECT user_id, name FROM cards WHERE id = ?').get(row.to_card_id)
  if (!to) return null
  const label = status === 'accepted' ? '对方同意了你的交换请求，名片已互通'
    : '对方婉拒了互换，但收下了你的名片'
  return push(to.user_id, NOTIFY_TYPES.NEW_EXCHANGE, '交换名片有新进展', label, '/me/contacts', row.to_card_id)
}

// 首次发布宣传页提醒（2026-11-30）：draft→published 才发（更新发布不提醒，防重复打扰），
// 收藏/交换过该名片的人收到「快去看看」提示，点击直达宣传页。文案直写不进模板表（同交换口径）。
function notifyPromoPublished(card, page) {
  if (!card?.id || !page?.slug) return null
  const name = card.name || '你关注的名片'
  const title = String(page.title || '').slice(0, 30)
  const body = `「${name}」发布了新宣传页${title ? `《${title}》` : ''}，快去看看`
  let sent = 0
  for (const w of db.prepare(WATCHERS_SQL).all(card.id, card.id, card.id)) {
    if (w.user_id === card.user_id) continue
    push(w.user_id, NOTIFY_TYPES.NEW_PROMO, '有新的宣传页', body, `/h5/${page.slug}`, card.id)
    sent++
  }
  return sent
}
