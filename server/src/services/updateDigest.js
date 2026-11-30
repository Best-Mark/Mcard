// 名片资料变更提醒日汇总（2026-11-30 用户定稿「不要过于频繁」）：
// 编辑不再实时推送（notify.recordCardUpdate 只记账），本任务在 0 点后把前一天的
// 汇总一次性发出——关注者一天最多收到一条「名片有更新」。
// 每 10 分钟巡检一次「历史日」账目：过了 0 点第一轮即发；宕机/重启后补跑同样命中，不漏发。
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
