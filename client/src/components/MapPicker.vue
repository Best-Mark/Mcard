<template>
  <!-- 自包含底部弹层（SMARTBNB CityPicker 同款）：可半屏/全屏拖拽切换，头部 取消|中心地名|确定 -->
  <div v-if="show" class="mp-mask" @click.self="cancel">
    <div class="mp-sheet" :class="{ 'is-full': sheetFull }">
      <div class="mp-grab" @pointerdown.prevent="onGrabDown">
        <span class="mp-grab-bar"></span>
        <svg class="mp-grab-arrow" :class="{ up: sheetFull }" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
      </div>
      <div class="mp-head">
        <button class="mp-head-cancel" @click="cancel">取消</button>
        <div class="mp-head-center">
          <b>{{ centerLabel || '地图选点' }}</b>
          <span>拖动地图或搜索地点调整位置</span>
        </div>
        <button class="mp-head-ok" :disabled="loading" @click="useHere">确定</button>
      </div>
      <div class="mp-map-wrap">
        <div ref="mapEl" class="mp-map"></div>
        <!-- 选点指针固定在地图正中心：绿色定位标（去高德所有标识，纯自绘） -->
        <div class="mp-cross" aria-hidden="true">
          <svg width="34" height="42" viewBox="0 0 24 28">
            <path d="M12 1C5.9 1 1 5.9 1 12c0 8.5 11 15 11 15s11-6.5 11-15C23 5.9 18.1 1 12 1z" fill="#22c55e" stroke="#fff" stroke-width="1.6"/>
            <circle cx="12" cy="12" r="4" fill="#fff"/>
          </svg>
        </div>
        <!-- 左下角悬浮「当前位置」定位钮：永远实时重取当前实际位置（不是回到历史原点/出发点） -->
        <button class="mp-locate" :disabled="loading || locating" title="重新定位到当前实际位置" @click="backToCurrent">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4">
            <circle cx="12" cy="12" r="10.5" />
            <line x1="12" y1="1.5" x2="12" y2="9" />
            <line x1="12" y1="15" x2="12" y2="22.5" />
            <line x1="1.5" y1="12" x2="9" y2="12" />
            <line x1="15" y1="12" x2="22.5" y2="12" />
            <line x1="10.5" y1="4.5" x2="13.5" y2="4.5" />
            <line x1="4.5" y1="10.5" x2="4.5" y2="13.5" />
            <line x1="19.5" y1="10.5" x2="19.5" y2="13.5" />
            <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
          </svg>
          <span>{{ locating ? '定位中…' : '当前位置' }}</span>
        </button>
      </div>
      <div class="mp-body">
        <!-- 搜索框固定不随列表滚动（用户定稿）：列表在下方独立滚动区 -->
        <div class="mp-search-row">
          <div class="mp-input-wrap">
            <input
              v-model="query"
              class="input mp-search"
              placeholder="搜索地点"
              autocomplete="off"
              @input="onInput"
              @keyup.enter="onEnter"
              @focus="onFocus"
            />
          </div>
        </div>
        <div class="mp-list">
        <!-- 默认附近 POI（SMARTBNB 同款）：未输入关键词时列出地图中心周边地点（全类目、按距离升序），点选即飞过去 -->
        <div v-if="!query.trim() && nearbyList.length" class="mp-poi-list">
          <div class="mp-sg-header">{{ suggestCityLabel }} · 附近地点</div>
          <button
            v-for="(p, i) in nearbyList"
            :key="'n' + i"
            class="mp-poi-item"
            @mousedown.prevent="pickSuggestion(p)"
            @touchstart.prevent="pickSuggestion(p)"
          >
            <span class="mp-poi-ico">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
              </svg>
            </span>
            <span class="mp-poi-info">
              <span class="mp-poi-name">{{ p.name }}</span>
              <span class="mp-poi-sub">{{ [p.type, p.district || p.address].filter(Boolean).join(' · ') }}</span>
            </span>
            <span v-if="p.distance != null" class="mp-poi-dist">{{ fmtPoiDist(p.distance) }}</span>
          </button>
        </div>
        <div v-else-if="!query.trim() && nearbyLoading" class="mp-poi-loading">正在找附近地点…</div>
        <!-- POI 列表（SMARTBNB CityPicker 同款）：城市偏置内搜索、按离当前地图中心距离升序；点建议飞过去，坐标以「确定」的地图中心为准 -->
        <div v-if="suggestOpen && suggestions.length" class="mp-poi-list">
          <div class="mp-sg-header">{{ suggestCityLabel }} · {{ query.trim() || '搜索结果' }}</div>
          <button
            v-for="(p, i) in suggestions"
            :key="i"
            class="mp-poi-item"
            @mousedown.prevent="pickSuggestion(p)"
            @touchstart.prevent="pickSuggestion(p)"
          >
            <span class="mp-poi-ico">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
              </svg>
            </span>
            <span class="mp-poi-info">
              <span class="mp-poi-name">{{ p.name }}</span>
              <span class="mp-poi-sub">{{ [p.type, p.district || p.address].filter(Boolean).join(' · ') }}</span>
            </span>
            <span v-if="p.distance != null" class="mp-poi-dist">{{ fmtPoiDist(p.distance) }}</span>
          </button>
        </div>
        <div v-else-if="suggestOpen && searching" class="mp-poi-loading">搜索中…</div>
        <div v-if="centerHint" class="mp-center small">{{ centerHint }}</div>
        <div v-if="error" class="mp-error small">{{ error }}</div>
        <div class="mp-safe"></div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import api from '../api'
