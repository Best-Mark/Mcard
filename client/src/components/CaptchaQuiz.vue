<template>
  <!-- 弹出式本地算式验证码（发短信前的人机校验，参照 MShop AuthCaptcha 滑块交互）。
       点「发送验证码」时由父组件调 ensureVerified() 拉起，页面不留常驻占位。 -->
  <div v-if="quizOpen" class="cq-mask" @click.self="cancelQuiz">
    <div class="cq-box" role="dialog" aria-label="安全验证">
      <div class="cq-head">
        <span class="cq-title">请完成安全验证</span>
        <span class="cq-expr">{{ quizText }} = ?</span>
        <button class="cq-close" aria-label="关闭" @click="cancelQuiz">✕</button>
      </div>
      <!-- 候选板：随机渐变图为底、候选数字画进图里（DOM 无明文数字，脚本需 OCR）。
           高亮框随滑块移动对齐哪个格子就选哪个；点板子换一题，点格子直接提交。 -->
      <div
        v-if="quizOptions.length"
        class="cq-board"
        :style="boardBg ? { backgroundImage: boardBg } : null"
        :title="loading ? '加载中…' : '看不清？点击换一题'"
        role="button"
        aria-label="候选结果图板，看不清请点击换一题"
        @click="refresh"
      >
        <span v-if="loading" class="cq-board-loading">加载中…</span>
        <template v-else>
          <span
            v-for="(n, i) in quizOptions" :key="i"
            class="cq-cell" :class="{ on: i === pickIndex }"
            role="button"
            :aria-label="`选择第 ${i + 1} 个候选结果`"
            @click.stop="pickAndConfirm(i)"
          ></span>
        </template>
      </div>
      <!-- 滑块拖动条：候选集服务端乱序下发（含正确答案但前端不知道是哪个），松手即提交。 -->
      <div v-if="hasTrack" class="cq-track-wrap">
        <div class="cq-track" :class="{ 'is-dragging': dragging }">
          <span class="cq-fill" :style="{ width: handlePos }"></span>
          <span class="cq-handle" :style="{ left: handlePos }"></span>
          <span class="cq-tip">按住滑块拖动，选对结果后松手</span>
          <!-- 透明原生 range 接管全部手势（自绘 div 在各家 WebView 上拖动表现不一，交回平台）。
               松手判定不用 change（部分浏览器拖动中持续派发会反复吸附），统一 pointerup/touchend。 -->
          <input
            class="cq-range"
            type="range"
            min="0"
            :max="maxPick"
            step="0.01"
            :value="quizPick"
            aria-label="滑动选择正确的结果"
            @input="quizPick = Number($event.target.value)"
            @pointerdown="dragging = true"
            @pointerup="onRangeRelease"
            @pointercancel="dragging = false"
            @touchend="onRangeRelease"
            @touchcancel="dragging = false"
            @keyup="onRangeRelease"
          />
        </div>
      </div>
      <!-- 兜底：候选没拿到时退化成手填输入框（能用比好看重要，退化形态必须存在） -->
      <div v-else-if="!loading" class="cq-fallback">
        <input v-model.trim="answer" class="input" inputmode="numeric" maxlength="4" placeholder="填算式结果，如 17" @keyup.enter="confirmQuiz" />
        <button class="btn btn-primary" :disabled="!answer" @click="confirmQuiz">确定</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import api from '../api'

// 弹层状态：quizPick<0 = 「未选择」（弹窗一打开就亮第一格会被误认为已选好）
const quizOpen = ref(false)
const quizOptions = ref([])
const quizPick = ref(-1)
const quizText = ref('')
const boardBg = ref('')
const loading = ref(false)
const dragging = ref(false)
const captchaId = ref('')
const answer = ref('')
let quizResolve = null

const maxPick = computed(() => Math.max(quizOptions.value.length - 1, 0))
// 候选少于 2 个就没有「选」的意义，退化成手填输入框
const hasTrack = computed(() => quizOptions.value.length >= 2)
const pickIndex = computed(() => {
  const raw = Number(quizPick.value)
  if (!Number.isFinite(raw) || raw < 0) return -1
  return Math.min(Math.round(raw), Math.max(quizOptions.value.length - 1, 0))
})
// 把手中心位置：留出半个把手余量，保证 0 档与末档时把手完整落在轨道内
const handlePos = computed(() => {
  const n = Math.max(quizOptions.value.length - 1, 1)
  const r = Math.min(Math.max((Number(quizPick.value) || 0) / n, 0), 1)
  return `calc(22px + (100% - 44px) * ${r.toFixed(4)})`
})

function lockBody(lock) {
  document.body.style.overflow = lock ? 'hidden' : ''
}

/**
 * 弹出验证层，等用户完成。
 * @returns {Promise<{captcha_id:string,captcha_code:string}|null>} 完成返回载荷；取消/拉不到题返回 null
 */
