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
