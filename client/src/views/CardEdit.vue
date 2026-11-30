<template>
  <div class="page">
    <!-- 2026-11-27 用户定稿：分类切换这一行就是「编辑资料」行、放在页面最上面；
         它上面的说明文案、蓝色「所见即所得」提示条都没有必要，全部去掉。
         返回 / 菜单 / 预览压到同一行两端，功能一个不丢。 -->
    <header class="topbar edit-topbar">
      <button class="back-btn" @click="finish" aria-label="返回并保存">‹</button>
      <nav class="edit-nav edit-nav-top">
        <button v-for="(s, i) in sections" :key="s.key" :class="{ on: active === s.key, dirty: dirtySections[s.key] }" @click="goSection(i)">
          <span class="nav-ico">{{ s.icon }}</span>
          <span class="nav-label">{{ s.label }}</span>
          <span v-if="dirtySections[s.key]" class="nav-dirty" title="有未保存修改"></span>
          <span v-else-if="s.done" class="nav-done">✓</span>
        </button>
      </nav>
      <button class="nav-menu-btn" aria-label="菜单" @click="toggleDrawer"><i class="menu-glyph"></i></button>
      <button class="btn btn-sm btn-ghost preview-toggle" @click="showPreview = true">预览</button>
    </header>

    <div class="container wide" style="margin-top:12px">
      <div v-if="loadError" class="card card-pad" style="margin-bottom:14px;border-color:#fecaca;background:#fef2f2">
        <b style="color:#b91c1c">名片资料加载失败</b>
        <p class="small muted" style="margin:6px 0 12px">{{ loadError }}。为避免覆盖已有资料，保存已临时禁用。</p>
        <button class="btn btn-sm btn-primary" :disabled="loading" @click="loadCard">重新加载</button>
      </div>

      <div class="edit-layout">
        <div class="edit-content">
          <!-- 名片信息 -->
          <div v-show="active === 'identity'" class="card card-pad" id="focus-identity">
            <div class="section-title" style="margin-top:0">名片信息</div>

            <div class="identity-block">
              <div class="block-title">🏢 公司 / 品牌 LOGO</div>
              <div class="field">
                <!-- LOGO 独立上传（2026-11-26 用户定，不走素材库）：点缩略图从底部弹出上传面板，保留自动去背景 -->
                <div class="logo-row">
                  <button type="button" class="logo-thumb-btn" title="点击上传替换 LOGO" aria-label="更换公司 LOGO" @click="logoOpen = true">
                    <img v-if="form.logo" :src="form.logo" alt="当前 LOGO" />
                    <span v-else class="logo-thumb-empty">+</span>
                  </button>
                  <span class="small muted logo-hint">{{ form.logo ? '当前 LOGO · 点击图片可替换' : '点击图片上传 LOGO（自动去背景）' }}</span>
                </div>
              </div>
            </div>

            <!-- 封面图（选填，2026-11-29）：集市列表封面卡形态——设置后列表里以顶部通栏大图展示；
                 走素材库弹窗（ImageField 点图即换口径），保存接口本就接受 cards.cover -->
            <div class="identity-block divided">
              <div class="block-title">🖼 封面图（选填）</div>
              <ImageField v-model="form.cover" label="集市封面大图（建议横图）" />
              <p class="small muted" style="margin:8px 0 0">设置后你的名片在集市列表里会以顶部通栏大图的样式优先展示。</p>
            </div>

            <!-- 名片头像入口已移除：名片视觉主体是上面的 LOGO，账户头像在个人中心单独管；
                 cards.avatar 字段保留（存量数据与分享缩略图兜底仍会读），不再在这里暴露编辑项。 -->
            <div class="identity-block divided">
              <div class="block-title">✎ 姓名与职位</div>
            <div class="grid2">
              <div class="field"><label>姓名 *</label><input v-model="form.name" class="input" maxlength="30" /></div>
              <div class="field"><label>英文名（选填）</label><input v-model="form.name_en" class="input" maxlength="40" /></div>
              <div class="field"><label>职位</label><input v-model="form.title" class="input" maxlength="40" /></div>
              <div class="field"><label>公司</label><input v-model="form.company" class="input" maxlength="60" /></div>
              <div class="field"><label>部门</label><input v-model="form.department" class="input" maxlength="40" /></div>
            </div>
            </div>
            <div class="section-foot"><span class="save-state">修改即时反映到右侧预览 · 自动保存仅用于持久化</span></div>
          </div>

          <!-- 标签简介：标签放在上面（用户 2026-11-25 定稿） -->
          <div v-show="active === 'bio'" class="card card-pad" id="focus-bio">
            <div class="section-title" style="margin-top:0">标签简介</div>
            <p class="small muted" style="margin-bottom:12px">先用几个标签让人一眼记住你，再用简介补充说明。</p>
            <div class="field"><label>标签（逗号分隔，最多 8 个）</label><input v-model="tagsText" class="input" maxlength="200" placeholder="品牌顾问, 设计, 马拉松" /></div>
            <!-- 简介只留一个字段 bio：用户反馈两个简介（个人/公司）让人混淆。存量 company_intro 在 loadCard 归一回 bio。 -->
            <div class="field"><label>简介</label><textarea v-model="form.bio" class="textarea" maxlength="1000" placeholder="一句话介绍自己或公司业务，展示在名片「简介」区块，并写入通讯录备注"></textarea></div>
            <div class="section-foot"><span class="save-state">修改即时反映到右侧预览 · 自动保存仅用于持久化</span></div>
          </div>

          <!-- ③ 联系方式 -->
          <div v-show="active === 'contact'" class="card card-pad" id="focus-contact">
            <div class="section-title" style="margin-top:0">联系方式</div>
            <div class="grid2">
              <div class="field"><label>手机号</label><input v-model="form.mobile" class="input" inputmode="tel" maxlength="30" /></div>
              <div class="field"><label>座机</label><input v-model="form.phone" class="input" inputmode="tel" maxlength="30" placeholder="带区号，如 0755-88886666" /></div>
              <div class="field"><label>邮箱</label><input v-model="form.email" class="input" type="email" maxlength="80" /></div>
              <div class="field"><label>微信号</label><input v-model="form.wechat" class="input" maxlength="40" /></div>
              <div class="field"><label>支付宝账号</label><input v-model="form.alipay" class="input" maxlength="64" /></div>
              <div class="field"><label>WhatsApp</label><input v-model="form.whatsapp" class="input" maxlength="30" /></div>
            </div>
            <!-- 收款码：上传微信/支付宝收款码，名片收款页双码分立——
                 微信码内容=微信收款链接、支付宝码内容=支付宝付款链接，各自 App 扫码直接唤起支付。 -->
            <div class="identity-block divided">
              <div class="block-title">💳 收款码（选填）</div>
              <div class="grid2">
                <ImageField v-model="form.wechat_pay_qr" label="微信收款码" :library="false" />
                <ImageField v-model="form.alipay_pay_qr" label="支付宝收款码" :library="false" />
              </div>
              <p class="small muted" style="margin:8px 0 0">上传微信 / 支付宝「收付款 → 收款」里的收款码截图，保存时会自动核对是不是收款码、有没有放对位置。名片收款页分别生成微信收款码和支付宝收款码：微信扫微信码、支付宝扫支付宝码，扫码直接打开付款界面。点名片右上角二维码，「收款码」里可查看和保存。</p>
            </div>
            <div class="field">
              <label>所在地区 <span class="muted small">（省 / 市 / 区 / 街道，可选到任意一级；定位用于导航与集市距离）</span></label>
              <div class="locate-row">
                <button class="region-path region-path-btn small" :disabled="loading" @click="openRegion">{{ regionPath || '点击选择地区' }} ⌄</button>
                <span v-if="positionSource" class="badge small" :class="qualityClass">{{ sourceLabel }}</span>
                <button class="btn btn-sm btn-ghost" :disabled="geoBusy || loading" @click="autoLocateAddress">{{ geoBusy ? '定位中…' : '◎ 自动定位' }}</button>
                <button class="btn btn-sm btn-ghost" @click="mapOpen = true">🗺 地图选点</button>
              </div>
            </div>
            <div class="field"><label>地址（用于一键导航）</label><input v-model="form.address" class="input" maxlength="120" placeholder="街道门牌，越详细导航越准" /></div>
            <div class="field"><label>门牌 / 楼层补充</label><input v-model="form.address_detail" class="input" maxlength="80" /></div>
            <div class="section-foot"><span class="save-state">修改即时反映到右侧预览 · 自动保存仅用于持久化</span></div>
          </div>

          <!-- 名片集市已独立为 /me/card/market 设计页（2026-11-25 用户定稿），不再放资料表单 -->

          <!-- 更多信息 -->
          <div v-show="active === 'links'" class="card card-pad" id="focus-links">
            <div class="section-title" style="margin-top:0">更多信息</div>
            <p class="small muted" style="margin-bottom:10px">网址可不带 http(s):// 前缀（名片上展示时自动补上）。公司主页/店铺在名片上供查看与复制，不直接跳转；更多链接可点开直达。</p>
            <div class="grid2">
              <div class="field"><label>公司主页 URL</label><input v-model="form.website" class="input" maxlength="200" placeholder="www.example.com" /></div>
              <div class="field"><label>店铺 URL</label><input v-model="form.shop_url" class="input" maxlength="200" placeholder="www.taobao.com / shop.example.com" /></div>
            </div>
            <div v-for="(l, i) in form.links" :key="i" class="link-row">
              <input v-model="l.label" class="input" maxlength="40" placeholder="标题，如 我的作品集" />
              <input v-model="l.url" class="input" maxlength="200" placeholder="www.example.com" />
              <button class="btn btn-sm btn-danger" @click="form.links.splice(i, 1)">删</button>
            </div>
            <button class="btn btn-sm btn-ghost" @click="form.links.push({ label: '', url: '' })">+ 添加链接</button>
            <div class="section-foot"><span class="save-state">修改即时反映到右侧预览 · 自动保存仅用于持久化</span></div>
          </div>

          <!-- 公司相册：独立上传（2026-11-26 用户定，不走素材库）；访客点开进全屏看图 -->
          <div v-show="active === 'materials'" class="card card-pad" id="focus-materials">
            <div class="section-title" style="margin-top:0">公司相册</div>
            <p class="small muted" style="margin-bottom:12px">直接上传图片，自动压缩转 WebP（最长边 1600px，GIF 保留动画），访客点开进全屏浏览。{{ planActive ? `最多 ${GALLERY_MAX} 张。` : `免费版最多 ${FREE_GALLERY_MAX} 张，开通套餐解锁更多。` }}</p>
            <div class="gallery-count small muted">已上传 {{ galleryUrls.length }} / {{ planActive ? GALLERY_MAX : FREE_GALLERY_MAX }} 张</div>
            <!-- 上传入口收进网格：与缩略图同尺寸的「＋」占位格（对齐小程序公司相册口径），
                 点整格触发选图；满 20 张占位格自动消失，上传中显示状态且不可再点。 -->
            <div class="gallery-edit-grid">
              <div v-for="(url, i) in galleryUrls" :key="url" class="gallery-edit-cell">
                <img :src="url" :alt="'相册图片 ' + (i + 1)" loading="lazy" />
                <button class="gallery-edit-del" aria-label="移除此图" @click="removeGalleryImage(url)">✕</button>
              </div>
              <label v-if="galleryRoom > 0" class="gallery-edit-add" :class="{ disabled: galleryUploading }" :aria-label="galleryUploading ? '图片上传中' : '上传图片'" @click="onGalleryAddClick">
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple :disabled="galleryUploading || galleryAtFreeLimit" @change="onGalleryUpload" />
                <span class="gallery-add-plus">{{ galleryUploading ? '…' : '＋' }}</span>
                <span v-if="galleryUploading" class="gallery-add-text">上传中</span>
              </label>
            </div>
            <div class="section-foot"><span class="save-state">修改即时反映到右侧预览 · 自动保存仅用于持久化</span></div>
          </div>


          <div class="done-bar">
            <span class="small muted">{{ autoSaveText }}</span>
            <div class="done-actions">
              <!-- 外观/集市从导航移出、由 /me 直达（sectionIndex=-1），此时不显示上下项 -->
              <template v-if="sectionIndex >= 0">
                <button v-if="sectionIndex > 0" class="btn btn-sm btn-ghost" @click="goSection(sectionIndex - 1)">‹ 上一项</button>
                <button v-if="sectionIndex < sections.length - 1" class="btn btn-sm btn-ghost" @click="goSection(sectionIndex + 1)">下一项 ›</button>
              </template>
              <button class="btn btn-sm btn-finish" :disabled="saving || finishing || loadError || !loaded" @click="finish">{{ finishing ? '保存中…' : (sectionIndex === sections.length - 1 || sectionIndex < 0 ? '完成，返回名片' : '返回名片') }}</button>
            </div>
          </div>
        </div>

        <aside class="preview-panel">
          <div class="card card-pad">
            <div class="section-title" style="margin-top:0">实时预览 <span class="small muted">· 改一项看一项</span></div>
            <CardPreview :card="form" :tags="tagList" :materials="materials" :qr-url="previewQr" :section="active" :industries="marketMeta.industries" />
            <p class="small muted center" style="margin-top:10px">扫码地址固定为 <span class="mono">/c/{{ form.slug }}</span></p>
          </div>
        </aside>
      </div>
    </div>

    <!-- 省市区选择：底部弹层 + van-picker 标准滚轮（工具栏取消/确定由滚轮自带） -->
    <!-- 相册免费版达量引导：能小就不大，说明+去开通直达（2026-11-30 权益分层） -->
    <BottomSheet :show="galleryGuideOpen" @update:show="galleryGuideOpen = $event">
      <div class="ge-guide">
        <b class="ge-guide-t">开通套餐解锁更多</b>
        <p class="small muted" style="margin:8px 0 0">免费版公司相册最多 {{ FREE_GALLERY_MAX }} 张，开通套餐后最多 {{ GALLERY_MAX }} 张，还可解锁集市上架与素材库扩容。</p>
        <button type="button" class="btn btn-primary ge-guide-btn" @click="galleryGuideOpen = false; router.push('/me/plans')">去开通 ›</button>
      </div>
    </BottomSheet>
    <BottomSheet :show="regionOpen" @update:show="regionOpen = $event">
      <RegionPicker
        :province="form.province || defaultRegion.province" :city="form.city || defaultRegion.city" :district="form.district || defaultRegion.district" :street="form.street"
        @confirm="onRegionPicked"
        @close="regionOpen = false"
      />
    </BottomSheet>

    <!-- LOGO 上传：底部弹层（移动端友好），服务端自动识别背景生成透明 PNG -->
    <BottomSheet :show="logoOpen" @update:show="logoOpen = $event">
      <div class="logo-sheet">
        <div class="logo-sheet-head">
          <b>上传公司 LOGO</b>
          <button type="button" class="logo-sheet-close" aria-label="关闭" @click="logoOpen = false">✕</button>
        </div>
        <p class="small muted logo-sheet-tip">选图后自动识别背景并转成透明底 PNG，可调去底强度；动作图/GIF 保持原样。</p>
        <LogoUploader :model-value="form.logo" @update:model-value="onLogoApplied" />
      </div>
    </BottomSheet>

    <!-- 窄屏预览：手机上点顶部「预览」全屏看实时名片，与 PC 右侧预览共用组件 -->
    <div v-if="showPreview" class="mobile-preview-mask" @click.self="showPreview = false">
      <div class="mobile-preview-panel">
        <div class="map-modal-head">
          <b>实时预览 · 改一项看一项</b>
          <button class="btn btn-sm btn-ghost" @click="showPreview = false">关闭</button>
        </div>
        <CardPreview :card="form" :tags="tagList" :materials="materials" :qr-url="previewQr" :section="active" :industries="marketMeta.industries" />
      </div>
    </div>

    <!-- 地图拖拽选点（自包含底部弹层，懒加载，打开才下载地图组件） -->
    <MapPicker
      v-if="mapOpen"
      :lat="form.latitude"
      :lng="form.longitude"
      :region="regionPath"
      @confirm="onMapPicked"
      @update:show="mapOpen = $event"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, defineAsyncComponent } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import api from '../api'
