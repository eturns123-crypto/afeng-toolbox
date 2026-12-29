/**
 * 后端接口封装 + 结果状态管理（对应原小程序 wx.cloud.callFunction / globalData.result）
 * 部署后把 API_BASE 改成你的后端域名（例如 https://api.example.com）；
 * 前后端同域部署时保持 '' 即可走同源 /api。
 */
(function (global) {
  // 页面本身跑在本机（127.0.0.1 / localhost / file:）时走同源 /api；
  // 页面被托管到别处（如 doubao.link 在线预览）时，接口回落到本机后端 127.0.0.1:3000
  const _loc = global.location || {}
  const _localPage = !_loc.origin || _loc.protocol === 'file:' || /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(_loc.origin)
  const API_BASE = (global.CONFIG && global.CONFIG.apiBase) || (_localPage ? '' : 'http://127.0.0.1:3000')

  async function postJson(url, payload) {
    const resp = await fetch(API_BASE + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
    if (!resp.ok) throw new Error('网络错误 HTTP ' + resp.status)
    return resp.json()
  }

  async function getJson(url) {
    const resp = await fetch(API_BASE + url, { method: 'GET' })
    if (!resp.ok) throw new Error('网络错误 HTTP ' + resp.status)
    return resp.json()
  }

  // 选图文件转 dataURL（与原云函数入参 dataUri 对齐）
  // 魔搭图像编辑模型要求输入边长不超过 2048px，超限时用 canvas 等比缩小后再上传
  const MAX_IMAGE_EDGE = 2048
  function fileToDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const src = reader.result
        const img = new Image()
        img.onload = () => {
          const w = img.naturalWidth, h = img.naturalHeight
          const longest = Math.max(w, h)
          if (longest <= MAX_IMAGE_EDGE) return resolve(src)
          const scale = MAX_IMAGE_EDGE / longest
          const nw = Math.round(w * scale), nh = Math.round(h * scale)
          const canvas = document.createElement('canvas')
          canvas.width = nw; canvas.height = nh
          const ctx = canvas.getContext('2d')
          ctx.drawImage(img, 0, 0, nw, nh)
          // jpeg 输出（原 png 拍照场景不多，缩放后统一 jpeg 可显著减小体积）
          resolve(canvas.toDataURL('image/jpeg', 0.92))
        }
        img.onerror = () => reject(new Error('图片解析失败'))
        img.src = src
      }
      reader.onerror = () => reject(new Error('图片读取失败'))
      reader.readAsDataURL(file)
    })
  }

  // 图像编辑：type 取值 restore / seal / idphoto / dewatermark / textedit
  // 出图较慢（40~90s），默认走「提交任务 + 轮询」，避免长请求被网关/Nginx 超时剪断
  const AI_POLL_MS = 2500
  const AI_POLL_TIMEOUT = 300000

  async function callAi(payload) {
    const r = await postJson('/api/ai', Object.assign({}, payload, { async: true }))
    // 老版本后端不认识 async，会直接返回成图
    if (r.code === 0 && r.url) return r
    if (r.code !== 0 || !r.taskId) {
      throw new Error(String((r && (r.msg || r.detail)) || 'AI 处理失败，请重试'))
    }
    const started = Date.now()
    while (Date.now() - started < AI_POLL_TIMEOUT) {
      await new Promise((resolve) => setTimeout(resolve, AI_POLL_MS))
      let t
      try {
        t = await getJson('/api/ai-task?id=' + encodeURIComponent(r.taskId))
      } catch (e) {
        continue // 单次轮询失败（网络抖动）继续等，不直接判失败
      }
      if (t.status === 'pending') continue
      if (t.status === 'done' && t.code === 0 && t.url) return t
      throw new Error(String((t && (t.msg || t.detail)) || 'AI 处理失败，请重试'))
    }
    throw new Error('处理超时，请稍后重试')
  }

  // AI 识别印章位置：只返回归一化坐标框，不做任何像素改动
  async function callSealBox(image) {
    const r = await postJson('/api/ai', { type: 'seal-box', image })
    if (r && r.code === 0 && r.box) return r.box
    throw new Error(String((r && (r.msg || r.detail)) || '印章定位失败'))
  }

  // 视频/图文无水印解析：可单独配置解析后端，避免把奇云密钥写进静态前端
  async function callParseVideo(shareText) {
    const parseBase = (global.CONFIG && (global.CONFIG.parseApiBase || global.CONFIG.apiBase)) || API_BASE
    const resp = await fetch(String(parseBase).replace(/\/+$/, '') + '/api/parse-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareText })
    })
    if (!resp.ok) throw new Error('解析服务网络错误 HTTP ' + resp.status)
    const r = await resp.json()
    const hasResult = r && (r.url || (Array.isArray(r.paths) && r.paths.length))
    if ((r.code === 0 || r.code === 200) && hasResult) return r
    throw new Error(String((r && (r.msg || r.detail)) || '解析失败，请重试'))
  }

  // 合规拦截提示（复刻原前端 friendlyError 规则）
  function friendlyError(e) {
    const msg = (e && (e.message || e.errMsg || '')) || ''
    if (/counterfeit|credential|document|forg|fraud|illegal|security|sensitive|politic/i.test(msg)) {
      return '疑似证件/凭证，非法修改已被拦截'
    }
    return msg || '处理失败，请重试'
  }

  // 结果状态：对应 getApp().globalData.result
  const RESULT_KEY = 'afeng_result'
  const ResultStore = {
    set(result) {
      global.__result = result
      try { sessionStorage.setItem(RESULT_KEY, JSON.stringify(result)) } catch (e) {}
    },
    get() {
      if (global.__result) return global.__result
      try {
        const s = sessionStorage.getItem(RESULT_KEY)
        if (s) global.__result = JSON.parse(s)
      } catch (e) {}
      return global.__result || null
    },
    clear() {
      global.__result = null
      try { sessionStorage.removeItem(RESULT_KEY) } catch (e) {}
    }
  }

  global.Api = { API_BASE, fileToDataURL, callAi, callSealBox, callParseVideo, friendlyError }
  global.ResultStore = ResultStore
})(window)
