const express = require('express')
const cors = require('cors')
const fs = require('fs')
const path = require('path')
const config = require('./config')
const db = require('./db')
const updater = require('./services/updater')
const { startPayReconcileLoop } = require('./services/payReconcile')
const { startPlanExpiryLoop } = require('./services/planExpiry')
const { startUpdateDigestLoop } = require('./services/updateDigest')
const settings = require('./utils/settings')
const imageService = require('./services/image')
const oss = require('./services/oss')
const { originOf } = require('./utils/origin')
const { syncVerifyFile, validName } = require('./utils/verifyFile')
// 首次启动：把 .env 里的支付参数等种子导入配置中心（幂等，DB 已有值不覆盖）。
// DB 只读/锁定等异常不能在 require 阶段裸抛崩溃，交由 pm2 重试 + 错误日志定位
try { settings.seedDefaults() } catch (e) { console.error('[Seed] 启动种子导入失败', e.message) }
// 自愈：以 DB 为权威底本，把微信域名校验文件同步落盘到站点根（重建/部署后自动补回，不依赖动态路由是否回源）
try { syncVerifyFile() } catch (e) { console.error('[VerifyFile] 启动同步失败', e.message) }

// 自愈：站点 LOGO 备份恢复（2026-11-29 用户反馈「每次版本更新后站点LOGO都丢」兜底）。
// 未知路径把 site_logo 写空时（PUT /config 防护之外仍有空写入），从 site_logo_last 备份恢复；
// 备份由 PUT /config 写非空 LOGO 时同步维护（显式移除时连备份一起删，用户主动清空不会复活）。
// 启动即查一次 + 每 60s 巡检：运行中被写空（如更新窗口期的旧代码写入）也能在下个巡检周期自动恢复，
// 不必等服务重启。必须在透明边裁剪自愈之前跑：恢复出的是历史原图，裁剪流程随后可对它再裁。
function restoreSiteLogoIfWiped(reason) {
  try {
    const logoNow = String(settings.get('site_logo', '') || '')
    const logoBackup = String(settings.get('site_logo_last', '') || '')
    if (logoNow || !logoBackup) return
    db.prepare("INSERT INTO site_config (key, value, updated_at) VALUES ('site_logo', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')").run(JSON.stringify(logoBackup))
    console.log(`[${new Date().toLocaleString('sv-SE')}] [SelfHeal] 站点LOGO曾被写空，已从备份恢复（${reason}） →`, logoBackup)
    // 数据库层审计（db.js 触发器）记录了 site_logo 的每一次变化，直接打印最近案发时间线定位写空者
    try {
      const rows = db.prepare('SELECT changed_at, old_value, new_value FROM config_audit ORDER BY id DESC LIMIT 8').all()
      console.log(`[${new Date().toLocaleString('sv-SE')}] [SelfHeal] site_logo 变更审计（新→旧，空值 "" 即写空现场）：\n` +
        rows.map(r => `  ${r.changed_at}  ${String(r.old_value).slice(0, 80)} => ${String(r.new_value).slice(0, 80)}`).join('\n'))
    } catch { /* 审计表不存在时忽略 */ }
  } catch (e) { console.error('[SelfHeal] 站点LOGO备份恢复失败', e.message) }
}
restoreSiteLogoIfWiped('启动')
setInterval(() => restoreSiteLogoIfWiped('60s巡检'), 60000).unref?.()

