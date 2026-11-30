/**
 * 短信验证码工具（参照 MShop utils/sms.js 成熟做法移植，纯 Node 原生 https，无新依赖）
 * 配置唯一真相源 = utils/settings.js 的 smsConfig()（后台「配置中心→短信平台」）。
 * 验证码存进程内存（与 MShop 同款取舍）：5 分钟有效、一次性消费；重启清零对本场景可接受。
 */
const crypto = require('crypto')
const https = require('https')
const settings = require('./settings')

// 验证码存储 { phone: { code, sentAt, expireAt } }
const codeStore = new Map()
// 发送频控 { phone: { lastAt, day, dayCount } }（60s 窗口 + 每日上限，防短信轰炸）
const rateStore = new Map()
const RATE_WINDOW_MS = 60 * 1000
const DAILY_MAX = 10
const CODE_TTL_MS = 5 * 60 * 1000

// 清理过期条目（每分钟）。unref：不阻塞脚本/测试进程退出
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of codeStore) if (v.expireAt < now) codeStore.delete(k)
  for (const [k, v] of rateStore) if (v.day !== today() && now - v.lastAt > 24 * 60 * 60 * 1000) rateStore.delete(k)
}, 60000).unref()

function today(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000) // 按东八区计「每日」
  return d.toISOString().slice(0, 10)
}

// 60 秒窗口内是否已发过（不占配额的预检查）
function rateLimited(phone) {
  const r = rateStore.get(phone)
  if (r && Date.now() - r.lastAt < RATE_WINDOW_MS) {
    return Math.ceil((RATE_WINDOW_MS - (Date.now() - r.lastAt)) / 1000)
  }
  return 0
}

function hitQuota(phone) {
  const now = Date.now()
  const day = today(now)
  const r = rateStore.get(phone) || { lastAt: 0, day, dayCount: 0 }
  const sameDay = r.day === day // 先判同日再改 day，否则每日计数永不重置
  r.lastAt = now
  r.day = day
  r.dayCount = sameDay ? r.dayCount + 1 : 1
  rateStore.set(phone, r)
}

// 发送验证码：短信未启用/未配置、频控、上游失败都抛明确错误的 Error，由路由层透传给用户
async function sendCode(phone) {
  const cfg = settings.smsConfig()
  if (!cfg.enabled) throw new Error('短信服务未启用，请联系管理员在后台配置')
  if (!cfg.accessKeyId || !cfg.accessKeySecret || !cfg.signName || !cfg.templateCode) {
    throw new Error('短信服务配置不完整，请联系管理员检查后台「短信平台」设置')
  }
  const waitSec = rateLimited(phone)
  if (waitSec) throw new Error(`发送过于频繁，请 ${waitSec} 秒后再试`)
  const r = rateStore.get(phone)
  if (r && r.day === today() && r.dayCount >= DAILY_MAX) throw new Error('今日发送次数已达上限，请明天再试')

  const code = String(Math.floor(100000 + Math.random() * 900000))
  try {
    if (cfg.provider === 'tencent') await sendTencentSMS(cfg, phone, code)
    else await sendAliyunSMS(cfg, phone, code)
  } catch (err) {
    // 上游报错是给工程师看的：原始信息留服务端日志，用户侧翻译成行动指引
    const raw = String((err && err.message) || '')
    console.warn(`[sms] 发送失败(${cfg.provider}) phone=${phone}: ${raw}`)
    if (/天级流控|BUSINESS_LIMIT_CONTROL/i.test(raw)) throw new Error('今日短信发送次数已用完，请明天再试')
    if (/流控|频繁|isv.SMS_TEST|Frequency|Limit/i.test(raw)) throw new Error('发送过于频繁，请稍后再试')
    throw new Error('短信发送失败，请稍后再试')
  }
  hitQuota(phone)
  codeStore.set(phone, { code, sentAt: Date.now(), expireAt: Date.now() + CODE_TTL_MS })
  return { success: true }
}

// 校验验证码：一次性（成功即删），过期/不存在/不匹配都返回 false
function verifyCode(phone, code) {
  // 非生产环境万能码 888888（放 store 判断之前，本地不发真短信也能走通链路）
  if (process.env.NODE_ENV !== 'production' && String(code) === '888888') return true
  const item = codeStore.get(phone)
  if (!item) return false
  if (item.expireAt < Date.now()) { codeStore.delete(phone); return false }
  if (String(item.code) === String(code)) { codeStore.delete(phone); return true }
  return false
}

