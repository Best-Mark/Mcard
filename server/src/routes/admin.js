const express = require('express')
const bcrypt = require('bcryptjs')
const db = require('../db')
const { ok, fail, wrap } = require('../utils/response')
const { sign, adminRequired, superRequired } = require('../utils/auth')
const updater = require('../services/updater')
const settings = require('../utils/settings')
const sms = require('../services/sms')
const oss = require('../services/oss')

const router = express.Router()
const parseJson = (v, f) => { try { return JSON.parse(v) ?? f } catch { return f } }

router.post('/login', wrap((req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(String(req.body?.phone || '').trim())
  if (!user || !bcrypt.compareSync(String(req.body?.password || ''), user.password_hash)) return fail(res, 400, '账号或密码不正确')
  if (!['admin', 'super_admin'].includes(user.role)) return fail(res, 403, '该账号无后台权限')
  if (user.status !== 'active') return fail(res, 403, '账号已停用')
  ok(res, { token: sign(user), user: { id: user.id, phone: user.phone, nickname: user.nickname, role: user.role } })
}))

router.get('/overview', adminRequired, wrap((_req, res) => {
  const count = (sql, ...args) => db.prepare(sql).get(...args).n
  const revenue = db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS n FROM orders WHERE status = 'paid'").get().n
  const recentOrders = db.prepare(`SELECT o.id, o.order_no, o.amount_cents, o.status, o.created_at, p.name AS package_name, u.phone
    FROM orders o JOIN packages p ON p.id = o.package_id JOIN users u ON u.id = o.user_id
    ORDER BY o.id DESC LIMIT 6`).all()
  const recentCards = db.prepare(`SELECT c.id, c.slug, c.name, c.company, c.status, c.views, u.phone, c.created_at
    FROM cards c JOIN users u ON u.id = c.user_id ORDER BY c.id DESC LIMIT 6`).all()
  const todayViews = count("SELECT COUNT(*) AS n FROM card_views WHERE date(created_at) = date('now')")
  const trend = db.prepare("SELECT date(created_at) AS day, COUNT(*) AS n FROM card_views GROUP BY day ORDER BY day DESC LIMIT 14").all()
  ok(res, {
    users: count('SELECT COUNT(*) AS n FROM users WHERE role = ?', 'user'),
    cards: count('SELECT COUNT(*) AS n FROM cards'),
    activeCards: count("SELECT COUNT(*) AS n FROM cards WHERE status = 'active'"),
    paidOrders: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'paid'"),
    revenueCents: revenue, todayViews,
    recentOrders, recentCards, trend
  })
}))

// ---------- 时段套餐 ----------
router.get('/packages', adminRequired, wrap((_req, res) => {
  const rows = db.prepare('SELECT * FROM packages ORDER BY sort ASC, id ASC').all()
  ok(res, rows.map(r => ({ ...r, features: parseJson(r.features, []) })))
}))

router.post('/packages', adminRequired, wrap((req, res) => {
  const { name, description = '', price_cents, duration_days, features = [], sort = 0, enabled = 1 } = req.body || {}
  // 终身套餐已停售（2026-11-28）：duration_days 必须 ≥ 1，不再接受 0
  if (!name || !(Number(price_cents) >= 0) || !(Number(duration_days) >= 1)) return fail(res, 400, '请填写套餐名称、价格与有效天数（至少 1 天）')
  const r = db.prepare('INSERT INTO packages (name, description, price_cents, duration_days, features, sort, enabled) VALUES (?,?,?,?,?,?,?)')
    .run(String(name).slice(0, 60), String(description).slice(0, 200), Math.round(Number(price_cents)), Math.round(Number(duration_days)),
      JSON.stringify(Array.isArray(features) ? features.slice(0, 12) : []), Number(sort) || 0, enabled ? 1 : 0)
  ok(res, { id: Number(r.lastInsertRowid) })
}))