import { showToast, toggleDrawer } from '../store'
import { THEMES, paletteOf } from '../utils/themes'
import { refreshPosition, setManualPosition, reverseGeocode, geocode } from '../utils/geo'
import LogoUploader from '../components/LogoUploader.vue'
import ImageField from '../components/ImageField.vue'
import BottomSheet from '../components/BottomSheet.vue'
import BottomSelect from '../components/BottomSelect.vue'
import CardPreview from '../components/CardPreview.vue'

const MapPicker = defineAsyncComponent(() => import('../components/MapPicker.vue'))
const RegionPicker = defineAsyncComponent(() => import('../components/RegionPicker.vue'))

const router = useRouter()
const route = useRoute()
// LOGO 独立上传面板：点缩略图展开，应用后收起；去背景由 LogoUploader 负责
const logoOpen = ref(false)
function onLogoApplied(url) {
  if (!url) return
  form.value.logo = url
  logoOpen.value = false
}
const DEFAULT_TPL = 'contact'
const DEFAULT_PAL = paletteOf(DEFAULT_TPL)
const blank = {
  slug: '', name: '', name_en: '', title: '', company: '', company_intro: '', department: '', website: '', shop_url: '',
  mobile: '', phone: '', email: '', wechat: '', alipay: '', whatsapp: '',
  wechat_pay_qr: '', alipay_pay_qr: '',
  address: '', address_detail: '', province: '', city: '', district: '', street: '',
  avatar: '', logo: '', cover: '', bio: '', tags: [], links: [], template: DEFAULT_TPL, theme: DEFAULT_PAL.theme, accent: THEMES[DEFAULT_PAL.theme].accent,
  industry: '', city: '', latitude: null, longitude: null, market_opt_in: false,
  qr_fg: DEFAULT_PAL.qrFg, qr_bg: DEFAULT_PAL.qrBg, qr_logo: false,
  qr_style: { dot: 'square', eye: 'square', gradTo: '', logoShape: 'rounded', bgImage: '' }
}
// 外观（模板/强调色/二维码）与集市已独立为 /me/card/style、/me/card/market 设计页，本页只保留字段默认值供预览。
const form = ref({ ...blank })
const active = ref('identity')
const showPreview = ref(false)
// 分类顺序按用户 2026-11-25 定稿：名片信息→联系方式→标签简介→公司相册→更多信息。
// ⚠️ 外观风格不进导航（focus=appearance 仍可直达：由「我的名片→配色风格」按钮进入）；
// 名片集市也不进导航（由「我的名片→名片集市」按钮进入），内容块保留、保存逻辑不变。
const sections = computed(() => [
  { key: 'identity', label: '名片信息', icon: '👤', done: !!(form.value.name && (form.value.title || form.value.company)) },
  { key: 'contact', label: '联系方式', icon: '📞', done: !!(form.value.mobile || form.value.phone || form.value.email || form.value.wechat || form.value.address) },
  { key: 'bio', label: '标签简介', icon: '📝', done: !!(form.value.bio || tagList.value.length) },
  { key: 'materials', label: '公司相册', icon: '📚', done: !!materials.value.length },
  { key: 'links', label: '更多信息', icon: '🔗', done: !!(form.value.website || form.value.shop_url || form.value.links?.length) }
])
const marketMeta = ref({ industries: [], cities: [] })
const materials = ref([])
const materialTypes = ref([])
// 公司相册 = 图片 URL 数组；独立上传（不走素材库），内部仍映射成 card_materials 的 {type:'file',title,url}，
// 保持后端 /mine/materials 契约不变。上限唯一真相源 = GALLERY_MAX（用户口径：相册自己带上限）。
// 免费分层（2026-11-30 权益定稿）：免费用户相册最多 FREE_GALLERY_MAX 张，超限点「＋」弹开通引导（服务端同口径硬闸门）。
const GALLERY_MAX = 20
const FREE_GALLERY_MAX = 3
const planActive = computed(() => !!form.value.active)
const galleryAtFreeLimit = computed(() => !planActive.value && galleryUrls.value.length >= FREE_GALLERY_MAX)
const galleryRoom = computed(() => (planActive.value ? GALLERY_MAX : FREE_GALLERY_MAX) - galleryUrls.value.length)
const galleryGuideOpen = ref(false)
// 免费版达量：占位格还在（引导入口），但 input 已禁用——点整格弹开通引导而非选图
function onGalleryAddClick() { if (galleryAtFreeLimit.value) galleryGuideOpen.value = true }
const galleryUploading = ref(false)
const galleryUrls = computed({
  get: () => materials.value.filter(m => m.url).map(m => m.url),
  set: urls => {
    materials.value = (urls || []).filter(Boolean).map((url, i) => {
      const old = materials.value.find(m => m.url === url)
      return { ...(old || {}), type: 'file', title: (old?.title || `图片 ${i + 1}`).slice(0, 60), url, sort: i }
    })
  }
})
function removeGalleryImage(url) { galleryUrls.value = galleryUrls.value.filter(u => u !== url) }
// 相册上传：多选、逐张串行上传（严格按选择顺序追加）；成对防重入（disabled + busy 守卫），
// 达上限停止；单张失败提示但不中断整批，已成功的照常入相册。
async function onGalleryUpload(e) {
  if (galleryUploading.value) return
  const files = Array.from(e.target.files || [])
  e.target.value = ''
  if (!files.length) return
  const room = galleryRoom.value
  if (room <= 0) { showToast(planActive.value ? `相册最多 ${GALLERY_MAX} 张` : `免费版相册最多 ${FREE_GALLERY_MAX} 张，开通套餐解锁更多`, 'error'); return }
  const picked = files.slice(0, room)
  if (files.length > room) showToast(`最多 ${GALLERY_MAX} 张，本次只上传 ${room} 张`, 'error')
  galleryUploading.value = true
  try {
    const added = []
    for (const file of picked) {
      const fd = new FormData()
      fd.append('file', file)
      try {
        const { data } = await api.post('/api/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } })
        if (data?.data?.url) added.push(data.data.url)
      } catch (err) { showToast(`${file.name} 上传失败：${err.message || '网络异常'}`, 'error') }
    }
    if (added.length) galleryUrls.value = [...galleryUrls.value, ...added]
  } finally { galleryUploading.value = false }
}
const geoBusy = ref(false)
const mapOpen = ref(false)
const regionOpen = ref(false)
// 地区三联为空时的默认值（用户 2026-11-30 定稿）：只要省/市/区还是空的（不限于字面上的第一次，
// 后续清空重填同样适用），打开地区滚轮前静默定位，把「当前所在地区」的省/市/区作为三联默认值；
// 位置未授权或定位失败就留空，滚轮回落列表首项。定位成功缓存 defaultRegion，后续打开不再重复定位。
const defaultRegion = ref({ province: '', city: '', district: '' })
async function preloadDefaultRegion() {
  if (defaultRegion.value.province) return // 已定位到默认地区
  if (form.value.province || form.value.city || form.value.district) return // 三联非空：默认用自己填的地区
  try {
    const pos = await refreshPosition()
    // 定位链全部失败会回落「上海」假坐标（source=default）：那不是「当前定位到的值」，保持滚轮回落首项
    if (!pos.source || pos.source === 'default') return
    const addr = await reverseGeocode(pos.lat, pos.lng)
    if (addr && addr.province) {
      defaultRegion.value = { province: addr.province || '', city: addr.city || '', district: addr.district || '' }
    }
  } catch { /* 位置未授权/定位失败：不设默认值 */ }
}
function openRegion() {
  regionOpen.value = true
  preloadDefaultRegion() // 静默不阻塞滚轮展示；解析成功后 props 变化，滚轮自动转到当前地区
}
const positionSource = ref('')   // wechat/gps/ip/default/manual，来自四级定位
const positionQuality = ref('')  // precise/approximate/coarse
const regionPath = computed(() => [form.value.province, form.value.city, form.value.district, form.value.street].filter(Boolean).join(' / '))
// 集市地区只读复用「联系方式」的省市区（同一份 cards 列，不重复填）
const qualityClass = computed(() => ({ precise: 'ok', approximate: 'warn', coarse: 'off' }[positionQuality.value] || 'off'))
const sourceLabel = computed(() => ({
  wechat: '微信定位', gps: 'GPS 定位', ip: 'IP 定位', default: '城市兜底', manual: '手动选点'
}[positionSource.value] || '已定位'))
const tagsText = ref('')
const saving = ref(false)
const finishing = ref(false)
const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const tagList = computed(() => tagsText.value.split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0, 8))
const previewQr = computed(() => {
  if (!form.value.slug) return ''
  const s = form.value.qr_style || {}
  const st = encodeURIComponent(JSON.stringify({ dot: s.dot, eye: s.eye, gradTo: s.gradTo || '', logoShape: s.logoShape, bgImage: s.bgImage || '' }))
  const f = form.value
  // 中心 LOGO 已整体移除（2026-11-27 识别率定稿），预览恒 logo=0
  return `/api/cards/public/${f.slug}/qr.svg?size=320&brand=M&fg=${encodeURIComponent(f.qr_fg)}&bg=${encodeURIComponent(f.qr_bg)}&logo=0&style=${st}`
})