// 自愈：站点 LOGO 四周透明边一次性裁剪（2026-11-29 站点标自带透明边，侧栏/首屏加载层里的标志显得偏小）。
// 裁剪产物写新文件并双写 OSS（原 LOGO 可能托管在 OSS），再改写 site_logo 指向；seed 标志保证只跑一次。
;(async () => {
  try {
    if (db.prepare('SELECT 1 FROM site_config WHERE key = ?').get('site_logo_trim_v1')) {
      // 兼容旧版「先写标志位后判断」烧掉的标志：site_logo 已指向 -trim 产物才算真完成，否则清标志重跑
      if (/-trim\.png(?:[?#].*)?$/i.test(String(settings.get('site_logo', '') || ''))) return
      db.prepare("DELETE FROM site_config WHERE key = 'site_logo_trim_v1'").run()
    }
    // site_logo 可能是本地 /uploads/x.png，也可能是 OSS 完整 URL（https://…/uploads/x.png）——统一按尾部文件名解析；
    // OSS 双写机制保证本地磁盘始终有原文件，裁完走 putLocalFile 回写云端
    const m = /uploads\/([A-Za-z0-9_.-]{4,120})\.(png|jpe?g|webp)(?:[?#].*)?$/i.exec(String(settings.get('site_logo', '') || ''))
    if (!m) { markSiteLogoTrimDone(); return }
    const src = path.join(config.UPLOAD_DIR, `${m[1]}.${m[2]}`)
    if (!fs.existsSync(src)) { markSiteLogoTrimDone(); return }
    const outName = `${m[1]}-trim.png`
    await imageService.trimTransparentBorder(src, path.join(config.UPLOAD_DIR, outName))
    const cloud = await oss.putLocalFile(path.join(config.UPLOAD_DIR, outName), `uploads/${outName}`)
    const url = cloud || `/uploads/${outName}`
    db.prepare("UPDATE site_config SET value = ?, updated_at = datetime('now') WHERE key = 'site_logo'").run(url)
    // 备份跟随最新生效值：否则将来恢复出的是裁剪前原图（又带透明边）
    try { db.prepare("INSERT INTO site_config (key, value, updated_at) VALUES ('site_logo_last', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')").run(JSON.stringify(url)) } catch { }
    console.log('[SelfHeal] 站点LOGO透明边已裁剪 →', url)
    markSiteLogoTrimDone()
  } catch (e) {
    // 失败不写标志位：下次重启自动重试（如 OSS 暂时不可达），避免一次失败就永久跳过
    console.error('[SelfHeal] 站点LOGO透明边裁剪失败（下次重启重试）', e.message)
  }
})()

function markSiteLogoTrimDone() {
  try { db.prepare("INSERT OR IGNORE INTO site_config (key, value) VALUES ('site_logo_trim_v1', '1')").run() } catch { /* 标志位写入失败不影响启动 */ }
}

const app = express()
app.disable('x-powered-by')
app.use(cors())

// 微信回调签名基于原始报文，必须在 json 解析前挂载 raw
app.use('/api/pay/notify/wechat', express.raw({ type: '*/*', limit: '1mb' }))
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: false }))

app.use('/uploads', express.static(config.UPLOAD_DIR, { maxAge: '7d' }))

app.get('/api/health', (_req, res) => res.json({ code: 0, data: { ok: true, time: Date.now(), payMode: settings.payConfig().PAY_MODE } }))
app.get('/api/public/config', (_req, res) => {
  // 安全：仅下发公开白名单+派生开关，支付密钥/短信密钥/小程序密钥/公众号密钥绝不外泄
  res.json({ code: 0, data: settings.publicView() })
})

// 微信域名校验文件动态路由（第一层）：从 DB 底本按文件名精确匹配下发，部署/git clean 不会丢失。
// 支持多个文件（公众号网页授权域名、小程序业务域名等各一个），文件名放宽到任意合法 .txt。
// 第二层是 utils/verifyFile 把同一批内容落盘到 client/dist，兼容 nginx 直托静态目录（不回源 Node）的场景。
app.get('/:verifyName.txt', (req, res, next) => {
  const name = String(req.params.verifyName || '') + '.txt'
  if (!validName(name)) return next()
  const hit = settings.verifyFiles().find(f => f.name === name)
  if (!hit) return next()
  res.type('text/plain').send(String(hit.content || ''))
})

app.use('/api/auth', require('./routes/auth'))
app.use('/api/geo', require('./routes/geo'))
app.use('/api/pay', require('./routes/pay'))
app.use('/api/cards', require('./routes/cards'))
app.use('/api/h5', require('./routes/h5'))
app.use('/api/notifications', require('./routes/notifications'))
app.use('/api/packages', require('./routes/packages'))
app.use('/api/orders', require('./routes/orders'))
app.use('/api/upload', require('./routes/upload'))
app.use('/api/assets', require('./routes/assets'))
app.use('/api/promo', require('./routes/promo'))
app.use('/api/music', require('./routes/music'))
app.use('/api/admin', require('./routes/admin'))

app.use('/api', (_req, res) => res.status(404).json({ code: 404, msg: '接口不存在' }))

// ---------- 前端产物 + 名片页 SEO 元信息注入 ----------
const DIST = path.resolve(__dirname, '../../client/dist')
// PWA manifest 动态下发：应用名/描述/图标/主题色跟随后台「站点基础」。
// 必须注册在 express.static 之前，否则 dist 里的静态 manifest 兜底文件会先命中。
// 静态 public/manifest.webmanifest 仍保留，作 nginx 直托静态目录（不回源 Node）时的兜底。
app.get('/manifest.webmanifest', (req, res) => {
  const origin = originOf(req)
  const siteName = String(settings.get('site_name', '') || 'MCard 电子名片')
  const logo = String(settings.get('site_logo', '') || '')
  const ext = ((logo.match(/\.(\w+)(?:\?|$)/) || [])[1] || 'svg').toLowerCase()
  const icon = {
    src: logo ? new URL(logo, origin).href : origin + '/icon.svg',
    sizes: 'any',
    type: ext === 'svg' ? 'image/svg+xml' : ext === 'ico' ? 'image/x-icon' : 'image/' + ext,
    purpose: 'any maskable'
  }
  res.type('application/manifest+json').set('Cache-Control', 'public, max-age=600').send(JSON.stringify({
    name: siteName,
    short_name: siteName.slice(0, 8),
    description: String(settings.get('site_desc', '') || '一扫即存，永久有效的数字名片'),
    start_url: origin + '/',
    scope: origin + '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#a62b2b',
    icons: [icon]
  }))
})
if (fs.existsSync(DIST)) app.use(express.static(DIST, { index: false }))

const esc = s => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])

