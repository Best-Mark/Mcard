<template>
  <!-- 后台登录 -->
  <div v-if="!logged" class="login-page">
    <div class="login-bg"><ParticleField color="#8fd0ff" line="rgba(143,208,255,.26)" :density="1.3" /></div>
    <div class="login-card card">
      <img v-if="siteConfig.site_logo" class="login-logo login-logo-img" :src="siteConfig.site_logo" alt="站点 LOGO" />
      <div v-else class="login-logo">M</div>
      <div class="brand">{{ siteConfig.site_name || 'MCard' }} <small>管理后台</small></div>
      <h2>欢迎回来</h2>
      <p class="small muted">使用管理员账号登录运营控制台</p>
      <div class="field"><label>账号（手机号）</label><input v-model.trim="phone" class="input" placeholder="管理员手机号" @keyup.enter="login" /></div>
      <div class="field"><label>密码</label><input v-model="password" class="input" type="password" placeholder="登录密码" @keyup.enter="login" /></div>
      <button class="btn btn-primary btn-block btn-lg" :disabled="busy" @click="login">{{ busy ? '登录中…' : '登录后台' }}</button>
      <p class="small muted login-tip">初始账号 admin / admin123456，部署后请立即修改</p>
      <router-link to="/" class="small muted login-back">← 返回前台</router-link>
    </div>
  </div>

  <!-- 后台主体 -->
  <div v-else class="admin-layout">
    <div v-if="sideOpen" class="side-overlay" @click="sideOpen = false"></div>
    <aside class="side" :class="{ open: sideOpen }">
      <div class="side-brand">
        <img v-if="siteConfig.site_logo" class="side-logo side-logo-img" :src="siteConfig.site_logo" alt="站点 LOGO" />
        <span v-else class="side-logo">M</span>
        <div>{{ siteConfig.site_name || 'MCard' }}<small>管理控制台</small></div>
      </div>
      <div class="side-label">工作台</div>
      <button v-for="m in mainMenus" :key="m.k" :class="{ on: tab === m.k }" @click="switchTab(m.k)">
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path v-for="(d, i) in ic(m.i)" :key="i" :d="d" /></svg>
        <span>{{ m.t }}</span>
      </button>
      <div class="side-label">系统</div>
      <button v-for="m in sysMenus" :key="m.k" :class="{ on: tab === m.k || (m.cfgCat && tab === 'config' && activeCat === m.cfgCat), sub: !!m.cfgCat }" @click="switchTab(m.k)">
        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path v-for="(d, i) in ic(m.i)" :key="i" :d="d" /></svg>
        <span>{{ m.t }}</span>
      </button>
      <div class="side-foot">
        <router-link to="/" target="_blank"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path v-for="(d, i) in ic('external')" :key="i" :d="d" /></svg><span>查看前台</span></router-link>
        <button @click="logout"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path v-for="(d, i) in ic('logout')" :key="i" :d="d" /></svg><span>退出登录</span></button>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <button class="icon-btn menu-toggle" title="菜单" @click="sideOpen = !sideOpen">
          <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
        </button>
        <div class="crumb">管理后台 <span>/</span> <b>{{ currentTitle }}</b></div>
        <div class="spacer"></div>
        <span class="clock">{{ clockText }}</span>
        <button class="icon-btn" :disabled="loading" title="刷新当前页" @click="loadTab(tab)">
          <svg class="ico" :class="{ spin: loading }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M21 2v6h-6M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6M21 12a9 9 0 0 1-15 6.7L3 16" /></svg>
        </button>
        <div class="who">
          <span class="avatar">{{ (adminAuth.user?.phone || 'AD').slice(-2) }}</span>
          <span class="who-text"><b>{{ adminAuth.user?.nickname || '管理员' }}</b><small>{{ adminAuth.user?.phone }}</small></span>
        </div>
      </header>

      <div class="main-body">
        <!-- 数据概览 -->
        <section v-if="tab === 'overview'">
          <div class="hero">
            <ParticleField color="#bfe3ff" line="rgba(191,227,255,.22)" :density="1.15" />
            <div class="hero-content">
              <span class="hero-tag"><i></i> LIVE · 实时数据</span>
              <h1>运营总览</h1>
              <p>注册、名片、订单与访问动态，一屏掌控</p>
              <div class="hero-meta">
                <span>累计收入 <b>¥{{ ((stats.revenueCents || 0) / 100).toFixed(2) }}</b></span>
                <span>今日浏览 <b>{{ stats.todayViews || 0 }}</b></span>
                <span>开通率 <b>{{ activeRate }}%</b></span>
              </div>
            </div>
            <div class="hero-badge">MCARD<br />ANALYTICS</div>
          </div>

          <div class="kpi-grid">
            <div v-for="k in kpis" :key="k.label" class="kpi card" :class="'tone-' + k.tone">
              <span class="kpi-ico"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path v-for="(d, i) in ic(k.i)" :key="i" :d="d" /></svg></span>
              <b class="kpi-val">{{ k.val }}</b>
              <span class="kpi-label">{{ k.label }}</span>
              <small class="kpi-sub">{{ k.sub }}</small>
            </div>
          </div>

          <div class="chart-row">
            <div class="card panel chart-panel">
              <div class="panel-head"><h3>访问趋势</h3><span class="small muted">近 {{ trendPoints.length }} 天 · 共 {{ trendTotal }} 次浏览</span></div>
              <div v-if="trendPoints.length" class="chart-wrap">
                <svg viewBox="0 0 600 150" preserveAspectRatio="none" class="line-chart">
                  <defs><linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3b82f6" stop-opacity=".30" /><stop offset="100%" stop-color="#3b82f6" stop-opacity="0" /></linearGradient></defs>
                  <path d="M0 38 H600 M0 75 H600 M0 112 H600" stroke="#eef2f7" stroke-width="1" fill="none" />
                  <path :d="trendArea" fill="url(#trendFill)" />
                  <polyline :points="trendLine" fill="none" stroke="#3b82f6" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
                  <circle v-for="p in trendPoints" :key="p.day" :cx="p.x" :cy="p.y" r="2.6" fill="#fff" stroke="#3b82f6" stroke-width="1.8" vector-effect="non-scaling-stroke" />
                </svg>
                <div class="chart-labels"><span v-for="p in trendLabels" :key="p.day">{{ p.day }}</span></div>
              </div>
              <div v-else class="empty">暂无浏览数据</div>
            </div>

            <div class="card panel status-panel">
              <div class="panel-head"><h3>名片状态</h3><span class="small muted">共 {{ stats.cards || 0 }} 张</span></div>
              <div class="status-body">
                <div class="donut" :style="{ background: `conic-gradient(#10b981 0 ${activeRate}%, #e8edf4 ${activeRate}% 100%)` }">
                  <div class="donut-hole"><b>{{ activeRate }}%</b><small>开通率</small></div>
                </div>
                <div class="status-list">
                  <div><span class="dot green"></span><span>已开通</span><b>{{ stats.activeCards || 0 }}</b></div>
                  <div><span class="dot gray"></span><span>草稿 / 过期 / 停用</span><b>{{ (stats.cards || 0) - (stats.activeCards || 0) }}</b></div>
                  <div><span class="dot blue"></span><span>已支付订单</span><b>{{ stats.paidOrders || 0 }}</b></div>
                </div>
              </div>
            </div>
          </div>

          <div class="two-col">
            <div class="card panel">
              <div class="panel-head"><h3>最近订单</h3><button class="link" @click="switchTab('orders')">全部订单 →</button></div>
              <div class="table-wrap"><table><thead><tr><th>订单号</th><th>用户</th><th>套餐</th><th>金额</th><th>状态</th></tr></thead>
                <tbody><tr v-for="o in stats.recentOrders || []" :key="o.id">
                  <td class="mono">{{ o.order_no }}</td><td>{{ o.phone }}</td><td>{{ o.package_name }}</td>
                  <td>¥{{ (o.amount_cents / 100).toFixed(2) }}</td>
                  <td><span class="badge" :class="o.status === 'paid' ? 'ok' : 'warn'">{{ o.status }}</span></td>
                </tr></tbody></table></div>
              <div v-if="!(stats.recentOrders || []).length" class="empty">暂无订单</div>
            </div>
            <div class="card panel">
              <div class="panel-head"><h3>最近名片</h3><button class="link" @click="switchTab('cards')">全部名片 →</button></div>
              <div class="table-wrap"><table><thead><tr><th>短码</th><th>姓名</th><th>公司</th><th>状态</th><th>浏览</th></tr></thead>
                <tbody><tr v-for="c in stats.recentCards || []" :key="c.id">
                  <td><router-link :to="`/c/${c.slug}`" target="_blank" class="mono">{{ c.slug }}</router-link></td>
                  <td>{{ c.name }}</td><td>{{ c.company }}</td>
                  <td><span class="badge" :class="c.status === 'active' ? 'ok' : 'off'">{{ c.status }}</span></td><td>{{ c.views }}</td>
                </tr></tbody></table></div>
              <div v-if="!(stats.recentCards || []).length" class="empty">暂无名片</div>
            </div>
          </div>
        </section>

        <!-- 时段套餐 -->
        <section v-if="tab === 'packages'">
          <div class="panel-head stand-alone"><h2>时段套餐</h2><button class="btn btn-primary btn-sm" @click="openPkg()">+ 新建套餐</button></div>
          <div class="card panel">
            <div class="table-wrap"><table><thead><tr><th>名称</th><th>价格</th><th>天数</th><th>权益</th><th>排序</th><th>状态</th><th>操作</th></tr></thead>
              <tbody><tr v-for="p in packages" :key="p.id">
                <td><b>{{ p.name }}</b><div class="small muted">{{ p.description }}</div></td>
                <td>¥{{ (p.price_cents / 100).toFixed(2) }}</td><td>{{ p.duration_days === 0 ? '终身' : p.duration_days + ' 天' }}</td>
                <td class="small muted">{{ (p.features || []).join(' / ') }}</td><td>{{ p.sort }}</td>
                <!-- 状态 = 上架开关：关掉后服务端 enabled=0，用户端套餐列表不再返回该套餐 -->
                <td><span class="pkg-switch">
                  <button type="button" class="switch" :class="{ on: !!p.enabled }" role="switch" :aria-checked="!!p.enabled"
                          :disabled="busy || pkgToggleBusy !== null" :title="p.enabled ? '点击下架（用户端不再展示）' : '点击上架（用户端可见）'"
                          @click="togglePkgEnabled(p)"><i></i></button>
                  <span class="switch-label">{{ p.enabled ? '上架' : '下架' }}</span>
                </span></td>
                <td><button class="btn btn-sm btn-ghost" :disabled="busy" @click="openPkg(p)">编辑</button>
                    <button class="btn btn-sm btn-danger" :disabled="busy" @click="delPkg(p)">删除</button></td>
              </tr></tbody></table></div>
            <div v-if="!packages.length" class="empty">还没有套餐，点击右上角新建</div>
          </div>
        </section>

        <!-- 名片 -->
        <section v-if="tab === 'cards'">
          <div class="panel-head stand-alone"><h2>名片管理</h2><span class="small muted">共 {{ cards.length }} 张</span></div>
          <div class="card panel">
            <div class="filter-row"><input v-model.trim="cardQ" class="input" placeholder="搜索姓名 / 公司 / 短码 / 手机号" @keyup.enter="loadCards" />
              <select v-model="cardStatus" class="select" @change="loadCards"><option value="">全部状态</option><option value="active">已开通</option><option value="draft">草稿</option><option value="expired">已过期</option><option value="disabled">已停用</option></select>
              <button class="btn btn-primary" :disabled="loading" @click="loadCards">搜索</button></div>
            <div class="table-wrap"><table><thead><tr><th>短码</th><th>姓名</th><th>公司</th><th>用户</th><th>状态</th><th>浏览</th><th>到期</th><th>操作</th></tr></thead>
              <tbody><tr v-for="c in cards" :key="c.id">
                <td><router-link :to="`/c/${c.slug}`" target="_blank" class="mono">{{ c.slug }}</router-link></td>
                <td>{{ c.name }}</td><td>{{ c.company }}</td><td>{{ c.user_phone }}</td>
                <td><span class="badge" :class="c.status === 'active' ? 'ok' : 'off'">{{ c.status }}</span></td>
                <td>{{ c.views }}</td><td>{{ c.expires_at || '终身' }}</td>
                <td><button class="btn btn-sm btn-ghost" :disabled="busy" @click="setCardStatus(c, 'disabled')">停用</button>
                    <button class="btn btn-sm btn-ok" :disabled="busy" @click="setCardStatus(c, 'active')">启用</button>
                    <button class="btn btn-sm btn-ghost" :disabled="cardEditBusy" @click="openCardEdit(c)">编辑资料</button></td>
              </tr></tbody></table></div>
            <div v-if="!cards.length" class="empty">没有符合条件的名片</div>
          </div>
        </section>

        <!-- 订单 -->
        <section v-if="tab === 'orders'">
          <div class="panel-head stand-alone"><h2>订单管理</h2><span class="small muted">共 {{ orders.length }} 笔</span></div>
          <div class="card panel">
            <div class="filter-row"><select v-model="orderStatus" class="select" @change="loadOrders"><option value="">全部状态</option><option value="pending">待支付</option><option value="paid">已支付</option><option value="cancelled">已取消</option></select>
              <button class="btn btn-primary" :disabled="loading" @click="loadOrders">筛选</button></div>
            <div class="table-wrap"><table><thead><tr><th>订单号</th><th>用户</th><th>套餐</th><th>金额</th><th>状态</th><th>支付单号</th><th>时间</th><th>操作</th></tr></thead>
              <tbody><tr v-for="o in orders" :key="o.id">
                <td class="mono">{{ o.order_no }}</td><td>{{ o.user_phone }}</td><td>{{ o.package_name }}</td>
                <td>¥{{ (o.amount_cents / 100).toFixed(2) }}</td>
                <td><span class="badge" :class="o.status === 'paid' ? 'ok' : 'warn'">{{ o.status }}</span></td>
                <td class="small muted">{{ o.pay_no || '-' }}</td><td>{{ o.created_at }}</td>
                <td><button v-if="o.status !== 'paid'" class="btn btn-sm btn-primary" :disabled="busy" @click="markPaid(o)">标记已支付</button></td>
              </tr></tbody></table></div>
            <div v-if="!orders.length" class="empty">没有符合条件的订单</div>
          </div>
        </section>

        <!-- 用户 -->
        <section v-if="tab === 'users'">
          <div class="panel-head stand-alone"><h2>用户管理</h2><span class="small muted">共 {{ users.length }} 位</span></div>
          <div class="card panel">
            <div class="table-wrap"><table><thead><tr><th>手机号</th><th>昵称</th><th>角色</th><th>推广员</th><th>邀请数</th><th>佣金余额</th><th>名片数</th><th>已付订单</th><th>状态</th><th>操作</th></tr></thead>
              <tbody><tr v-for="u in users" :key="u.id">
                <td>{{ u.phone }}</td><td>{{ u.nickname }}</td><td>{{ u.role }}</td>
                <td><button type="button" class="switch" :class="{ on: !!u.is_promoter }" role="switch" :aria-checked="!!u.is_promoter" :disabled="busy" @click="togglePromoter(u)"><i></i></button></td>
                <td>{{ u.invitee_count || 0 }}</td>
                <td>¥{{ ((u.balance_cents || 0) / 100).toFixed(2) }}</td>
                <td>{{ u.card_count }}</td><td>{{ u.paid_orders }}</td>
                <td><span class="badge" :class="u.status === 'active' ? 'ok' : 'off'">{{ u.status }}</span></td>
                <td>
                  <a v-if="u.card_slug" class="btn btn-sm btn-ghost" :href="'/c/' + u.card_slug" target="_blank" rel="noopener">查看名片</a>
                  <button class="btn btn-sm btn-ghost" :disabled="busy || u.role === 'super_admin'" @click="setUserStatus(u)">{{ u.status === 'active' ? '停用' : '启用' }}</button>
                </td>
              </tr></tbody></table></div>
            <div v-if="!users.length" class="empty">暂无用户</div>
          </div>
        </section>

        <!-- 推广管理 -->
        <section v-if="tab === 'promo'">
          <div class="panel-head stand-alone"><h2>推广分销</h2><span class="small muted">推广员由「用户管理」开关设定；佣金规则在「配置中心 → 推广分销」调整</span></div>
          <div class="promo-kpis">
            <div class="promo-kpi"><span>推广开关</span><b :class="promoOverview.enabled ? 'ok' : 'off'">{{ promoOverview.enabled ? '已启用' : '已关闭' }}</b></div>
            <div class="promo-kpi"><span>推广员</span><b>{{ promoOverview.promoters || 0 }}</b></div>
            <div class="promo-kpi"><span>已绑定用户</span><b>{{ promoOverview.invitedUsers || 0 }}</b></div>
            <div class="promo-kpi"><span>累计佣金</span><b>¥{{ ((promoOverview.commissionTotalCents || 0) / 100).toFixed(2) }}</b></div>
            <div class="promo-kpi"><span>待审提现</span><b>{{ promoOverview.pendingWithdrawals || 0 }} 笔 · ¥{{ ((promoOverview.pendingAmountCents || 0) / 100).toFixed(2) }}</b></div>
          </div>
          <div class="card panel">
            <div class="panel-head"><h3>提现审核</h3>
              <div class="filter-bar"><button class="chip" :class="{ on: wdStatus === '' }" @click="wdStatus=''; loadWithdrawals()">全部</button><button class="chip" :class="{ on: wdStatus === 'pending' }" @click="wdStatus='pending'; loadWithdrawals()">待审核</button><button class="chip" :class="{ on: wdStatus === 'paid' }" @click="wdStatus='paid'; loadWithdrawals()">已打款</button><button class="chip" :class="{ on: wdStatus === 'rejected' }" @click="wdStatus='rejected'; loadWithdrawals()">已驳回</button></div>
            </div>
            <div class="table-wrap"><table><thead><tr><th>ID</th><th>推广员</th><th>金额</th><th>收款方式</th><th>账号</th><th>备注</th><th>状态</th><th>操作</th></tr></thead>
              <tbody><tr v-for="w in withdrawals" :key="w.id">
                <td>#{{ w.id }}</td><td>{{ w.nickname }} <span class="small muted">{{ w.phone }}</span></td>
                <td><b>¥{{ (w.amount_cents / 100).toFixed(2) }}</b></td><td>{{ wdChannelText(w.channel) }}</td><td class="small">{{ w.account }}</td>
                <td class="small muted">{{ w.remark || '-' }}</td>
                <td><span class="badge" :class="w.status === 'paid' ? 'ok' : w.status === 'rejected' ? 'off' : 'warn'">{{ w.status }}</span></td>
                <td><template v-if="w.status === 'pending'"><button class="btn btn-sm btn-primary" :disabled="busy" @click="reviewWithdrawal(w, true)">通过</button> <button class="btn btn-sm btn-ghost" :disabled="busy" @click="reviewWithdrawal(w, false)">驳回</button></template><span v-else class="small muted">{{ w.handled_at || '-' }}</span></td>
              </tr></tbody></table></div>
            <div v-if="!withdrawals.length" class="empty">暂无提现记录</div>
          </div>
        </section>

        <!-- 配置中心 -->
        <section v-if="tab === 'config'" class="config-section">
          <div class="panel-head stand-alone"><h2>配置中心 · {{ activeCat === 'ops' ? '站点运营' : '平台接入' }}</h2><span class="small muted">分组管理 · 保存后立即生效 · 类目切换在左侧「配置中心」子菜单</span></div>
          <div class="config-layout">
            <!-- 组内分组胶囊条（吸顶随长表单滚动） -->
            <nav class="config-tabs card" aria-label="配置分组">
              <button v-for="g in visibleGroups" :key="g.key" :class="{ on: g.key === activeGroup }" :title="groupMeta(g.key).desc" @click="pickGroup(g.key)">
                <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path v-for="(d, i) in ic(groupMeta(g.key).i)" :key="i" :d="d" /></svg>
                <b>{{ g.label }}</b>
                <small>{{ groupDone(g) }}/{{ (g.fields || []).length }}</small>
              </button>
            </nav>

            <div class="config-main card panel" v-if="currentGroup">
              <div class="panel-head inner"><h3>{{ currentGroup.label }}</h3><span class="small muted">{{ groupMeta(activeGroup).desc }} · 参数由服务端统一下发，密钥类只写不读</span></div>
              <div class="cfg-fields">
                <template v-for="f in currentGroup.fields" :key="f.key">
                <!-- 短字段双列、大字段通栏：textarea/图片/文件类独占一行，短输入两两成行对齐 -->
                <div class="field" :class="{ 'field-wide': isWideField(f) }" v-if="!f.showIfLevel || Number(cfg.promo_levels || '1') >= f.showIfLevel">
                  <label>
                    {{ f.label }}
                    <span v-if="f.type === 'secret' && cfg[f.key + '_fp']" class="badge ok small">已配置 · 指纹 {{ cfg[f.key + '_fp'] }}</span>
                    <button v-if="f.type === 'secret' && (!f.upload || manualSecrets[f.key])" class="eye" :title="revealed[f.key] ? '隐藏' : '显示'" @click="revealed[f.key] = !revealed[f.key]">
                      <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path :d="revealed[f.key] ? ICONS.eyeOff[0] : ICONS.eye[0]" /><circle cx="12" cy="12" r="3" /></svg>
                    </button>
                  </label>
                  <!-- OSS 地域：按 provider 出常用地域下拉，存量自定义值自动落「其它」手输（对齐 MShop） -->
                  <div v-if="f.key === 'oss_region'" class="cfg-region">
                    <select v-model="ossRegionPick" class="select">
                      <option value="" disabled>请选择地域</option>
                      <option v-for="r in ossRegionOptions" :key="r.v" :value="r.v">{{ r.label }}</option>
                      <option value="__custom__">其它（手动输入）</option>
                    </select>
                    <input v-if="ossRegionPick === '__custom__'" v-model="cfg.oss_region" class="input" placeholder="如 oss-cn-xulin / ap-xxx" />
                  </div>
                  <select v-else-if="optionsFor(f.key)" v-model="cfg[f.key]" class="select">
                    <option v-for="op in optionsFor(f.key)" :key="op[0]" :value="op[0]">{{ op[1] }}</option>
                  </select>
                  <!-- 布尔开关：左右滑动开关（与套餐上架/推广员身份同款 .switch），存字符串 'true'/'false' 与服务端枚举校验对齐 -->
                  <label v-else-if="f.type === 'boolean'" class="cfg-boolean">
                    <button type="button" class="switch" :class="{ on: cfg[f.key] === 'true' }" role="switch" :aria-checked="cfg[f.key] === 'true'"
                            :title="cfg[f.key] === 'true' ? '点击关闭' : '点击开启'" @click="cfg[f.key] = cfg[f.key] === 'true' ? 'false' : 'true'"><i></i></button>
                    <span class="switch-label">{{ cfg[f.key] === 'true' ? '已开启' : '已关闭' }}</span>
                  </label>
                  <div v-else-if="f.type === 'hidden'" class="cfg-static">{{ cfg[f.key] ? cfg[f.key] : '未上传' }}</div>
                  <!-- 域名校验文件：可一次选多个（公众号/小程序各一个），微信改名或带 (1) 后缀也能传 -->
                  <div v-else-if="f.type === 'files'" class="cfg-file">
                    <label class="cfg-file-btn">
                      <input type="file" accept=".txt,text/plain" multiple @change="onVerifyFilesChosen($event)" />
                      {{ verifyFiles.length ? '继续添加校验文件' : '选择校验文件（可多选）' }}
                    </label>
                    <span class="small muted">从微信公众平台下载后直接上传，可一次选多个；点保存后才会生效</span>
                    <div v-if="verifyFiles.length" class="verify-file-list">
                      <div v-for="(vf, i) in verifyFiles" :key="i" class="verify-file-row">
                        <a :href="'/' + vf.name" target="_blank" rel="noopener">/{{ vf.name }}</a>
                        <span class="small muted">（点开应显示与微信给的一致的内容）</span>
                        <button type="button" class="link-btn small" @click="removeVerifyFile(i)">移除</button>
                      </div>
                    </div>
                  </div>
                  <div v-else-if="f.type === 'file'" class="cfg-file">
                    <label class="cfg-file-btn">
                      <input type="file" accept=".txt,text/plain" @change="onVerifyFileChosen($event)" />
                      {{ cfg.wechat_oauth_verify_name ? '重新选择文件' : '选择 MP_verify_xxx.txt' }}
                    </label>
                    <span class="small muted">{{ cfg.wechat_oauth_verify_name ? '已载入：' + cfg.wechat_oauth_verify_name + '（点保存后生效）' : '从微信公众平台下载后直接上传，无需填写路径或内容' }}</span>
                    <span v-if="cfg.wechat_oauth_verify_name" class="small muted">校验地址：<a :href="'/' + cfg.wechat_oauth_verify_name" target="_blank" rel="noopener">{{ '/' + cfg.wechat_oauth_verify_name }}</a>（保存后应能打开且内容与微信给的一致，微信才能校验通过）</span>
                  </div>
                  <!-- 密钥文件：本地 FileReader 读原文填进 cfg，跟着「保存分组」一起 PUT；
                       不走 /api/upload、不产生公开 URL，避免密钥落到上传目录被 Static 服务出去。 -->
                  <div v-else-if="f.type === 'secret' && f.upload && !manualSecrets[f.key]" class="cfg-file">
                    <label class="cfg-file-btn">
                      <input type="file" :accept="f.accept || '.txt'" @change="onSecretFileChosen($event, f)" />
                      {{ cfg[f.key + '_fp'] || pendingSecrets[f.key] ? '重新选择文件' : '选择密钥文件' }}
                    </label>
                    <span class="small muted">{{ pendingSecrets[f.key] ? '已读取新文件，点「保存」后生效' : (cfg[f.key + '_fp'] ? '已配置，重新选择文件即覆盖' : (f.fileHint || '从支付平台下载后直接选择，无需粘贴')) }}</span>
                    <button class="cfg-manual-link" @click="manualSecrets[f.key] = true">手动粘贴</button>
                  </div>
                  <!-- 图片类字段（站点 LOGO）：上传文件+裁剪，不再手填路径。
                       点击上传框弹出裁剪弹窗，确认后上传并回填 URL，点「保存分组」才落库生效。 -->
                  <div v-else-if="f.type === 'image'" class="cfg-image">
                    <div class="cfg-image-row">
                      <div v-if="cfg[f.key]" class="cfg-image-box has-img" @click="openImageCropper(f)" title="点击更换">
                        <img :src="cfg[f.key]" :alt="f.label" />
                        <span class="cfg-image-hint">点击更换</span>
                      </div>
                      <div v-else class="cfg-image-box add" @click="openImageCropper(f)">
                        <span class="cfg-image-plus">＋</span>
                        <span class="cfg-image-text">上传图片</span>
                      </div>
                      <button v-if="cfg[f.key]" type="button" class="link-btn small" @click="cfg[f.key] = ''; cfgRemoved[f.key] = true">移除</button>
                    </div>
                    <span v-if="f.hint" class="small muted">{{ f.hint }}</span>
                  </div>
                  <!-- 多图字段（分享图片池 type=images）：逐张上传+裁剪，缩略图网格可删。
                       存储仍是换行分隔 URL 文本（与旧手填数据兼容），上传成功≠已保存，点「保存分组」才落库 -->
                  <div v-else-if="f.type === 'images'" class="cfg-images">
                    <div class="cfg-images-grid">
                      <div v-for="(url, i) in imageList(f.key)" :key="url" class="cfg-images-item">
                        <img :src="url" :alt="`分享图 ${i + 1}`" />
                        <button type="button" class="cfg-images-del" :aria-label="`删除分享图 ${i + 1}`" @click="removeImage(f.key, i)">×</button>
                      </div>
                      <div v-if="imageList(f.key).length < 10" class="cfg-image-box add" @click="openImageCropper(f)">
                        <span class="cfg-image-plus">＋</span>
                        <span class="cfg-image-text">上传图片</span>
                      </div>
                    </div>
                    <span class="small muted cfg-hint">最多 10 张，仅 jpg/png/gif/webp，分享时随机取用一张</span>
                  </div>
                  <!-- 多行编辑：large 或 type=textarea 都走 textarea（协议/隐私等长文本不再挤成单行输入框）。
                       ⚠️ 这条 v-else-if 链到 <input v-else> 为止必须连续，中间不能插独立 v-if（会断链导致控件+裸值框双渲染） -->
                  <textarea v-else-if="f.large || f.type === 'textarea'" v-model="cfg[f.key]" class="textarea" rows="8" :placeholder="f.type === 'secret' ? (cfg[f.key] ? '留空则不修改已保存的密钥' : '粘贴 PEM 全文') : (f.placeholder || '')"></textarea>
                  <input v-else v-model="cfg[f.key]" class="input" :type="f.type === 'secret' && !revealed[f.key] ? 'password' : 'text'"
                         :placeholder="f.type === 'secret' ? (cfg[f.key] ? '•••••• 已配置，留空不改' : '未配置') : ''" />
                  <!-- 带内置默认模板的长文本（协议/隐私）：一键恢复默认 = 清空后保存，服务端回落内置模板 -->
                  <button v-if="f.type === 'textarea' && (f.label || '').includes('留空用内置默认模板')" class="cfg-manual-link" @click="restoreField(f)">恢复默认</button>
                  <button v-if="f.type === 'secret' && f.upload && manualSecrets[f.key]" class="cfg-manual-link" @click="backToFileMode(f)">改用文件上传</button>
                  <!-- 非文件类字段的补充说明：图片字段自带 hint，文件类走 fileHint，这里只服务手工输入项 -->
                  <span v-if="f.hint && f.type !== 'image' && !f.upload" class="small muted cfg-hint">{{ f.hint }}</span>
                </div>
                </template>
              </div>

              <div v-if="activeGroup === 'sms'" class="sms-test">
                <div class="panel-head inner"><h3>测试发送</h3><span class="small muted">验证短信配置是否正确</span></div>
                <div class="sms-row"><input v-model="smsPhone" class="input" placeholder="接收测试码的手机号" />
                  <button class="btn btn-primary" :disabled="smsBusy" @click="testSms">{{ smsBusy ? '发送中…' : '发送测试码' }}</button></div>
              </div>

              <div class="cfg-actions">
                <span class="small muted">保存仅影响当前分组，其他分组不受影响</span>
                <button class="btn btn-primary" :disabled="busy" @click="saveGroup">{{ busy ? '保存中…' : '保存「' + currentGroup.label + '」' }}</button>
              </div>

              <!-- 定位与地图分组附块：区划数据（原独立「定位管理」页并入，Key 在上方字段配置） -->
              <div v-if="activeGroup === 'map'" class="cfg-extra">
                <div class="panel-head inner"><h3>区划数据</h3><span class="small muted">省 / 市 / 区 / 街道四级，供小程序地址级联选择</span></div>
                <div class="region-toolbar">
                  <div class="region-filters">
                    <select v-model="regionLevel" class="select" @change="loadRegions">
                      <option :value="0">全部层级</option>
                      <option :value="1">省 / 直辖市</option>
                      <option :value="2">城市</option>
                      <option :value="3">区 / 县</option>
                      <option :value="4">街道 / 乡镇</option>
                    </select>
                    <button class="btn btn-sm" :disabled="regionBusy" @click="loadRegions">刷新</button>
                  </div>
                  <button class="btn btn-sm btn-primary" :disabled="regionBusy" @click="newRegion">+ 新增区域</button>
                </div>

                <div class="region-form" v-if="regionForm.code || regionEditing">
                  <div class="field"><label>区域编码</label><input v-model="regionForm.code" class="input" :disabled="regionEditing" placeholder="如 P上海|浦东" /></div>
                  <div class="field"><label>父级编码</label><input v-model="regionForm.parent_code" class="input" placeholder="省级留空；子级填父级 code" /></div>
                  <div class="field"><label>名称</label><input v-model="regionForm.name" class="input" placeholder="如 浦东" /></div>
                  <div class="field"><label>层级</label>
                    <select v-model.number="regionForm.level" class="select">
                      <option :value="1">省/直辖市</option><option :value="2">城市</option><option :value="3">区/县</option><option :value="4">街道/乡镇</option>
                    </select>
                  </div>
                  <div class="field"><label>排序</label><input v-model.number="regionForm.sort" class="input" type="number" /></div>
                  <div class="field"><label>启用</label><select v-model="regionForm.enabled" class="select"><option :value="true">启用</option><option :value="false">停用</option></select></div>
                  <div class="region-form-actions">
                    <button class="btn btn-sm btn-primary" :disabled="regionBusy" @click="saveRegion">{{ regionEditing ? '保存修改' : '新增' }}</button>
                    <button class="btn btn-sm btn-ghost" @click="regionForm = { code:'', parent_code:'', name:'', level:1, sort:0, enabled:true }; regionEditing = false">取消</button>
                  </div>
                </div>

                <div class="table-wrap"><table><thead><tr><th>编码</th><th>名称</th><th>层级</th><th>父级编码</th><th>排序</th><th>状态</th><th>操作</th></tr></thead>
                  <tbody><tr v-for="r in regions" :key="r.code">
                    <td class="mono small">{{ r.code }}</td><td>{{ r.name }}</td><td>{{ LEVEL_NAMES[r.level] || r.level }}</td>
                    <td class="mono small">{{ r.parent_code || '—' }}</td><td>{{ r.sort }}</td>
                    <td><span class="badge" :class="r.enabled ? 'ok' : 'off'">{{ r.enabled ? '启用' : '停用' }}</span></td>
                    <td><button class="btn btn-sm btn-ghost" :disabled="regionBusy" @click="editRegion(r)">编辑</button>
                        <button class="btn btn-sm btn-ghost" :disabled="regionBusy" @click="deleteRegion(r)">删除</button></td>
                  </tr></tbody></table></div>
                <div v-if="!regions.length && !regionBusy" class="empty">暂无区域数据</div>
                <p class="small muted" style="margin-top:4px">共 {{ regions.length }} 条。级联编码用「|」连接父级（如 <span class="mono">P上海|浦东</span>）。删除某区域会级联删除其下级。</p>
              </div>

              <!-- 对象存储 OSS 分组附块：运行状态/存量同步/云端文件（原独立页并入，参数即上方字段） -->
              <div v-if="activeGroup === 'oss'" class="cfg-extra">
                <div class="panel-head inner"><h3>云存储运行状态</h3><span class="small muted">保存上方参数后，点「刷新」查看最新状态</span></div>
                <div class="oss-status">
                  <div class="oss-status-item"><span class="small muted">当前状态</span><b><span class="badge" :class="ossStatus.enabled ? 'ok' : 'off'">{{ ossStatus.enabled ? '云存储已启用' : '本地存储' }}</span></b></div>
                  <div class="oss-status-item"><span class="small muted">存储方式</span><b>{{ ossStatus.provider }}</b></div>
                  <div class="oss-status-item"><span class="small muted">项目路径</span><b class="mono">{{ ossStatus.pathPrefix || '—' }}/uploads/</b></div>
                  <div class="oss-status-item"><span class="small muted">Bucket</span><b class="mono">{{ ossStatus.bucket || '—' }}</b></div>
                  <div class="oss-status-item"><span class="small muted">地域</span><b>{{ ossStatus.region || '—' }}</b></div>
                  <div class="oss-actions">
                    <button class="btn btn-sm" :disabled="ossBusy" @click="loadOss">刷新</button>
                    <button class="btn btn-sm btn-primary" :disabled="ossBusy" @click="testOss">{{ ossBusy ? '检测中…' : '连通性自检' }}</button>
                  </div>
                </div>
                <p class="small muted" style="margin:2px 0;padding:10px 12px;background:var(--bg-page,#f8fafc);border-radius:8px">
                  启用后上传的图片自动同步到云存储（失败自动回落本地，不影响使用）。<b>项目路径前缀</b>决定本项目文件落在 Bucket 的哪个目录，改前缀后旧对象不会迁移。密钥只写不读，留空即沿用已保存值。
                </p>

                <!-- 存量图片同步：保存 OSS 配置后自动触发，也可手动启动/停止；服务端单例，刷新不丢 -->
                <div class="oss-migrate">
                  <div class="oss-migrate-head">
                    <b>存量图片同步</b>
                    <span class="small muted" v-if="migrate.ossPrefer">✅ OSS 优先已激活（图片走 CDN，本地保留兜底）</span>
                    <span class="small muted" v-else>⏳ 尚未全量同步，图片仍走本地</span>
                  </div>
                  <p class="small muted" style="margin:6px 0 10px">
                    保存 OSS 配置后会自动把服务器 uploads/ 里已有图片上传到云端，并把数据库里的图片地址换成 OSS 链接。已上传的自动跳过，中断后可从断点继续；全部成功且 0 失败才切换为 OSS 优先。
                  </p>
                  <div class="oss-migrate-actions">
                    <button class="btn btn-sm btn-primary" :disabled="ossMigrateBusy || migrate.running || !ossStatus.enabled" @click="runMigrate">
                      {{ migrate.running ? '同步中…' : (migrate.total ? '继续 / 重新同步' : '开始同步') }}
                    </button>
                    <button v-if="migrate.running" class="btn btn-sm" @click="stopMigrate">停止</button>
                    <span v-if="!ossStatus.enabled" class="small muted">需先在上方启用 OSS 配置并保存</span>
                  </div>
                  <div v-if="migrate.total" class="oss-migrate-progress">
                    <div class="oss-bar"><i :style="{ width: migratePct + '%' }"></i></div>
                    <div class="small muted" style="margin-top:6px">
                      {{ migrate.running ? '同步中' : (migrate.failed ? '已停止/完成' : '同步完成') }}：
                      {{ migrate.done + migrate.skipped }} / {{ migrate.total }}
                      （上传 {{ migrate.done }} · 跳过 {{ migrate.skipped }} · 失败 {{ migrate.failed }}<span v-if="migrate.backfilled"> · 回填 {{ migrate.backfilled }} 条地址</span>）
                      <span v-if="migrate.running">，可随时停止，下次续跑</span>
                    </div>
                    <div v-if="migrate.lastError" class="small" style="color:#c0392b;margin-top:4px;word-break:break-all">最近失败：{{ migrate.lastError }}</div>
                  </div>
                </div>

                <div class="oss-files-head">
                  <b>云端文件 <span class="small muted">({{ ossFilteredFiles.length }})</span></b>
                  <input v-model="ossFilter" class="input" placeholder="筛选文件名" />
                </div>
                <div v-if="!ossStatus.enabled" class="empty small">云存储未启用：新上传的文件保存在本地。要启用请在上方填写 OSS 参数并保存。</div>
                <div v-else-if="!ossFiles.length && !ossBusy" class="empty small">项目路径下暂无对象（上传图片后会自动出现在这里）</div>
                <div v-else class="table-wrap"><table><thead><tr><th>文件名</th><th>对象 key</th><th>大小</th><th>更新时间</th><th>操作</th></tr></thead>
                  <tbody><tr v-for="f in ossFilteredFiles" :key="f.key">
                    <td><a :href="f.url" target="_blank" rel="noopener">{{ f.name }}</a></td>
                    <td class="mono small">{{ f.key }}</td>
                    <td>{{ fmtSize(f.size) }}</td>
                    <td class="small muted">{{ f.lastModified }}</td>
                    <td><a class="btn btn-sm btn-ghost" :href="f.url" target="_blank" rel="noopener">查看</a>
                        <button class="btn btn-sm btn-ghost" :disabled="ossBusy" @click="deleteOssFile(f)">删除</button></td>
                  </tr></tbody></table></div>
              </div>
            </div>
          </div>
        </section>

        <!-- 图片裁剪弹窗（站点 LOGO 上传后框选裁剪，Teleport 到 body） -->
        <ImageCropper v-model="cropperShow" title="修改站点 LOGO" :output-size="512" @confirm="onImageCropped" />

        <!-- 版本更新 -->
        <!-- 音乐库：宣传页背景音乐，后台上传管理、C 端编辑器整页选用 -->
        <section v-if="tab === 'music'">
          <div class="panel-head stand-alone">
            <h2>音乐库</h2><span class="small muted">宣传页背景音乐 · 共 {{ musicList.length }} 首</span>
            <div class="spacer"></div>
            <button class="btn btn-sm" :disabled="musicBusy" @click="openMusicImport">链接导入</button>
            <button class="btn btn-primary btn-sm" :disabled="musicBusy" @click="musicInput?.click()">{{ musicBusy ? '上传中…' : '+ 上传音乐' }}</button>
            <input ref="musicInput" type="file" accept=".mp3,.wav,.m4a,.aac,.ogg,audio/*" style="display:none" @change="uploadMusic" />
          </div>
          <div class="card panel">
            <div class="table-wrap"><table><thead><tr><th>曲目</th><th>试听</th><th>大小</th><th>来源</th><th>操作</th></tr></thead>
              <tbody><tr v-for="m in musicList" :key="m.id">
                <td>
                  <template v-if="musicEditing === m.id">
                    <input v-model="musicName" class="input" style="height:32px;max-width:200px" maxlength="40" @keyup.enter="saveMusicName(m)" @keyup.esc="musicEditing = null" />
                    <button class="btn btn-sm btn-primary" :disabled="musicBusy" @click="saveMusicName(m)">保存</button>
                    <button class="btn btn-sm btn-ghost" @click="musicEditing = null">取消</button>
                  </template>
                  <template v-else>
                    <b>{{ m.name }}</b><div class="small muted">{{ String(m.created_at || '').slice(0, 10) }} · <button class="mu-edit" @click="startRename(m)">改名</button></div>
                  </template>
                </td>
                <td><audio controls preload="none" style="height:36px;max-width:220px" :src="m.url"></audio></td>
                <td class="small muted">{{ fmtMusicSize(m.size) }}</td>
                <td><span class="small muted">{{ m.built_in ? '官方内置' : '后台上传' }}</span></td>
                <td><button class="btn btn-sm btn-danger" :disabled="musicBusy" @click="delMusic(m)">删除</button></td>
              </tr></tbody></table></div>
            <div v-if="!musicList.length" class="empty">还没有曲目，点击右上角上传</div>
          </div>
        </section>

        <section v-if="tab === 'update'">
          <div class="panel-head stand-alone"><h2>版本更新</h2><span class="small muted">检查版本 · 自动更新 · 服务管理</span></div>

          <!-- 状态总览：版本对比 + 状态标识 + 操作 -->
          <div class="upd-overview card">
            <div class="upd-overview-main">
              <div class="upd-ver">
                <span class="upd-ver-label">当前运行</span>
                <div class="upd-ver-num">v{{ updateInfo.current || '—' }}</div>
                <div class="upd-ver-hash mono">#{{ updateInfo.runningCommit || updateInfo.commit || '—' }}</div>
              </div>
              <div class="upd-ver-arrow">→</div>
              <div class="upd-ver">
                <span class="upd-ver-label">最新版本</span>
                <div class="upd-ver-num" :class="{ 'is-new': checkResult?.hasUpdate }">{{ checkResult ? 'v' + checkResult.latest : '—' }}</div>
                <div class="upd-ver-hash mono">{{ checkResult?.remoteCommit ? '#' + checkResult.remoteCommit : '未检查' }}</div>
              </div>
              <div class="upd-status">
                <span v-if="updateInfo.needsRestart" class="upd-pill warn">需重启生效</span>
                <span v-else-if="checkResult?.hasUpdate" class="upd-pill new">发现新版本</span>
                <span v-else-if="checkResult" class="upd-pill ok">已是最新版本</span>
                <span v-else class="upd-pill idle">未检查</span>
                <div class="upd-status-meta">
                  <span>检查于 {{ fmtTime(updateInfo.config?.lastCheck) }}</span>
                  <span>任务 {{ updateInfo.busy ? '执行中…' : '空闲' }}</span>
                </div>
              </div>
            </div>

            <div class="upd-ops">
              <div class="upd-ops-btns">
                <button class="btn btn-primary" :disabled="updBusy || restartBusy" @click="checkUpdate">{{ updBusy ? '检查中…' : '检查更新' }}</button>
                <button v-if="checkResult?.hasUpdate" class="btn btn-ok" :disabled="updBusy || restartBusy" @click="applyOpen = true">立即更新</button>
                <button v-if="updateInfo.needsRestart" class="btn btn-warn" :disabled="restartBusy || updBusy" @click="restartService">{{ restartBusy ? '重启中…' : '重启服务使新代码生效' }}</button>
              </div>
              <div class="upd-ops-note small muted">更新来源 GitHub Release · 拉取代码后按需重建前端并重启服务</div>
            </div>
          </div>

          <!-- 状态提示条 -->
          <div v-if="updateInfo.needsRestart" class="upd-notice warn">
            <div class="upd-notice-ico">!</div>
            <div><b>代码已更新，但运行中的服务还是旧版本</b><span>运行进程 #{{ updateInfo.runningCommit }} → 磁盘代码 #{{ updateInfo.commit }}。git 拉取不会重载已启动的进程，需重启后才能生效。</span></div>
          </div>
          <div v-else-if="checkResult?.hasUpdate" class="upd-notice info">
            <div class="upd-notice-ico">↓</div>
            <div><b>发现新版本 v{{ checkResult.latest }}</b><span>点击「立即更新」拉取代码、重建前端并按需重启服务。</span></div>
          </div>
          <div v-if="checkResult?.stale" class="upd-notice info">
            <div class="upd-notice-ico">i</div>
            <div><b>网络不可用，显示上次检查结果</b><span>{{ checkResult.error || '远端暂不可达，结果来自本地缓存。' }}</span></div>
          </div>

          <!-- 进度 -->
          <div v-if="progressVisible" class="upd-progress">
            <div class="upd-progress-head"><b>{{ progress.step }}</b><span class="small muted">{{ progress.pct }}%</span></div>
            <div class="upd-progress-track"><i :style="{ width: Math.max(2, progress.pct) + '%' }"></i></div>
            <p v-if="progress.detail" class="small muted" style="margin-top:8px">{{ progress.detail }}</p>
            <p v-if="progress.error" class="small" style="margin-top:8px;color:#b91c1c">{{ progress.error }}</p>
          </div>

          <!-- 详情：左侧记录 / 右侧设置 -->
          <div class="upd-cols">
            <div class="upd-col">
              <div v-if="checkResult" class="card panel upd-card">
                <div class="panel-head inner"><h3>更新说明</h3><span class="small muted">来源 {{ checkResult.source }}</span></div>
                <pre class="upd-notes">{{ checkResult.notes || '无更新说明' }}</pre>
                <a v-if="checkResult.url" :href="checkResult.url" target="_blank" class="small" style="color:var(--primary)">查看发布页 ↗</a>
              </div>
              <div v-if="updateInfo.config?.lastResult" class="card panel upd-card">
                <div class="panel-head inner"><h3>最近一次记录</h3></div>
                <pre class="upd-notes">{{ JSON.stringify(updateInfo.config.lastResult, null, 2) }}</pre>
              </div>
              <div v-if="!checkResult && !updateInfo.config?.lastResult" class="card panel upd-card">
                <div class="upd-empty">还没有检查记录，点击「检查更新」开始</div>
              </div>
            </div>
            <div class="upd-col">
              <div class="card panel upd-card">
                <div class="panel-head inner"><h3>自动更新设置</h3></div>
                <div class="field"><label>GitHub 仓库（所有者/仓库名）</label><input v-model="updCfg.repo" class="input" /></div>
                <div class="field"><label>分支</label><input v-model="updCfg.branch" class="input" /></div>
                <div class="grid2">
                  <label class="check"><input type="checkbox" v-model="updCfg.autoCheck" /> 定时自动检查</label>
                  <label class="check"><input type="checkbox" v-model="updCfg.autoApply" /> 发现新版本自动更新</label>
                </div>
                <div class="field" style="margin-top:12px"><label>检查间隔（小时，1–720）</label><input v-model.number="updCfg.intervalHours" class="input" type="number" min="1" max="720" /></div>
                <div class="hint warm" style="margin-bottom:12px">自动更新会直接拉取代码并重启服务，建议先开启「自动检查」确认稳定后再打开自动更新。</div>
                <button class="btn btn-primary" :disabled="updBusy" @click="saveUpdateConfig">保存设置</button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>

    <div v-if="applyOpen" class="modal-mask" @click.self="applyOpen = false">
      <div class="modal">
        <h3>确认立即更新？</h3>
        <p>将从 {{ updCfg.repo }} / {{ updCfg.branch }} 拉取代码；如有前后端变更会自动重建。服务端变更会触发进程重启，期间接口短暂不可用。</p>
        <div class="btn-row" style="justify-content:flex-end">
          <button class="btn btn-ghost" @click="applyOpen = false">取消</button>
          <button class="btn btn-primary" :disabled="updBusy" @click="applyUpdate">{{ updBusy ? '更新中…' : '确认更新' }}</button>
        </div>
      </div>
    </div>

    <div v-if="pkgModal" class="modal-mask" @click.self="pkgModal = false">
      <div class="modal">
        <h3>{{ pkgForm.id ? '编辑套餐' : '新建套餐' }}</h3>
        <div class="grid2">
          <div class="field"><label>名称</label><input v-model="pkgForm.name" class="input" /></div>
          <div class="field"><label>价格（元）</label><input v-model.number="pkgPrice" class="input" type="number" min="0" step="0.01" /><div class="small muted">填 0 = 免费套餐，用户点击「免费开通」即直接开通，不经过微信/支付宝（三方支付要求金额 ≥ 1 分）</div></div>
          <div class="field"><label>有效天数</label><input v-model.number="pkgForm.duration_days" class="input" type="number" min="1" /><div class="small muted">至少 1 天，按天数叠加到期时间</div></div>
          <div class="field"><label>排序</label><input v-model.number="pkgForm.sort" class="input" type="number" /></div>
        </div>
        <div class="field"><label>说明</label><input v-model="pkgForm.description" class="input" /></div>
        <div class="field"><label>权益（逗号分隔）</label><input v-model="pkgFeatures" class="input" /></div>
        <label class="check"><input type="checkbox" v-model="pkgForm.enabled" /> 上架销售</label>
        <div class="btn-row" style="justify-content:flex-end;margin-top:16px">
          <button class="btn btn-ghost" @click="pkgModal = false">取消</button>
          <button class="btn btn-primary" :disabled="busy" @click="savePkg">{{ busy ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
    <!-- 链接导入音乐：弹窗两步式（提取临时预览试听 → 满意再入库），不把输入框常驻在列表页头 -->
    <div v-if="musicImportModal" class="modal-mask" @click.self="musicImportModal = false">
      <div class="modal">
        <h3>链接导入音乐</h3>
        <div class="field">
          <label>音频直链或易启秀 / MAKA 作品链接</label>
          <div style="display:flex;gap:8px">
            <input v-model="musicImportUrl" class="input" placeholder="https://..." @keyup.enter="analyzeMusic" />
            <button class="btn btn-primary" style="white-space:nowrap" :disabled="musicImportBusy || !musicImportUrl.trim()" @click="analyzeMusic">{{ musicImportBusy ? '提取中…' : '提取试听' }}</button>
          </div>
          <div class="small muted">提取到的只是临时预览（10 分钟内有效），试听满意再入库；平台改版可能提取失败，可改用音频直链或本地上传</div>
        </div>
        <div v-for="it in musicImportItems" :key="it.sid" class="mi-item">
          <audio controls preload="metadata" style="width:100%;height:36px" :src="`/api/music/import/stream/${it.sid}`"></audio>
          <div style="display:flex;gap:8px;margin-top:8px">
            <input v-model="musicImportNames[it.sid]" class="input" maxlength="40" placeholder="曲目名称" @keyup.enter="saveImportedMusic(it.sid)" />
            <button class="btn btn-primary" style="white-space:nowrap" :disabled="musicImportBusy" @click="saveImportedMusic(it.sid)">入库</button>
          </div>
          <div class="small muted">{{ fmtMusicSize(it.size) }}</div>
        </div>
        <div class="btn-row" style="justify-content:flex-end;margin-top:12px">
          <button class="btn btn-ghost" @click="musicImportModal = false">关闭</button>
        </div>
      </div>
    </div>
    <!-- 代编辑用户名片（2026-11-30）：编辑能力只出现在后台自己的界面里，绝不铺到公开名片页
         （公开页对任何人都渲染访客视图——管理员看到别人的名片带编辑项会被理解为权限越界）。
         保存走 PUT /api/admin/cards/:id，服务端复用 /mine 同一套字段白名单与校验。 -->
    <div v-if="cardEditModal" class="modal-mask" @click.self="cardEditModal = false">
      <div class="modal">
        <h3>编辑名片资料 <span class="small muted mono">{{ cardEditSlug }}</span></h3>
        <div class="grid2">
          <div class="field"><label>姓名</label><input v-model.trim="cardEditForm.name" class="input" maxlength="30" /></div>
          <div class="field"><label>英文名</label><input v-model.trim="cardEditForm.name_en" class="input" maxlength="40" /></div>
          <div class="field"><label>职位</label><input v-model.trim="cardEditForm.title" class="input" maxlength="40" /></div>
          <div class="field"><label>部门</label><input v-model.trim="cardEditForm.department" class="input" maxlength="40" /></div>
          <div class="field"><label>公司 / 品牌</label><input v-model.trim="cardEditForm.company" class="input" maxlength="60" /></div>
          <div class="field"><label>手机号</label><input v-model.trim="cardEditForm.mobile" class="input" maxlength="30" /></div>
          <div class="field"><label>座机</label><input v-model.trim="cardEditForm.phone" class="input" maxlength="30" /></div>
          <div class="field"><label>邮箱</label><input v-model.trim="cardEditForm.email" class="input" maxlength="80" /></div>
          <div class="field"><label>微信号</label><input v-model.trim="cardEditForm.wechat" class="input" maxlength="40" /></div>
          <div class="field"><label>WhatsApp</label><input v-model.trim="cardEditForm.whatsapp" class="input" maxlength="30" /></div>
          <div class="field"><label>地址</label><input v-model.trim="cardEditForm.address" class="input" maxlength="120" /></div>
          <div class="field"><label>公司主页</label><input v-model.trim="cardEditForm.website" class="input" maxlength="200" /></div>
        </div>
        <div class="field"><label>简介</label><textarea v-model.trim="cardEditForm.bio" class="textarea" rows="4" maxlength="1000"></textarea></div>
        <div class="field"><label>标签（逗号分隔，最多 8 个）</label><input v-model.trim="cardEditTags" class="input" /></div>
        <p class="small muted">头像 / LOGO / 二维码样式 / 模板配色等属于用户的个性化设置，不在代编辑范围；保存后用户侧按「消息通知」里配置的汇总间隔收到更新提醒。</p>
        <div class="btn-row" style="justify-content:flex-end;margin-top:16px">
          <button class="btn btn-ghost" @click="cardEditModal = false">取消</button>
          <button class="btn btn-primary" :disabled="cardEditBusy" @click="saveCardEdit">{{ cardEditBusy ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import api from '../api'
import ParticleField from '../components/ParticleField.vue'
import ImageCropper from '../components/ImageCropper.vue'
import { adminAuth, setAdminAuth, adminLogout, showToast, siteConfig, loadSiteConfig } from '../store'

const ICONS = {
  overview: ['M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z'],
  package: ['M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z', 'M3.3 7 12 12l8.7-5', 'M12 22V12'],
  card: ['M2 5h20v14H2z', 'M2 10h20', 'M6 15h6'],
  order: ['M6 2h12v20l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6'],
  users: ['M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M23 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  promo: ['M3 11l18-8-8 18-2-8-8-2z', 'M11 13l10-10'],
  config: ['M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3', 'M1 14h6M9 8h6M17 16h6'],
  ops: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M2 12h20', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
  tech: ['M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'],
  update: ['M21 2v6h-6', 'M3 12a9 9 0 0 1 15-6.7L21 8', 'M3 22v-6h6', 'M21 12a9 9 0 0 1-15 6.7L3 16'],
  external: ['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14 21 3'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  home: ['M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M9 22V12h6v10'],
  mail: ['M4 4h16v16H4z', 'M4 6l8 6 8-6'],
  phone: ['M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.4-1.4a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2.1z'],
  eye: ['M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z'],
  eyeOff: ['M17.9 17.9A10 10 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9', 'M9.9 4.2A10 10 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2', 'M1 1l22 22'],
  trend: ['M23 6l-9.5 9.5-5-5L1 18', 'M17 6h6v6'],
  check: ['M20 6 9 17l-5-5'],
  wechat: ['M9 4C5.1 4 2 6.5 2 9.6c0 1.8 1 3.5 2.6 4.6L4 17l2.6-1.3c.8.2 1.6.4 2.4.4h.4a5 5 0 0 1-.2-1.3c0-3 3-5.5 6.7-5.5h.5C15.6 6.3 12.6 4 9 4ZM6.5 8.4a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Zm4.6 0a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Z', 'M22 13.7c0-2.5-2.5-4.6-5.6-4.6s-5.6 2-5.6 4.6 2.5 4.6 5.6 4.6c.7 0 1.3-.1 1.9-.3l1.8.9-.5-1.6c1.5-.9 2.4-2.1 2.4-3.6Zm-7.5-1.2a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Zm3.7 0a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Z'],
  yuan: ['M12 2v20', 'M17 6H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6'],
  location: ['M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z', 'M12 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  cloud: ['M18 10h-1.3A7 7 0 1 0 6 16.7V18a2 2 0 0 0 2 2h10a4 4 0 0 0 0-10z'],
  music: ['M9 18V5l12-2v13', 'M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', 'M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z']
}
const ic = n => ICONS[n] || ICONS.overview

const menus = [
  { k: 'overview', t: '数据概览', i: 'overview', group: 'main' }, { k: 'packages', t: '时段套餐', i: 'package', group: 'main' },
  { k: 'cards', t: '名片管理', i: 'card', group: 'main' }, { k: 'orders', t: '订单管理', i: 'order', group: 'main' },
  { k: 'users', t: '用户管理', i: 'users', group: 'main' }, { k: 'promo', t: '推广管理', i: 'promo', group: 'main' },
  { k: 'music', t: '音乐库', i: 'music', group: 'main' },
  { k: 'config', t: '配置中心', i: 'config', group: 'sys' },
  { k: 'config-ops', t: '站点运营', i: 'ops', group: 'sys', cfgCat: 'ops' },
  { k: 'config-tech', t: '平台接入', i: 'tech', group: 'sys', cfgCat: 'tech' },
  { k: 'update', t: '版本更新', i: 'update', group: 'sys' }
]
const mainMenus = menus.filter(m => m.group === 'main')
const sysMenus = menus.filter(m => m.group === 'sys')
const logged = computed(() => !!adminAuth.token)
const currentTitle = computed(() => menus.find(m => m.k === tab.value)?.t || '')

const phone = ref(''); const password = ref(''); const busy = ref(false); const loading = ref(false)
const tab = ref('overview'); const stats = ref({}); const packages = ref([]); const cards = ref([])
const orders = ref([]); const users = ref([]); const cfg = ref({}); const cfgGroups = ref([])
// 图片字段「显式移除」标记：只有点过「移除」的字段，保存时才允许把空值写库（其余空值服务端视为未修改，防覆盖丢失）
const cfgRemoved = ref({})
const promoOverview = ref({}); const withdrawals = ref([]); const wdStatus = ref('')
// 音乐库（宣传页背景音乐）：列表 / 上传 / 链接导入 / 试听 / 改名 / 删除
const musicList = ref([]); const musicBusy = ref(false); const musicInput = ref(null)
const musicEditing = ref(null); const musicName = ref('')
const musicImportModal = ref(false)
const wdChannelText = c => ({ wechat: '微信', alipay: '支付宝', bank: '银行卡' })[c] || c
const activeGroup = ref('site'); const revealed = ref({}); const manualSecrets = ref({}); const pendingSecrets = ref({})
const smsPhone = ref(''); const smsBusy = ref(false)
// 图片字段裁剪弹窗（站点 LOGO 等 type=image 字段共用一个弹窗实例，cropperField 记录当前编辑的字段 key）
const cropperShow = ref(false); const cropperField = ref('')
const regions = ref([]); const regionLevel = ref(0); const regionBusy = ref(false)
const regionForm = ref({ code: '', parent_code: '', name: '', level: 1, sort: 0, enabled: true }); const regionEditing = ref(false)
const ossStatus = ref({ enabled: false, provider: 'local', pathPrefix: '', bucket: '', region: '', customDomain: '' })
const ossFiles = ref([]); const ossBusy = ref(false); const ossFilter = ref('')
// OSS 地域下拉（服务端 services/oss.js 是唯一真相源，此处只渲染）
const ossRegions = ref({ aliyun: [], tencent: [] })
const ossRegionPick = ref('')
const ossRegionOptions = computed(() => ossRegions.value[cfg.value.oss_provider === 'tencent' || cfg.value.oss_provider === 'cos' ? 'tencent' : 'aliyun'] || [])
// 存量同步进度（服务端单例任务，进页面/切 tab 刷新一次，运行中轮询）
const migrate = ref({ running: false, total: 0, done: 0, failed: 0, skipped: 0, lastError: '', ossPrefer: false, syncedAt: null, backfilled: 0 })
const ossMigrateBusy = ref(false)
let migrateTimer = null
const migratePct = computed(() => migrate.value.total ? Math.round(((migrate.value.done + migrate.value.skipped) / migrate.value.total) * 100) : 0)
const cardQ = ref(''); const cardStatus = ref(''); const orderStatus = ref('')
const pkgModal = ref(false); const pkgForm = ref({}); const pkgFeatures = ref('')
const pkgToggleBusy = ref(null) // 套餐上架开关防重入：同一时刻只允许一个请求，禁点期间按钮和逻辑双重拦截
const cardEditModal = ref(false); const cardEditBusy = ref(false); const cardEditId = ref(null); const cardEditSlug = ref('')
const cardEditForm = ref({ name: '', name_en: '', title: '', department: '', company: '', mobile: '', phone: '', email: '', wechat: '', whatsapp: '', address: '', website: '', bio: '' })
const cardEditTags = ref('')
const cardEditFields = ['name', 'name_en', 'title', 'department', 'company', 'mobile', 'phone', 'email', 'wechat', 'whatsapp', 'address', 'website', 'bio']
const updateInfo = ref({}); const checkResult = ref(null); const updCfg = ref({})
const updBusy = ref(false); const applyOpen = ref(false); const sideOpen = ref(false); const restartBusy = ref(false)
const progress = ref({ kind: '', step: '', pct: 0, detail: '', done: false, error: '' })
const progressVisible = computed(() => updBusy.value || (progress.value.kind && !progress.value.done))
const now = ref(new Date()); const shown = ref({ users: 0, cards: 0, activeCards: 0, paidOrders: 0, revenueCents: 0, todayViews: 0 })
let clockTimer = 0; let kpiRaf = 0; let pollTimer = 0

const fmtTime = v => v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '从未检查'
const clockText = computed(() => now.value.toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + now.value.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', weekday: 'short' }))
const pkgPrice = computed({ get: () => (pkgForm.value.price_cents || 0) / 100, set: v => { pkgForm.value.price_cents = Math.round(Number(v) * 100) } })

function animateKpi(next) {
  const from = { ...shown.value }
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { shown.value = { ...next }; return }
  cancelAnimationFrame(kpiRaf)
  const start = performance.now(); const dur = 700
  const tick = t => {
    const p = Math.min(1, (t - start) / dur); const e = 1 - Math.pow(1 - p, 3)
    const o = {}
    for (const k of Object.keys(from)) o[k] = Math.round((from[k] || 0) + ((next[k] || 0) - (from[k] || 0)) * e)
    shown.value = o
    if (p < 1) kpiRaf = requestAnimationFrame(tick)
  }
  kpiRaf = requestAnimationFrame(tick)
}

const nf = v => Number(v || 0).toLocaleString('zh-CN')
const kpis = computed(() => [
  { label: '注册用户', val: nf(shown.value.users), i: 'users', tone: 'blue', sub: '平台累计账号' },
  { label: '名片总数', val: nf(shown.value.cards), i: 'card', tone: 'violet', sub: '全部名片' },
  { label: '已开通名片', val: nf(shown.value.activeCards), i: 'check', tone: 'green', sub: '正在展示' },
  { label: '已支付订单', val: nf(shown.value.paidOrders), i: 'order', tone: 'amber', sub: '成交订单' },
  { label: '累计收入', val: '¥' + (shown.value.revenueCents / 100).toFixed(2), i: 'yuan', tone: 'rose', sub: '实收金额' },
  { label: '今日浏览', val: nf(shown.value.todayViews), i: 'trend', tone: 'cyan', sub: '今日访问' }
])
const activeRate = computed(() => { const t = Number(stats.value.cards) || 0; const a = Number(stats.value.activeCards) || 0; return t ? Math.round(a / t * 100) : 0 })

const trendPoints = computed(() => {
  const rows = [...(stats.value.trend || [])].reverse().slice(-14)
  const max = Math.max(1, ...rows.map(r => Number(r.n) || 0))
  return rows.map((r, i) => ({
    day: String(r.day || '').slice(5),
    n: Number(r.n) || 0,
    x: 10 + (i * 580) / Math.max(1, rows.length - 1),
    y: 140 - ((Number(r.n) || 0) / max) * 122
  }))
})
const trendTotal = computed(() => trendPoints.value.reduce((s, p) => s + p.n, 0))
const trendLine = computed(() => trendPoints.value.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
const trendArea = computed(() => {
  const pts = trendPoints.value
  if (!pts.length) return ''
  const line = pts.map(p => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  return `M ${pts[0].x.toFixed(1)} 150 ${line} L ${pts[pts.length - 1].x.toFixed(1)} 150 Z`
})
const trendLabels = computed(() => {
  const pts = trendPoints.value
  if (!pts.length) return []
  const mid = Math.floor((pts.length - 1) / 2)
  return [pts[0], ...(mid > 0 && mid < pts.length - 1 ? [pts[mid]] : []), ...(pts.length > 1 ? [pts[pts.length - 1]] : [])]
})

const GROUP_META = {
  site: { i: 'home', desc: '站点名称、公告与联系方式，展示在前台公开配置中。' },
  payment: { i: 'card', desc: '微信支付商户参数。密钥类只写不读，留空即沿用已保存值。' },
  sms: { i: 'mail', desc: '阿里云短信平台参数，用于验证码发送，保存后可测试。' },
  miniapp: { i: 'phone', desc: '微信 / 支付宝 / 抖音小程序的应用标识与密钥。' },
  wechat_oauth: { i: 'wechat', desc: '公众号网页授权：H5 在微信里免密登录并获取昵称头像。' },
  map: { i: 'location', desc: '高德地图 Key（IP 定位/逆地理/地理编码），未配置时自动降级到免费 API 与城市中心坐标。' },
  oss: { i: 'cloud', desc: '对象存储：local 本地 / aliyun 阿里云 OSS / tencent 腾讯云 COS。密钥只写不读，留空沿用已保存值；项目路径前缀用于多项目共用一个 Bucket 时隔离目录。' },
  share: { i: 'share', desc: '转发到微信好友/朋友圈的素材池：标题、描述、图片每行一条，缺哪样随机补哪样。留空自动用内置文案；图片仅 jpg/png/gif 生效。' },
  notify: { i: 'mail', desc: '站内消息文案模板：收藏/交换/查看/关注更新四类，可用变量 {actorName}（操作者）、{cardName}（名片名）、{summary}（变更摘要）。留空自动用内置文案；「有人查看」可单独关闭。' },
  plan: { i: 'package', desc: '注册即送套餐时长等套餐运营参数；套餐条目本身在「时段套餐」页维护。' }
}
const OPTIONS = {
  pay_mode: [['mock', 'mock · 模拟支付'], ['wechat', 'wechat · 微信支付']],
  sms_enabled: [['false', '停用'], ['true', '启用']],
  sms_provider: [['aliyun', '阿里云短信']],
  wechat_oauth_enabled: [['false', '停用'], ['true', '启用']],
  wechat_oauth_bind_phone: [['true', '必须绑定手机号'], ['false', '直接建号（无手机号）']],
  wechat_oauth_scope: [['snsapi_userinfo', 'snsapi_userinfo · 取昵称头像']],
  map_provider: [['amap', '高德地图'], ['osm', 'OpenStreetMap（免费兜底）']],
  // 定位兜底城市：唯一合法值 = 两端城市坐标表一致的安全集（H5 city-data.js 前 10 城带坐标 = 小程序
  // request.js MP_CITY_CENTERS）。⚠️ 扩城市时必须三处同步（city-data.js / MP_CITY_CENTERS / 这里）。
  map_default_city: [['上海', '上海'], ['北京', '北京'], ['广州', '广州'], ['深圳', '深圳'], ['杭州', '杭州'], ['成都', '成都'], ['重庆', '重庆'], ['武汉', '武汉'], ['西安', '西安'], ['南京', '南京']],
  oss_provider: [['local', 'local · 本地存储'], ['aliyun', 'aliyun · 阿里云 OSS'], ['tencent', 'tencent · 腾讯云 COS']],
  promo_levels: [['1', '一级 · 仅直接推广员'], ['2', '二级 · 加上上级'], ['3', '三级 · 再上一级']]
}
const groupMeta = k => GROUP_META[k] || { i: 'config', desc: '保存后立即生效。' }
const optionsFor = k => OPTIONS[k] || null
const groupDone = g => (g.fields || []).filter(f => String(cfg.value[f.type === 'secret' ? f.key + '_fp' : f.key] || '') !== '').length
// 大字段通栏：长文本/图片/文件类在双列网格里独占一行，短输入两两成行对齐
const isWideField = f => !!(f.large || f.type === 'textarea' || ['image', 'images', 'file', 'files'].includes(f.type))
// 协议/隐私等「留空用内置默认模板」字段：清空后保存即回落服务端内置模板
function restoreField(f) { cfg.value[f.key] = ''; showToast('已恢复为内置默认模板，点「保存」生效', 'success') }

// 配置分类：11 个分组按「站点运营 / 平台接入」两类收敛，入口是左侧栏「配置中心」子菜单；
// 服务端未来新增分组自动归入「平台接入」，不会漏显
const OPS_GROUP_KEYS = ['site', 'legal', 'share', 'promo', 'plan']
const activeCat = ref('ops')
const catOf = key => (OPS_GROUP_KEYS.includes(key) ? 'ops' : 'tech')
const visibleGroups = computed(() => cfgGroups.value.filter(g => catOf(g.key) === activeCat.value))

// 切分组时按需加载附块数据：定位与地图 → 区划数据；对象存储 OSS → 运行状态/同步进度/文件列表
function pickGroup(key) {
  activeGroup.value = key
  if (key === 'map' && !regions.value.length) loadRegions()
  if (key === 'oss') loadOss()
}
const currentGroup = computed(() => cfgGroups.value.find(g => g.key === activeGroup.value) || cfgGroups.value[0] || null)

async function login() {
  if (busy.value) return
  busy.value = true
  try {
    const { data } = await api.post('/api/admin/login', { phone: phone.value, password: password.value })
    setAdminAuth(data.data.token, data.data.user)
    showToast('登录成功', 'success'); loadTab('overview')
  } catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
function logout() { adminLogout(); tab.value = 'overview' }
// ---------- 定位管理：行政区划 CRUD ----------
const LEVEL_NAMES = { 1: '省/直辖市', 2: '城市', 3: '区/县', 4: '街道/乡镇' }
async function loadRegions() {
  if (regionBusy.value) return
  regionBusy.value = true
  try {
    const params = regionLevel.value ? { level: regionLevel.value } : {}
    regions.value = (await api.get('/api/geo/admin/regions', { params })).data.data.regions || []
  } catch (e) { showToast(e.message, 'error') } finally { regionBusy.value = false }
}
function editRegion(r) { regionEditing.value = true; regionForm.value = { code: r.code, parent_code: r.parent_code, name: r.name, level: r.level, sort: r.sort, enabled: !!r.enabled } }
function newRegion() { regionEditing.value = false; regionForm.value = { code: '', parent_code: '', name: '', level: regionLevel.value || 1, sort: 0, enabled: true } }
async function saveRegion() {
  if (regionBusy.value) return
  const f = regionForm.value
  if (!f.code || !f.name) return showToast('编码与名称必填', 'error')
  regionBusy.value = true
  try {
    if (regionEditing.value) await api.put(`/api/geo/admin/regions/${encodeURIComponent(f.code)}`, f)
    else await api.post('/api/geo/admin/regions', f)
    showToast('已保存', 'success')
    await loadRegions()
  } catch (e) { showToast(e.message, 'error') } finally { regionBusy.value = false }
}
async function deleteRegion(r) {
  if (regionBusy.value) return
  if (!window.confirm(`删除「${r.name}」及其所有下级？`)) return
  regionBusy.value = true
  try {
    await api.delete(`/api/geo/admin/regions/${encodeURIComponent(r.code)}`)
    showToast('已删除', 'success')
    await loadRegions()
  } catch (e) { showToast(e.message, 'error') } finally { regionBusy.value = false }
}

// ---------- 对象存储 OSS 管理 ----------
const ossFilteredFiles = computed(() => {
  const q = ossFilter.value.trim().toLowerCase()
  if (!q) return ossFiles.value
  return ossFiles.value.filter(f => (f.name || '').toLowerCase().includes(q) || (f.key || '').toLowerCase().includes(q))
})
function fmtSize(n) { const b = Number(n) || 0; return b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB' }
async function loadOss() {
  if (ossBusy.value) return
  ossBusy.value = true
  try {
    const s = (await api.get('/api/admin/oss/status')).data.data
    ossStatus.value = s
    if (s.enabled) ossFiles.value = (await api.get('/api/admin/oss/files')).data.data.files || []
    else ossFiles.value = []
  } catch (e) { showToast(e.message, 'error') } finally { ossBusy.value = false }
  refreshMigrate() // 进 OSS 页签顺带恢复同步进度（服务端单例，刷新不丢）
}

// 地域列表从服务端拉（唯一真相源），只拉一次
async function loadOssRegions() {
  try {
    const d = (await api.get('/api/admin/oss/regions')).data.data
    ossRegions.value = d.regions || { aliyun: [], tencent: [] }
    syncRegionPick()
  } catch (e) { /* 地域列表失败不阻塞配置保存，回落手输 */ }
}
function regionValues() {
  const list = ossRegionOptions.value.map(r => r.v)
  return [...list, ...(ossRegions.value.aliyun || []).map(r => r.v), ...(ossRegions.value.tencent || []).map(r => r.v)]
}
// 下拉选中值 ↔ region 双向：选列表项写入 region；存量 region 不在列表自动落「其它」
watch(ossRegionPick, v => { if (v && v !== '__custom__') cfg.value.oss_region = v })
function syncRegionPick() {
  const cur = String(cfg.value.oss_region || '')
  if (!cur) { ossRegionPick.value = ''; return }
  ossRegionPick.value = regionValues().includes(cur) ? cur : '__custom__'
}
watch(() => cfg.value.oss_region, v => {
  if (v && v !== '__custom__' && regionValues().length && !regionValues().includes(v)) ossRegionPick.value = '__custom__'
})

// ===== 存量同步 =====
async function refreshMigrate() {
  try {
    const d = (await api.get('/api/admin/oss/migrate/progress')).data.data
    migrate.value = d
    if (!d.running && migrateTimer) { clearInterval(migrateTimer); migrateTimer = null }
  } catch (e) { /* 进度查询失败静默，不打断页面 */ }
}
async function runMigrate() {
  if (ossMigrateBusy.value || migrate.value.running) return
  ossMigrateBusy.value = true
  try {
    const d = (await api.post('/api/admin/oss/migrate/start', {})).data.data
    if (d.alreadyRunning) showToast('同步已在进行中', 'success')
    else showToast(d.total ? `已启动，共 ${d.total} 个文件` : '已启动，本地无存量文件', 'success')
    if (!migrateTimer) migrateTimer = setInterval(refreshMigrate, 1500)
    refreshMigrate()
  } catch (e) { showToast(e.message, 'error') } finally { ossMigrateBusy.value = false }
}
async function stopMigrate() {
  try { await api.post('/api/admin/oss/migrate/stop', {}); showToast('已请求停止，正在收尾当前批次'); refreshMigrate() }
  catch (e) { showToast(e.message, 'error') }
}
async function testOss() {
  if (ossBusy.value) return
  ossBusy.value = true
  try {
    const d = (await api.post('/api/admin/oss/test', {})).data.data
    showToast(`连接成功 · 项目路径 ${d.pathPrefix} · ${d.count} 个对象`, 'success')
    await loadOss()
  } catch (e) { showToast(e.message, 'error') } finally { ossBusy.value = false }
}
async function deleteOssFile(f) {
  if (ossBusy.value) return
  if (!window.confirm(`删除云端文件「${f.name}」？此操作不可恢复。`)) return
  ossBusy.value = true
  try {
    await api.delete('/api/admin/oss/files', { data: { key: f.key } })
    showToast('已删除', 'success')
    await loadOss()
  } catch (e) { showToast(e.message, 'error') } finally { ossBusy.value = false }
}

function switchTab(k) {
  // 配置中心子菜单（站点运营/平台接入）：落到 config tab 并激活对应大类，不作为独立 tab 存在
  const m = menus.find(x => x.k === k)
  if (m?.cfgCat) { tab.value = 'config'; activeCat.value = m.cfgCat; sideOpen.value = false; loadTab('config'); return }
  if (tab.value === k && sideOpen.value) { sideOpen.value = false; return }
  tab.value = k; sideOpen.value = false; loadTab(k)
}

async function loadTab(k) {
  if (loading.value) return
  loading.value = true
  try {
    if (k === 'overview') {
      const s = (await api.get('/api/admin/overview')).data.data
      stats.value = s
      animateKpi({ users: s.users || 0, cards: s.cards || 0, activeCards: s.activeCards || 0, paidOrders: s.paidOrders || 0, revenueCents: s.revenueCents || 0, todayViews: s.todayViews || 0 })
    }
    if (k === 'packages') packages.value = (await api.get('/api/admin/packages')).data.data
    if (k === 'cards') await loadCards()
    if (k === 'orders') await loadOrders()
    if (k === 'users') users.value = (await api.get('/api/admin/users')).data.data
    if (k === 'promo') { promoOverview.value = (await api.get('/api/admin/promo/overview')).data.data; await loadWithdrawals() }
    if (k === 'music') musicList.value = (await api.get('/api/music')).data.data
    if (k === 'config') {
      const d = (await api.get('/api/admin/config')).data.data
      cfg.value = d.values || {}
      cfgRemoved.value = {} // 权威状态已回填，清掉本地「显式移除」标记
      pendingSecrets.value = {} // 重新拉取到权威状态，清掉「已读取待保存」的本地标记
      cfgGroups.value = Object.entries(d.groups || {}).map(([key, g]) => ({ key, ...g }))
      // 类目（activeCat）由侧栏子菜单/pickGroup 决定，加载不反夺回；
      // 只在当前分组失效时，优先落回当前类目的第一个分组
      if (cfgGroups.value.length && !cfgGroups.value.some(g => g.key === activeGroup.value)) {
        activeGroup.value = (visibleGroups.value[0] || cfgGroups.value[0]).key
      }
      // 地域下拉：独立于配置加载链，失败也不阻塞配置显示（MShop 教训：链尾请求失败=功能永远不出）
      loadOssRegions()
    }
    if (k === 'update') await loadUpdate()
  } catch (e) { showToast(e.message, 'error') } finally { loading.value = false }
}
async function loadCards() { cards.value = (await api.get('/api/admin/cards', { params: { q: cardQ.value, status: cardStatus.value } })).data.data }
async function loadOrders() { orders.value = (await api.get('/api/admin/orders', { params: { status: orderStatus.value } })).data.data }

// ---- 音乐库（宣传页背景音乐）----
async function loadMusic() { musicList.value = (await api.get('/api/music')).data.data }
async function uploadMusic(e) {
  const file = e.target.files?.[0]
  e.target.value = '' // 同一个文件也允许重选
  if (!file || musicBusy.value) return
  if (file.size > 10 * 1024 * 1024) return showToast('音频最大 10MB', 'error')
  musicBusy.value = true
  try {
    const fd = new FormData()
    fd.append('file', file)
    await api.post('/api/music', fd)
    showToast('已上传，宣传页编辑器立即可选', 'success')
    await loadMusic()
  } catch (err) { showToast(err.message, 'error') } finally { musicBusy.value = false }
}
async function delMusic(m) {
  if (musicBusy.value) return
  if (!window.confirm(`删除曲目「${m.name}」？已选用它的宣传页将不再播放音乐。`)) return
  musicBusy.value = true
  try { await api.delete(`/api/music/${m.id}`); showToast('已删除', 'success'); await loadMusic() }
  catch (err) { showToast(err.message, 'error') } finally { musicBusy.value = false }
}
// 链接导入：弹窗两步式——先提取临时预览试听，满意再入库；直链与易启秀/MAKA 作品链接都支持
const musicImportUrl = ref(''); const musicImportBusy = ref(false); const musicImportItems = ref([]); const musicImportNames = ref({})
function openMusicImport() {
  musicImportModal.value = true
  musicImportUrl.value = ''; musicImportItems.value = []; musicImportNames.value = {}
}
async function analyzeMusic() {
  const url = musicImportUrl.value.trim()
  if (!url || musicImportBusy.value) return
  musicImportBusy.value = true
  try {
    const { data } = await api.post('/api/music/import/preview', { url }, { timeout: 60000 })
    musicImportItems.value = data.data.items || []
    const names = {}
    for (const it of musicImportItems.value) names[it.sid] = it.name
    musicImportNames.value = names
  } catch (err) { showToast(err.message, 'error') } finally { musicImportBusy.value = false }
}
async function saveImportedMusic(sid) {
  if (musicImportBusy.value) return
  musicImportBusy.value = true
  try {
    const { data } = await api.post('/api/music/import/save', { sid, name: musicImportNames.value[sid] || '' })
    showToast(`已入库「${data.data.name}」`, 'success')
    musicImportItems.value = musicImportItems.value.filter(x => x.sid !== sid)
    if (!musicImportItems.value.length) musicImportModal.value = false
    await loadMusic()
  } catch (err) { showToast(err.message, 'error') } finally { musicImportBusy.value = false }
}
const fmtMusicSize = n => !n ? '—' : n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'
function startRename(m) { musicEditing.value = m.id; musicName.value = m.name }
async function saveMusicName(m) {
  const name = musicName.value.trim()
  if (!name) return showToast('请填写曲目名称', 'error')
  if (musicBusy.value) return
  musicBusy.value = true
  try {
    await api.put(`/api/music/${m.id}`, { name })
    musicEditing.value = null
    showToast('已改名', 'success')
    await loadMusic()
  } catch (err) { showToast(err.message, 'error') } finally { musicBusy.value = false }
}

onMounted(() => {
  clockTimer = setInterval(() => { now.value = new Date() }, 1000)
  if (logged.value) {
    loadTab('overview')
    api.get('/api/admin/update/status').then(r => { const d = r.data.data; updateInfo.value = d; updCfg.value = { ...(d.config || {}) } }).catch(() => {})
  }
})
onBeforeUnmount(() => { clearInterval(clockTimer); clearInterval(pollTimer); clearInterval(migrateTimer); cancelAnimationFrame(kpiRaf) })

function openPkg(p) {
  pkgForm.value = p ? { ...p } : { name: '', price_cents: 1900, duration_days: 30, features: [], sort: 0, enabled: true }
  pkgFeatures.value = (pkgForm.value.features || []).join(', ')
  pkgModal.value = true
}
async function savePkg() {
  if (busy.value) return
  busy.value = true
  try {
    const payload = { ...pkgForm.value, features: pkgFeatures.value.split(/[,，]/).map(s => s.trim()).filter(Boolean) }
    if (payload.id) await api.put(`/api/admin/packages/${payload.id}`, payload)
    else await api.post('/api/admin/packages', payload)
    showToast('套餐已保存', 'success'); pkgModal.value = false; loadTab('packages')
  } catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
// 只改 enabled 一个字段：PUT /packages/:id 会带库中其余字段回写，不动价格/权益/排序。
// 已有订单关联的套餐同样可以下架（服务端 delete 才会自动改下架），这里不删数据。
async function togglePkgEnabled(p) {
  if (busy.value || pkgToggleBusy.value !== null) return
  pkgToggleBusy.value = p.id
  try {
    const next = p.enabled ? 0 : 1
    await api.put(`/api/admin/packages/${p.id}`, { enabled: next })
    p.enabled = next
    showToast(next ? '套餐已上架，用户端可见' : '套餐已下架，用户端不再展示', 'success')
  } catch (e) { showToast(e.message, 'error') } finally { pkgToggleBusy.value = null }
}
async function delPkg(p) {
  if (busy.value) return
  if (!confirm(`确定删除/下架「${p.name}」？`)) return
  busy.value = true
  try { await api.delete(`/api/admin/packages/${p.id}`); loadTab('packages'); showToast('已处理', 'success') }
  catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
async function setCardStatus(c, status) {
  if (busy.value) return
  busy.value = true
  try { await api.put(`/api/admin/cards/${c.id}/status`, { status }); await loadCards(); showToast('状态已更新', 'success') }
  catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
// 代编辑名片资料：编辑能力只收在后台弹窗里，公开名片页（/c/:slug）对任何人都渲染访客视图
function openCardEdit(c) {
  cardEditId.value = c.id; cardEditSlug.value = c.slug || ''
  const form = {}
  for (const k of cardEditFields) form[k] = c[k] || ''
  cardEditForm.value = form
  cardEditTags.value = Array.isArray(c.tags) ? c.tags.join(',') : (c.tags || '')
  cardEditModal.value = true
}
async function saveCardEdit() {
  if (cardEditBusy.value || !cardEditId.value) return
  cardEditBusy.value = true
  try {
    const payload = { ...cardEditForm.value }
    payload.tags = cardEditTags.value.split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0, 8)
    await api.put(`/api/admin/cards/${cardEditId.value}`, payload)
    cardEditModal.value = false
    await loadCards()
    showToast('已保存', 'success')
  } catch (e) { showToast(e.message, 'error') } finally { cardEditBusy.value = false }
}
async function markPaid(o) {
  if (busy.value) return
  busy.value = true
  try { await api.post(`/api/orders/${o.id}/mark-paid`); await loadOrders(); showToast('已标记支付，名片已开通', 'success') }
  catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
async function setUserStatus(u) {
  if (busy.value) return
  busy.value = true
  try { await api.put(`/api/admin/users/${u.id}/status`, { status: u.status === 'active' ? 0 : 1 }); await loadTab('users'); showToast('已更新', 'success') }
  catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
async function togglePromoter(u) {
  if (busy.value) return
  busy.value = true
  try {
    const r = (await api.put(`/api/admin/users/${u.id}/promoter`, { enabled: !u.is_promoter })).data.data
    u.is_promoter = r.isPromoter ? 1 : 0
    u.invite_code = r.inviteCode || ''
    showToast(r.isPromoter ? '已设为推广员' : '已取消推广员', 'success')
  } catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
async function loadWithdrawals() {
  withdrawals.value = (await api.get('/api/admin/promo/withdrawals', { params: { status: wdStatus.value } })).data.data
}
async function reviewWithdrawal(w, approve) {
  if (busy.value) return
  busy.value = true
  try {
    await api.put(`/api/admin/promo/withdrawals/${w.id}/review`, { approve, adminNote: '' })
    showToast(approve ? '已通过，请线下打款' : '已驳回，金额已退回余额', 'success')
    await Promise.all([loadWithdrawals(), api.get('/api/admin/promo/overview').then(r => { promoOverview.value = r.data.data })])
  } catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
// 域名校验文件列表：cfg.wechat_verify_files 存 JSON 字符串 [{name,content}]，这里是它的响应式视图。
const verifyFiles = computed(() => {
  try { const a = JSON.parse(cfg.value.wechat_verify_files || '[]'); return Array.isArray(a) ? a : [] } catch { return [] }
})
function setVerifyFiles(list) { cfg.value.wechat_verify_files = JSON.stringify(list) }
function onVerifyFilesChosen(e) {
  const input = e.target
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  const list = verifyFiles.value.slice()
  let pending = files.length
  let added = 0
  for (const file of files) {
    // 文件名只拦路径穿越/非 .txt；微信给的名字即使带 (1) 后缀也接受
    if (!/\.txt$/i.test(file.name) || file.name.includes('..') || /[\\/]/.test(file.name)) {
      showToast(`「${file.name}」不是合法的 .txt 校验文件，已跳过`, 'error')
      if (!--pending) finish()
      continue
    }
    if (file.size > 64 * 1024) {
      showToast(`「${file.name}」超过 64KB，已跳过`, 'error')
      if (!--pending) finish()
      continue
    }
    const reader = new FileReader()
    reader.onload = () => {
      const content = String(reader.result || '').replace(/\s+/g, '')
      if (!content) {
        showToast(`「${file.name}」内容为空，已跳过`, 'error')
      } else {
        const idx = list.findIndex(x => x && x.name === file.name)
        const item = { name: file.name, content }
        if (idx >= 0) list[idx] = item; else list.push(item) // 同名覆盖，方便重新上传
        added++
      }
      if (!--pending) finish()
    }
    reader.onerror = () => {
      showToast(`读取「${file.name}」失败`, 'error')
      if (!--pending) finish()
    }
    reader.readAsText(file)
  }
  function finish() {
    if (added) { setVerifyFiles(list); showToast(`已读取 ${added} 个校验文件，点保存后生效`, 'success') }
  }
}
function removeVerifyFile(i) {
  const list = verifyFiles.value.slice()
  list.splice(i, 1)
  setVerifyFiles(list)
}

function onVerifyFileChosen(e) {
  const input = e.target
  const file = input.files && input.files[0]
  input.value = ''
  if (!file) return
  if (!/^MP_verify_[A-Za-z0-9_-]{1,64}\.txt$/.test(file.name)) {
    showToast('请选择微信提供的 MP_verify_xxx.txt 校验文件', 'error')
    return
  }
  if (file.size > 64 * 1024) {
    showToast('校验文件不能超过 64KB', 'error')
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const content = String(reader.result || '').replace(/\s+/g, '')
    if (!content) { showToast('校验文件内容为空，请确认文件内容', 'error'); return }
    cfg.value.wechat_oauth_verify_name = file.name
    cfg.value.wechat_oauth_verify_content = content
    showToast('已读取校验文件，点保存后生效', 'success')
  }
  reader.onerror = () => showToast('读取文件失败，请重试', 'error')
  reader.readAsText(file)
}

// 密钥文件上传：只在浏览器里读成文本塞进 cfg，随分组保存统一 PUT。
// 绝不用 /api/upload——那条链路会产生可公开访问的 URL，密钥不能落到上传目录。
function onSecretFileChosen(e, f) {
  const input = e.target
  const file = input.files && input.files[0]
  input.value = '' // 允许重复选同一个文件
  if (!file) return
  const max = Number(f.maxBytes) || 20000
  if (file.size > max) { showToast(`文件不能超过 ${max} 字节`, 'error'); return }
  const isPem = String(f.accept || '').includes('.pem')
  const reader = new FileReader()
  reader.onload = () => {
    const text = String(reader.result || '').trim()
    if (!text) { showToast('文件内容为空，请确认文件内容', 'error'); return }
    if (isPem && !/-----BEGIN [A-Z ]+-----[\s\S]*-----END [A-Z ]+-----/.test(text)) {
      showToast('不是有效的 PEM 文件，请选择商户私钥 / 平台证书原文', 'error')
      return
    }
    cfg.value[f.key] = text
    delete cfg.value[f.key + '_fp'] // 旧指纹已不代表新内容，保存后由服务端重新下发
    pendingSecrets.value[f.key] = true
    manualSecrets.value[f.key] = false
    showToast(`已读取「${f.label}」文件，点保存后生效`, 'success')
  }
  reader.onerror = () => showToast('读取文件失败，请重试', 'error')
  reader.readAsText(file)
}
function backToFileMode(f) {
  manualSecrets.value[f.key] = false
  pendingSecrets.value[f.key] = false
  cfg.value[f.key] = '' // 未保存的手动输入直接丢弃，空值在服务端视为「不修改」
}

// ---------- 图片字段：上传 + 裁剪（站点 LOGO） ----------
// 多图字段（分享图片池）的存储口径：cfg 里仍是换行分隔 URL 文本，与旧手填数据/服务端 normalizePool 直接兼容
const imageList = k => String(cfg.value[k] || '').split('\n').map(s => s.trim()).filter(Boolean)
function removeImage(k, i) {
  const arr = imageList(k)
  arr.splice(i, 1)
  cfg.value[k] = arr.join('\n')
}
function openImageCropper(f) {
  cropperField.value = f.key
  cropperShow.value = true
}
// 裁剪弹窗确认 → 上传 PNG → 回填 URL；落库仍需点「保存分组」（与 MSHOP 同口径：上传成功≠已保存）
async function onImageCropped(blob, resolve, reject) {
  try {
    // keepFormat=1：LOGO 给微信分享卡片 / og 抓取方读取，必须保留 PNG，不能被归一化转 WebP
    const fd = new FormData()
    fd.append('file', new File([blob], 'logo.png', { type: 'image/png' }))
    fd.append('keepFormat', '1')
    fd.append('maxEdge', '512')
    // 站点 LOGO 裁掉图片自带透明边（不裁会在侧栏/加载层里显得偏小）；二维码等其他字段绝不裁（静音区会被误删）
    if (cropperField.value === 'site_logo') fd.append('trim', '1')
    // 后台会话只有 mcard_admin_token；显式带后台 token 上传（/api/upload 的 authRequired 与后台登录同一条 JWT 体系）
    const { data } = await api.post('/api/upload', fd, {
      headers: {
        'Content-Type': 'multipart/form-data',
        Authorization: `Bearer ${localStorage.getItem('mcard_admin_token') || ''}`
      }
    })
    const url = data?.data?.url
    if (!url) throw new Error('上传未返回图片地址')
    // 多图字段追加而非覆盖；单图字段直接回填
    const field = (currentGroup.value?.fields || []).find(x => x.key === cropperField.value)
    if (field && field.type === 'images') {
      const arr = imageList(cropperField.value)
      if (arr.length >= 10) { showToast('最多 10 张', 'error'); reject(new Error('最多 10 张')); return }
      cfg.value[cropperField.value] = [...arr, url].join('\n')
    } else {
      cfg.value[cropperField.value] = url
      delete cfgRemoved.value[cropperField.value]
    }
    showToast('图片已上传，点「保存分组」后生效', 'success')
    resolve()
  } catch (e) {
    showToast(e.message || '图片上传失败', 'error')
    reject(e)
  }
}

async function saveGroup() {
  if (busy.value || !currentGroup.value) return
  busy.value = true
  try {
    const payload = {}
    for (const f of currentGroup.value.fields || []) payload[f.key] = cfg.value[f.key] ?? ''
    // 显式移除过的图片字段：带 _removed 白名单，服务端才允许把空值落库
    const removed = (currentGroup.value.fields || []).filter(f => f.type === 'image' && cfgRemoved.value[f.key]).map(f => f.key)
    if (removed.length) payload._removed = removed
    await api.put('/api/admin/config', payload)
    showToast(`「${currentGroup.value.label}」已保存，即时生效`, 'success')
    await loadTab('config')
    // 站点名称/LOGO/简介改动即时同步浏览器身份层（标题/favicon/meta 描述），不等下次整页进站
    loadSiteConfig(api)
  } catch (e) { showToast(e.message, 'error') } finally { busy.value = false }
}
async function testSms() {
  if (smsBusy.value) return
  if (!smsPhone.value) return showToast('请填写测试手机号', 'error')
  smsBusy.value = true
  try { await api.post('/api/admin/sms/test', { phone: smsPhone.value }); showToast('测试码已发送', 'success') }
  catch (e) { showToast(e.message, 'error') } finally { smsBusy.value = false }
}
// 更新完成后 lastResult 变成 kind='apply'，原来的 check 缓存会停留在「发现新版本」。
// 用「运行中的 commit == 检查到的远端 commit」自愈纠正，避免用户误以为还有新版。
function reconcileCheckResult(d) {
  const r = d?.config?.lastResult
  if (r?.kind === 'check') checkResult.value = r
  else if (checkResult.value && r?.kind === 'apply' && r.updated === false && r.hasUpdate === false) {
    checkResult.value = { ...checkResult.value, hasUpdate: false }
  } else if (checkResult.value && d?.runningCommit && checkResult.value.remoteCommit && d.runningCommit === checkResult.value.remoteCommit) {
    checkResult.value = { ...checkResult.value, hasUpdate: false }
  }
}

async function loadUpdate() {
  const d = (await api.get('/api/admin/update/status')).data.data
  updateInfo.value = d
  updCfg.value = { ...(d.config || {}) }
  if (d.progress) progress.value = d.progress
  reconcileCheckResult(d)
}

// 轮询：异步任务在后端跑，前端每 1s 拉一次进度；重启导致短暂断连时继续重试，不误判失败
function startPolling(kind, onDone) {
  clearInterval(pollTimer)
  let misses = 0
  let doneCalled = false
  const tick = async () => {
    try {
      misses = 0
      const d = (await api.get('/api/admin/update/status')).data.data
      updateInfo.value = d
      if (d.progress) progress.value = d.progress
      reconcileCheckResult(d)
      if (d.progress && d.progress.done) {
        if (doneCalled) return
        doneCalled = true
        clearInterval(pollTimer)
        // onDone 返回 true = 它自己接管 busy（如 apply 排定重启后要等恢复），这里不提前释放
        const keepBusy = onDone(d.progress) === true
        if (!keepBusy) {
          updBusy.value = false
          setTimeout(() => loadUpdate().catch(() => {}), kind === 'apply' ? 3500 : 200)
        }
      }
    } catch (e) {
      misses++
      // 重启窗口期接口 502/超时属预期，连续 30 次（30s）才判定为失联
      if (misses >= 30) {
        clearInterval(pollTimer)
        updBusy.value = false
        progress.value = { ...progress.value, done: true, error: '更新服务失联，请稍后刷新页面查看结果' }
      }
    }
  }
  pollTimer = setInterval(tick, 1000)
  tick()
}

async function checkUpdate() {
  if (updBusy.value) return
  updBusy.value = true
  progress.value = { kind: 'check', step: '正在启动检查…', pct: 2, detail: '', done: false, error: '' }
  try {
    await api.post('/api/admin/update/check') // 立即返回，不再等后端跑完
    startPolling('check', p => {
      if (p.error) showToast(`检查失败：${p.error}`, 'error')
      else if (checkResult.value?.stale) showToast('远端不可用，已显示上次检查结果', 'error')
      else showToast(checkResult.value?.hasUpdate ? `发现新版本 v${checkResult.value.latest}` : '已是最新版本', 'success')
    })
  } catch (e) { updBusy.value = false; showToast(e.message, 'error') }
}
// 等待重启恢复：进程退出→pm2 拉起有 1~3 秒 502 窗口，期间静默重试，恢复后再放行 UI。
// updBusy 保持 true 直到确认恢复，避免用户在窗口期切 tab/点按钮撞断连弹错误。
function waitAfterRestart(doneMsg) {
  let retried = 0
  const recheck = setInterval(async () => {
    try {
      const d = (await api.get('/api/admin/update/status')).data.data
      updateInfo.value = d
      if (!d.needsRestart && !d.progress?.restartScheduled) {
        clearInterval(recheck); updBusy.value = false
        showToast(doneMsg, 'success')
        reconcileCheckResult(d)
      }
    } catch (e) {
      // 断连属预期，交给请求层的 GET 重试兜底；这里只计数防永久卡死
      if (++retried > 40) { clearInterval(recheck); updBusy.value = false; showToast('服务重启较慢，请刷新页面确认', 'error') }
    }
  }, 1500)
}

async function applyUpdate() {
  if (updBusy.value) return
  applyOpen.value = false
  updBusy.value = true
  progress.value = { kind: 'apply', step: '正在启动更新…', pct: 2, detail: '', done: false, error: '' }
  try {
    await api.post('/api/admin/update/apply')
    startPolling('apply', p => {
      if (p.error) showToast(`更新失败：${p.error}`, 'error')
      else {
        // apply 成功即已追上远端：立刻清掉「发现新版本」缓存
        if (checkResult.value) checkResult.value = { ...checkResult.value, hasUpdate: false }
        // 关键时序：服务端已排定重启时，不能拿到 done 就弹「更新完成」放行——
        // 此时进程还没退出、随后有 502 窗口。先提示重启中，等恢复再给最终提示。
        if (p.restartScheduled) {
          showToast('更新完成，服务正在重启，请稍候…', 'success')
          waitAfterRestart('服务已重启，新代码已生效')
          return true // 接管 busy，等重启恢复再释放
        }
        showToast('更新完成', 'success')
      }
    })
  } catch (e) { updBusy.value = false; showToast(e.message, 'error') }
}
async function restartService() {
  if (restartBusy.value || updBusy.value) return
  restartBusy.value = true
  try {
    await api.post('/api/admin/update/restart')
    showToast('正在重启服务，页面会短暂断连…', 'success')
    // 重启后重新拉状态：needsRestart 消失即生效；断连期重试
    let retried = 0
    const recheck = setInterval(async () => {
      try {
        const d = (await api.get('/api/admin/update/status')).data.data
        updateInfo.value = d
        if (!d.needsRestart) {
          clearInterval(recheck); restartBusy.value = false
          showToast('服务已重启，新代码已生效', 'success')
        }
      } catch (e) {
        if (++retried > 30) { clearInterval(recheck); restartBusy.value = false; showToast('重启超时，请刷新页面确认', 'error') }
      }
    }, 1500)
  } catch (e) { restartBusy.value = false; showToast(e.message, 'error') }
}
async function saveUpdateConfig() {
  if (updBusy.value) return
  updBusy.value = true
  try { await api.put('/api/admin/update/config', updCfg.value); showToast('更新设置已保存', 'success'); await loadUpdate() }
  catch (e) { showToast(e.message, 'error') } finally { updBusy.value = false }
}
</script>

<style scoped>
/* 版本更新页 */
.upd-overview { padding: 0; overflow: hidden; }
.upd-overview-main { display: flex; align-items: center; gap: 20px; padding: 22px 24px; background: linear-gradient(120deg, #12224a, #1d3f8c 60%, #2563eb); color: #fff; flex-wrap: wrap; }
.upd-ver { min-width: 130px; }
.upd-ver-label { font-size: 11px; letter-spacing: 1px; color: #bfdbfe; }
.upd-ver-num { font-size: 30px; font-weight: 800; letter-spacing: -.8px; margin: 4px 0 2px; line-height: 1.1; font-variant-numeric: tabular-nums; }
.upd-ver-num.is-new { color: #fbbf24; }
.upd-ver-hash { font-size: 11px; color: #93c5fd; }
.upd-ver-arrow { font-size: 26px; color: #60a5fa; opacity: .7; padding: 0 2px; }
.upd-status { margin-left: auto; display: flex; flex-direction: column; align-items: flex-end; gap: 10px; }
.upd-pill { display: inline-block; padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; border: 1px solid transparent; }
.upd-pill.ok { background: rgba(74,222,128,.16); color: #86efac; border-color: rgba(74,222,128,.35); }
.upd-pill.new { background: rgba(251,191,36,.16); color: #fcd34d; border-color: rgba(251,191,36,.4); }
.upd-pill.warn { background: rgba(251,146,60,.18); color: #fdba74; border-color: rgba(251,146,60,.4); }
.upd-pill.idle { background: rgba(255,255,255,.12); color: #dbeafe; border-color: rgba(255,255,255,.2); }
.upd-status-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 11px; color: #bfdbfe; }
.upd-ops { display: flex; align-items: center; gap: 16px; padding: 16px 24px; flex-wrap: wrap; }
.upd-ops-btns { display: flex; gap: 10px; flex-wrap: wrap; }
.upd-ops-note { flex: 1; min-width: 220px; text-align: right; }

.upd-notice { display: flex; align-items: flex-start; gap: 12px; margin-top: 14px; padding: 13px 16px; border-radius: 12px; }
.upd-notice.warn { background: #fff7ed; border: 1px solid #fed7aa; }
.upd-notice.info { background: #eff6ff; border: 1px solid #dbeafe; }
.upd-notice-ico { width: 24px; height: 24px; flex: 0 0 24px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: 13px; color: #fff; }
.upd-notice.warn .upd-notice-ico { background: #ea580c; }
.upd-notice.info .upd-notice-ico { background: #2563eb; }
.upd-notice > div:last-child { display: flex; flex-direction: column; gap: 3px; }
.upd-notice b { font-size: 13px; }
.upd-notice.warn b { color: #c2410c; }
.upd-notice.info b { color: #1e40af; }
.upd-notice span { font-size: 12px; color: var(--muted); line-height: 1.5; }

.upd-progress { margin-top: 14px; padding: 14px 16px; border-radius: 12px; background: #f8fafc; border: 1px solid var(--line); }
.upd-progress-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; font-size: 13px; }
.upd-progress-track { height: 8px; border-radius: 6px; background: #e2e8f0; overflow: hidden; }
.upd-progress-track i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, #60a5fa, #2563eb); transition: width .5s ease; }

.upd-cols { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(320px, .9fr); gap: 14px; margin-top: 14px; align-items: start; }
.upd-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.upd-card { margin: 0; }
.upd-notes { margin: 0; padding: 12px 14px; background: #f8fafc; border: 1px solid var(--line); border-radius: 10px; font-size: 12px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow: auto; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--text); }
.upd-empty { padding: 36px 16px; text-align: center; color: var(--muted); font-size: 13px; }
@media (max-width: 900px) { .upd-cols { grid-template-columns: 1fr; } .upd-status { margin-left: 0; align-items: flex-start; } .upd-status-meta { align-items: flex-start; } .upd-ops-note { text-align: left; } }

/* 登录 */
.login-page { min-height: 100vh; display: grid; place-items: center; padding: 20px; position: relative; overflow: hidden; background: radial-gradient(900px 500px at 20% 10%, #1e3a8a, transparent 60%), linear-gradient(135deg, #0b1224, #131e3a 60%, #0f172a); }
.login-bg { position: absolute; top: 0; right: 0; bottom: 0; left: 0; opacity: .8; }
.login-card { position: relative; width: min(100%, 410px); padding: 32px; box-shadow: 0 24px 70px rgba(0,0,0,.35); border: 0; }
.login-logo { width: 48px; height: 48px; display: grid; place-items: center; font-size: 26px; font-weight: 800; color: #4338ca; }
.login-logo-img { object-fit: contain; padding: 4px; background: none; box-shadow: 0 8px 20px rgba(0,0,0,.25); }
.brand { font-size: 20px; font-weight: 800; margin-top: 14px; }
.brand em { color: var(--primary); font-style: normal; }
.brand small { font-size: 12px; font-weight: 500; color: var(--muted); }
.login-card h2 { margin: 18px 0 2px; font-size: 24px; }
.login-tip { text-align: center; margin-top: 14px; }
.login-back { display: block; text-align: center; margin-top: 8px; }

/* 布局 */
.admin-layout { display: flex; min-height: 100vh; }
.side { width: 224px; flex: 0 0 224px; background: linear-gradient(180deg, #0f172a, #111c33); color: #cbd5e1; padding: 18px 12px; display: flex; flex-direction: column; position: sticky; top: 0; height: 100vh; z-index: 60; }
.side-brand { display: flex; align-items: stretch; gap: 10px; font-size: 18px; font-weight: 800; color: #fff; padding: 4px 8px 22px; }
.side-brand > div { line-height: 22px; }
.side-brand small { display: block; margin-top: 2px; font-size: 10px; line-height: 14px; color: #64748b; font-weight: 400; }
.side-brand em { color: #60a5fa; font-style: normal; }
.side-logo { width: 50px; height: auto; align-self: stretch; display: grid; place-items: center; font-size: 24px; color: #fff; flex-shrink: 0; }
.side-logo-img { object-fit: contain; padding: 0; background: none; color: #0f172a; width: auto; max-width: 50px; height: 38px; }
.side-label { font-size: 10px; letter-spacing: 1px; color: #475569; padding: 12px 12px 6px; text-transform: uppercase; }
.side button, .side-foot a, .side-foot button { display: flex; align-items: center; gap: 11px; width: 100%; text-align: left; padding: 10px 12px; border-radius: 9px; font-size: 13px; color: #cbd5e1; transition: .18s; margin: 2px 0; }
.side button:hover, .side-foot a:hover, .side-foot button:hover { background: #1e293b; color: #fff; }
.side button.on { background: linear-gradient(135deg, #2563eb, #4338ca); color: #fff; font-weight: 700; box-shadow: 0 6px 16px rgba(37,99,235,.28); }
/* 配置中心的大类子菜单（站点运营/平台接入）：缩进一层 */
.side button.sub { padding-left: 34px; font-size: 12.5px; }
.side-foot { margin-top: auto; border-top: 1px solid #1e293b; padding-top: 12px; display: flex; flex-direction: column; gap: 2px; }
.side-foot a, .side-foot button { color: #94a3b8; font-size: 12px; }
.ico { width: 17px; height: 17px; flex: 0 0 17px; }
.main { flex: 1; min-width: 0; }
.topbar { position: sticky; top: 0; z-index: 50; height: 60px; display: flex; align-items: center; gap: 12px; padding: 0 22px; background: rgba(255,255,255,.9); backdrop-filter: blur(14px); border-bottom: 1px solid var(--line); }
.topbar .spacer { flex: 1; }
.crumb { color: var(--muted); font-size: 13px; }
.crumb span { margin: 0 7px; color: #cbd5e1; }
.crumb b { color: var(--text); }
.clock { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.icon-btn { width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center; color: var(--muted); }
.icon-btn:hover { background: #f1f5f9; color: var(--primary); }
.icon-btn:disabled { opacity: .5; cursor: not-allowed; }
.menu-toggle { display: none; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.who { display: flex; align-items: center; gap: 9px; padding-left: 12px; border-left: 1px solid var(--line); }
.avatar { width: 32px; height: 32px; border-radius: 50%; background: linear-gradient(135deg, #dbeafe, #e0e7ff); color: #4338ca; display: grid; place-items: center; font-size: 11px; font-weight: 800; }
.who-text b, .who-text small { display: block; line-height: 1.3; }
.who-text b { font-size: 12px; }
.who-text small { font-size: 10px; color: var(--muted); }
.main-body { padding: 20px 22px 60px; }

/* 概览 */
.hero { position: relative; overflow: hidden; border-radius: 18px; padding: 26px 30px; min-height: 168px; color: #fff; background: linear-gradient(120deg, #12224a, #1d3f8c 55%, #2563eb); box-shadow: 0 12px 34px rgba(30,58,138,.22); }
.hero-content { position: relative; z-index: 1; }
.hero-tag { display: inline-flex; align-items: center; gap: 6px; font-size: 10px; letter-spacing: 1.2px; padding: 4px 10px; border-radius: 999px; background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.2); }
.hero-tag i { width: 6px; height: 6px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 8px #4ade80; }
.hero h1 { font-size: 27px; margin: 10px 0 4px; letter-spacing: -.5px; }
.hero p { font-size: 12px; color: #bfdbfe; }
.hero-meta { display: flex; flex-wrap: wrap; gap: 20px; margin-top: 16px; font-size: 11px; color: #bfdbfe; }
.hero-meta b { display: block; font-size: 18px; color: #fff; font-variant-numeric: tabular-nums; }
.hero-badge { position: absolute; right: 30px; top: 26px; text-align: right; font-size: 10px; letter-spacing: 2px; line-height: 1.5; color: rgba(255,255,255,.35); font-weight: 800; }
.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 12px; margin-top: 16px; }
.kpi { position: relative; padding: 16px 16px 14px; overflow: hidden; }
.kpi::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--tone); }
.kpi-ico { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: var(--tone-bg); color: var(--tone); }
.kpi-val { display: block; font-size: 23px; margin: 10px 0 2px; letter-spacing: -.5px; font-variant-numeric: tabular-nums; }
.kpi-label { font-size: 12px; color: var(--muted); }
.kpi-sub { display: block; font-size: 10px; color: #94a3b8; margin-top: 3px; }
.tone-blue { --tone: #3b82f6; --tone-bg: #eff6ff; }
.tone-violet { --tone: #8b5cf6; --tone-bg: #f5f3ff; }
.tone-green { --tone: #10b981; --tone-bg: #ecfdf5; }
.tone-amber { --tone: #f59e0b; --tone-bg: #fffbeb; }
.tone-rose { --tone: #f43f5e; --tone-bg: #fff1f2; }
.tone-cyan { --tone: #06b6d4; --tone-bg: #ecfeff; }
.chart-row { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(260px, 1fr); gap: 14px; margin-top: 14px; }
.panel { padding: 16px 18px; }
.panel-head { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.panel-head.inner { padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.panel-head h2 { font-size: 16px; }
.panel-head h3 { font-size: 14px; }
.panel-head .small { margin-left: auto; }
.panel-head.stand-alone { margin: 0 0 12px; }
.filter-bar { display: flex; gap: 6px; margin-left: auto; flex-wrap: wrap; }
.chip { padding: 5px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg-card, #fff); color: var(--muted, #64748b); font-size: 12px; cursor: pointer; }
.chip.on { border-color: #2563eb; background: #eff6ff; color: #2563eb; font-weight: 700; }
.promo-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
.promo-kpi { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg-card, #fff); }
.promo-kpi span { font-size: 12px; color: var(--muted, #64748b); }
.promo-kpi b { font-size: 18px; }
.promo-kpi b.ok { color: #10b981; }
.promo-kpi b.off { color: #94a3b8; }
.link { margin-left: auto; color: var(--primary); font-size: 12px; }
.chart-wrap { height: 168px; }
.line-chart { width: 100%; height: 140px; overflow: visible; }
.chart-labels { display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; margin-top: 4px; }
.status-body { display: flex; align-items: center; gap: 22px; padding: 8px 0; }
.donut { width: 116px; height: 116px; border-radius: 50%; display: grid; place-items: center; flex: 0 0 116px; }
.donut-hole { width: 80px; height: 80px; border-radius: 50%; background: #fff; display: grid; place-items: center; text-align: center; }
.donut-hole b { font-size: 20px; }
.donut-hole small { font-size: 10px; color: var(--muted); }
.status-list { flex: 1; display: flex; flex-direction: column; gap: 12px; font-size: 12px; }
.status-list > div { display: flex; align-items: center; gap: 8px; }
.status-list b { margin-left: auto; font-size: 14px; }
.dot { width: 8px; height: 8px; border-radius: 50%; }
.dot.green { background: #10b981; } .dot.gray { background: #cbd5e1; } .dot.blue { background: #3b82f6; }
.two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; margin-top: 14px; }
.two-col .table-wrap { margin: 0 -6px; }

/* 表格页 */
.pkg-switch { display: inline-flex; align-items: center; gap: 8px; }
.switch { position: relative; width: 38px; height: 20px; flex: 0 0 38px; padding: 2px; border: 0; border-radius: 10px; background: #cbd5e1; cursor: pointer; transition: background .18s ease; }
.switch i { display: block; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(15,23,42,.3); transition: transform .18s ease; }
.switch.on { background: #10b981; }
.switch.on i { transform: translateX(18px); }
.switch:disabled { opacity: .55; cursor: not-allowed; }
.switch-label { font-size: 12px; color: var(--muted, #64748b); }
.filter-row { display: flex; gap: 10px; margin-bottom: 14px; max-width: 720px; }
.filter-row .input { flex: 1; }
.filter-row .select { width: 170px; }

/* 对象存储 */
.oss-section { max-width: 1100px; }
.oss-status { display: flex; flex-wrap: wrap; gap: 16px 28px; align-items: flex-start; }
.oss-status-item { display: flex; flex-direction: column; gap: 4px; min-width: 120px; }
.oss-status-item b { font-size: 14px; }
.oss-status-item .mono { font-size: 12px; }
.oss-actions { display: flex; gap: 8px; margin-left: auto; align-items: center; }
/* 存量同步面板 */
.oss-migrate { padding: 14px; margin-bottom: 16px; background: var(--bg-page, #f8fafc); border: 1px solid var(--line); border-radius: 10px; }
.oss-migrate-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.oss-migrate-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.oss-bar { height: 8px; border-radius: 4px; background: rgba(0,0,0,.08); overflow: hidden; }
.oss-bar i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, var(--primary, #2563eb), #4e9a8f); transition: width .4s; }
.cfg-region { display: flex; flex-direction: column; gap: 6px; }
.oss-files-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 16px 0 10px; }
.oss-files-head .input { width: 240px; }

/* 定位管理 */
.region-section { max-width: 1100px; }
.region-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.region-filters { display: flex; gap: 8px; }
.region-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; padding: 14px; margin-bottom: 14px; background: var(--bg-page, #f8fafc); border-radius: 10px; border: 1px solid var(--line); }
.region-form .field label { font-size: 12px; }
.region-form-actions { display: flex; gap: 8px; align-items: flex-end; }
.mono { font-family: ui-monospace, Menlo, Consolas, monospace; }
.mu-edit { border: 0; background: transparent; padding: 0; color: var(--primary, #a62b2b); font-size: 12px; cursor: pointer; }
.mu-edit:hover { text-decoration: underline; }
.mi-item { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--line, #f3f5f9); }
.mi-item audio { width: 100%; height: 32px; margin-top: 8px; }

/* 配置中心 */
.config-section { max-width: 1100px; }
.config-layout { display: flex; flex-direction: column; gap: 14px; }
/* 分组导航：横向胶囊条，吸顶（topbar 60px 下方）随长表单滚动；进度以 n/m 徽标呈现 */
.config-tabs { position: sticky; top: 70px; z-index: 5; display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; }
.config-tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 999px; font-size: 13px; color: #475569; }
.config-tabs button .ico { width: 15px; height: 15px; }
.config-tabs button:hover { background: #f1f5f9; }
.config-tabs button.on { background: var(--primary); color: #fff; font-weight: 700; }
.config-tabs button small { font-size: 10px; color: #94a3b8; }
.config-tabs button.on small { color: rgba(255,255,255,.85); }
.config-main { min-height: 420px; }
.cfg-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 18px; padding-top: 16px; }
/* 大字段通栏（textarea/图片/文件类），短输入两两成行对齐 */
.cfg-fields .field-wide { grid-column: 1 / -1; }
.cfg-fields .field label { display: flex; align-items: center; gap: 8px; }
.eye { margin-left: auto; color: var(--muted); display: grid; place-items: center; }
.eye:hover { color: var(--primary); }
.eye .ico { width: 15px; height: 15px; }
.cfg-static { display: flex; align-items: center; min-height: 38px; padding: 8px 12px; border: 1px dashed var(--line); border-radius: 8px; background: #f8fafc; color: var(--muted); font-size: 13px; word-break: break-all; }
.cfg-file { display: flex; flex-direction: column; gap: 6px; }
/* 图片字段（站点 LOGO）：上传框 + 说明，点击弹出裁剪弹窗 */
.cfg-image { display: flex; flex-direction: column; gap: 6px; }
.cfg-image-row { display: flex; align-items: center; gap: 10px; }
.cfg-image-box { position: relative; width: 72px; height: 72px; border-radius: 10px; border: 1px dashed rgba(148,163,184,.45); background: rgba(148,163,184,.08); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; cursor: pointer; overflow: hidden; }
.cfg-image-box img { width: 100%; height: 100%; object-fit: contain; background: #fff; }
.cfg-image-box .cfg-image-hint { position: absolute; left: 0; right: 0; bottom: 0; padding: 2px 0; font-size: 11px; text-align: center; color: #fff; background: rgba(15,23,42,.62); opacity: 0; transition: opacity .15s; }
.cfg-image-box.has-img:hover .cfg-image-hint { opacity: 1; }
.cfg-image-plus { font-size: 22px; line-height: 1; color: var(--primary); }
.cfg-image-text { font-size: 11px; color: var(--muted, #94a3b8); }
.cfg-image-box.add:hover { border-color: var(--primary); }
.cfg-file-btn { display: inline-flex; align-items: center; justify-content: center; width: fit-content; padding: 8px 14px; border: 1px solid var(--primary); border-radius: 8px; color: var(--primary); font-size: 13px; cursor: pointer; }
.cfg-file-btn:hover { background: rgba(59,130,246,.06); }
.cfg-file-btn input { position: absolute; width: 1px; height: 1px; opacity: 0; overflow: hidden; }
.verify-file-list { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; }
.verify-file-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; }
.verify-file-row a { color: var(--primary); word-break: break-all; }
.cfg-manual-link { width: fit-content; color: var(--muted); font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
.cfg-manual-link:hover { color: var(--primary); }
.cfg-hint { display: block; margin-top: 6px; line-height: 1.5; }
/* 布尔滑块开关（推广分销开关等 type=boolean 字段）：与 .switch 按钮同行，高度对齐普通输入框 */
.cfg-boolean { display: flex; align-items: center; gap: 10px; min-height: 38px; }
/* 多图字段（分享图片池）：缩略图网格，与上传框同行流式排列 */
.cfg-images-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.cfg-images-item { position: relative; width: 86px; height: 86px; border-radius: 8px; overflow: hidden; border: 1px solid var(--line); }
.cfg-images-item img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cfg-images-del { position: absolute; top: 2px; right: 2px; width: 20px; height: 20px; border-radius: 50%; background: rgba(0,0,0,.55); color: #fff; font-size: 14px; line-height: 1; display: flex; align-items: center; justify-content: center; }
.cfg-images-del:hover { background: var(--danger, #e5484d); }
.cfg-actions { display: flex; align-items: center; gap: 14px; justify-content: flex-end; padding-top: 16px; margin-top: 6px; border-top: 1px solid var(--line); }
.sms-test { margin-top: 18px; padding-top: 6px; border-top: 1px dashed var(--line); }
/* 分组附块（定位与地图→区划数据 / 对象存储 OSS→状态与文件）：原独立页并入配置中心，随分组显隐 */
.cfg-extra { margin-top: 16px; padding-top: 14px; border-top: 1px dashed var(--line); display: flex; flex-direction: column; gap: 12px; }
.sms-row { display: flex; gap: 10px; max-width: 520px; }
.config-card { max-width: 640px; }
@media (max-width: 900px) { .chart-row { grid-template-columns: 1fr; } .config-tabs { top: 64px; } }
@media (max-width: 640px) { .cfg-fields { grid-template-columns: 1fr; } .clock, .who-text { display: none; } .menu-toggle { display: grid; } .side { position: fixed; left: 0; transform: translateX(-100%); transition: transform .22s; } .side.open { transform: translateX(0); } .side-overlay { position: fixed; top: 0; right: 0; bottom: 0; left: 0; background: rgba(15,23,42,.5); z-index: 55; } .main-body { padding: 16px 14px 50px; } .hero-badge { display: none; } }
</style>