async function loadCard() {
  if (loading.value) return
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await api.get('/api/cards/mine')
    if (!data.data) { showToast('请先创建名片', 'error'); return router.push('/me') }
    form.value = {
      ...blank, ...data.data, qr_logo: !!data.data.qr_logo,
      qr_style: { ...blank.qr_style, ...(data.data.qr_style || {}) }
    }
    // 存量兼容：老名片只有 company_intro 没有 bio 时，归一到唯一的简介字段 bio；
    // 保存时 bio 会写回，company_intro 不再单独提交（名片/vCard/分享全以 bio 为准）。
    if (!form.value.bio && data.data.company_intro) form.value.bio = data.data.company_intro
    form.value.company_intro = ''
    tagsText.value = (data.data.tags || []).join(', ')
    loaded.value = true
    dirtySections.value = {}
    formReady = true
  } catch (e) {
    loadError.value = e.message || '网络异常'
  } finally { loading.value = false }
}

onMounted(async () => {
  loadMarketMeta()
  loadCommonMeta()
  loadMaterials()
  await loadCard()
  applyFocus()
})

// 从抽屉/板块入口带 focus 进来时切到对应分类。
// 用 watch 监听 query：用户已在编辑页时，点「模板与配色」等只改 query、组件不重新挂载，
// 必须在 query 变化时也切换，否则点了没反应。
function applyFocus() {
  const focus = String(route.query.focus || '')
  // 外观/集市已独立成 /me/card/style、/me/card/market 页面，本页不再接受这两个 focus
  if (['identity', 'bio', 'contact', 'links', 'materials'].includes(focus)) active.value = focus
}
watch(() => route.query.focus, () => applyFocus())

