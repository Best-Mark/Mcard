// 图片上传归一化压缩：sharp 统一缩边 + 转主流格式 WebP，防止原图过大。
// 设计：
// - 栅格图（png/jpg/jpeg/webp/bmp/avif）→ 等比缩到 maxEdge（只缩不放）→ WebP(quality) → 落盘
// - GIF（可能动画）/ SVG（矢量、脚本风险）→ 不栅格化，原样保留
// - 压缩失败降级原图返回，绝不让上传失败（健壮性）
// - 返回供 upload 路由追加到响应：url 文件名由调用方生成，本服务只产出本地文件与元信息
const sharp = require('sharp')
const path = require('path')
const fs = require('fs')
const { randomHex } = require('../utils/id')
const config = require('../config')

const DEFAULT_MAX_EDGE = 1600
const DEFAULT_QUALITY = 82
const MAX_EDGE_LIMIT = 3000

function clampInt(v, fallback, min, max) {
  const n = Number(v)
  return Number.isFinite(n) && n >= min ? Math.min(max, Math.floor(n)) : fallback
}

// 判断是否需要栅格压缩：动画 GIF 与 SVG 原样保留
function needsRaster(ext) {
  const e = String(ext || '').toLowerCase()
  return ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.avif', '.tiff'].includes(e)
}

// keepFormat 场景（LOGO/分享图等给微信分享卡片、og 抓取方读取的图）保留的输出格式：
// WebP 部分微信端/抓取方整张不显示，必须保留 PNG/JPG 原格式
const KEEP_FORMAT_EXT = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg' }

// 仅裁「完全透明」的边缘：扫描 alpha 通道取非透明像素的最小包围盒（2026-11-29 用户定稿：上传自动丢透明边）。
// 只动透明像素——二维码白色静音区、照片边缘等不透明内容绝不会被误删（sharp.trim 会连白边一起裁，不能全量用）。
// 大图（>12MP）跳过扫描直接用原图，避免内存/耗时失控；任何失败静默降级原图，不影响上传主流程。
const TRIM_SCAN_PIXEL_LIMIT = 12e6
async function trimTransparentEdgesBuffer(inputPath) {
  try {
    const meta = await sharp(inputPath).metadata()
    if (!meta.hasAlpha || !meta.width || !meta.height) return null
    if (meta.width * meta.height > TRIM_SCAN_PIXEL_LIMIT) return null
    const { data, info } = await sharp(inputPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    let minX = info.width, minY = info.height, maxX = -1, maxY = -1
    for (let y = 0; y < info.height; y++) {
      const row = y * info.width * 4
      for (let x = 0; x < info.width; x++) {
        if (data[row + x * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < 0) return null
    if (minX === 0 && minY === 0 && maxX === info.width - 1 && maxY === info.height - 1) return null // 无边可裁
    return await sharp(inputPath)
      .extract({ left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 })
      .toBuffer()
  } catch { return null }
}

// 压缩本地文件，产出新路径。返回 { file, filename, width, height, format, size, originalSize, converted }
// file 为最终落盘的绝对路径；调用方负责上传入库/OSS 与响应 URL。
async function normalizeImage(inputPath, originalName, opts = {}) {
  const originalSize = fs.existsSync(inputPath) ? fs.statSync(inputPath).size : 0
  const ext = path.extname(originalName || inputPath).toLowerCase()
  if (!needsRaster(ext)) {
    return { file: inputPath, filename: path.basename(inputPath), width: 0, height: 0, format: ext.replace('.', ''), size: originalSize, originalSize, converted: false }
  }
  const maxEdge = clampInt(opts.maxEdge, DEFAULT_MAX_EDGE, 64, MAX_EDGE_LIMIT)
  const quality = clampInt(opts.quality, DEFAULT_QUALITY, 30, 95)
  const e = ext
  // 上传通用：自动丢弃四周完全透明的边，只留最大有效图像区域（2026-11-29 用户定稿）。
  // 仅动透明像素，二维码静音区/照片边缘等不透明内容零影响；失败降级原图。
  const trimmed = await trimTransparentEdgesBuffer(inputPath)
  const source = trimmed || inputPath
  // keepFormat：只缩边、保留原格式（PNG/JPG 原样输出，绝不转 WebP）——LOGO/分享图专用
  if (opts.keepFormat && KEEP_FORMAT_EXT[e]) {
    const format = KEEP_FORMAT_EXT[e]
    const filename = `${Date.now()}-${randomHex(8)}.${format === 'jpeg' ? 'jpg' : 'png'}`
    const outFile = path.join(config.UPLOAD_DIR, filename)
    try {
      let pipeline = sharp(source).rotate() // 兼容手机 EXIF 方向
      // trim=1：进一步裁掉四周与角落同色的纯色边（站点 LOGO 专用，透明边在上面已全量裁过）
      if (opts.trim) pipeline = pipeline.trim({ threshold: 10 })
      pipeline = pipeline.resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
      const info = format === 'png' ? await pipeline.png().toFile(outFile) : await pipeline.jpeg({ quality }).toFile(outFile)
      if (outFile !== inputPath && fs.existsSync(inputPath)) { try { fs.unlinkSync(inputPath) } catch {} }
      return {
        file: outFile, filename,
        width: info.width || 0, height: info.height || 0,
        format, size: info.size, originalSize, converted: true
      }
    } catch (err) {
      // 自愈降级：keepFormat 处理失败仍用原图，不让用户上传失败
      return { file: inputPath, filename: path.basename(inputPath), width: 0, height: 0, format: e.replace('.', ''), size: originalSize, originalSize, converted: false, error: err.message }
    }
  }
  const filename = `${Date.now()}-${randomHex(8)}.webp`
  const outFile = path.join(config.UPLOAD_DIR, filename)
  try {
    const meta = await sharp(inputPath, { failOn: 'error', limitInputPixels: 80e6 }).metadata()
    let pipeline = sharp(source)
      .rotate() // 兼容手机 EXIF 方向
    if (opts.trim) pipeline = pipeline.trim({ threshold: 10 })
    pipeline = pipeline
      .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 4 })
    const info = await pipeline.toFile(outFile)
    // 与原文件不同（多数情况）才删原图；极端同名不做删除
    if (outFile !== inputPath && fs.existsSync(inputPath)) { try { fs.unlinkSync(inputPath) } catch {} }
    return {
      file: outFile, filename,
      width: info.width || meta.width || 0, height: info.height || meta.height || 0,
      format: 'webp', size: info.size, originalSize, converted: true
    }
  } catch (e) {
    // 自愈降级：压缩失败仍用原图，不让用户上传失败
    return { file: inputPath, filename: path.basename(inputPath), width: 0, height: 0, format: ext.replace('.', ''), size: originalSize, originalSize, converted: false, error: e.message }
  }
}

// 独立裁边工具：把 inputPath 四周与角落同色的纯色/透明边裁掉，输出 PNG 到 outFile。
// 幂等：已无边可裁的图再跑一遍输出与原图一致内容。供启动自愈（现网站点 LOGO）与后续复用。
async function trimTransparentBorder(inputPath, outFile) {
  const info = await sharp(inputPath).trim({ threshold: 10 }).png().toFile(outFile)
  return { width: info.width, height: info.height, size: info.size }
}

module.exports = { normalizeImage, needsRaster, trimTransparentBorder }
