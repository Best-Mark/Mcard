// 全面邀请唯一真相源（H5）：任何分享出口都用 withInvite() 处理链接，自动带上当前用户的邀请码。
// 全平台登录用户都有邀请码（2026-11-28 邀请返时长面向全平台；/api/promo/my-code 登录即发码，
// 未登录回空码），分享即邀请、归因后给邀请人返套餐时长（现金佣金仍只给推广员，口径在服务端）。
// 铁律：① invite 参数名全端统一（后端 bindInvite 收 invite）；② 已带码的链接不覆盖（防转发时把上游码洗掉）；
// ③ 取码失败静默降级为不带码，绝不阻塞分享主流程；④ 每次登录/码变化要刷新缓存（clearInviteCache）。
import api from '../api'

let inviteCode = null       // null=未取；''=确认无码（未登录/网络异常）
let inviteDays = 0          // 邀请返时长天数（后台可配），随取码一起下发
let fetching = null

export function clearInviteCache() { inviteCode = null; inviteDays = 0; fetching = null }

export async function loadMyInviteCode() {
  if (inviteCode !== null) return inviteCode
  if (fetching) return fetching
  fetching = (async () => {
    try {
      // X-Silent-Auth：取码失败静默降级为空码（调用方有 catch），401 拦截器看到该头不跳登录页。
      // 本接口在每页分享兜底链路都会被匿名调用，绝不能因为 401 把访客踢去登录（2026-11-26 实锤）。
      const { data } = await api.get('/api/promo/my-code', { headers: { 'X-Silent-Auth': '1' } })
      inviteCode = String(data?.data?.inviteCode || '')
      inviteDays = Math.max(0, Math.floor(Number(data?.data?.inviteDays) || 0))
    } catch { inviteCode = '' } // 未登录/网络异常一律空码，不打扰用户
    finally { fetching = null }
    return inviteCode
  })()
  return fetching
}

// 邀请返时长天数：确保取码请求已完成后读取（同一次请求下发）。
export async function loadMyInviteDays() {
  if (inviteCode === null) await loadMyInviteCode()
  return inviteDays
}

// 给分享链接拼上当前用户邀请码；异步取码完成前先返回原链（不阻塞分享），
// 取到后由调用方在下次配置分享时自动生效（wx-share 每次路由都重设卡片）。
export async function withInviteAsync(raw) {
  const code = await loadMyInviteCode()
  return withInvite(raw, code)
}

export function withInvite(raw, code = inviteCode) {
  const url = String(raw || '')
  if (!code || !url) return url
  try {
    const u = new URL(url, window.location.origin)
    if (u.searchParams.has('invite')) return url // 已带码（含上游转发）不覆盖
    u.searchParams.set('invite', code)
    return u.toString()
  } catch { return url }
}

// 供 wx-share 同步使用：命中缓存直接拼；未命中返回原链并异步预热，下次分享即带码。
export function withInviteCached(raw) {
  if (inviteCode === null) { loadMyInviteCode().catch(() => {}) }
  return withInvite(raw)
}