// ---------- SEO 基建：robots.txt / sitemap.xml（域名动态推导，绝不写死） ----------
app.get('/robots.txt', (req, res) => {
  const origin = originOf(req)
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(
    `User-agent: *\nDisallow: /api/\nDisallow: /me\nDisallow: /me/\nDisallow: /admin\n\nSitemap: ${origin}/sitemap.xml\n`
  )
})

// sitemap：集市页 + 主动上架集市的名片公开页 + 已发布宣传页。
// 名片只收 market_opt_in=1（主人明确同意公开曝光）；未上架的名片仍可被分享打开，但不进搜索引擎索引面。
app.get('/sitemap.xml', (req, res) => {
  const origin = originOf(req)
  const today = new Date().toISOString().slice(0, 10)
  const entries = [{ loc: '/market', pri: '1.0' }]
  try {
    for (const r of db.prepare("SELECT slug, updated_at FROM cards WHERE market_opt_in = 1 AND status = 'active'").all()) {
      entries.push({ loc: `/c/${r.slug}`, mod: String(r.updated_at || '').slice(0, 10), pri: '0.9' })
    }
  } catch { /* 名片查询失败不拖垮 sitemap */ }
  try {
    for (const r of db.prepare("SELECT slug, updated_at FROM h5_pages WHERE status = 'published'").all()) {
      entries.push({ loc: `/h5/${r.slug}`, mod: String(r.updated_at || '').slice(0, 10), pri: '0.8' })
    }
  } catch { /* 宣传页查询失败不拖垮 sitemap */ }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries.map(e => `  <url><loc>${esc(origin + e.loc)}</loc>${e.mod ? `<lastmod>${e.mod}</lastmod>` : ''}<priority>${e.pri}</priority></url>`).join('\n') +
    `\n</urlset>`
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(xml)
})