import { getCurrentPosition } from '../utils/geo'

// 地图选点（H5，自包含底部弹层）——参照 smart-bnb 的成熟做法：
// ① 底图用高德瓦片（国内可达，实测 OSM tile.openstreetmap.org 在国内超时导致空白灰底）；页面不出现任何高德标识（无 attribution/LOGO）；
// ② 高德瓦片是 GCJ-02，与名片存库口径一致，全链路不再做 WGS84↔GCJ02 转换；
// ③ 初始中心：已有坐标 > 按已填地区正解 > 当前定位 > 中国中心占位（绝不写死北京）；
// ④ 地址输入走后端 /api/geo/poi/search（高德 place/text，key 不下发前端）做联想，限定城市+按离地图中心距离升序，点击飞到该点；
// ⑤ 弹层半屏（62vh）↔ 全屏（94vh）可拖拽/点把手切换，拖动地图时把手以上的地图区自动让出空间。
const props = defineProps({
  show: { type: Boolean, default: true }, // 由父级 v-if 控制挂载；取消/点遮罩时 emit('update:show', false)
  lat: { type: Number, default: null }, // 初始地图中心（当前选点，便于微调）
  lng: { type: Number, default: null },
  city: { type: String, default: '' }, // 当前城市（POI 联想的城市偏置；Market 传城市名，编辑类调用方用 region 兜底）
  region: { type: String, default: '' } // 已填省市区文本，用于无坐标时推导中心
})
const emit = defineEmits(['confirm', 'close', 'update:show'])

const mapEl = ref(null)
const query = ref('')
const searching = ref(false)
const loading = ref(true)
const locating = ref(false)
const error = ref('')
const centerHint = ref('')
const suggestions = ref([])
const suggestOpen = ref(false)
const centerLabel = ref('') // 中心点实时地名（城市 · 区），拖动后防抖逆编码
const sheetFull = ref(false) // 半屏 ↔ 全屏
let map = null
let L = null
let touched = false    // 用户是否拖动/搜索/点过 POI（未定位不允许确认）
let startReady = false // 初始中心是否可信（来自已存坐标或定位/正解）
let suggestTimer = null
let suggestSeq = 0     // 联想请求序号，防竞态（旧响应不得覆盖新结果）
let rtTimer = null
let rtSeq = 0          // 中心点逆编码序号，防竞态

const CHINA_CENTER = { lat: 35.8617, lng: 104.1954, zoom: 4 }

