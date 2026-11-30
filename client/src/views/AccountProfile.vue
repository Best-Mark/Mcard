<template>
  <div class="page">
    <header class="topbar">
      <button class="back" @click="done" aria-label="返回">‹</button>
      <span class="title">账户资料</span>
      <span class="spacer"></span>
      <button class="btn btn-sm btn-primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
    </header>

    <div class="container">
      <div class="card card-pad">
        <p class="small muted acct-hint">账户资料属于登录账号本身，与名片资料相互独立。修改昵称不会影响名片上的姓名、职位与公司；名片资料请在「编辑名片」里修改。</p>

        <div class="field">
          <label>昵称</label>
          <input v-model.trim="nickname" class="input" maxlength="30" placeholder="账户显示名称（与名片姓名无关）" />
        </div>

        <div class="field">
          <label>手机号</label>
          <input class="input" :value="phone" disabled />
          <p class="small muted">手机号是登录凭证，暂不支持在此修改。</p>
        </div>
      </div>

      <!-- 登录密码（独立于顶部保存：只改昵称不用碰密码） -->
      <div class="card card-pad" style="margin-top:14px">
        <p class="small muted acct-hint">修改后请用新密码重新登录手机号方式；微信一键登录不受影响。</p>
        <div class="field">
          <label>旧密码（从未设置过可留空）</label>
          <input v-model.trim="oldPwd" class="input" type="password" placeholder="输入当前密码" />
        </div>
        <div class="field">
          <label>新密码（至少 6 位）</label>
          <input v-model.trim="newPwd" class="input" type="password" placeholder="设置新密码" />
        </div>
        <div class="field">
          <label>确认新密码</label>
          <input v-model.trim="newPwd2" class="input" type="password" placeholder="再次输入新密码" />
        </div>
        <button class="btn btn-primary btn-block" :disabled="pwdBusy" @click="changePwd">{{ pwdBusy ? '提交中…' : '修改密码' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import api from '../api'
import { auth, setAuth, showToast } from '../store'

const router = useRouter()
const nickname = ref('')
const phone = computed(() => auth.user?.phone || '')
const saving = ref(false)

// 修改密码：与顶部「保存」互相独立，成对防重入
const oldPwd = ref(''); const newPwd = ref(''); const newPwd2 = ref(''); const pwdBusy = ref(false)
async function changePwd() {
  if (pwdBusy.value) return
  if (newPwd.value.length < 6) return showToast('新密码至少 6 位', 'error')
  if (newPwd.value !== newPwd2.value) return showToast('两次输入的新密码不一致', 'error')
  pwdBusy.value = true
  try {
    await api.put('/api/auth/password', { old_password: oldPwd.value, new_password: newPwd.value })
    showToast('密码修改成功', 'success')
    oldPwd.value = ''; newPwd.value = ''; newPwd2.value = ''
  } catch (e) { showToast(e.message || '修改失败', 'error') }
  finally { pwdBusy.value = false }
}

onMounted(async () => {
  nickname.value = auth.user?.nickname || ''
  try {
    const { data } = await api.get('/api/auth/me')
    const u = data?.data || {}
    if (u.nickname) nickname.value = u.nickname
  } catch { /* 用本地缓存兜底，不影响编辑 */ }
})

async function save() {
  if (saving.value) return
  if (!nickname.value) return showToast('昵称不能为空', 'error')
  saving.value = true
  try {
    const { data } = await api.put('/api/auth/profile', { nickname: nickname.value })
    const u = data?.data?.user
    if (u) setAuth(auth.token, u)
    showToast('账户昵称已保存', 'success')
    router.back()
  } catch (e) { showToast(e.message || '保存失败', 'error') }
  finally { saving.value = false }
}

function done() { router.back() }
</script>

<style scoped>
.acct-hint { margin: 0 0 16px; line-height: 1.6; }
.field { margin-bottom: 16px; }
.field > label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
</style>
