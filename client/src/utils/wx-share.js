import { isWeChat, configWx } from './wx-sdk'
import { sharePools, pick } from '../config/shareConfig'
import { siteConfig } from '../store'
import { loadMyInviteCode, withInvite } from './invite'
import { themeOf } from './themes'

// 微信 JS-SDK 分享卡片：让转发到微信好友/朋友圈显示成一张像样的卡片（标题+描述+缩略图）。
// 签名与 config 统一走 wx-sdk.js（一次 config 配齐分享+定位+扫码接口，避免 jsApiList 互相覆盖）。
// 对齐 MShop 的分享池兜底：调用方缺哪样就从对应素材池随机补哪样；路由层再挂一层全局默认分享，
// 避免未接入分享的页面转发出去是裸链接（标题是网址、封面空白）。
// ⚠️ MCard 特有约束：分享链接必须干净（不带 wx_ticket / save 等内部参数），
//    且 /me 系列是登录后的工作台——别人打开会被守卫踢去登录页，一律换成公开集市地址。
export function absoluteMediaUrl(p) {
  if (!p) return ''
  if (/^https?:\/\//i.test(p)) return p
  if (p.startsWith('/')) return `${window.location.origin}${p}`
  return ''
}

// 把分享链接洗成「别人能直接打开」的公开地址：
// 1) 去掉 wx_ticket（一次性登录凭证，随转发泄露会让对方登录成分享者）、save/wxdebug/src 等内部参数；
// 2) /me* 工作台与根路径落到公开集市，避免访客被路由守卫重定向去登录。
export function cleanShareLink(raw) {
  const fallback = `${window.location.origin}/market`
  try {
    const u = new URL(raw || window.location.href, window.location.origin)
    for (const k of ['wx_ticket', 'save', 'wxdebug', 'src']) u.searchParams.delete(k)
    if (/^\/me(\/|$)/.test(u.pathname) || u.pathname === '/') u.pathname = '/market'
    u.hash = ''
    return u.toString()
  } catch { return fallback }
}

// 缩略图只认 JPG / PNG / GIF：微信解析不出 svg / webp 的缩略图，硬传会变成灰块甚至整卡退化成网址。
// 上传链路把头像等栅格图转 webp，会被这里过滤掉并自动落到下一候选，不会报错。
// 公司 LOGO 走 /upload/logo 产出的是 PNG，可被识别；share_image 池也是 PNG/JPG。
// ⚠️ 用户口径（2026-11-26 二次定稿）：分享图 = 名片页顶部「身份卡区域」——服务端 share.png 已按该区域重绘
//    （头像左 + 姓名/职位/公司/标签 + 右上本人美化码 + 主题配色），故走第一候选，一眼认出是谁的名片。
//    优先级 服务端名片图 → 公司LOGO → 用户头像 → 项目LOGO → 分享池；项目LOGO 必须垫后，
//    旧顺序曾让项目LOGO抢先命中，用户有头像却转发成项目LOGO。服务端内联 webp，不受本过滤影响。
function cardImage(u) {
  const abs = absoluteMediaUrl(u)
  return /\.(jpe?g|png|gif)(\?|$)/i.test(abs) ? abs : ''
}

function setMeta(attr, key, val) {
  if (!val) return
  let el = document.head.querySelector(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', val)
}

// og / itemprop meta 与 wx 无关，任何环境都同步：微信不认 JS-SDK 或未签名成功时按 DOM 抓取兜底。
export function setShareMeta({ title, desc, img } = {}) {
  if (typeof document === 'undefined') return
  const image = cardImage(img)
  setMeta('property', 'og:title', title || '')
  setMeta('itemprop', 'name', title || '')
  // desc 为空时不覆盖：保留服务端 SEO 注入的 meta description（如名片页的姓名+职位兜底），
  // 否则微信网页收藏/转发读到的描述会被清空
  if (desc) {
    setMeta('property', 'og:description', desc)
    setMeta('itemprop', 'description', desc)
    setMeta('name', 'description', desc)
  }
  if (image) {
    setMeta('property', 'og:image', image)
    setMeta('itemprop', 'image', image)
  }
}

let configuredKey = ''
// 已 config 成功的 wx 实例：缓存只用来跳过重复签名请求，不用来跳过「重设分享数据」。
let configuredWx = null
// 本路由内是否已由页面显式配置过卡片：全局兜底看到标记就跳过，避免覆盖名片页刚设好的卡片。
let customShareSet = false

/** 标记本路由已有自定义分享卡片（页面自行配置并调用 setWechatShare 时自动置位） */
export function markShareSet() { customShareSet = true }

/**
 * 设置当前页面转发卡片。opts: { title, desc, link, imgUrl, imgCandidates }
 * 缺任一项（含空串）就从素材池随机补；link 统一洗成干净公开地址。
 * imgCandidates = 有序候选图（如名片 LOGO→头像），逐个取第一个微信可解析的；
 *   全都不合格才落到分享池。cardImage 会滤掉 svg/webp，避免转发卡变灰块。
 * @returns {Promise<boolean>} 是否配置成功（非微信或签名失败返回 false，但 meta 已同步）
 */
export async function setupWechatShare(api, opts = {}, { fromDefault = false } = {}) {
  if (!fromDefault) customShareSet = true
  const pools = sharePools()
  const title = opts.title || pick(pools.titles)
  const desc = opts.desc || pick(pools.descs)
  const candidates = Array.isArray(opts.imgCandidates) ? opts.imgCandidates : [opts.imgUrl]
  const imgUrl = candidates.map(cardImage).find(Boolean) || pick(pools.images)
  const link0 = cleanShareLink(opts.link || window.location.href)
  setShareMeta({ title, desc, img: imgUrl })
  if (!isWeChat()) return false
  const buildCard = link => ({
    title: title || document.title || 'MCard 电子名片',
    desc: desc || '',
    link,
    imgUrl: cardImage(imgUrl) || ''
  })
  let currentLink = link0
  const apply = wx => {
    if (!wx?.config) return
    const card = buildCard(currentLink)
    wx.updateAppMessageShareData?.(card)
    wx.updateTimelineShareData?.({ title: card.title, link: card.link, imgUrl: card.imgUrl })
    // 老接口也设一遍：新接口在部分机型「回调 ok、转发出去仍是网址」，老接口反而生效
    wx.onMenuShareAppMessage?.(card)
    wx.onMenuShareTimeline?.({ title: card.title, link: card.link, imgUrl: card.imgUrl })
  }
  try {
    // 性能（2026-11-29）：不等邀请码——先配权限立即出卡片，邀请码到位后再二段刷新链接。
    // 旧实现先 await 邀请码接口才首次应用，弱网下名片卡被 900ms 池兜底抢跑成「无图+池文案」
    if (!(configuredKey === link0 && configuredWx?.config)) {
      const { wx, ok } = await configWx(api)
      if (!ok || !wx?.config) return false
      configuredKey = link0
      configuredWx = wx
    }
    apply(configuredWx)
    // 容错：微信权限离线校验窗口，分档重设直到生效
    setTimeout(() => apply(configuredWx), 300)
    setTimeout(() => apply(configuredWx), 900)
    setTimeout(() => apply(configuredWx), 1800)
    // 二段式：邀请码不阻塞首配，只用于把分享链接换成带邀请归因的地址
    loadMyInviteCode().then(code => {
      if (!code) return
      const next = cleanShareLink(withInvite(link0, code))
      if (next === currentLink) return
      currentLink = next
      if (configuredWx?.config) apply(configuredWx)
    }).catch(() => {})
    return true
  } catch { return false }
}

// 兼容旧调用名（部分页面仍直接 import setWechatShare）
export const setWechatShare = setupWechatShare

/**
 * 名片分享卡片唯一真相源：/c/:slug 公开页与 /me 工作台共用同一口径。
 * 标题「XXX的名片」；描述首选简介（存量 company_intro 回落，空则落分享池）；
 * 缩略图口径（2026-12-01 用户定稿）：真实截图 → 服务端身份卡重绘图 → 「名片头部那张图」
 * （同源 /avatar.png 代理，LOGO 优先落头像，统一转 PNG）→ 项目 LOGO → 分享池。
 * 服务端 share.png 按名片页顶部身份卡重绘（头像左+姓名/职位/公司/标签+右上本人美化码+主题配色），是用户指定的分享图形态。
 * 绝不用「纯二维码」当缩略图——身份卡里的小码只是名片的一部分，主体是本人形象+资料。
 * 服务端 share.png 是公开接口（无需登录、webp 头像也能内联渲染），任何调用点都能传，
 * 不传则由本函数按 card.slug 兜底推导；配色从 themeOf(card) 下发（前端 themes.js 唯一真相源）。
 * 工作台必须自己配置，不能只靠异步嵌入的 CardView——否则加载慢时转发走全局兜底。
 */
// 分享截图指纹：影响分享图外观的字段快照。持有者工作台按它判断「变了才重截」，
// 消费方（含访客公开页）按 fp 匹配才取用截图，过期截图绝不使用（回落服务端重绘图）
export function shareShotFp(card = {}) {
  return [
    card.slug, card.template, card.theme, card.accent, card.name, card.name_en,
    card.title, card.department, card.company, (card.tags || []).join('|'),
    card.avatar, card.logo, card.qr_fg, card.qr_bg, card.qr_style ? JSON.stringify(card.qr_style) : ''
  ].map(v => String(v ?? '')).join('~').replace(/\s+/g, ' ').slice(0, 200)
}

export function setCardShare(api, card, link, shareImage) {
  const target = link || card?.url || ''
  const title = `${card?.name || card?.name_en || '名片'}的名片`
  // 微信转发面板顶部显示的是 document.title，必须与分享卡片标题一致为「某某的名片」，
  // 否则即使 JS-SDK 标题配对了，面板顶部仍是站点默认标题「MCard 电子名片」。
  if (typeof document !== 'undefined' && document.title !== title) document.title = title
  // 服务端身份卡图：调用方未显式传时按 slug 推导公开地址（动态域名，不写死）；
  // 带上当前主题配色，让分享图与名片页顶部那块区域观感一致（换主题自动换图）。
  const t = themeOf(card)
  const pal = `bg=${encodeURIComponent(t.surface)}&fg=${encodeURIComponent(t.text)}&mu=${encodeURIComponent(t.muted)}&ac=${encodeURIComponent(t.accent)}`
  const base = shareImage || (card?.slug ? `/api/cards/public/${encodeURIComponent(card.slug)}/share.png` : '')
  const cardShot = base && /\/share\.png($|\?)/.test(base) ? `${base}${base.includes('?') ? '&' : '?'}${pal}` : base
  // 所见即所得（2026-11-29 定稿）：名片本人的真实截图（share_shot）指纹匹配时最优先——
  // 与当前模板一模一样；过期/缺失回落服务端重绘 share.png，再落 LOGO/头像/分享池
  const fp = shareShotFp(card || {})
  const shotFresh = card?.share_shot && card?.share_shot_fp === fp
  const realShot = shotFresh
    ? `${absoluteMediaUrl(card.share_shot)}${String(card.share_shot).includes('?') ? '&' : '?'}v=${fp.slice(-8)}`
    : ''
  return setupWechatShare(api, {
    title,
    // 微信网页收藏/转发卡描述：简介 → 公司简介 → 姓名+职位+公司，与服务端 SEO 注入同口径；
    // 全空时也不允许把页面 meta description 清空（收藏里没描述的根因）
    desc: String(card?.bio || card?.company_intro || [card?.name, card?.title, card?.company].filter(Boolean).join(' ') || '').slice(0, 120),
    link: target,
    // 真实截图 → 身份卡重绘图 → 名片头部图代理 → 项目 LOGO → 分享池。
    // 头部图走同源 /avatar.png 代理（logo||avatar，服务端统一转 PNG）：库里的原始头像多为 webp，
    // 会被 cardImage 滤掉且微信收藏 og 抓图也解析不出（收藏没图根因），代理图两端都稳。
    imgCandidates: [
      realShot,
      absoluteMediaUrl(cardShot),
      card?.slug ? `${window.location.origin}/api/cards/public/${encodeURIComponent(card.slug)}/avatar.png` : '',
      absoluteMediaUrl(siteConfig.site_logo)
    ]
  })
}

// ── 全局默认分享兜底 ──────────────────────────────────────────────
// 页面未显式配置卡片时，路由切换 900ms 后用素材池随机配一张默认卡片：
// link 走 cleanShareLink（干净 + /me 落公开集市），保证任何页面转发出去都能被访客直接打开。
let defaultShareTimer = null
export function scheduleDefaultShare(api) {
  customShareSet = false
  if (defaultShareTimer) clearTimeout(defaultShareTimer)
  defaultShareTimer = setTimeout(() => {
    defaultShareTimer = null
    if (customShareSet) return
    // 名片公开页 /c/:slug 与工作台 /me 有专属卡片配置（setCardShare + 服务端 og 注入），
    // 池兜底在这两个场景只会有害：页面配置稍慢就被抢跑成「池文案 + 无图」卡（2026-11-29 实锤）。
    // 兜底失败时微信按 og meta 抓取，标题/分享图（身份卡图）照样有。
    const p = window.location.pathname
    if (/^\/c\/[^/]+/.test(p) || /^\/me(\/|$)/.test(p)) return
    setupWechatShare(api, { imgCandidates: [absoluteMediaUrl(siteConfig.site_logo)] }, { fromDefault: true })
      .catch(() => { /* 兜底失败保持微信默认行为 */ })
  }, 900)
}
