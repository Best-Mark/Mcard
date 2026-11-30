// 宣传页搜索文本提取（2026-11-30）：集市搜索要把「已发布 + 已关联名片」的宣传页内容并进
// 该名片的检索范围（用户场景：发布招聘宣传页后，搜「招聘」/岗位名能找到这张名片）。
// 只取用户可读文本字段（标题/正文/按钮文案等），绝不取 URL/颜色/几何值，避免脏词混入检索。
// 结构唯一真相源 = h5.js sanitizeSchema：pages[].blocks（老流式）+ pages[].els（自由画布/组件）。

const TEXT_KEYS = ['title', 'subtitle', 'heading', 'body', 'desc', 'text', 'label', 'buttonText', 'successText', 'value']

// 单页文本：els 与 blocks 里命中文本键的字符串按序拼接
function pageText(page) {
  const els = (Array.isArray(page?.els) ? page.els : []).concat(Array.isArray(page?.blocks) ? page.blocks : [])
  const out = []
  for (const e of els) {
    if (!e || typeof e !== 'object') continue
    for (const k of TEXT_KEYS) {
      const v = e[k]
      if (typeof v === 'string' && v.trim()) out.push(v.trim())
    }
    if (Array.isArray(e.items)) for (const i of e.items) if (typeof i?.label === 'string' && i.label.trim()) out.push(i.label.trim())
  }
  return out.join(' ')
}

// 整页提取：{ title, text }；schema 非法/为空返回空串，绝不抛错（搜索主流程不被脏数据拖垮）
function extractPromoSearch(page) {
  const title = String(page?.title || '').trim()
  let text = ''
  try {
    const schema = typeof page?.schema === 'string' ? JSON.parse(page.schema) : page?.schema
    const pages = Array.isArray(schema?.pages) ? schema.pages : []
    // 每页截 600 字、整页截 2000 字：搜索相关性用足够，防止超大页拖慢评分
    text = pages.map(pageText).join(' ').slice(0, 2000)
  } catch { text = '' }
  return { title, text: text.slice(0, 2000) }
}

module.exports = { extractPromoSearch }