async function ensureVerified() {
  if (quizOpen.value) return null // 已在弹：复用这次等待，别叠层
  answer.value = ''
  if (!captchaId.value) await refresh()
  if (!captchaId.value) return null // 拉不到题：交给调用方提示，浮层不弹
  quizPick.value = -1
  quizOpen.value = true
  lockBody(true)
  return new Promise((resolve) => { quizResolve = resolve })
}

// 收起弹层并兑现结果 —— 取消也必须兑现，漏掉就是调用方一直悬着
function settle(payload) {
  quizOpen.value = false
  lockBody(false)
  const r = quizResolve
  quizResolve = null
  if (r) r(payload)
}

function confirmQuiz() {
  if (hasTrack.value) {
    // 未拖动过不许通过：滑块停在起手位松手不算作答（「第一个恰好对」点一下就过，验证失去意义）
    if (quizPick.value < 0) return
    quizPick.value = pickIndex.value // 松手吸附到最近档，把手与高亮框停同一位置
  }
  const picked = hasTrack.value ? quizOptions.value[pickIndex.value] : answer.value
  if (picked === undefined || picked === '') { settle(null); return } // 拿不到值也必须兑现，不能无声挂住
  const id = captchaId.value
  captchaId.value = '' // 题目已用，防止下一次误用旧 id
  settle({ captcha_id: id, captcha_code: String(picked) })
}

function onRangeRelease() {
  dragging.value = false
  if (!quizResolve) return // 已结算：同一手势常给多个结束信号，忽略重复进入
  confirmQuiz()
}
function cancelQuiz() { settle(null) }
// 直接点候选格：明确的点选动作，选中即提交，不必非拖一次滑块
function pickAndConfirm(i) { quizPick.value = i; confirmQuiz() }

async function refresh() {
  loading.value = true
  try {
    const { data } = await api.get('/api/auth/captcha')
    const d = data?.data || {}
    if (!d.id) throw new Error('empty')
    captchaId.value = d.id
    answer.value = ''
    quizOptions.value = Array.isArray(d.options) ? d.options : []
    quizText.value = d.text || ''
    boardBg.value = randomBoardBg(quizOptions.value)
  } catch {
    answer.value = ''
  } finally { loading.value = false }
}

/**
 * 生成候选板背景：随机深色渐变 + 干扰曲线，候选数字直接画进图里（描边细线不填充，抗 OCR）。
 * 数字沿横向按候选数等分排布，与 .cq-cell 均分位置一一对齐（等分关系不能动）。
 */
