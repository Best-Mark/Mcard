// 宣传页背景音乐库：管理后台上传/管理，C 端编辑器整页选用。
// 列表匿名可读（曲名/URL 都是公开资源，编辑器取用不做强制登录）；写操作一律 adminRequired。
const express = require('express')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const config = require('../config')
const db = require('../db')
const { ok, fail, wrap } = require('../utils/response')
const { adminRequired } = require('../utils/auth')
const { randomHex } = require('../utils/id')
const oss = require('../services/oss')

const ALLOW = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg'])
const MAX_MB = 10
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}-${randomHex(8)}${ALLOW.has(ext) ? ext : '.mp3'}`)
  }
})
const upload = multer({
  storage,
  limits: { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOW.has(path.extname(file.originalname).toLowerCase())) return cb(new Error('仅支持 mp3/wav/m4a/aac/ogg 音频'))
    cb(null, true)
  }
})

const router = express.Router()

router.get('/', wrap((_req, res) => {
  ok(res, db.prepare('SELECT id, name, url, size, built_in, created_at FROM h5_music ORDER BY built_in DESC, id DESC').all())
}))

router.post('/', adminRequired, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return fail(res, 400, '请选择音频文件')
  // 双写 OSS（成功用云 URL，失败降级本地 /uploads，与图片上传同口径）
  let url = `/uploads/${req.file.filename}`
  try {
    const cloud = await oss.putLocalFile(req.file.path, req.file.filename)
    if (cloud) url = cloud
  } catch { /* 降级本地 URL */ }
  // multer 按 latin1 解析 multipart 文件名，中文会乱码；重新按 utf8 解出原始文件名
  const originalBase = (() => {
    try { return path.basename(Buffer.from(String(req.file.originalname || ''), 'latin1').toString('utf8'), path.extname(req.file.originalname)) }
    catch { return '' }
  })()
  const name = String(req.body.name || originalBase || '背景音乐').trim().slice(0, 40) || '背景音乐'
  const info = db.prepare('INSERT INTO h5_music (name, url, size, built_in) VALUES (?, ?, ?, 0)').run(name, url, req.file.size)
  ok(res, { id: info.lastInsertRowid, name, url, size: req.file.size })
}))

// 改名：管理后台可随时修正曲目名称（url 不变，已选用该曲的宣传页不受影响）
router.put('/:id', adminRequired, wrap((req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 40)
  if (!name) return fail(res, 400, '请填写曲目名称')
  const row = db.prepare('SELECT id FROM h5_music WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '曲目不存在')
  db.prepare('UPDATE h5_music SET name = ? WHERE id = ?').run(name, row.id)
  ok(res, { id: row.id, name })
}))

// ---- 链接导入（2026-12-05）：粘贴音频直链直接转存；粘贴易启秀/MAKA 等页面链接则抓页提取音频地址后转存。
// 尽力而为：第三方平台页面结构/防盗链随时会变，提取失败给出可操作提示，绝不把临时签名链接直接入库
//（转存到自己的存储才长期可用）。抖音类短视频需解析接口+ffmpeg 抽轨，明确不支持。
const IMPORT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36'
const IMPORT_HTML_MAX = 3 * 1024 * 1024
const IMPORT_AUDIO_MAX = 10 * 1024 * 1024
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|aac|ogg)$/i

// SSRF 防护：只放行公网 http/https，拒绝内网/本机地址
function publicUrlOf(raw) {
  let u
  try { u = new URL(String(raw || '').trim()) } catch { throw new Error('链接格式不正确') }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('仅支持 http/https 链接')
  const h = u.hostname
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/i.test(h) || /^172\.(1[6-9]|2\d|3[01])\./i.test(h) || h === '::1' || h.endsWith('.internal') || h.endsWith('.local')) {
    throw new Error('不支持内网/本机地址')
  }
  return u
}

async function fetchBuffer(url, { referer, timeoutMs = 15000, maxBytes } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal, redirect: 'follow',
      headers: { 'User-Agent': IMPORT_UA, Accept: '*/*', ...(referer ? { Referer: referer } : {}) }
    })
    if (!res.ok) throw new Error(`目标返回 ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > maxBytes) throw new Error('文件超过大小上限')
    return { buf, contentType: String(res.headers.get('content-type') || '').toLowerCase() }
  } finally { clearTimeout(timer) }
}

// 音频魔数：内容类型/扩展名都不可信时的最后判据
function isAudioMagic(b) {
  if (!b || b.length < 12) return false
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return true // mp3 ID3
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return true        // mp3 MPEG frame
  if (b.toString('ascii', 0, 4) === 'RIFF') return true            // wav
  if (b.toString('ascii', 0, 4) === 'OggS') return true            // ogg
  if (b.toString('ascii', 4, 8) === 'ftyp') return true            // m4a/aac
  return false
}

