const CACHE = 'mcard-v3'

self.addEventListener('install', e => {
  self.skipWaiting()
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return
  // 导航/HTML 一律纯网络：绝不缓存 index.html 壳，避免部署后旧壳引用已删除的 hash chunk 白屏。
  if (e.request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/') {
    e.respondWith(fetch(e.request))
    return
  }
  // 性能（2026-11-29）：cache-first。带 hash 的构建产物与 /uploads 图片（服务端 immutable 长缓存）
  // 内容永不变化，网络优先等于每次切页都白等一轮网络 + 白写一遍缓存；改 cache-first 后
  // 二次访问的静态资源/图片接近瞬时。首次成功响应才入缓存，网络失败回落缓存。
  e.respondWith(
    caches.match(e.request).then(hit => {
      if (hit) return hit
      return fetch(e.request).then(res => {
        if (res && res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {})
        }
        return res
      })
    }).catch(() => caches.match(e.request))
  )
})