async function loadMarketMeta() {
  try {
    const { data } = await api.get('/api/cards/public/market/meta')
    marketMeta.value = data.data
  } catch { /* 集市元数据失败不影响资料编辑 */ }
}

async function loadCommonMeta() {
  try {
    const { data } = await api.get('/api/cards/public/meta')
    materialTypes.value = data.data?.materialTypes || [{ key: 'link', label: '网页链接' }, { key: 'file', label: '文件资料' }]
  } catch { materialTypes.value = [{ key: 'link', label: '网页链接' }, { key: 'file', label: '文件资料' }] }
}

async function loadMaterials() {
  try {
    const { data } = await api.get('/api/cards/mine/materials')
    materials.value = (data.data?.list || []).map(m => ({ type: m.type, title: m.title, url: m.url }))
    savedSections.value = { ...savedSections.value, materials: Date.now() }
  } catch { /* 资料夹加载失败不阻断其它资料编辑 */ }
}

// 联系方式区「自动定位」：定位后把省市区写进资料
async function autoLocateAddress() {
  if (geoBusy.value) return
  geoBusy.value = true
  try {
    const pos = await refreshPosition(form.value.city || undefined)
    const addr = await reverseGeocode(pos.lat, pos.lng)
    if (!addr) return showToast('获取到坐标，但地址解析失败，请用地图选点', 'error')
    form.value.province = addr.province || form.value.province
    form.value.city = addr.city || form.value.city
    form.value.district = addr.district || form.value.district
    form.value.street = addr.street || form.value.street
    if (!form.value.address) form.value.address = [addr.street, addr.district].filter(Boolean).join('')
    form.value.latitude = pos.lat
    form.value.longitude = pos.lng
    positionSource.value = pos.source || ''
    positionQuality.value = pos.quality || ''
    showToast('已填入所在地区，记得点保存', 'success')
  } catch (e) { showToast(e.message || '自动定位失败', 'error') }
  finally { geoBusy.value = false }
}

function onRegionPicked(r) {
  form.value.province = r.province
  form.value.city = r.city
  form.value.district = r.district
  form.value.street = r.street
  regionOpen.value = false
  // 选中地区后按地址补坐标（不阻塞，失败保留原坐标）
  const text = [r.province, r.city, r.district, r.street].filter(Boolean).join('')
  if (text) geocode(text, r.city).then(g => {
    if (g) {
      form.value.latitude = g.lat
      form.value.longitude = g.lng
      setManualPosition(g.lat, g.lng, r.city)
      positionSource.value = 'manual'
      positionQuality.value = 'precise'
    }
  }).catch(() => {})
  showToast('地区已选择，记得点保存', 'success')
}