function sendSpa(req, res) {
  // 构建产物路径（带 hash）缺失 = 发新构建后老页面引用的旧 chunk 已删除。
  // 绝不回 index.html：MIME text/html 会让浏览器把「模块加载失败」恶化成点击无响应；
  // 直接 404，交给前端的自愈逻辑（router.onError / vite:preloadError 强刷一次）。
  if (/^\/assets\//.test(req.path)) return res.status(404).type('text/plain').send('asset not found')
  const file = path.join(DIST, 'index.html')
  if (!fs.existsSync(file)) return res.status(404).type('html').send('<h1>请先执行 npm run build</h1>')
  let html = fs.readFileSync(file, 'utf8')

  const m = req.path.match(/^\/c\/([a-z0-9-]+)\/?$/)
  if (m) {
    const card = db.prepare('SELECT slug, name, title, company, bio, company_intro, logo, cover, avatar FROM cards WHERE slug = ?').get(m[1])
    if (card) {
      // 与前端分享口径严格一致（用户定稿）：标题「XXX的名片」，描述首选简介；
      // 缩略图 公司LOGO → 用户头像 → 项目LOGO → 分享池，绝不用二维码当缩略图。
      const title = `${card.name || '名片'}的名片`
      const desc = String(card.bio || card.company_intro || `${card.name || ''} ${card.title || ''} ${card.company || ''}`).slice(0, 150)
      const origin = originOf(req)
      // og:image（微信收藏/未走 JS-SDK 的抓图口径，2026-12-01 用户定稿）：直接用「名片头部那张图」
      // = 同源头像代理 /avatar.png（LOGO 优先、无 LOGO 落头像，服务端 sharp 统一转 PNG，微信必认）。
      // 之前 og:image 直出库里的原始 LOGO/头像 URL，上传链路转出的 webp 微信解析不出——收藏没图的根因。
      // 名片无 LOGO 也无头像时回落 share.png（按身份卡区域重绘，公开无需登录）。
      const base = `${origin}/api/cards/public/${m[1]}`
      const image = (card.logo || card.avatar) ? `${base}/avatar.png` : `${base}/share.png`
      const meta = [
        `<title>${esc(title)}</title>`,
        `<meta name="description" content="${esc(desc)}">`,
        `<meta property="og:type" content="profile">`,
        `<meta property="og:title" content="${esc(title)}">`,
        `<meta property="og:description" content="${esc(desc)}">`,
        image ? `<meta property="og:image" content="${esc(image)}">` : '',
        `<meta property="og:url" content="${esc(`${origin}/c/${card.slug || m[1]}`)}">`,
        `<meta property="og:site_name" content="${esc(String(settings.get('site_name', '') || 'MCard 电子名片'))}">`,
        // 结构化数据（JSON-LD）：搜索引擎名片主体信息；< 转义防用户输入里出现 </script> 提前闭合
        `<script type="application/ld+json">${JSON.stringify({
          '@context': 'https://schema.org', '@type': 'Person',
          name: card.name || '名片',
          ...(card.title ? { jobTitle: card.title } : {}),
          ...(card.company ? { worksFor: { '@type': 'Organization', name: card.company } } : {}),
          url: `${origin}/c/${card.slug || m[1]}`,
          ...(image ? { image } : {})
        }).replace(/</g, '\\u003c')}</script>`
      ].filter(Boolean).join('\n    ')
      html = html.replace(/<title>[\s\S]*?<\/title>/, meta)
    }
  }
  // 宣传页公开页 /h5/:slug（published 才注入）：同样被转发/收藏/搜索引擎抓取的公开营销页。
  // 题图优先取页面 schema 里的第一张 PNG/JPG（背景图/图片元素），无图回落关联名片的头部图代理口径。
  const h5m = req.path.match(/^\/h5\/([a-z0-9-]+)\/?$/)
  if (!m && h5m) {
    try {
      const row = db.prepare('SELECT title, live_schema, schema, card_id FROM h5_pages WHERE slug = ? AND status = \'published\'').get(h5m[1])
      if (row) {
        const card = db.prepare('SELECT slug, name, title, company, bio, company_intro FROM cards WHERE id = ?').get(row.card_id)
        const origin = originOf(req)
        const title = String(row.title || `${card?.name || ''}的宣传页`).slice(0, 80)
        const desc = String(card?.bio || card?.company_intro || [card?.name, card?.title, card?.company].filter(Boolean).join(' ') || title).slice(0, 150)
        // schema 里找第一张可直接抓取的位图（bg.image / 图片元素 src），webp/svg 不适合 og:image 自动过滤
        let img = ''
        try {
          const sm = String(row.live_schema || row.schema || '').match(/(?:https?:)?\/\/[^"'\s]+?\.(?:png|jpe?g)(?:\?[^"'\s]*)?/i)
          if (sm) img = sm[0]
        } catch { /* 解析失败回落名片头图 */ }
        const image = img || (card?.slug ? `${origin}/api/cards/public/${card.slug}/avatar.png` : '')
        const meta = [
          `<title>${esc(title)}</title>`,
          `<meta name="description" content="${esc(desc)}">`,
          `<meta property="og:type" content="article">`,
          `<meta property="og:title" content="${esc(title)}">`,
          `<meta property="og:description" content="${esc(desc)}">`,
          image ? `<meta property="og:image" content="${esc(/^https?:\/\//i.test(img) ? img : `${origin}${img}`)}">` : '',
          `<meta property="og:url" content="${esc(`${origin}/h5/${h5m[1]}`)}">`,
          `<meta property="og:site_name" content="${esc(String(settings.get('site_name', '') || 'MCard 电子名片'))}">`
        ].filter(Boolean).join('\n    ')
        html = html.replace(/<title>[\s\S]*?<\/title>/, meta)
      }
    } catch { /* 宣传页 SEO 注入失败回落默认 HTML，不拖垮页面 */ }
  }
  // 集市公开页：站点名级标题/描述，给「电子名片/名片集市」这类站点词一个稳定落点
  if (!m && /^\/market\/?$/.test(req.path)) {
    const siteName = String(settings.get('site_name', '') || 'MCard 电子名片')
    const title = `名片集市 · ${siteName}`
    const desc = String(settings.get('site_desc', '') || '发现优质电子名片：按行业浏览真实名片，扫码即可保存联系方式，一扫即存、永久有效。')
    html = html.replace(/<title>[\s\S]*?<\/title>/, [
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(desc)}">`,
      `<meta property="og:type" content="website">`,
      `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(desc)}">`,
      `<meta property="og:url" content="${esc(originOf(req) + '/market')}">`,
      `<meta property="og:site_name" content="${esc(siteName)}">`
    ].join('\n    '))
  }
  // 首屏加载层烘焙：后台配了站点 LOGO/站名就替换 boot-loader 的默认图标与文案（参照 MShop withBootLogo/withBootName）
  try {
    const bootLogo = settings.get('site_logo', '')
    if (bootLogo) {
      html = html.replace(/(<img[^>]*\bid="boot-logo"[^>]*\bsrc=")[^"]*(")/i, `$1${esc(bootLogo)}$2`)
      // 网页图标（favicon）跟随站点 LOGO，未配置时保持默认 /icon.svg（M 兜底）。MIME 按扩展名给，浏览器才能正确解析。
      const type = /\.svg(?:[?#].*)?$/i.test(bootLogo) ? 'image/svg+xml'
        : /\.jpe?g(?:[?#].*)?$/i.test(bootLogo) ? 'image/jpeg'
        : /\.webp(?:[?#].*)?$/i.test(bootLogo) ? 'image/webp'
        : 'image/png'
      html = html.replace(/<link[^>]*\brel="icon"[^>]*>/i, `<link rel="icon" href="${esc(bootLogo)}" type="${type}" />`)
    }
    const siteName = String(settings.get('site_name', '') || '').trim()
    if (siteName) html = html.replace(/(<div[^>]*\bid="boot-name"[^>]*>)[\s\S]*?(<\/div>)/i, `$1${esc(siteName)}$2`)
  } catch { /* 烘焙失败回落默认，不拖垮页面 */ }
  // 入口 HTML 永不缓存：hash 资源文件名每次构建都变，浏览器若用缓存里的旧 index.html
  // 会引用已被删除的旧 chunk → SPA 白屏。静态资源本身靠文件名 hash 做长缓存即可。
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate').type('html').send(html)
}

app.get('*', (req, res, next) => req.path.startsWith('/api') ? next() : sendSpa(req, res))

app.use((err, _req, res, _next) => {
  // 兼容：JSON 报文非法时 Express 默认吐 HTML，前端 axios 拿到非 JSON 会二次异常；统一转 JSON
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ code: 400, msg: '请求内容不是合法的 JSON' })
  }
  console.error('[Error]', err)
  if (res.headersSent) return
  res.status(err.status || 500).json({ code: err.status || 500, msg: err.message || '服务器内部错误' })
})

// 进程级兜底（自愈约束）：未捕获异常/拒绝只记日志不退出——pm2 管生死，单个异常不该把整个
// 服务打挂导致全站 502；定时任务/请求层各自已有 catch，这里是最后防线。
process.on('uncaughtException', err => console.error('[Uncaught]', err))
process.on('unhandledRejection', err => console.error('[UnhandledRejection]', err))

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(`[${new Date().toLocaleString('sv-SE')}] MCard API 已启动: http://localhost:${config.PORT}  (支付模式: ${settings.payConfig().PAY_MODE})`)
  updater.startAutoUpdateLoop()
  startPayReconcileLoop()
  startPlanExpiryLoop()
  startUpdateDigestLoop()
  // 消费满额自动授予推广员（2026-11-30 后台开关）：启动幂等回填存量达标用户；阈值 0（关闭）时零开销
  try {
    const n = require('./services/promo').backfillPromotersBySpend()
    if (n > 0) console.log(`[Promo] 消费满额回填：${n} 名达标用户已自动获得推广员资格`)
  } catch (e) { console.error('[Promo] 满额推广员回填失败（不影响启动）', e.message) }
})
// 端口占用等 listen 错误：明确日志，不让进程无声崩溃
server.on('error', err => console.error('[Listen]', err.message || err))

// 优雅退出：pm2 reload/stop 时先停接新请求再关 DB，避免 WAL 收尾丢失
function shutdown(sig) {
  console.log(`[Shutdown] ${sig}，等待在途请求结束…`)
  server.close(() => { try { db.close() } catch { /* 已关闭 */ } ; process.exit(0) })
  setTimeout(() => process.exit(0), 8000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