router.put('/packages/:id', adminRequired, wrap((req, res) => {
  const row = db.prepare('SELECT * FROM packages WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '套餐不存在')
  const b = req.body || {}
  const v = {
    name: b.name ?? row.name,
    description: b.description ?? row.description,
    price_cents: b.price_cents !== undefined ? Math.round(Number(b.price_cents)) : row.price_cents,
    duration_days: b.duration_days !== undefined ? Math.round(Number(b.duration_days)) : row.duration_days,
    features: JSON.stringify(Array.isArray(b.features) ? b.features.slice(0, 12) : parseJson(row.features, [])),
    sort: b.sort !== undefined ? Number(b.sort) || 0 : row.sort,
    enabled: b.enabled !== undefined ? (b.enabled ? 1 : 0) : row.enabled
  }
  // 终身套餐已停售（2026-11-28）：保存后 duration_days 必须 ≥ 1；存量终身行想改任何字段都先改成有效天数
  if (!v.name || v.price_cents < 0 || v.duration_days < 1) return fail(res, 400, '套餐参数不合法（有效天数至少 1 天）')
  db.prepare('UPDATE packages SET name=@name, description=@description, price_cents=@price_cents, duration_days=@duration_days, features=@features, sort=@sort, enabled=@enabled, updated_at=datetime(\'now\') WHERE id=@id')
    .run({ ...v, id: row.id })
  ok(res, { updated: true })
}))

router.delete('/packages/:id', adminRequired, wrap((req, res) => {
  const used = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE package_id = ?').get(req.params.id).n
  if (used) {
    db.prepare('UPDATE packages SET enabled = 0 WHERE id = ?').run(req.params.id)
    return ok(res, { disabled: true, message: '已有订单关联，已下架而非删除' })
  }
  db.prepare('DELETE FROM packages WHERE id = ?').run(req.params.id)
  ok(res, { deleted: true })
}))

// ---------- 名片 ----------
router.get('/cards', adminRequired, wrap((req, res) => {
  const q = `%${String(req.query.q || '').slice(0, 50)}%`
  const status = String(req.query.status || '')
  const rows = db.prepare(`SELECT c.*, u.phone AS user_phone FROM cards c JOIN users u ON u.id = c.user_id
    WHERE (@q = '%' OR c.name LIKE @q OR c.company LIKE @q OR c.slug LIKE @q OR u.phone LIKE @q)
      AND (@status = '' OR c.status = @status)
    ORDER BY c.id DESC LIMIT 200`).all({ q, status })
  ok(res, rows.map(r => ({ ...r, tags: parseJson(r.tags, []), links: parseJson(r.links, []) })))
}))

router.put('/cards/:id/status', adminRequired, wrap((req, res) => {
  const s = String(req.body?.status || '')
  if (!['draft', 'active', 'expired', 'disabled'].includes(s)) return fail(res, 400, '状态不合法')
  const r = db.prepare("UPDATE cards SET status = ?, updated_at = datetime('now') WHERE id = ?").run(s, req.params.id)
  if (!r.changes) return fail(res, 404, '名片不存在')
  ok(res, { updated: true })
}))

// 后台代编辑用户名片（2026-11-30）：字段处理与 PUT /mine 共用同一套白名单/校验/收款码识别
// （cards.buildCardUpdate 唯一真相源），仅套餐闸门放行——管理员代客调整不受用户套餐限制。
// 变更同样走日汇总记账，收藏/交换者按配置间隔收到「名片有更新」，不会因为管理员编辑就更频繁。
const cardsRoutes = require('./cards')
router.put('/cards/:id', adminRequired, wrap(async (req, res) => {
  const row = db.prepare('SELECT * FROM cards WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '名片不存在')
  let built
  try { built = await cardsRoutes.buildCardUpdate(row, req.body, { planGate: false }) }
  catch (e) { if (e && e.status) return fail(res, e.status, e.msg); throw e }
  const { sets, values, changedLabels } = built
  if (!sets.length) return fail(res, 400, '没有需要更新的字段')
  sets.push("updated_at = datetime('now')")
  db.prepare(`UPDATE cards SET ${sets.join(', ')} WHERE id = ?`).run(...values, row.id)
  const updated = db.prepare('SELECT * FROM cards WHERE id = ?').get(row.id)
  if (changedLabels.length) {
    try { require('../services/notify').recordCardUpdate(updated, changedLabels) } catch (e) { console.error('[Notify] 代编辑记账失败', e.message) }
  }
  ok(res, { updated: true, changed: changedLabels })
}))

// 后台代编辑：资料夹整份替换（清洗/事务与 PUT /mine/materials 共用 replaceCardMaterials）
router.put('/cards/:id/materials', adminRequired, wrap((req, res) => {
  const row = db.prepare('SELECT id FROM cards WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '名片不存在')
  let list
  try { list = cardsRoutes.replaceCardMaterials(row.id, req.body?.items) }
  catch (e) { if (e && e.status) return fail(res, e.status, e.msg); throw e }
  ok(res, { list })
}))

// ---------- 订单 ----------
router.get('/orders', adminRequired, wrap((req, res) => {
  const status = String(req.query.status || '')
  const rows = db.prepare(`SELECT o.*, p.name AS package_name, u.phone AS user_phone, c.slug
    FROM orders o JOIN packages p ON p.id = o.package_id JOIN users u ON u.id = o.user_id
    LEFT JOIN cards c ON c.id = o.card_id
    WHERE (@status = '' OR o.status = @status) ORDER BY o.id DESC LIMIT 200`).all({ status })
  ok(res, rows)
}))

// ---------- 用户 ----------
router.get('/users', adminRequired, wrap((_req, res) => {
  const rows = db.prepare(`SELECT u.id, u.phone, u.nickname, u.role, u.status, u.created_at,
    u.is_promoter, u.invite_code, u.balance_cents,
    (SELECT COUNT(*) FROM cards c WHERE c.user_id = u.id) AS card_count,
    (SELECT c.slug FROM cards c WHERE c.user_id = u.id ORDER BY c.id LIMIT 1) AS card_slug,
    (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'paid') AS paid_orders,
    (SELECT COUNT(*) FROM users inv WHERE inv.invited_by = u.id) AS invitee_count
    FROM users u ORDER BY u.id DESC LIMIT 300`).all()
  ok(res, rows)
}))

// 设置/取消推广员：仅超管可操作。开启时生成唯一邀请码（自愈：存量推广员缺码时补发）。
router.put('/users/:id/promoter', superRequired, wrap((req, res) => {
  const on = !!req.body?.enabled
  const u = db.prepare('SELECT id, is_promoter FROM users WHERE id = ?').get(req.params.id)
  if (!u) return fail(res, 404, '用户不存在')
  const promo = require('../services/promo')
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET is_promoter = ?, updated_at = datetime(\'now\') WHERE id = ?').run(on ? 1 : 0, u.id)
    if (on) promo.ensureInviteCode(u.id)
  })
  tx()
  const fresh = db.prepare('SELECT id, is_promoter, invite_code FROM users WHERE id = ?').get(u.id)
  ok(res, { isPromoter: !!fresh.is_promoter, inviteCode: fresh.invite_code })
}))

// ---------- 推广分销概览 / 提现审核 ----------
router.get('/promo/overview', adminRequired, wrap((_req, res) => {
  const cfg = require('../utils/settings').promoConfig()
  ok(res, {
    enabled: cfg.enabled,
    promoters: db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_promoter = 1').get().n,
    invitedUsers: db.prepare('SELECT COUNT(*) AS n FROM users WHERE invited_by IS NOT NULL').get().n,
    commissionTotalCents: db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS n FROM commissions').get().n,
    pendingWithdrawals: db.prepare("SELECT COUNT(*) AS n FROM withdrawals WHERE status = 'pending'").get().n,
    pendingAmountCents: db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS n FROM withdrawals WHERE status = 'pending'").get().n
  })
}))

router.get('/promo/withdrawals', adminRequired, wrap((req, res) => {
  const status = String(req.query.status || '')
  const rows = db.prepare(`SELECT w.*, u.phone, u.nickname FROM withdrawals w JOIN users u ON u.id = w.user_id
    WHERE (@status = '' OR w.status = @status) ORDER BY w.id DESC LIMIT 200`).all({ status })
  ok(res, rows.map(r => ({
    id: r.id, userId: r.user_id, phone: r.phone, nickname: r.nickname,
    amountCents: r.amount_cents, status: r.status, channel: r.channel, account: r.account,
    remark: r.remark, adminNote: r.admin_note, createdAt: r.created_at, handledAt: r.handled_at
  })))
}))

// 审核提现：批准/驳回。驳回时把金额退回推广员余额（钱不会凭空消失）。
// 安全：条件更新 WHERE status='pending' + changes 校验，杜绝重复审核导致重复退款/重复打款。
router.put('/promo/withdrawals/:id/review', adminRequired, wrap((req, res) => {
  const approve = !!req.body?.approve
  const adminNote = String(req.body?.adminNote || '').slice(0, 200)
  const tx = db.transaction(() => {
    const status = approve ? 'paid' : 'rejected'
    const upd = db.prepare("UPDATE withdrawals SET status = ?, admin_note = ?, handled_at = datetime('now') WHERE id = ? AND status = 'pending'")
      .run(status, adminNote, req.params.id)
    if (!upd.changes) return { updated: false }
    if (!approve) {
      const w = db.prepare('SELECT user_id, amount_cents FROM withdrawals WHERE id = ?').get(req.params.id)
      db.prepare('UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?').run(w.amount_cents, w.user_id)
      const after = db.prepare('SELECT balance_cents FROM users WHERE id = ?').get(w.user_id).balance_cents
      db.prepare("INSERT OR IGNORE INTO balance_logs (user_id, type, amount_cents, ref_type, ref_id, after_cents, note) VALUES (?, 'withdraw_refund', ?, 'withdraw_reject', ?, ?, ?)")
        .run(w.user_id, w.amount_cents, w.id, after, adminNote || '提现驳回返还')
    }
    return { updated: true, status }
  })
  const r = tx()
  if (!r.updated) return fail(res, 409, '提现单不存在或已处理，请刷新后重试')
  ok(res, r)
}))

router.put('/users/:id/status', superRequired, wrap((req, res) => {
  const s = req.body?.status ? 'active' : 'disabled'
  const r = db.prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?").run(s, req.params.id)
  if (!r.changes) return fail(res, 404, '用户不存在')
  ok(res, { updated: true })
}))

// ---------- 配置中心（站点/支付/短信/小程序） ----------
router.get('/config', adminRequired, wrap((_req, res) => {
  // 分组定义随配置一起下发，前端据此类渲染表单，不各自硬编码键名
  ok(res, { values: settings.adminView(), groups: settings.GROUPS })
}))

// ---------- 短信测试 ----------
router.post('/sms/test', adminRequired, wrap(async (req, res) => {
  const phone = String(req.body?.phone || '').trim()
  const code = String(Math.floor(100000 + Math.random() * 900000))
  const r = await sms.sendCode(phone, code)
  ok(res, { sent: true, bizId: r.bizId })
}))

// ---------- 版本检查与更新 ----------
router.get('/update/status', adminRequired, wrap((_req, res) => {
  ok(res, {
    current: updater.currentVersion(), commit: updater.currentCommit(),
    runningCommit: updater.runningCommit(), needsRestart: updater.needsRestart(),
    config: updater.getConfig(), busy: updater.isBusy(), progress: updater.getProgress()
  })
}))

// 异步启动，立即返回；前端轮询 /update/status 拿进度，不再受 axios 20s 超时限制
router.post('/update/check', adminRequired, wrap((_req, res) => {
  ok(res, updater.startCheck())
}))

router.post('/update/apply', superRequired, wrap((_req, res) => {
  ok(res, updater.startApply())
}))

router.post('/update/restart', superRequired, wrap((_req, res) => {
  ok(res, { scheduled: true, message: '服务将在 1 秒后重启，页面会短暂断连后自动恢复' })
  updater.scheduleRestart()
}))

router.put('/update/config', superRequired, wrap((req, res) => {
  ok(res, updater.updateConfig(req.body || {}))
}))

router.put('/config', superRequired, wrap((req, res) => {
  // 第一遍：收集 + 校验（必须在事务外完成，否则事务内 return fail 不会真正返回响应）
  const entries = []
  // 图片字段（站点 LOGO 等）：空值 = 未修改，沿用库中旧值——防陈旧后台页面/漏加载的表单
  // 把已配置的图片覆盖成空（2026-11-29 用户反馈「每次更新站点LOGO都丢」）。显式清空走 _removed 白名单。
  const removedList = Array.isArray(req.body?._removed) ? req.body._removed.map(String).slice(0, 20) : []
  const isImageKey = k => Object.values(settings.GROUPS).flatMap(g => g.fields).find(f => f.key === k)?.type === 'image'
  for (const k of settings.ALL_KEYS) {
    if (!(k in (req.body || {}))) continue
    const v = req.body[k]
    // 敏感字段：空值或掩码视为「未修改」，沿用库中旧值（只写不读）
    if (settings.SENSITIVE_KEYS.includes(k)) {
      const s = String(v ?? '')
      if (!s || s === settings.MASK) continue
    }
    if (isImageKey(k) && String(v ?? '') === '' && !removedList.includes(k)) {
      // 审计：谁试图把已配置的图片写成空值，pm2 日志直接可查（排查「更新后 LOGO 丢失」）
      if (k === 'site_logo' && settings.get('site_logo', '')) {
        console.warn(`[${new Date().toLocaleString('sv-SE')}] [Config] 已拦截 site_logo 空值写入（保留原值） ip=${req.ip} ua=${String(req.headers['user-agent'] || '').slice(0, 80)}`)
      }
      continue
    }
    // 健壮：枚举类配置只接受合法值，避免写入 "0"/"yes" 被判真导致功能意外开启
    if (k === 'pay_mode' && !['mock', 'wechat', 'alipay', 'both'].includes(String(v))) return fail(res, 400, '支付模式只能是 mock、wechat、alipay 或 both')
    if (k === 'map_provider' && !['amap', 'osm'].includes(String(v))) return fail(res, 400, '地图服务商只能是 amap 或 osm')
    // 定位兜底城市：只接受两端城市坐标表（H5 city-data.js / 小程序 MP_CITY_CENTERS）一致的安全集，
    // 表外城市在小程序端会静默回落上海，直接在保存入口拦掉
    if (k === 'map_default_city' && !['上海', '北京', '广州', '深圳', '杭州', '成都', '重庆', '武汉', '西安', '南京'].includes(String(v))) {
      return fail(res, 400, '兜底城市暂只支持：上海、北京、广州、深圳、杭州、成都、重庆、武汉、西安、南京')
    }
    if (k === 'oss_provider' && !['local', 'aliyun', 'tencent'].includes(String(v))) return fail(res, 400, '存储方式只能是 local / aliyun / tencent')
    if (['sms_enabled', 'wechat_oauth_enabled', 'wechat_oauth_bind_phone', 'promo_enabled'].includes(k) && !['true', 'false'].includes(String(v))) {
      return fail(res, 400, `${k} 只能是 true 或 false`)
    }
    // 分销层级：只接受 1/2/3（超过三级不做，链上限死，防止脏值放大计佣链）
    if (k === 'promo_levels' && !['1', '2', '3'].includes(String(v))) return fail(res, 400, '分销层级只能是 1、2 或 3')
    if (k === 'wechat_oauth_scope' && String(v) !== 'snsapi_userinfo') return fail(res, 400, '授权范围固定为 snsapi_userinfo')
    // 域名校验文件列表：JSON 数组 [{name,content}]，文件名只拦路径穿越/非 .txt，不强制 MP_verify_ 前缀
    if (k === 'wechat_verify_files') {
      let arr
      try { arr = JSON.parse(String(v || '[]')) } catch { return fail(res, 400, '校验文件列表格式错误') }
      if (!Array.isArray(arr)) return fail(res, 400, '校验文件列表必须是数组')
      const { validName } = require('../utils/verifyFile')
      for (const f of arr) {
        if (!f || typeof f !== 'object' || !validName(f.name)) return fail(res, 400, '校验文件名非法（须为 .txt 且不含路径）')
        if (String(f.content || '').length > 64 * 1024) return fail(res, 400, '单个校验文件不能超过 64KB')
      }
    }
    // 分销比例：0~100 的百分比，拒绝负数/超范围/非数字，避免脏值运行时静默回落误导运营
    if (k === 'promo_first_order_rate' || k === 'promo_order_rate' || k === 'promo_rate_lv2' || k === 'promo_rate_lv3') {
      const n = Number(v)
      if (String(v) === '' || !Number.isFinite(n) || n < 0 || n > 100) return fail(res, 400, `${k} 必须是 0~100 的百分比`)
    }
    // 容量上限取字段元数据（与后台文件选择共用唯一真相源），share 池沿用独立上限
    const fieldMeta = Object.values(settings.GROUPS).flatMap(g => g.fields).find(f => f.key === k)
    const max = fieldMeta?.maxBytes || (k.startsWith('share_') ? 4000 : 1000)
    entries.push([k, JSON.stringify(String(v ?? '').slice(0, max))])
  }
  const stmt = db.prepare("INSERT INTO site_config (key, value, updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')")
  db.transaction(() => { for (const [k, v] of entries) stmt.run(k, v) })()
  // site_logo_last 备份（兜底「版本更新后站点 LOGO 丢失」）：写非空 site_logo 时同步备份；
  // 显式 _removed 清空时连备份一起删（用户主动移除后重启不得复活）。
  // 该键不在 ALL_KEYS/PUBLIC_KEYS，后台 UI 与公开接口均不可见，仅供启动自愈恢复用。
  const logoEntry = entries.find(([k]) => k === 'site_logo')
  if (logoEntry) {
    try {
      const logoVal = JSON.parse(logoEntry[1])
      const prev = settings.get('site_logo', '')
      if (logoVal && logoVal !== prev) {
        console.log(`[${new Date().toLocaleString('sv-SE')}] [Config] site_logo 变更: ${prev || '(空)'} → ${logoVal} ip=${req.ip}`)
      }
      if (logoVal) {
        db.prepare("INSERT INTO site_config (key, value, updated_at) VALUES ('site_logo_last', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')").run(logoEntry[1])
      } else {
        db.prepare("DELETE FROM site_config WHERE key = 'site_logo_last'").run()
      }
    } catch (e) { console.error('[Config] site_logo 备份失败', e.message) }
  }
  // 校验文件落盘：DB 已写入权威底本，立即同步镜像到 client/dist（新增/替换/清空删除都在这里生效）。
  // 落盘失败不影响配置保存成功——动态路由仍从 DB 下发，且下次启动会自愈重试。
  if (entries.some(([k]) => k === 'wechat_verify_files' || k === 'wechat_oauth_verify_name' || k === 'wechat_oauth_verify_content')) {
    try { require('../utils/verifyFile').syncVerifyFile() } catch (e) { console.error('[VerifyFile] 保存后同步失败', e.message) }
  }
  // OSS 配置变更后立即失效客户端缓存，避免改了配置仍用旧密钥/旧路径
  const ossChanged = entries.some(([k]) => k.startsWith('oss_'))
  if (ossChanged) oss.clearCache()
  ok(res, settings.adminView())
  // 保存 OSS 配置后自动触发存量同步（延迟 2s 等客户端缓存重建，与 MShop 同口径）。
  // 失败/停止都不影响配置保存本身，前端通过进度接口展示状态。
  if (ossChanged && settings.ossConfig().provider !== 'local') {
    setTimeout(() => { try { oss.startMigrate() } catch (e) { console.warn('[OSS] 自动同步启动失败：', e.message) } }, 2000)
  }
}))

// ---------- 对象存储 OSS 管理 ----------
router.get('/oss/status', adminRequired, wrap((_req, res) => {
  const cfg = settings.ossConfig()
  ok(res, {
    enabled: oss.configured(),
    provider: oss.currentProvider(),
    pathPrefix: oss.currentPrefix(),
    bucket: cfg.bucket,
    region: cfg.region,
    customDomain: cfg.customDomain
  })
}))

// 文件列表（仅当前项目路径，防越权看别的项目）
router.get('/oss/files', adminRequired, wrap(async (_req, res) => {
  ok(res, { files: await oss.listFiles(), pathPrefix: oss.currentPrefix(), enabled: oss.configured() })
}))

// 删除文件（仅当前项目路径）
router.delete('/oss/files', adminRequired, wrap(async (req, res) => {
  const key = String(req.body?.key || '')
  if (!key) return fail(res, 400, '缺少文件 key')
  const removed = await oss.remove(key)
  if (!removed) return fail(res, 400, '删除失败：文件不存在或不属于当前项目路径')
  ok(res, { removed: true })
}))

// 连通性自检：尝试列举一次，明确返回能否访问
router.post('/oss/test', adminRequired, wrap(async (_req, res) => {
  if (!oss.configured()) return fail(res, 400, 'OSS 未启用或配置不完整，请先在配置中心填写并保存')
  const files = await oss.listFiles()
  ok(res, { ok: true, count: files.length, pathPrefix: oss.currentPrefix(), message: '连接成功，可访问项目路径下的对象' })
}))

// 地域列表（唯一真相源在 services/oss.js，前端下拉从此拉取）
router.get('/oss/regions', adminRequired, wrap((_req, res) => {
  ok(res, { regions: oss.OSS_REGIONS, provider: settings.ossConfig().provider })
}))

// 存量同步：进度 / 启动 / 停止（服务端单例，刷新页面不丢）
router.get('/oss/migrate/progress', adminRequired, wrap((_req, res) => {
  ok(res, oss.migrateProgress())
}))
router.post('/oss/migrate/start', adminRequired, wrap((_req, res) => {
  if (!oss.configured()) return fail(res, 400, '请先保存并启用 OSS 配置（当前为本地存储）')
  const r = oss.startMigrate()
  if (r.skipped === 'oss-disabled') return fail(res, 400, 'OSS 未启用')
  ok(res, r)
}))
router.post('/oss/migrate/stop', adminRequired, wrap((_req, res) => {
  ok(res, oss.stopMigrate())
}))

module.exports = router