// 弹层高度切换：把手拖拽（±24px 阈值）或点按切换
function toggleSheet() { sheetFull.value = !sheetFull.value }
// 半屏↔全屏切换后必须重算地图尺寸（Leaflet 不感知容器高度动画），
// 否则瓦片停在旧尺寸、下方留一片深底，搜索框看起来「沉」在地图外
watch(sheetFull, () => {
  setTimeout(() => { map?.invalidateSize() }, 300)
})
let grabStartY = 0
function onGrabDown(e) {
  grabStartY = e.clientY
  window.addEventListener('pointermove', onGrabMove)
  window.addEventListener('pointerup', onGrabUp)
}
function onGrabMove(e) {
  const dy = e.clientY - grabStartY
  if (dy < -24) { sheetFull.value = true; endGrab() }
  else if (dy > 24) { sheetFull.value = false; endGrab() }
}
function onGrabUp(e) {
  if (Math.abs(e.clientY - grabStartY) <= 6) toggleSheet()
  endGrab()
}
function endGrab() {
  window.removeEventListener('pointermove', onGrabMove)
  window.removeEventListener('pointerup', onGrabUp)
}

function cancel() { emit('update:show', false); emit('close') }

// 「当前位置」钮：永远实时重取当前实际位置（GPS/降级链），不回到历史原点/出发点。
// 定位成功即视为可信起点（startReady），可直接「确定」；失败保持原状并提示。
async function backToCurrent() {
  if (!map || locating.value) return
  locating.value = true
  error.value = ''
  try {
    const pos = await Promise.race([
      getCurrentPosition({ forceRefresh: true, timeout: 8000 }),
      new Promise(resolve => setTimeout(() => resolve(null), 9000))
    ])
    if (pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lng)) {
      map.flyTo([pos.lat, pos.lng], 15, { duration: 0.5 })
      touched = false
      startReady = true
      centerHint.value = '已回到当前实际位置，可拖动微调后点「确定」'
      closeSuggest()
      scheduleCenterLabel() // 逆编码实际位置：头部地名与 POI 偏置城市跟随（人在哪城市，POI 就是哪城市）
      scheduleNearby()
    } else {
      error.value = '定位失败，请检查定位权限，或直接拖动地图选点'
    }
  } catch {
    error.value = '定位失败，请检查定位权限，或直接拖动地图选点'
  } finally {
    locating.value = false
  }
}

async function resolveStartCenter() {
  // 1) 已填省市区优先：用户前面选了地区，选点就必须按地区进来（而不是沿用名片里可能错误的旧坐标）
  const region = String(props.region || '').trim()
  if (region) {
    try {
      const { data } = await api.get('/api/geo/geocode', { params: { address: region }, timeout: 5000 })
      const g = data?.data
      if (g && Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lng))) {
        return { lat: Number(g.lat), lng: Number(g.lng), zoom: 15, hint: `已按「${region}」定位，请拖动微调`, fromSaved: false }
      }
    } catch { /* 正解失败退回已有坐标 */ }
  }
  // 2) 已有坐标（库里 GCJ-02，高德瓦片同坐标系，直接用）：地图即原点，无需说明行
  if (Number.isFinite(props.lat) && Number.isFinite(props.lng)) {
    return { lat: props.lat, lng: props.lng, zoom: 15, hint: '', fromSaved: true }
  }
  // 3) 当前定位（geo.js 四级降级，统一 GCJ-02，带超时兜底）
  try {
    const pos = await Promise.race([
      getCurrentPosition({ timeout: 3500 }),
      new Promise(resolve => setTimeout(() => resolve(null), 4000))
    ])
    if (pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lng)) {
      return { lat: pos.lat, lng: pos.lng, zoom: 14, hint: '已按当前定位，可拖动微调', fromSaved: false }
    }
  } catch { /* 定位失败走中国中心占位 */ }
  // 4) 都没有 → 中国中心占位，强制提示
  return { ...CHINA_CENTER, hint: '未定位到具体城市：请搜索地址或拖动地图到实际位置，再点「确定」', fromSaved: false }
}

