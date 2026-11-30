/**
 * 本地算式验证码（人机验证）——参照 MShop utils/captcha.js 成熟做法移植。
 * 用途：发短信验证码前的人机校验（弹出式滑块/手填），纯内存实现，零第三方依赖。
 *
 * 防破解口径（与 MShop 一致）：
 * - 题面 SVG 只做轻微旋转/配色/干扰线（可读性优先），题面公式随响应下发（小程序等场景可直出文本）；
 * - H5 候选板由前端把候选数字画进随机渐变图，DOM 无明文数字，脚本需 OCR；
 * - 候选集乱序下发、不含答案位置；verifyCaptcha 一次性、错 5 次题作废。
 */
const crypto = require('crypto')

const captchaStore = new Map()
const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
const TTL = 3 * 60 * 1000        // 3 分钟有效
const MAX_TRIES = 5              // 同一题最多尝试 5 次，防爆破

// 定时清理过期验证码。unref：不阻塞脚本/测试进程退出（同 sms.js）
setInterval(() => {
  const now = Date.now()
  for (const [id, val] of captchaStore) {
    if (val.expireAt < now || val.tries >= MAX_TRIES) captchaStore.delete(id)
  }
}, 60 * 1000).unref()

/**
 * 生成一道算式验证码（加减法，答案为非负整数）。
 * 自绘 SVG（真数字+明符号，随机配色/±10° 旋转/淡干扰线）——不用 svg-captcha 的艺术字扭曲，
 * 用户照形状输字符永远错；明文算式本来随响应下发，图片扭曲无安全增益（MShop 实测教训）。
 * @returns {{ id: string, svg: string, text: string, options: string[] }}
 */
function createCaptcha() {
  let a = rand(2, 15)
  let b = rand(2, 15)
  const op = Math.random() < 0.5 ? '+' : '-'
  if (op === '-' && b > a) [a, b] = [b, a]
  const expr = `${a} ${op} ${b}`
  const answer = String(op === '+' ? a + b : a - b)

  const id = crypto.randomBytes(12).toString('hex')
  captchaStore.set(id, { answer, expireAt: Date.now() + TTL, tries: 0 })
  return { id, svg: renderExprSvg(expr), text: expr, options: buildOptions(Number(answer)) }
}

/**
 * 滑块式候选集：正确答案混进 5 个「关联」干扰项（±5 抖动、非负、去重），乱序下发。
 * 只给乱序集合、不给答案位置 —— 脚本拿到也得逐个试错（一次性、错一次题作废）。
 */
function buildOptions(answer) {
  const set = new Set([answer])
  let guard = 0
  while (set.size < 6 && guard++ < 100) {
    const v = answer + rand(-5, 5)
    if (v >= 0) set.add(v)
  }
  const arr = [...set].map(String)
  // Fisher-Yates 洗牌：正确答案不能总落在固定位置（首项/末项都是可被脚本利用的模式）
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** 自绘算式 SVG：每字符独立配色 + ±10° 旋转 + 2 条淡干扰曲线（全 ASCII，前端可安全 btoa） */
function renderExprSvg(expr, width = 200, height = 50) {
  const chars = expr.split('')
  const PALETTE = ['#2BB673', '#3B82F6', '#F59E0B', '#8B5CF6', '#EF4444', '#0EA5E9', '#14B8A6']
  const pad = 14
  const step = (width - pad * 2) / chars.length
  const baseline = height * 0.68

  const texts = chars.map((ch, i) => {
    const cx = pad + step * i + step / 2
    const rot = rand(-10, 10)
    const color = PALETTE[rand(0, PALETTE.length - 1)]
    const size = /\d/.test(ch) ? 30 : 26
    return `<text x="${cx.toFixed(1)}" y="${baseline}" text-anchor="middle" font-family="Verdana,Geneva,sans-serif" font-size="${size}" font-weight="700" fill="${color}" transform="rotate(${rot} ${cx.toFixed(1)} ${baseline})">${ch}</text>`
  }).join('')

  const noise = [0, 1].map((k) => {
    const y1 = height * (0.3 + 0.35 * k) + rand(-4, 4)
    const y2 = height * (0.35 + 0.3 * k) + rand(-4, 4)
    return `<path d="M0 ${y1.toFixed(1)} C ${width * 0.3} ${(y1 + rand(-10, 10)).toFixed(1)}, ${width * 0.7} ${(y2 + rand(-10, 10)).toFixed(1)}, ${width} ${y2.toFixed(1)}" stroke="#C8D6CF" stroke-width="1.2" fill="none" opacity="0.55"/>`
  }).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${noise}${texts}</svg>`
}

/**
 * 校验算式答案（一次性：通过即作废；错 5 次题作废）
 */
function verifyCaptcha(id, input) {
  if (!id || input === undefined || input === null || input === '') return false
  const item = captchaStore.get(id)
  if (!item) return false
  if (item.expireAt < Date.now()) {
    captchaStore.delete(id)
    return false
  }
  if (String(input).trim() === item.answer) {
    captchaStore.delete(id)
    return true
  }
  item.tries += 1
  if (item.tries >= MAX_TRIES) captchaStore.delete(id)
  return false
}

module.exports = { createCaptcha, verifyCaptcha }
