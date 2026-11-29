const express = require('express')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const config = require('../config')
const { ok, fail, wrap } = require('../utils/response')
const { authRequired } = require('../utils/auth')
const { randomHex } = require('../utils/id')
const logoService = require('../services/logo')
const imageService = require('../services/image')
const oss = require('../services/oss')

const ALLOW = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'])
// 资料夹文档：放行常见文档 + 图片，坚决不放行 svg/html/js（脚本/钓鱼风险）
const ALLOW_DOC = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt'])
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}-${randomHex(8)}${ALLOW.has(ext) ? ext : '.png'}`)
  }
})
const upload = multer({
  storage,
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    if (!ALLOW.has(ext)) return cb(new Error('仅支持 png/jpg/jpeg/webp/gif/svg 图片'))
    cb(null, true)
  }
})

const router = express.Router()

// 本地落盘后尝试双写 OSS：成功返回云 URL，失败降级本地 URL（不拖垮上传）
async function publicUrlOf(file) {
  const local = `/uploads/${file.filename}`
  const cloud = await oss.putLocalFile(file.path, `uploads/${file.filename}`)
  return { url: cloud || local, name: file.originalname, size: file.size, storage: cloud ? 'oss' : 'local' }
}

router.post('/', authRequired, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return fail(res, 400, '请选择文件')
  // 归一化压缩：栅格图缩边转 WebP，动画 GIF/SVG 原样保留；失败降级原图。
  // keepFormat=1：只缩边、保留 PNG/JPG 原格式（LOGO/分享图给微信分享卡片读取，转 WebP 可能整张不显示）。
  const n = await imageService.normalizeImage(req.file.path, req.file.originalname, {
    maxEdge: req.body.maxEdge, quality: req.body.quality,
    keepFormat: req.body.keepFormat === '1' || req.body.keepFormat === 'true',
    // trim=1：裁掉四周透明/纯色边（仅站点 LOGO 这类标志图用；二维码绝不能传，静音区会被裁掉）
    trim: req.body.trim === '1' || req.body.trim === 'true'
  })
  const out = await publicUrlOf({ path: n.file, filename: n.filename, size: n.size, originalname: req.file.originalname })
  ok(res, {
    ...out,
    width: n.width, height: n.height, format: n.format,
    originalSize: n.originalSize, converted: n.converted
  })
}))

// 资料夹文档上传：保留原始扩展名，放行 pdf/office/图片，拒 svg/html 等可执行内容
const docStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}-${randomHex(8)}${ALLOW_DOC.has(ext) ? ext : '.bin'}`)
  }
})
const docUpload = multer({
  storage: docStorage,
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    if (!ALLOW_DOC.has(ext)) return cb(new Error('仅支持 PDF / Word / Excel / PPT / 图片 / TXT'))
    cb(null, true)
  }
})
router.post('/doc', authRequired, docUpload.single('file'), wrap(async (req, res) => {
  if (!req.file) return fail(res, 400, '请选择文件')
  ok(res, await publicUrlOf(req.file))
}))

// LOGO 上传：自动去底并输出透明 PNG，原图保留供再次调参
router.post('/logo', authRequired, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return fail(res, 400, '请选择 LOGO 文件')
  try {
    const result = await logoService.processLogo(req.file.path, {
      mode: req.body.mode || 'auto',
      tolerance: req.body.tolerance
    })
    const ext = path.extname(req.file.filename).toLowerCase()
    const originalUrl = ext === '.svg' ? result.url : `/uploads/${req.file.filename}`
    // SVG 原稿不对外提供，避免脚本风险
    if (ext === '.svg') fs.unlinkSync(req.file.path)
    ok(res, { originalUrl, name: req.file.originalname, size: req.file.size, ...result })
  } catch (e) {
    fail(res, 400, `LOGO 处理失败：${e.message || '图片无法识别'}`)
  }
}))

// 基于已上传原图重新处理，不需要重新选择文件
router.post('/logo/process', authRequired, wrap(async (req, res) => {
  const source = logoService.localPath(req.body?.sourceUrl)
  if (!source) return fail(res, 400, '原图不存在或地址不合法')
  try {
    const result = await logoService.processLogo(source, { mode: req.body.mode, tolerance: req.body.tolerance })
    ok(res, result)
  } catch (e) {
    fail(res, 400, `LOGO 处理失败：${e.message || '图片无法识别'}`)
  }
}))

// 上传错误统一 JSON 返回，避免 multer 默认 HTML 错误页
router.use((err, _req, res, _next) => res.status(400).json({ code: 400, msg: err.message || '上传失败' }))

module.exports = router
module.exports.upload = upload
module.exports.publicUrlOf = publicUrlOf
