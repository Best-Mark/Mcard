// 名片资料变更提醒汇总（2026-11-30 用户定稿「不要过于频繁」）：
// 编辑不再实时推送（notify.recordCardUpdate 只记账），本任务每 10 分钟巡检一次，
// 到期（跨天，或账龄满后台配置小时数 notify_update_digest_hours，默认 24）即冲账发送。
// 宕机/重启后补跑同样命中到期账目，不漏发。
const notify = require('./notify')

let timer = null

function flushDueDigest() {
  try {
    const r = notify.flushCardUpdateDigest()
    if (r.batches) console.log(`[UpdateDigest] 已发送 ${r.sent} 条（${r.batches} 张名片的日汇总）`)
  } catch (e) {
    console.error('[UpdateDigest]', e.message)
  }
}

function startUpdateDigestLoop() {
  if (timer) return
  timer = setInterval(flushDueDigest, 10 * 60 * 1000)
  timer.unref()
  setTimeout(flushDueDigest, 30 * 1000).unref() // 启动 30 秒后先冲一轮，兜住停机期间积压的账
}

module.exports = { flushDueDigest, startUpdateDigestLoop }