async function onMapPicked(p) {
  form.value.latitude = p.lat
  form.value.longitude = p.lng
  mapOpen.value = false
  setManualPosition(p.lat, p.lng, form.value.city)
  positionSource.value = 'manual'
  positionQuality.value = 'precise'
  const addr = await reverseGeocode(p.lat, p.lng)
  if (addr) {
    form.value.province = addr.province || form.value.province
    form.value.city = addr.city || form.value.city
    form.value.district = addr.district || form.value.district
    form.value.street = addr.street || form.value.street
  }
  showToast('坐标已填入，记得点保存', 'success')
}

// 每类字段清单：保存时只提交当前分类，真正实现「填一类存一类」的渐进式完善
const SECTION_FIELDS = {
  identity: ['name', 'name_en', 'title', 'company', 'department', 'logo', 'avatar', 'cover'],
  bio: ['bio', 'company_intro', 'tags'],
  // ⚠️ 坐标必须随联系方式一起保存：本页的「选地区/自动定位/地图选点」都会改 latitude/longitude，
  // 若只存省市文本不存坐标，就会出现「地址明明改了、集市距离却按旧坐标算」的错配。
  // 集市页（/me/card/market）保存的是 market_opt_in/industry，坐标不重复定义、只在本页持久化。
  contact: ['mobile', 'phone', 'email', 'wechat', 'alipay', 'whatsapp', 'wechat_pay_qr', 'alipay_pay_qr', 'province', 'city', 'district', 'street', 'address', 'address_detail', 'latitude', 'longitude'],
  links: ['website', 'shop_url', 'links']
  // ⚠️ 外观（template/theme/accent/qr_*）已独立到 /me/card/style 保存；本页不提交这些字段（参数唯一真相源）。
}
const savedSections = ref({})
const dirtySections = ref({})

// 保存串行链：切分类自动保存与 finish 收敛可能并发发起，必须排队，后一次才能看到前一次结果，
// 否则「选模板改5个字段」与「切走后 finish 保存当前分类」互相覆盖 → 模板要刷新才生效（2026-11-25 实修）。
let saveChain = Promise.resolve()
function enqueueSave(key, silent = false) {
  const task = saveChain.then(() => saveSection(key, silent))
  saveChain = task.catch(() => {})
  return task
}
async function saveSection(key, silent = false) {
  if (loadError.value || !loaded.value) return true
  if (key === 'materials') return saveMaterials(silent)
  const fields = SECTION_FIELDS[key] || []
  // 姓名为空时不提交 name 字段即可，其它同组字段（职位/公司/LOGO）照常保存——
  // 原来整组 return 会连累同组修改一起丢失，表现为「改了公司名返回没更新」。
  if (key === 'identity' && !form.value.name && !silent) showToast('姓名为空，本次未保存姓名', 'error')
  saving.value = true
  autoSaveText.value = '正在保存…'
  try {
    const payload = {}
    for (const f of fields) {
      if (key === 'identity' && f === 'name' && !form.value.name) continue
      payload[f] = form.value[f]
    }
    if (fields.includes('tags')) payload.tags = tagList.value
    if (fields.includes('links')) payload.links = form.value.links.filter(l => l.label || l.url)
    await api.put('/api/cards/mine', payload)
    savedSections.value = { ...savedSections.value, [key]: Date.now() }
    dirtySections.value = { ...dirtySections.value, [key]: false }
    if (!silent) showToast('已保存', 'success')
    autoSaveText.value = '✓ 已保存 · 右侧预览始终最新'
    return true
  } catch (e) {
    const msg = e.message || '保存失败，请检查网络后重试'
    autoSaveText.value = `⚠ ${msg}`
    // 自动保存失败也必须弹出：静默失败 + 点完成照样跳转 = 用户以为改成功了，返回却是旧数据
    showToast(`${msg} · 请修正后重试`, 'error')
    return false
  } finally { saving.value = false }
}

// 资料夹独立保存（整份替换接口，与名片资料解耦）
// ⚠️ 不要用返回值整体覆盖 materials：用户可能正在编辑「刚加的空行」或上传中，
// 后端会过滤掉无 url 的行，覆盖会让刚添加的行凭空消失（看起来像页面刷关）。
// 只把后端分配的 id 回填到已保存的行，本地未保存完的行原样保留。
async function saveMaterials(silent = false) {
  if (loadError.value || !loaded.value) return
  if (saving.value) return
  saving.value = true
  autoSaveText.value = '正在保存…'
  try {
    const items = materials.value.filter(m => m.url).map((m, i) => ({ ...m, sort: i }))
    const { data } = await api.put('/api/cards/mine/materials', { items })
    const saved = data.data?.list || []
    // 按 url 匹配回填服务端 id（url 是资料唯一业务标识）。
    // 仅在确实变化时替换数组：否则每次保存都新建数组会再次触发 deep watch → 无限自动保存。
    const byUrl = new Map(saved.map(s => [s.url, s]))
    let backfilled = false
    const merged = materials.value.map(m => {
      const hit = m.url && byUrl.get(m.url)
      if (hit && (m.id !== hit.id || m.views !== hit.views)) {
        backfilled = true
        return { ...m, id: hit.id, views: hit.views }
      }
      return m
    })
    if (backfilled) materials.value = merged
    savedSections.value = { ...savedSections.value, materials: Date.now() }
    dirtySections.value = { ...dirtySections.value, materials: false }
    if (!silent) showToast('资料夹已保存', 'success')
    autoSaveText.value = '✓ 已保存 · 右侧预览始终最新'
    return true
  } catch (e) {
    autoSaveText.value = '保存失败，请检查网络后修改任意字段重试'
    showToast(e.message || '资料夹保存失败，请重试', 'error')
    return false
  } finally { saving.value = false }
}

// 字段变更 debounce 后自动保存当前分类，切换分类时立即保存上一分类；预览由 form 直接驱动，无需等保存。
let formReady = false
let saveTimer = null
const sectionIndex = computed(() => sections.value.findIndex(s => s.key === active.value))
const autoSaveText = ref('修改即时反映到右侧预览 · 自动保存仅用于持久化')

function scheduleAutoSave() {
  if (!formReady) return
  dirtySections.value = { ...dirtySections.value, [active.value]: true }
  autoSaveText.value = '有修改，即将自动保存…'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const key = active.value
    if (dirtySections.value[key]) enqueueSave(key, true)
  }, 900)
}
watch(form, scheduleAutoSave, { deep: true })
watch(tagsText, scheduleAutoSave)
watch(materials, scheduleAutoSave, { deep: true })

// 切换分类：先保存上一分类，再切过去（预览始终跟随当前 form，无需手动保存）
function goSection(index) {
  const s = sections.value[index]
  if (!s) return
  if (formReady && dirtySections.value[active.value]) {
    clearTimeout(saveTimer)
    enqueueSave(active.value, true)
  }
  active.value = s.key
}

async function finish() {
  clearTimeout(saveTimer)
  if (finishing.value) return
  finishing.value = true
  // 收敛所有脏分类（不只是当前分类），并等待串行链跑完再跳——保证资料都落库。
  // 关键：任一分类保存失败就留在编辑页，绝不能无条件跳回 /me（否则用户以为改成功、
  // 返回却是旧数据，正是「编辑完公司 URL 返回不更新」的故障形态）。
  try {
    if (formReady) {
      const dirty = Object.keys(dirtySections.value).filter(k => dirtySections.value[k])
      const results = []
      for (const k of dirty) results.push(await enqueueSave(k, true))
      await saveChain
      if (results.some(r => r === false)) {
        autoSaveText.value = '⚠ 有分类保存失败，请修正后再点完成'
        return
      }
    }
    router.push('/me')
  } finally { finishing.value = false }
}
</script>