// 从页面 HTML/内联 JS 里提取音频地址候选，按出现顺序最多 8 条：
// ① 带音频扩展名的地址（绝对/协议相对/JSON 转义/站内相对路径）
// ② 音频语义 JSON 字段的值（musicUrl/bgm/audio/voice 等）——很多平台下发的音乐地址不带扩展名，
//    这类候选下载后靠魔数校验把关，不是音频就跳过
function extractAudioCandidates(html, pageUrl) {
  const found = []
  const push = raw => {
    const s = String(raw || '').replace(/\\\//g, '/').trim()
    if (!s || !/^https?:\/\/|^\//i.test(s)) return
    if (found.some(x => x.raw === s) || found.length >= 8) return
    try {
      const href = new URL(s, pageUrl.href).href
      if (/^https?:/i.test(href)) found.push({ raw: s, href, pathname: new URL(href).pathname })
    } catch { /* 非法片段忽略 */ }
  }
  // 注意：字符集不放行引号/空白/括号，但放行反斜杠；锚点 (?:\\?/){2,3} 同时兼容
  // https://xx、//xx 与内嵌 JSON 转义形式 https:\/\/xx（push 时统一还原成正常 URL）
  const abs = /(?:https?:)?(?:\\?\/){2,3}[^"'\s<>{}()]+?\.(?:mp3|wav|m4a|aac|ogg)(?:\?[^"'\s<>{}()]*)?/gi
  const rel = /["'](\/[^"'\s<>{}]+?\.(?:mp3|wav|m4a|aac|ogg)(?:\?[^"'\s<>{}]*)?)["']/gi
  // 音频语义字段的 URL 值：平台把 BGM 藏在 JSON（如 {"musicUrl":"https://.../get?id=1"}）时也能抓到
  const keyed = /"(?:music(?:Url|_url|_src)?|bgm(?:Url|_url)?|audio(?:Url|_url|_src)?|voice(?:Url|_url)?|sound(?:Url|_url)?|src|url)"\s*:\s*"((?:https?:)?\\?\/{1,2}[^"']{10,300})"/gi
  let m
  while ((m = abs.exec(html)) && found.length < 8) push(m[0])
  while ((m = rel.exec(html)) && found.length < 8) push(m[1])
  while ((m = keyed.exec(html)) && found.length < 8) push(m[1])
  return found
}

async function saveImported(res, buf, pathname, providedName) {
  const ext = ((pathname.match(/\.(\w{3,5})(?:\?|#|$)/i) || [])[1] || 'mp3').toLowerCase()
  const filename = `${Date.now()}-${randomHex(8)}.${ALLOW.has('.' + ext) ? ext : 'mp3'}`
  const localPath = path.join(config.UPLOAD_DIR, filename)
  fs.writeFileSync(localPath, buf)
  let url = `/uploads/${filename}`
  try { const cloud = await oss.putLocalFile(localPath, filename); if (cloud) url = cloud } catch { /* 降级本地 */ }
  const base = (() => { try { return decodeURIComponent(path.basename(pathname, path.extname(pathname))) } catch { return '' } })()
  const name = (providedName || base || '网络导入').trim().slice(0, 40) || '网络导入'
  const info = db.prepare('INSERT INTO h5_music (name, url, size, built_in) VALUES (?, ?, ?, 0)').run(name, url, buf.length)
  ok(res, { id: info.lastInsertRowid, name, url, size: buf.length })
}

router.post('/import', adminRequired, wrap(async (req, res) => {
  let u
  try { u = publicUrlOf(req.body?.url) } catch (e) { return fail(res, 400, e.message) }
  if (/douyin|iesdouyin|kuaishou/i.test(u.hostname)) return fail(res, 400, '短视频平台暂不支持导入：请用音频直链或本地上传')
  const providedName = String(req.body?.name || '').trim().slice(0, 40)
  try {
    const first = await fetchBuffer(u.href, { maxBytes: IMPORT_HTML_MAX })
    const looksAudio = first.contentType.includes('audio') || AUDIO_EXT_RE.test(u.pathname)
    if (looksAudio) {
      // 直链模式：本身就是音频文件，校验魔数后直接转存
      if (!isAudioMagic(first.buf)) return fail(res, 422, '该地址不是有效音频（内容校验未通过），请确认直链正确')
      return await saveImported(res, first.buf, u.pathname, providedName)
    }
    // 页面模式：抓 HTML/内联 JS 提取音频候选，逐个尝试下载（带页面 Referer 过基础防盗链）
    const cands = extractAudioCandidates(first.buf.toString('utf8'), u)
    if (!cands.length) return fail(res, 422, '未能从该页面提取到音频：平台可能由脚本动态加载或结构已变化，请改用音频直链或本地上传')
    for (const c of cands.slice(0, 4)) {
      try {
        const dl = await fetchBuffer(c.href, { referer: u.origin + '/', maxBytes: IMPORT_AUDIO_MAX, timeoutMs: 10000 })
        if (dl.contentType.includes('audio') || AUDIO_EXT_RE.test(c.pathname) || isAudioMagic(dl.buf)) {
          return await saveImported(res, dl.buf, c.pathname, providedName)
        }
      } catch { /* 换下一个候选 */ }
    }
    return fail(res, 422, '页面里的音频地址下载失败（可能已过期或带防盗链），请改用音频直链或本地上传')
  } catch (e) {
    return fail(res, 422, `导入失败：${e.message || '目标不可达'}`)
  }
}))

router.delete('/:id', adminRequired, wrap(async (req, res) => {
  const row = db.prepare('SELECT * FROM h5_music WHERE id = ?').get(req.params.id)
  if (!row) return fail(res, 404, '曲目不存在')
  db.prepare('DELETE FROM h5_music WHERE id = ?').run(row.id)
  // 尽力清理源文件：本地直接删；OSS 按 URL 路径推导 key 尝试删，失败不影响记录删除（文件可在 OSS 文件管理页手动清）
  if (row.url.startsWith('/uploads/')) {
    try { fs.unlinkSync(path.join(config.UPLOAD_DIR, path.basename(row.url))) } catch { /* 文件可能已不存在 */ }
  } else if (/^https?:\/\//.test(row.url)) {
    try {
      const key = decodeURIComponent(new URL(row.url).pathname).replace(/^\//, '')
      await oss.remove(key)
    } catch { /* 尽力而为 */ }
  }
  ok(res, { deleted: row.id })
}))

// 上传错误统一 JSON 返回，避免 multer 默认 HTML 错误页
router.use((err, _req, res, _next) => res.status(400).json({ code: 400, msg: err.message || '上传失败' }))

module.exports = router