async function initMap() {
  loading.value = true; error.value = ''; centerHint.value = ''
  touched = false
  startReady = false
  const start = await resolveStartCenter()
  startReady = !!start.fromSaved || /已按/.test(start.hint || '')
  centerHint.value = start.hint
  try {
    map = L.map(mapEl.value, { zoomControl: false, attributionControl: false }).setView([start.lat, start.lng], start.zoom)
    // 高德矢量瓦片（GCJ-02，国内稳定）：style=8 为标准路网图；不挂任何 attribution/LOGO 控件
    L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
      subdomains: ['1', '2', '3', '4'],
      maxZoom: 18
    }).addTo(map)
    map.on('dragend', () => { touched = true; centerHint.value = ''; closeSuggest(); scheduleCenterLabel(); scheduleNearby() })
    resolveCenterLabel()
    scheduleNearby(150) // 打开即出附近地点（SMARTBNB 同款）
    loading.value = false
  } catch (e) {
    error.value = '地图加载失败，请检查网络'
    loading.value = false
  }
}

// 中心点实时地名（头部标题 + 地图上的区县胶囊同源）：拖动后 500ms 防抖逆编码
function scheduleCenterLabel() {
  clearTimeout(rtTimer)
  rtTimer = setTimeout(resolveCenterLabel, 500)
}
async function resolveCenterLabel() {
  const c = map?.getCenter()
  if (!c || !Number.isFinite(c.lat)) return
  const seq = ++rtSeq
  try {
    const { data } = await api.get('/api/geo/reverse-geocode', { params: { lat: c.lat, lng: c.lng }, timeout: 5000 })
    if (seq !== rtSeq) return // 过期响应丢弃
    const a = data?.data
    if (!a) return
    const city = String(a.city || '').replace(/市$/, '')
    if (a.city) activeCity.value = a.city // POI 偏置城市跟随地图所见
    centerLabel.value = [city, a.district].filter(Boolean).join(' · ') || centerLabel.value
  } catch { /* 逆编码不可用：保留当前标题 */ }
}

function useHere() {
  if (!map) return
  if (!touched && !startReady) {
    error.value = '请先把地图拖动到你的实际位置（或搜索地址）再点「确定」，否则会存入错误的默认位置'
    return
  }
  const c = map.getCenter()
  // 高德瓦片 = GCJ-02，与名片库/小程序定位一致，直接存
  emit('confirm', { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) })
}

// ---------- POI 联想 ----------
function closeSuggest() { suggestOpen.value = false; suggestions.value = [] }

// 「当前城市」跟随地图实际所见：初始=父级传入城市；回到实际位置/拖到别的城市后，随中心点逆编码自动切换，
// POI 联想永远在「地图当前所在城市」里搜（用户口径：人在哪城市，POI 就是哪城市）。
const activeCity = ref('')
// 城市偏置标签与偏置值：地图所见城市优先，兜底父级传入；省/市/区/街复合文本（region）不传 city 参数避免干扰
const suggestCityLabel = computed(() => {
  const raw = activeCity.value || props.city || String(props.region || '').split(/[/、·]/)[0] || ''
  return String(raw).replace(/市$/, '') || '周边'
})
const suggestCityHint = computed(() => {
  if (activeCity.value) return activeCity.value
  if (/[/、·]/.test(props.region)) return '' // 复合文本不做城市偏置
  return props.city || props.region || ''
})

function onFocus() {
  if (suggestions.value.length) suggestOpen.value = true
}

function onInput() {
  clearTimeout(suggestTimer)
  const q = query.value.trim()
  if (!q) { closeSuggest(); return }
  error.value = ''
  const seq = ++suggestSeq
  suggestTimer = setTimeout(async () => {
    searching.value = true
    suggestOpen.value = true
    try {
      // 联想限定城市 + 按离当前地图中心距离升序（服务端 location+sortrule=distance，distance 为高德算的米数）
      const c = map?.getCenter()
      const near = (c && Number.isFinite(c.lat)) ? { lat: c.lat, lng: c.lng } : null
      const { data } = await api.get('/api/geo/poi/search', {
        params: {
          keyword: q,
          city: suggestCityHint.value,
          ...(near ? { lat: near.lat, lng: near.lng } : {})
        },
        timeout: 5000
      })
      if (seq !== suggestSeq) return // 过期响应丢弃
      suggestions.value = data?.data?.list || []
      // 输入关键词出结果即自动切全屏（用户定稿）：给搜索列表足够展示空间
      if (suggestions.value.length) sheetFull.value = true
      if (!suggestions.value.length) error.value = '未找到相关地点，可直接拖动地图选点'
    } catch {
      if (seq !== suggestSeq) return
      suggestions.value = []
      error.value = '搜索服务暂不可用，请直接拖动地图选点'
    } finally {
      if (seq === suggestSeq) searching.value = false
    }
  }, 350) // 350ms 防抖，参照 smart-bnb
}