<style scoped>
.edit-layout { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 16px; align-items: start; }
/* 顶部 tab 行（2026-11-27 用户定稿）：分类切换就是「编辑资料」那行，单行横滑、胶囊式，
   与返回/菜单/预览同一行；不再有左栏竖排导航，也不再有上方提示条 */
.edit-topbar { gap: 6px; }
.edit-nav-top { flex: 1; min-width: 0; display: flex; flex-direction: row; gap: 6px; position: static; overflow-x: auto; white-space: nowrap; background: transparent; border: 0; border-radius: 0; padding: 0; scrollbar-width: none; }
.edit-nav-top::-webkit-scrollbar { display: none; }
.edit-nav-top button { display: inline-flex; align-items: center; gap: 5px; width: auto; flex: 0 0 auto; padding: 7px 12px; border: 1px solid var(--line); border-radius: 999px; background: #fff; color: var(--text); font-size: 12.5px; }
.edit-nav-top button:hover { background: var(--bg-page); }
.edit-nav-top button.on { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 700; }
.edit-nav-top .nav-ico { display: none; }
.edit-nav-top .nav-label { flex: 0 0 auto; }
.nav-done { color: var(--ok); font-size: 11px; }
.edit-nav-top button.on .nav-done { color: #fff; }
.nav-dirty { width: 7px; height: 7px; border-radius: 50%; background: #f59e0b; flex: 0 0 7px; }
.edit-nav-top button.dirty .nav-label { color: #b45309; }
.edit-nav-top button.dirty.on .nav-label { color: #fff; }
.edit-content { min-width: 0; }
.section-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--line); }
.save-state { font-size: 12px; color: var(--muted); }
.save-state.saved { color: var(--ok); }
.done-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; padding: 14px; background: var(--bg-page, #f8fafc); border: 1px solid var(--line); border-radius: 12px; flex-wrap: wrap; }
.done-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.back-btn { font-size: 16px; color: var(--primary); padding: 4px 8px; margin-left: -8px; }
.preview-toggle { display: none; }
.mobile-preview-mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; background: rgba(15,23,42,.55); z-index: 2100; display: flex; align-items: center; justify-content: center; padding: 16px; }
.mobile-preview-panel { width: 100%; max-width: 380px; max-height: 94vh; overflow-y: auto; background: var(--bg-card, #fff); border-radius: 14px; padding: 14px; box-shadow: 0 20px 60px rgba(0,0,0,.25); }
.mobile-preview-panel :deep(.cp-screen) { height: 68vh; }
@media (max-width: 1080px) { .edit-layout { grid-template-columns: 1fr; } .preview-panel { display: none; } .preview-toggle { display: inline-flex; } }
@media (max-width: 720px) { .edit-layout { grid-template-columns: 1fr; } }
.identity-block { margin-bottom: 4px; }
.identity-block.divided { border-top: 1px solid var(--line, #e8edf4); margin-top: 16px; padding-top: 16px; }
.block-title { font-size: 14px; font-weight: 700; color: var(--text, #0f172a); margin-bottom: 12px; }
.block-title .muted { font-weight: 400; margin-left: 6px; }
.logo-row { display: flex; align-items: center; gap: 10px; flex-wrap: nowrap; }
.logo-thumb-btn { flex: 0 0 48px; width: 48px; height: 48px; padding: 4px; border: 1px dashed var(--line, #e8edf4); border-radius: 10px; background: #fff; cursor: pointer; }
.logo-thumb-btn img { display: block; width: 100%; height: 100%; object-fit: contain; }
.logo-thumb-empty { display: grid; place-items: center; width: 100%; height: 100%; color: var(--muted, #94a3b8); font-size: 22px; }
.logo-hint { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.logo-sheet { max-height: 84vh; overflow-y: auto; padding: 6px 18px 18px; }
.logo-sheet-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 0 6px; font-size: 15px; }
.logo-sheet-close { border: 0; background: transparent; color: var(--muted, #64748b); font-size: 17px; cursor: pointer; }
.logo-sheet-tip { margin: 0 0 10px; line-height: 1.6; }
.locate-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.locate-row .mono { color: var(--muted); }
.market-value { padding: 12px 14px; margin-bottom: 14px; border-radius: 12px; background: linear-gradient(135deg, #ecfeff, #eff6ff); border: 1px solid #c7d2fe; }
.market-value b { font-size: 13px; color: #0e7490; }
.market-value p { margin: 6px 0 8px; font-size: 12px; line-height: 1.6; color: var(--muted); }
.market-checks { display: flex; gap: 8px 14px; flex-wrap: wrap; }
.market-checks span { font-size: 11px; color: var(--muted); }
.market-checks span.ok { color: #0f766e; font-weight: 700; }
.region-path { color: var(--text); font-weight: 600; min-width: 120px; }
.region-path-btn { text-align: left; padding: 6px 8px; border: 1px solid var(--line, #e8edf4); border-radius: 8px; background: var(--bg-page, #f7f9fc); cursor: pointer; }
.region-path-btn:disabled { opacity: .6; }
.map-modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.region-sheet-head { padding: 16px 18px 6px; }
.region-sheet-body { padding: 0 18px 18px; max-height: 70vh; overflow-y: auto; }
.link-row { display: grid; grid-template-columns: 1fr 1.5fr auto; gap: 8px; margin-bottom: 8px; }
/* 公司相册：独立上传后的缩略图网格，移除按钮右上角常驻 */
.gallery-count { margin: 0 0 4px; }
.gallery-edit-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; margin-top: 12px; }
.gallery-edit-cell { position: relative; aspect-ratio: 1; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--bg-page, #f4f6fb); }
.gallery-edit-cell img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gallery-edit-del { position: absolute; top: 4px; right: 4px; width: 22px; height: 22px; border: 0; border-radius: 50%; background: rgba(15,23,42,.72); color: #fff; font-size: 12px; line-height: 1; }
/* 「＋」上传占位格：与缩略图同尺寸同网格，虚线描边区分；满额 v-if 移除，上传中禁用 */
.gallery-edit-add { display: flex; flex-direction: column; align-items: center; justify-content: center; aspect-ratio: 1; border: 2px dashed var(--line, #d9dde6); border-radius: 10px; background: var(--bg-page, #f4f6fb); color: var(--primary, #2563eb); cursor: pointer; transition: border-color .15s, background .15s; }
/* 相册免费达量引导弹层（轻量：标题+说明+主按钮） */
.ge-guide { padding: 20px 20px 24px; }
.ge-guide-t { font-size: 16px; letter-spacing: .02em; }
.ge-guide-btn { width: 100%; margin-top: 14px; }
.gallery-edit-add:hover { border-color: var(--primary, #2563eb); background: color-mix(in srgb, var(--primary, #2563eb) 6%, var(--bg-page, #f4f6fb)); }
.gallery-edit-add input { display: none; }
.gallery-edit-add.disabled { opacity: .55; cursor: progress; }
.gallery-add-plus { font-size: 30px; font-weight: 300; line-height: 1; }
.gallery-add-text { margin-top: 4px; font-size: 11px; }
.theme-list { display: flex; flex-wrap: wrap; gap: 8px; }
.theme-item { border: 1px solid var(--line); border-radius: 10px; padding: 6px; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; }
.theme-item.on { border-color: var(--primary); box-shadow: 0 0 0 2px rgba(37,99,235,.12); }
.theme-item i { width: 44px; height: 26px; border-radius: 6px; display: block; }
.color-input { width: 100%; height: 40px; padding: 3px; border: 1px solid var(--line); border-radius: 10px; background: #fff; }
.adv-toggle { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; background: none; border: 0; padding: 0; cursor: pointer; color: var(--muted, #6b7688); font-size: 13px; text-align: left; }
.adv-toggle:hover { color: var(--primary, #2563eb); }
.adv-arrow { font-size: 16px; }
.qr-beautify { margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--line, #e8edf4); }
.qr-presets { display: flex; gap: 8px; flex-wrap: wrap; }
.qr-preset { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; padding: 6px 12px; border: 1px solid var(--line, #e8edf4); border-radius: 999px; background: var(--bg-page, #f4f6fb); color: var(--muted, #6b7688); }
.qr-preset i { width: 14px; height: 14px; border-radius: 4px; display: inline-block; }
.qr-preset.on { border-color: var(--primary, #2563eb); color: var(--primary, #2563eb); font-weight: 700; }
.preview-panel { position: sticky; top: 72px; }
.preview-card { border-radius: 14px; overflow: hidden; border: 1px solid var(--line); }
.preview-head { height: 76px; position: relative; }
.preview-avatar { position: absolute; left: 14px; bottom: -20px; width: 42px; height: 42px; border-radius: 12px; background: #fff; color: var(--primary); display: grid; place-items: center; font-weight: 800; font-size: 18px; }
.preview-body { padding: 26px 14px 14px; display: flex; flex-direction: column; gap: 2px; }
.preview-tags { display: flex; gap: 4px; margin-top: 6px; flex-wrap: wrap; }
.preview-tags i { font-style: normal; font-size: 10px; padding: 2px 7px; border-radius: 999px; background: #eff6ff; color: #2563eb; }
.preview-qr { width: 120px; height: 120px; margin: 14px auto 8px; border: 1px solid var(--line); padding: 6px; border-radius: 10px; }


/* 预览卡跟随模板骨架（与公开名片页同口径） */
.pv-minimal .preview-head { height: 46px; background: #fff !important; border-bottom: 1px solid #f3f5f9; }
.pv-minimal .preview-avatar { border-radius: 50%; background: #111827; width: 34px; height: 34px; left: 50%; transform: translateX(-50%); bottom: -14px; }
.pv-minimal .preview-body { padding-top: 22px; }
.pv-minimal .preview-body b { font-size: 20px; letter-spacing: -1px; }
.pv-minimal .preview-tags i { border-radius: 0; background: transparent; border-bottom: 1px solid var(--primary); color: var(--primary); padding: 1px 0; }
.pv-elite .preview-head { height: 82px; }
.pv-elite .preview-avatar { border-radius: 50%; left: 50%; transform: translateX(-50%); width: 40px; height: 40px; border: 2px solid #b99355; bottom: -18px; }
.pv-elite .preview-body { text-align: center; align-items: center; background: #15171c; color: #f5f5f4; }
.pv-elite .preview-body b { font-family: Georgia,'Songti SC',serif; letter-spacing: 3px; }
.pv-elite .preview-body .muted { color: #a1a1aa; }
.preview-card.pv-vivid, .pv-vivid .preview-head { border-radius: 18px; }
.pv-vivid .preview-avatar { border-radius: 12px; width: 46px; height: 46px; bottom: -20px; box-shadow: 0 6px 14px rgba(0,0,0,.2); }
.pv-vivid .preview-tags i { padding: 3px 10px; }
.preview-card.pv-seal { border-radius: 0; border: 2px solid #111827; box-shadow: 3px 3px 0 rgba(17,24,39,.15); background: #fff; }
.pv-seal .preview-head { background: #111827 !important; border-radius: 0; border-bottom: 4px solid var(--primary, #2563eb); height: 54px; }
.pv-seal .preview-avatar { border-radius: 0; border: 2px solid #111827; background: #fff; color: #111827; width: 38px; height: 38px; bottom: -16px; }
.pv-seal .preview-body { color: #111827; }
.pv-seal .preview-body b { font-size: 22px; font-weight: 900; }
.pv-seal .preview-tags i { border-radius: 0; border: 1px solid #111827; background: #fff; color: #111827; }
/* 简洁联络 contact：深蓝径向底 + 单白卡金顶条（与公开名片页同口径） */
.preview-card.pv-contact { border-radius: 22px; border: 0; box-shadow: 0 12px 28px -14px rgba(0,0,0,.6); overflow: hidden; }
.pv-contact .preview-head { background: var(--ng-page-bg) !important; border-radius: 0; border-bottom: 4px solid var(--ng-gold); }
.pv-contact .preview-avatar { border-radius: 12px; background: #1d3a55; background: linear-gradient(145deg,#1d3a55,#0e2233); color: #fff; box-shadow: inset 0 0 0 2px rgba(216,187,133,.5); }
.pv-contact .preview-body { color: var(--ng-ink); }
.pv-contact .preview-tags i { border-radius: 99px; background: var(--ng-paper); color: #6b5a3c; box-shadow: inset 0 0 0 1px rgba(185,147,85,.35); }
/* 深蓝鎏金 navygold：金线封顶 + 深蓝封面 + 纸色标签 */
.preview-card.pv-navygold { border-radius: 22px; border: 2px solid var(--ng-gold); overflow: hidden; }
.pv-navygold .preview-head { background: linear-gradient(135deg, var(--ng-navy) 0%, var(--ng-navy-2) 40%, var(--ng-gold-2) 78%, var(--ng-gold) 100%) !important; }
.pv-navygold .preview-avatar { border-radius: 8px; background: var(--ng-paper); color: var(--ng-navy); box-shadow: inset 0 0 0 2px var(--ng-gold); }
.pv-navygold .preview-body { color: var(--ng-ink); }
.pv-navygold .preview-tags i { border-radius: 99px; background: var(--ng-paper); color: #6b5a3c; box-shadow: inset 0 0 0 1px rgba(185,147,85,.35); }
/* B 极简纸白：6px 小圆角 + 发丝线 + 细体大字 */
.preview-card.pv-paper { border-radius: 6px; border: 1px solid #f1efe9; box-shadow: 0 1px 0 #eceae4, 0 20px 40px -30px rgba(0,0,0,.3); }
.pv-paper .preview-head { background: #fff !important; height: 46px; border-bottom: 1px solid #111; }
.pv-paper .preview-avatar { border-radius: 50%; background: #111; color: #fff; }
.pv-paper .preview-body { color: #111; }
.pv-paper .preview-body b { font-size: 26px; font-weight: 300; letter-spacing: .14em; }
.pv-paper .preview-tags i { border-radius: 3px; background: #fff; color: #555; box-shadow: inset 0 0 0 1px #ebebeb; }
/* C 墨夜玻璃：半透玻璃 + 薄荷绿点缀 */
.preview-card.pv-glass { border-radius: 20px; border: 1px solid rgba(255,255,255,.12); background: linear-gradient(160deg,rgba(255,255,255,.09),rgba(255,255,255,.03)); backdrop-filter: blur(14px); box-shadow: 0 20px 50px -30px #000, inset 0 1px 0 rgba(255,255,255,.15); }
.pv-glass .preview-head { background: radial-gradient(900px 600px at 15% 0%,#173049 0%,#0b1622 55%,#060c13 100%) !important; border-radius: 0; }
.pv-glass .preview-avatar { border-radius: 16px; background: rgba(127,211,193,.12); color: #9ee8d5; box-shadow: inset 0 0 0 1px rgba(127,211,193,.4); }
.pv-glass .preview-body { color: #e8eef4; }
.pv-glass .preview-tags i { background: rgba(255,255,255,.07); color: #a8c3d6; box-shadow: inset 0 0 0 1px rgba(255,255,255,.1); }
/* D 暖木衬线：直角双层细框 + 衬线字体 */
.preview-card.pv-wood { border-radius: 4px; border: 1px solid #f3e9d8; background: #fffdf8; box-shadow: inset 0 0 0 5px #fffdf8, inset 0 0 0 6px #f6ecda, 0 20px 40px -30px rgba(90,64,40,.5); }
.pv-wood .preview-head { background: radial-gradient(circle at 20% 0%,#f6eee1 0%,#e8dbc8 60%,#ddcdb6 100%) !important; border-radius: 0; }
.pv-wood .preview-avatar { border-radius: 50%; background: #8b5e3c; color: #fff9ee; box-shadow: inset 0 0 0 3px rgba(255,255,255,.18); }
.pv-wood .preview-body { color: #3b2f24; font-family: "Songti SC","Noto Serif SC",serif; }
.pv-wood .preview-body b { font-size: 25px; font-weight: 600; letter-spacing: .16em; }
.pv-wood .preview-tags i { border-radius: 2px; background: #faf4e9; color: #7b6344; box-shadow: inset 0 0 0 1px #f2ebdc; }
/* E 霓虹夜景：粉紫冰蓝玻璃 + 渐变字 */
.preview-card.pv-neon { border-radius: 26px; border: 1px solid rgba(255,255,255,.16); background: linear-gradient(160deg,rgba(255,79,163,.13),rgba(79,216,255,.09),rgba(255,255,255,.03)); backdrop-filter: blur(16px); box-shadow: 0 0 50px -14px rgba(255,79,163,.55),inset 0 1px 0 rgba(255,255,255,.22); }
.pv-neon .preview-head { background: radial-gradient(760px 540px at 82% 0%,#3d1a72 0%,#190b32 46%,#08040f 100%) !important; border-radius: 0; }
.pv-neon .preview-avatar { border-radius: 50%; background: linear-gradient(135deg,#ff4fa3,#4fd8ff); color: #0a0416; box-shadow: 0 0 18px -4px rgba(255,79,163,.85); }
.pv-neon .preview-body { color: #ece7ff; }
.pv-neon .preview-body b { background: linear-gradient(115deg,#ffd3ea,#ff4fa3 45%,#4fd8ff); -webkit-background-clip: text; background-clip: text; color: transparent; }
.pv-neon .preview-tags i { background: rgba(255,255,255,.07); color: #c3b7ef; box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }
/* F 酸性荧光：黑底荧光绿直角硬投影 */
.preview-card.pv-acid { border-radius: 0; border: 1px solid #ccff00; background: #0a0a0a; box-shadow: 8px 8px 0 rgba(204,255,0,.9); }
.pv-acid .preview-head { background: #050505 !important; border-radius: 0; }
.pv-acid .preview-avatar { border-radius: 0; background: #ccff00; color: #000; }
.pv-acid .preview-body { color: #ccff00; }
.pv-acid .preview-tags i { background: transparent; color: #ccff00; box-shadow: inset 0 0 0 1px rgba(204,255,0,.5); border-radius: 0; }
/* G 多巴胺：厚描边 + 硬投影 */
.preview-card.pv-pop { border-radius: 26px; border: 3px solid #241b3a; background: #fff; box-shadow: 10px 10px 0 #ffd166; }
.pv-pop .preview-head { background: linear-gradient(165deg,#fff4e8,#ffe4f0 52%,#e8f0ff) !important; }
.pv-pop .preview-avatar { border-radius: 50%; background: #ff6b6b; color: #fff; border: 3px solid #241b3a; }
.pv-pop .preview-body { color: #241b3a; }
.pv-pop .preview-body b { font-weight: 900; }
.pv-pop .preview-tags i { border-radius: 99px; border: 2px solid #241b3a; color: #241b3a; }
/* H 杂志编辑：番茄红顶条 + 衬线大标题 */
.preview-card.pv-magazine { border-radius: 2px; border: 1px solid #f0ece1; background: #faf8f3; box-shadow: 0 20px 40px -30px rgba(60,50,35,.5); }
.pv-magazine .preview-head { background: #f2efe9 !important; border-radius: 0; border-bottom: 8px solid #d1462f; }
.pv-magazine .preview-avatar { border-radius: 2px; background: #1a1a1a; color: #f2efe9; }
.pv-magazine .preview-body { color: #1a1a1a; font-family: "Songti SC","Noto Serif SC",serif; }
.pv-magazine .preview-body b { font-size: 26px; font-weight: 700; }
.pv-magazine .preview-tags i { border-radius: 0; background: transparent; color: #5c5850; box-shadow: inset 0 0 0 1px #ece8dc; }
/* L1 竖版海报：无卡通栏巨字 */
.preview-card.pv-poster { background: transparent; border: 0; box-shadow: none; }
.pv-poster .preview-head { background: radial-gradient(900px 600px at 50% -8%,#22384d,#101d29 50%,#070d14) !important; border-radius: 0; }
.pv-poster .preview-avatar { display: none; }
.pv-poster .preview-body { background: transparent; color: #eef3f7; }
.pv-poster .preview-body b { font-size: 30px; font-weight: 900; letter-spacing: .16em; color: #fff; }
.pv-poster .preview-tags i { border-radius: 0; background: rgba(255,255,255,.07); color: #cfe0ee; box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); }
/* L2 票据存根：锯齿边 + 等宽字 */
.preview-card.pv-ticket { border-radius: 0; border: 0; background: #fffefb; box-shadow: 0 20px 44px -26px rgba(0,0,0,.4); }
.pv-ticket .preview-head { background: #fffefb !important; border-radius: 0; border-bottom: 2px solid #232323; }
.pv-ticket .preview-avatar { display: none; }
.pv-ticket .preview-body { color: #232323; }
.pv-ticket .preview-body b { font-size: 22px; font-weight: 900; letter-spacing: .18em; font-family: ui-monospace,Menlo,monospace; }
.pv-ticket .preview-tags i { border-radius: 0; background: #f2f0ea; color: #555; }
/* L3 横版名片：左侧信息右侧色块 */
.preview-card.pv-horizontal { border-radius: 10px; border: 0; background: #fff; }
.pv-horizontal .preview-head { background: linear-gradient(90deg,#fff 0%,#fff 70%,#17222e 70%) !important; border-radius: 10px 10px 0 0; }
.pv-horizontal .preview-avatar { border-radius: 8px; background: rgba(23,34,46,.1); }
.pv-horizontal .preview-body { color: #17222e; }
.pv-horizontal .preview-tags i { border-radius: 2px; background: #f2f4f6; color: #5d6a78; }
/* L4 侧栏竖排：左侧色带 + 右对齐 */
.preview-card.pv-sidebar { border-radius: 2px; border: 0; background: linear-gradient(90deg,#2a2118 0%,#2a2118 26%,#fffdf9 26%); }
.pv-sidebar .preview-head { background: transparent !important; border-radius: 0; }
.pv-sidebar .preview-avatar { border-radius: 50%; background: #6b4a2e; color: #f7f3ec; }
.pv-sidebar .preview-body { color: #2a2118; text-align: right; font-family: "Songti SC",serif; }
.pv-sidebar .preview-body b { font-size: 22px; font-weight: 600; letter-spacing: .18em; }
.pv-sidebar .preview-tags { justify-content: flex-end; }
.pv-sidebar .preview-tags i { border-radius: 0; background: transparent; color: #7d6a52; box-shadow: inset 0 0 0 1px #f1ebdf; }
@media (max-width: 520px) { .tpl-list { grid-template-columns: 1fr; } }
</style>