// ────────── 阿里云短信（签名算法与 MShop 一致） ──────────
function sendAliyunSMS(cfg, phone, code) {
  return new Promise((resolve, reject) => {
    const common = {
      Format: 'JSON',
      Version: '2017-05-25',
      AccessKeyId: cfg.accessKeyId,
      SignatureMethod: 'HMAC-SHA1',
      Timestamp: new Date().toISOString().replace(/\.\d{3}/, ''),
      SignatureVersion: '1.0',
      SignatureNonce: Math.random().toString(36).substring(2, 15),
      RegionId: 'cn-hangzhou',
      Action: 'SendSms',
      PhoneNumbers: phone,
      SignName: cfg.signName,
      TemplateCode: cfg.templateCode,
      TemplateParam: JSON.stringify({ code })
    }
    const sortedKeys = Object.keys(common).sort()
    const canonical = sortedKeys.map(k => `${encodeURIComponent(k)}=${encodeURIComponent(common[k])}`).join('&')
    const stringToSign = `GET&${encodeURIComponent('/')}&${encodeURIComponent(canonical)}`
    const signature = crypto.createHmac('sha1', cfg.accessKeySecret + '&').update(stringToSign).digest('base64')
    const url = `https://dysmsapi.aliyuncs.com/?${canonical}&Signature=${encodeURIComponent(signature)}`

    https.get(url, (res) => {
      let body = ''
      res.on('data', d => (body += d))
      res.on('end', () => {
        try {
          const result = JSON.parse(body)
          if (result.Code === 'OK') resolve(result)
          else reject(new Error(result.Message || '短信发送失败'))
        } catch { reject(new Error('短信服务异常')) }
      })
    }).on('error', reject)
  })
}

// ────────── 腾讯云短信（TC3-HMAC-SHA256 签名，与 MShop 一致） ──────────
function sendTencentSMS(cfg, phone, code) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      PhoneNumberSet: [`+86${phone}`],
      SmsSdkAppId: cfg.sdkAppId || '',
      SignName: cfg.signName,
      TemplateId: cfg.templateCode,
      TemplateParamSet: [code]
    })
    const timestamp = Math.floor(Date.now() / 1000)
    const date = new Date(timestamp * 1000).toISOString().split('T')[0]
    const service = 'sms'
    const host = 'sms.tencentcloudapi.com'
    const algorithm = 'TC3-HMAC-SHA256'
    const contentType = 'application/json; charset=utf-8'
    const hashedPayload = crypto.createHash('sha256').update(payload).digest('hex')
    const canonicalRequest = ['POST', '/', '', `content-type:${contentType}\nhost:${host}\n`, 'content-type;host', hashedPayload].join('\n')
    const credentialScope = `${date}/${service}/tc3_request`
    const hashedCanonicalRequest = crypto.createHash('sha256').update(canonicalRequest).digest('hex')
    const stringToSign = [algorithm, timestamp, credentialScope, hashedCanonicalRequest].join('\n')
    const secretDate = crypto.createHmac('sha256', `TC3${cfg.accessKeySecret}`).update(date).digest()
    const secretService = crypto.createHmac('sha256', secretDate).update(service).digest()
    const secretSigning = crypto.createHmac('sha256', secretService).update('tc3_request').digest()
    const signature = crypto.createHmac('sha256', secretSigning).update(stringToSign).digest('hex')
    const authorization = `${algorithm} Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=content-type;host, Signature=${signature}`

    const req = https.request({
      hostname: host, port: 443, path: '/', method: 'POST',
      headers: {
        'Content-Type': contentType,
        'Host': host,
        'X-TC-Action': 'SendSms',
        'X-TC-Version': '2021-01-11',
        'X-TC-Timestamp': String(timestamp),
        'X-TC-Region': cfg.region || 'ap-guangzhou',
        'Authorization': authorization
      }
    }, (res) => {
      let body = ''
      res.on('data', d => (body += d))
      res.on('end', () => {
        try {
          const result = JSON.parse(body)
          if (result.Response && result.Response.Error) reject(new Error(result.Response.Error.Message || '短信发送失败'))
          else resolve(result.Response)
        } catch { reject(new Error('短信服务异常')) }
      })
    })
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

module.exports = { sendCode, verifyCode, rateLimited, DAILY_MAX }