function onEnter() {
  clearTimeout(suggestTimer)
  if (suggestions.value.length) pickSuggestion(suggestions.value[0])
}

function pickSuggestion(p) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return
  closeSuggest()
  query.value = '' // 选中后清空搜索词，回到「附近地点」默认列表（中心已飞到所选地点）
  touched = true
  centerHint.value = ''
  error.value = ''
  map?.flyTo([p.lat, p.lng], 16, { duration: 0.6 })
  scheduleCenterLabel()
  scheduleNearby()
}

function fmtPoiDist(m) {
  if (m == null) return ''
  return m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`
}

// ---------- 默认附近 POI（SMARTBNB 同款）----------
// 未输入关键词时列出地图中心 1km 内全类目地点（place/around，按距离升序）；
// 打开弹窗、拖动地图、回到实际位置后自动刷新，让「附近」始终是地图当前所在处。
const nearbyList = ref([])
const nearbyLoading = ref(false)
let nearbyTimer = null
let nearbySeq = 0
function scheduleNearby(delay = 700) {
  clearTimeout(nearbyTimer)
  nearbyTimer = setTimeout(loadNearby, delay) // 与拖动防抖错峰，避免拖一次打两套接口
}
async function loadNearby() {
  const c = map?.getCenter()
  if (!c || !Number.isFinite(c.lat)) return
  const seq = ++nearbySeq
  nearbyLoading.value = true
  try {
    const { data } = await api.get('/api/geo/poi/nearby', { params: { lat: c.lat, lng: c.lng, radius: 1000 }, timeout: 5000 })
    if (seq !== nearbySeq) return // 过期响应丢弃
    nearbyList.value = data?.data?.list || []
  } catch {
    if (seq !== nearbySeq) return
    nearbyList.value = [] // 拉不到就近静默隐藏，不阻塞选点主流程
  } finally {
    if (seq === nearbySeq) nearbyLoading.value = false
  }
}

onMounted(async () => {
  // 弹层打开期间锁 body 滚动（上拖不带动背后页面）；关闭即组件卸载自动恢复
  document.body.style.overflow = 'hidden'
  // 动态引入 leaflet：只在用户打开地图选点时加载，不进编辑页首屏包
  try {
    L = (await import('leaflet')).default
    await import('leaflet/dist/leaflet.css')
    await initMap()
  } catch {
    error.value = '地图组件加载失败，请稍后重试'
    loading.value = false
  }
})
onBeforeUnmount(() => {
  clearTimeout(suggestTimer)
  clearTimeout(rtTimer)
  endGrab()
  document.body.style.overflow = ''
  if (map) { map.remove(); map = null }
})
</script>

<style scoped>
/* 遮罩：四边定位（老 X5/iOS 不认 inset 简写） */
.mp-mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; background: rgba(15,23,42,.45); z-index: 9999; display: flex; align-items: flex-end; justify-content: center; }
/* 底部弹层：半屏 62vh ↔ 全屏 94vh，把手拖拽/点按切换；宽屏限宽 560px 居中 */
.mp-sheet { width: 100%; max-width: 560px; margin: 0 auto; background: var(--bg-card, #fff); border-radius: 16px 16px 0 0; height: 62vh; transition: height .25s ease; display: flex; flex-direction: column; overflow: hidden; overscroll-behavior: contain; }
.mp-sheet.is-full { height: 94vh; }
.mp-grab { padding: 9px 0 2px; display: flex; flex-direction: column; align-items: center; gap: 1px; cursor: grab; touch-action: none; flex-shrink: 0; }
.mp-grab-bar { width: 40px; height: 4px; border-radius: 999px; background: #d1d5db; }
.mp-grab-arrow { color: #9ca3af; transition: transform .2s ease; }
.mp-grab-arrow.up { transform: rotate(180deg); }
/* 头部：取消 | 中心地名 | 确定（绿色实心，SMARTBNB 同款） */
.mp-head { display: flex; align-items: center; gap: 8px; padding: 6px 14px 10px; flex-shrink: 0; }
.mp-head-cancel { font-size: 14px; color: #6b7280; background: transparent; border: 0; padding: 6px 2px; }
.mp-head-center { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 1px; }
.mp-head-center b { font-size: 15px; color: #111827; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.mp-head-center span { font-size: 10px; color: #9ca3af; }
.mp-head-ok { flex-shrink: 0; background: #22c55e; color: #fff; border: 0; border-radius: 999px; padding: 7px 18px; font-size: 14px; font-weight: 600; }
.mp-head-ok:disabled { opacity: .5; }
/* 地图区：定高（半屏 40vh / 全屏 46vh），跟随弹层顶部起落——
   展开全屏时搜索区紧贴地图下沿一起上移，多出的空间全部给下方列表（用户定稿） */
.mp-map-wrap { flex: 0 0 auto; height: 40vh; position: relative; background: #111827; }
.mp-sheet.is-full .mp-map-wrap { height: 46vh; }
.mp-map { position: absolute; top: 0; right: 0; bottom: 0; left: 0; background: #111827; }
.mp-map :deep(.leaflet-control-attribution) { display: none; }
/* 中心绿色定位标：针尖对准地图正中心 */
.mp-cross { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -100%); pointer-events: none; z-index: 500; filter: drop-shadow(0 2px 4px rgba(0,0,0,.35)); }
/* 当前位置钮：地图左下角悬浮（纯图标 + 白字阴影，无按钮框） */
.mp-locate { position: absolute; left: 12px; bottom: 16px; z-index: 500; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 0; border: 0; background: transparent; color: #22c55e; cursor: pointer; }
.mp-locate:disabled { opacity: .5; }
.mp-locate span { font-size: 10px; line-height: 1; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.6); white-space: nowrap; }
/* 下半区：搜索框固定 + 列表独立滚动（上拖带动被 contain 拦住） */
.mp-body { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 10px 14px 0; }
.mp-search-row { display: flex; gap: 8px; flex-shrink: 0; }
.mp-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.mp-input-wrap { position: relative; flex: 1; min-width: 0; }
.mp-search { width: 100%; }
/* POI 列表（SMARTBNB CityPicker 同款）：分区灰头 + 图标 + 名称/副题 + 右侧距离 */
.mp-poi-list { margin-top: 10px; }
.mp-sg-header { font-size: 11px; color: #9ca3af; font-weight: 500; letter-spacing: .5px; padding: 4px 0 8px; border-bottom: 1px solid #f0f0f0; }
.mp-poi-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px 0; text-align: left; border-bottom: 1px solid #f5f5f5; }
.mp-poi-item:active { background: #f9fafb; }
.mp-poi-ico { width: 32px; height: 32px; border-radius: 8px; background: #f3f4f6; color: #6b7280; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.mp-poi-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mp-poi-name { font-size: 14px; font-weight: 500; color: #1f2937; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.mp-poi-sub { font-size: 12px; color: #9ca3af; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.mp-poi-dist { font-size: 12px; color: #6b7280; flex-shrink: 0; }
.mp-poi-loading { padding: 10px 0; font-size: 12px; color: var(--muted, #6b7688); }
.mp-center { margin-top: 8px; padding: 6px 9px; border-radius: 8px; background: #eff6ff; color: #2563eb; line-height: 1.5; }
.mp-error { margin-top: 8px; color: #b45309; }
.mp-safe { height: calc(14px); height: calc(14px + env(safe-area-inset-bottom)); }
</style>