function randomBoardBg(options) {
  const W = 340
  const H = 96
  const h1 = Math.floor(Math.random() * 360)
  const h2 = (h1 + 60 + Math.floor(Math.random() * 120)) % 360
  const n = Math.max((options || []).length, 1)
  const texts = (options || [])
    .map((v, i) => {
      const s = String(v).replace(/[^\d]/g, '')
      if (!s) return ''
      const x = ((i + 0.5) / n) * W
      const cy = H / 2 + (Math.random() * 16 - 8)
      const size = 20 + Math.floor(Math.random() * 7)
      const rot = (Math.random() * 20 - 10).toFixed(1)
      // 斜势 6~16 度：skewX 相对坐标原点，先 translate 到字中心、斜完再平移回来
      const tan = Math.tan(((6 + Math.random() * 10) * Math.PI) / 180).toFixed(3)
      const len = s.length
      const rx = size * (0.30 + 0.22 * len + Math.random() * 0.10)
      const ry = size * (0.50 + Math.random() * 0.10)
      const ex = (Math.random() * 5 - 2.5).toFixed(1)
      const ey = (Math.random() * 6 - 3).toFixed(1)
      const hue = Math.floor(Math.random() * 360)
      const dash = `${9 + Math.floor(Math.random() * 7)} ${5 + Math.floor(Math.random() * 5)}`
      const sw = (0.9 + Math.random() * 0.7).toFixed(2)
      return `<g transform='rotate(${rot} ${x.toFixed(1)} ${cy.toFixed(1)}) translate(${x.toFixed(1)} ${cy.toFixed(1)}) matrix(1,0,${-tan},1,0,0) translate(${(-x).toFixed(1)} ${(-cy).toFixed(1)})'>`
        + `<ellipse cx='${(x + Number(ex)).toFixed(1)}' cy='${(cy + Number(ey)).toFixed(1)}' rx='${rx.toFixed(1)}' ry='${ry.toFixed(1)}' fill='none' stroke='hsl(${hue},40%,74%)' stroke-width='${sw}' stroke-opacity='0.75' stroke-dasharray='${dash}'/>`
        + `<text x='${x.toFixed(1)}' y='${cy.toFixed(1)}' text-anchor='middle' dominant-baseline='central' font-family='Times New Roman,Georgia,serif' font-style='italic' font-size='${size}' font-weight='600' fill='none' stroke='hsl(${hue},60%,92%)' stroke-width='${sw}' stroke-opacity='0.95' stroke-linejoin='round' stroke-linecap='round'>${s}</text>`
        + '</g>'
    })
    .join('')
  const curve = (y) => `M0 ${y} Q ${W / 4} ${(Math.random() * H).toFixed(0)} ${W / 2} ${(Math.random() * H).toFixed(0)} T ${W} ${(Math.random() * H).toFixed(0)}`
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${h1},42%,36%)'/><stop offset='1' stop-color='hsl(${h2},48%,28%)'/></linearGradient></defs><rect width='${W}' height='${H}' fill='url(#g)'/><path d='${curve(20)}' stroke='rgba(255,255,255,0.16)' stroke-width='2' fill='none'/><path d='${curve(60)}' stroke='rgba(255,255,255,0.12)' stroke-width='2' fill='none'/><path d='${curve(80)}' stroke='rgba(0,0,0,0.14)' stroke-width='2' fill='none'/>${texts}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

defineExpose({ ensureVerified, refresh })
</script>

<style scoped>
/* 遮罩/弹层层级：高于全局 tabbar(110) 与 BottomSheet(121/9999)，本弹层是临时最高层 */
.cq-mask {
  position: fixed;
  top: 0; right: 0; bottom: 0; left: 0;
  background: rgba(15, 23, 42, .5);
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.cq-box {
  width: 340px;
  max-width: 88vw;
  background: #fff;
  border-radius: 16px;
  box-shadow: 0 12px 40px rgba(15, 23, 42, .25);
  padding: 18px 16px 16px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  z-index: 201;
}
.cq-head { display: flex; align-items: center; justify-content: space-between; width: 100%; }
.cq-title { font-size: 16px; font-weight: 700; color: var(--text, #0f172a); }
.cq-expr { font-size: 17px; font-weight: 800; color: var(--primary, #2563eb); white-space: nowrap; }
.cq-close { font-size: 18px; color: #94a3b8; padding: 4px 8px; }
/* 候选板：高度与生成 SVG 的 H 一致；background-size 线性拉伸，等分数字不与格子错位 */
.cq-board {
  position: relative;
  display: flex;
  align-items: stretch;
  width: 100%;
  height: 96px;
  border-radius: 12px;
  background-color: #37504a;
  background-size: 100% 100%;
  background-repeat: no-repeat;
  overflow: hidden;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.cq-cell {
  flex: 1;
  margin: 10px 4px;
  border: 2px solid transparent;
  border-radius: 10px;
  background: rgba(255, 255, 255, .08);
  cursor: pointer;
  transition: border-color .12s, background .12s;
}
.cq-cell.on { border-color: #fff; background: rgba(255, 255, 255, .22); box-shadow: 0 0 0 2px rgba(37, 99, 235, .55) inset; }
.cq-cell:active { transform: scale(.96); }
.cq-board-loading {
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, .85);
  font-size: 13px;
}
/* 滑块轨道：视觉元素一律 pointer-events:none 让路给透明 range（MShop 踩坑固化） */
.cq-track-wrap { width: 100%; }
.cq-track {
  position: relative;
  width: 100%;
  height: 44px;
  border-radius: 10px;
  background: #eef2f7;
  overflow: hidden;
  cursor: pointer;
  touch-action: none;
  -webkit-tap-highlight-color: transparent;
}
.cq-track, .cq-track * { touch-action: none; }
.cq-fill {
  position: absolute;
  top: 0; bottom: 0; left: 0;
  background: var(--primary, #2563eb);
  opacity: .25;
}
.cq-handle {
  position: absolute;
  top: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--line, #f3f5f9);
  box-shadow: 0 2px 8px rgba(15, 23, 42, .16);
  color: #cbd5e1;
  font-size: 16px;
  z-index: 2;
  box-sizing: border-box;
  touch-action: none;
}
.cq-handle::after { content: '\2794'; }
/* 拖动中 1:1 跟手（无过渡），松手吸附才启用缓动 */
.cq-fill, .cq-handle { transition: left .18s cubic-bezier(.22, .61, .36, 1), width .18s cubic-bezier(.22, .61, .36, 1); }
.cq-track.is-dragging .cq-fill, .cq-track.is-dragging .cq-handle { transition: none; }
.cq-fill, .cq-handle, .cq-tip { pointer-events: none; }
.cq-track { pointer-events: none; }
/* 透明原生 range：接收全部手势；thumb 尺寸必须与自绘把手一致（44px），位置公式才吻合 */
.cq-range {
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  width: 100%;
  height: 44px;
  margin: 0;
  padding: 0;
  pointer-events: auto;
  /* 0.01 而非 0：部分内核对 opacity:0 元素做合成层优化后间歇跳过 hit-testing（「一开始就拖不动」） */
  opacity: .01;
  background: transparent;
  -webkit-appearance: none;
  appearance: none;
  cursor: pointer;
  z-index: 3;
}
.cq-range::-webkit-slider-thumb { -webkit-appearance: none; width: 44px; height: 44px; border: 0; }
.cq-range::-moz-range-thumb { width: 44px; height: 44px; border: 0; background: transparent; }
.cq-tip {
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: #94a3b8;
  z-index: 1;
}
/* 兜底手填形态 */
.cq-fallback { display: flex; gap: 8px; }
.cq-fallback .input { flex: 1; min-width: 0; }
</style>
