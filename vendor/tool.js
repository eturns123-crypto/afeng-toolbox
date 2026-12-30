/**
 * 工具页视图（restore / seal / upscale / videodewm / batch / idphoto）
 * 流程与原小程序各页 js 一一对应；仅把 wx.cloud.uploadFile+callFunction 替换为后端 /api 调用，
 * 本地算法、参数、提示词、结果结构保持不变。
 * 网页版01：改为响应式 Web 两栏布局（左：上传/预览，右：选项与操作），逻辑零改动。
 */
(function (global) {
  const CK = global.CanvasKit
  const states = {}

  const FIX_PARAMS = { contrast: 1.12, brightness: 10, saturation: 1.15 }
  const EXAMPLE = 'assets/restore-example.jpg'
  const EXAMPLE_AFTER = 'assets/restore-example-after.jpg'

  // 公章红色范围预设（HSV 三阈值，取值参考 getseal 抠图工具）
  const SEAL_PRESETS = {
    standard: { tol: 45, sMin: 9, vMin: 50, soft: false },
    ink: { tol: 25, sMin: 18, vMin: 40, soft: true },
    faded: { tol: 60, sMin: 6, vMin: 30, soft: true },
    photo: { tol: 50, sMin: 10, vMin: 20, soft: true }
  }
  const SEAL_PRESET_LABEL = {
    standard: '标准（扫描件）', ink: '印泥红', faded: '褪色合同', photo: '手机拍摄'
  }

  const bgs = [
    { label: '白底', hex: '#FFFFFF', desc: '纯白色' },
    { label: '蓝底', hex: '#3A86FF', desc: '标准证件照蓝色' },
    { label: '红底', hex: '#E63946', desc: '标准证件照红色' }
  ]
  // 证件照尺寸（300dpi：1寸 25×35mm=295×413，2寸 35×49mm=413×579）
  const ID_SIZES = [
    { key: 'std', label: '标准原图', w: 0, h: 0 },
    { key: '1cun', label: '1寸 25×35mm', w: 295, h: 413 },
    { key: '2cun', label: '2寸 35×49mm', w: 413, h: 579 }
  ]

  function loadImgCors(url) {
    return new Promise((resolve, reject) => {
      const im = new Image()
      im.crossOrigin = 'anonymous'
      im.onload = () => resolve(im)
      im.onerror = reject
      im.src = url
    })
  }

  // 按目标比例居中偏上裁剪并缩放到精确像素，输出 PNG dataURL
  async function cropIdPhoto(url, w, h) {
    const im = await loadImgCors(url)
    const iw = im.naturalWidth, ih = im.naturalHeight
    const tr = w / h, ir = iw / ih
    let cw, ch, sx, sy
    if (ir > tr) {
      ch = ih; cw = ih * tr; sx = (iw - cw) / 2; sy = 0
    } else {
      cw = iw; ch = iw / tr; sx = 0; sy = (ih - ch) * 0.42
    }
    const cv = document.createElement('canvas')
    cv.width = w; cv.height = h
    cv.getContext('2d').drawImage(im, sx, sy, cw, ch, 0, 0, w, h)
    return cv.toDataURL('image/png')
  }

  function hexToRgb(hex) {
    const m = String(hex).replace('#', '')
    return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)]
  }

  // 证件照本地换底：边缘采样并拟合背景渐变，色距 alpha + 颜色解混去溢色；
  // 饱和底走全局色键（含发丝与封闭缝隙），浅色底用边缘连通域保护同色衣物。
  function replaceIdBgLocal(src, hex) {
    const target = hexToRgb(hex)
    return CK.processImage(src, (ctx, img, w, h) => {
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      const cw = ctx.canvas.width, ch = ctx.canvas.height
      const imgData = ctx.getImageData(0, 0, cw, ch)
      const p = imgData.data, N = cw * ch
      const med = (arr) => { arr.sort((a, b) => a - b); return arr[arr.length >> 1] }

      // 采样上方与左右边缘（底边通常是衣服），拟合 B(x,y)=a+b*x+c*y 的光照渐变
      const pts = []
      const pushEdge = (x, y) => { const i = (y * cw + x) * 4; pts.push({ x, y, r: p[i], g: p[i + 1], b: p[i + 2] }) }
      for (let x = 0; x < cw; x += 2) pushEdge(x, 2)
      for (let y = 0; y < ch; y += 2) { pushEdge(2, y); pushEdge(cw - 3, y) }
      const mR = med(pts.map((q) => q.r)), mG = med(pts.map((q) => q.g)), mB = med(pts.map((q) => q.b))
      const neutral = Math.max(mR, mG, mB) - Math.min(mR, mG, mB) < 28
      const solve3 = (A, v) => {
        for (let i = 0; i < 3; i++) {
          let piv = i
          for (let k = i + 1; k < 3; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k
          ;[A[i], A[piv]] = [A[piv], A[i]]; [v[i], v[piv]] = [v[piv], v[i]]
          for (let k = i + 1; k < 3; k++) {
            const f = A[k][i] / A[i][i]
            for (let j = i; j < 3; j++) A[k][j] -= f * A[i][j]
            v[k] -= f * v[i]
          }
        }
        const x = [0, 0, 0]
        for (let i = 2; i >= 0; i--) {
          let sum = v[i]
          for (let j = i + 1; j < 3; j++) sum -= A[i][j] * x[j]
          x[i] = sum / A[i][i]
        }
        return x
      }
      const fitChannel = (list, key) => {
        const X = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], Y = [0, 0, 0]
        list.forEach((q) => {
          const u = q.x / cw, v = q.y / ch, row = [1, u, v], val = q[key]
          for (let a = 0; a < 3; a++) {
            Y[a] += row[a] * val
            for (let b = 0; b < 3; b++) X[a][b] += row[a] * row[b]
          }
        })
        return solve3(X, Y)
      }
      let inliers = pts.filter((q) => {
        const d = Math.sqrt((q.r - mR) ** 2 + (q.g - mG) ** 2 + (q.b - mB) ** 2)
        return d < 95
      })
      if (inliers.length < 30) inliers = pts
      let cR = fitChannel(inliers, 'r'), cG = fitChannel(inliers, 'g'), cB = fitChannel(inliers, 'b')
      // 用初版模型剔除头发/衣服边缘离群点后再拟合一次
      const residual = (q) => {
        const u = q.x / cw, v = q.y / ch
        const br = cR[0] + cR[1] * u + cR[2] * v
        const bg = cG[0] + cG[1] * u + cG[2] * v
        const bb = cB[0] + cB[1] * u + cB[2] * v
        return Math.sqrt((q.r - br) ** 2 + (q.g - bg) ** 2 + (q.b - bb) ** 2)
      }
      const refined = inliers.filter((q) => residual(q) < 48)
      if (refined.length >= 30) {
        cR = fitChannel(refined, 'r'); cG = fitChannel(refined, 'g'); cB = fitChannel(refined, 'b')
      }
      const bgAt = (x, y) => {
        const u = x / cw, v = y / ch
        return [
          cR[0] + cR[1] * u + cR[2] * v,
          cG[0] + cG[1] * u + cG[2] * v,
          cB[0] + cB[1] * u + cB[2] * v
        ]
      }

      const T0 = neutral ? 24 : 32
      const T1 = neutral ? 64 : 132
      const dist = new Float32Array(N)
      const alpha = new Float32Array(N)
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const j = y * cw + x, i = j * 4, B = bgAt(x, y)
          const d = Math.sqrt((p[i] - B[0]) ** 2 + (p[i + 1] - B[1]) ** 2 + (p[i + 2] - B[2]) ** 2)
          dist[j] = d
          const t = Math.min(1, Math.max(0, (d - T0) / (T1 - T0)))
          alpha[j] = t * t * (3 - 2 * t)
        }
      }

      if (!neutral) {
        // 饱和底：半透明解混只允许发生在确定背景边缘的窄带内，避免渗进深色发丝/衣服
        let edge = new Uint8Array(N)
        for (let j = 0; j < N; j++) if (dist[j] < T0 + 10) edge[j] = 1
        for (let it = 0; it < 3; it++) {
          const next = new Uint8Array(N)
          for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
            const k = y * cw + x
            if (edge[k] || (x > 0 && edge[k - 1]) || (x < cw - 1 && edge[k + 1]) ||
                (y > 0 && edge[k - cw]) || (y < ch - 1 && edge[k + cw])) next[k] = 1
          }
          edge = next
        }
        for (let j = 0; j < N; j++) if (!edge[j]) alpha[j] = 1
      }

      if (neutral) {
        // 浅色底：仅替换与上/左右边缘连通的背景，避免误删同色衬衫
        const floodT = (T0 + T1) * 0.6
        let mask = new Uint8Array(N)
        const q = new Int32Array(N)
        let qh = 0, qt = 0
        const push = (k) => { if (!mask[k] && alpha[k] < 0.55) { mask[k] = 1; q[qt++] = k } }
        for (let x = 0; x < cw; x++) push(x)
        for (let y = 0; y < ch; y++) { push(y * cw); push(y * cw + cw - 1) }
        while (qh < qt) {
          const k = q[qh++], x = k % cw, y = (k / cw) | 0
          if (x > 0) push(k - 1)
          if (x < cw - 1) push(k + 1)
          if (y > 0) push(k - cw)
          if (y < ch - 1) push(k + cw)
        }
        for (let it = 0; it < 2; it++) {
          const next = new Uint8Array(N)
          for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
            const k = y * cw + x
            if (mask[k] || (x > 0 && mask[k - 1]) || (x < cw - 1 && mask[k + 1]) ||
                (y > 0 && mask[k - cw]) || (y < ch - 1 && mask[k + cw])) next[k] = 1
          }
          mask = next
        }
        for (let j = 0; j < N; j++) if (!mask[j]) alpha[j] = 1
      }

      // 两次 3x3 羽化，减轻锯齿
      let soft = alpha
      for (let pass = 0; pass < 2; pass++) {
        const out = new Float32Array(N)
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
          let sum = 0, cnt = 0
          for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= ch) continue
            for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= cw) continue
              sum += soft[yy * cw + xx]; cnt++ } }
          out[y * cw + x] = sum / cnt
        }
        soft = out
      }

      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const j = y * cw + x, i = j * 4, a = soft[j]
          if (a >= 0.995) continue
          const B = bgAt(x, y)
          if (a <= 0.04) { p[i] = target[0]; p[i + 1] = target[1]; p[i + 2] = target[2]; continue }
          // 颜色解混：out = C + (1-a)*(目标色-本地底色)，去掉发丝边缘原底色溢色
          const k = 1 - a
          p[i] = Math.max(0, Math.min(255, p[i] + k * (target[0] - B[0])))
          p[i + 1] = Math.max(0, Math.min(255, p[i + 1] + k * (target[1] - B[1])))
          p[i + 2] = Math.max(0, Math.min(255, p[i + 2] + k * (target[2] - B[2])))
        }
      }
      ctx.putImageData(imgData, 0, 0)
    }, { maxSize: 1400 }).then((r) => r.temp)
  }

  function ensure(key) {
    if (!states[key]) states[key] = {}
    return states[key]
  }

  function pickFile(input, cb) {
    input.value = ''
    input.click()
    input.onchange = (e) => {
      const f = e.target.files && e.target.files[0]
      if (f) global.Api.fileToDataURL(f).then(cb)
    }
  }

  // 预览图在渲染后再赋值：dataURL 体积可达十几 MB，直接拼进 innerHTML 会被浏览器截断
  function setPreview(container, s) {
    const pv = container.querySelector('[data-preview]')
    if (pv && s && s.src) pv.src = s.src
  }

  function goResult(result) {
    global.ResultStore.set(result)
    global.App.navigate('#/result')
  }

  // 通用页壳：顶部返回 + 标题；左栏（上传/预览）+ 右栏（选项/操作）
  function shell(title, leftHtml, rightHtml) {
    const body = leftHtml
      ? `<div class="cols">
           <div class="col-main">${leftHtml}</div>
           <div class="col-side">${rightHtml}</div>
         </div>`
      : `<div class="cols single"><div class="col-side">${rightHtml}</div></div>`
    return `
      <div class="tool-page">
        <div class="tool-nav">
          <span class="tool-back" data-action="back"><img src='data:image/png;base64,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' alt=''/></span>
          <h1 class="tool-title">${title}</h1>
        </div>
        <div class="panel">${body}</div>
      </div>`
  }

  function bindShell(container) {
    const back = container.querySelector('[data-action="back"]')
    if (back) back.addEventListener('click', () => global.App.navigate('#/'))
  }

  // ---------- 老照片修复 ----------
  const restore = {
    render() {
      const s = ensure('restore')
      return shell('老照片修复', `
        <div class="pick-area">
          <div class="hint" data-action="example">点击查看示例图</div>
          ${s.src ? `<img class="preview-img" data-preview="1" data-action="pick" />` : `<div class="pick-btn" data-action="pick">选择照片</div>`}
          <input type="file" accept="image/*" hidden />
        </div>
      `, `
        <p class="tip-line">上传模糊、发黄、有划痕的老照片，AI 自动翻新上色；云端失败时自动回退本地增强算法。</p>
        ${s.cloudError ? `<div class="error">${s.cloudError}</div>` : ''}
        <button class="start-btn" data-action="process" ${s.processing ? 'disabled' : ''}>${s.processing ? '处理中...' : '开始处理'}</button>
      `)
    },
    bind(c) {
      bindShell(c)
      const s = ensure('restore')
      setPreview(c, s)
      const input = c.querySelector('input[type=file]')

      c.querySelector('[data-action="pick"]').addEventListener('click', () =>
        pickFile(input, (d) => { s.src = d; s.usingExample = false; refresh() }))
      c.querySelector('[data-action="example"]').addEventListener('click', () => {
        s.src = EXAMPLE; s.usingExample = true; refresh()
      })
      c.querySelector('[data-action="process"]').addEventListener('click', () => this.onProcess(c, s))

      function refresh() { global.App.rerender() }
    },
    async onProcess(c, s) {
      if (s.processing) return
      if (!s.src) return global.App.toast('请先选择图片或使用示例图')

      if (s.usingExample) {
        goResult({ path: EXAMPLE_AFTER, before: EXAMPLE, type: 'image', title: '老照片修复' })
        return
      }

      s.processing = true; global.App.showLoading('AI修复中...')
      try {
        const r = await global.Api.callAi({ type: 'restore', image: s.src })
        goResult({ path: r.url, before: s.src, type: 'image', title: '老照片修复' })
      } catch (e) {
        // 云端失败回退本地近似算法（与原小程序兜底一致）
        try {
          const { temp } = await CK.processImage(s.src, (ctx, img, w, h) =>
            CK.enhance(ctx, img, w, h, FIX_PARAMS), { maxSize: 1200 })
          goResult({ path: temp, before: s.src, type: 'image', title: '老照片修复' })
        } catch (e2) {
          s.cloudError = global.Api.friendlyError(e)
          global.App.rerender()
        }
      } finally {
        s.processing = false; global.App.hideLoading()
      }
    }
  }

  // ---------- 公章提取（纯本地：红色阈值抠图 + 画笔补缺口 + 4cm 透明 PNG）----------
  // 只保留红色范围内的像素，其余全部设透明，笔画本身绝不重画、不改字；
  // 压在章上的黑字被去掉后留下的白缝，用「吸管 + 画笔」沿缺口描过去补上（独立图层，改参数不丢）。
  const sealEng = {
    img: null, w: 0, h: 0, src: '',
    tol: 45, sMin: 9, vMin: 50, soft: false, norm: true, preset: 'standard', dpi: 300, crop: true,
    tool: 'brush', size: 8, color: '#C61826', userColor: false,
    noise: null, noiseTol: 36, fillNoise: true, noisePicking: false,
    strokes: [], zoom: 'fit', key: null
  }
  const sealBuffers = {
    src: document.createElement('canvas'),
    base: document.createElement('canvas'),
    paint: document.createElement('canvas'),
    comp: document.createElement('canvas')
  }

  const seal = {
    render() {
      const e = sealEng
      const outPx = Math.round(4 / 2.54 * e.dpi)
      return shell('公章提取', `
        <div class="seal-stage" data-seal-stage>
          <div class="seal-empty" data-seal-empty>
            <div class="seal-empty-ico">🔴</div>
            <div>还没有图片</div>
            <div class="seal-empty-tip">左边选一张盖了章的合同或扫描件试试</div>
          </div>
          <div class="seal-cwrap">
            <canvas data-seal-canvas></canvas>
            <img class="seal-src" data-seal-src alt="" />
          </div>
        </div>
        <div class="seal-info" data-seal-info>—</div>
        <button class="btn btn-gray seal-cmp" data-seal-cmp type="button">按住看原图</button>
      `, `
        <div class="seal-step"><span class="step-no">①</span><span class="step-label">上传盖章图片</span></div>
        <p class="tip-line" style="margin:4px 0 10px 26px">支持 JPG / PNG / WebP，也可直接 Ctrl+V 粘贴。全部计算在本机浏览器完成，图片不上传、不调 AI。</p>
        <button class="start-btn" data-action="pick" style="margin-left:26px;width:calc(100% - 26px)">${e.img ? '重新选择图片' : '选择图片'}</button>
        <input type="file" accept="image/*" hidden />

        <div class="seal-step" style="margin-top:18px"><span class="step-no">②</span><span class="step-label">红色范围</span></div>
        <div style="margin:8px 0 0 26px">
          <div class="option-row" data-seal-presetrow>
            ${['standard', 'ink', 'faded', 'photo'].map((k) => `<button class="opt ${(e.preset || 'standard') === k ? 'active' : ''}" data-seal-preset="${k}" type="button">${SEAL_PRESET_LABEL[k]}</button>`).join('')}
          </div>
          <div class="seal-slider">
            <div class="seal-slider-head"><span>色相容差（以正红为中心）</span><b data-seal-val="tol">±${e.tol}°</b></div>
            <input type="range" min="8" max="120" step="1" value="${e.tol}" data-seal-range="tol" />
          </div>
          <div class="seal-slider">
            <div class="seal-slider-head"><span>饱和度下限</span><b data-seal-val="sMin">${e.sMin}%</b></div>
            <input type="range" min="0" max="60" step="1" value="${e.sMin}" data-seal-range="sMin" />
          </div>
          <div class="seal-slider">
            <div class="seal-slider-head"><span>亮度下限</span><b data-seal-val="vMin">${e.vMin}%</b></div>
            <input type="range" min="5" max="95" step="1" value="${e.vMin}" data-seal-range="vMin" />
          </div>
          <label class="seal-check"><input type="checkbox" data-seal-soft ${e.soft ? 'checked' : ''} /> 边缘柔化（淡笔画更完整）</label>
          <label class="seal-check"><input type="checkbox" data-seal-norm ${e.norm ? 'checked' : ''} /> 颜色归一为正红（保留原色请取消）</label>

          <div class="seal-purify">
            <div class="seal-slider-head"><span>杂色净化（压章黑字 / 灰底 / 偏色）</span></div>
            <div class="seal-colorbar">
              <button class="opt seal-noise-pick ${e.noisePicking ? 'active' : ''}" data-seal-noise-pick type="button">💧 吸取杂色</button>
              <span class="seal-swatch" data-seal-noise-swatch style="background:${e.noise ? `rgb(${e.noise.join(',')})` : '#eee6dd'}"></span>
              <span class="seal-hex" data-seal-noise-hex>${e.noise ? `RGB ${e.noise.join(',')}` : '未吸取'}</span>
              <button class="seal-mini" data-seal-noise-clear type="button">清除</button>
            </div>
            <div class="seal-slider">
              <div class="seal-slider-head"><span>杂色容差</span><b data-seal-noise-val>${e.noiseTol}</b></div>
              <input type="range" min="0" max="120" step="1" value="${e.noiseTol}" data-seal-noise-tol />
            </div>
            <label class="seal-check"><input type="checkbox" data-seal-fill-noise ${e.fillNoise ? 'checked' : ''} /> 靠近章体的杂色补成印章红</label>
            <p class="tip-line" style="margin-top:6px">先点「吸取杂色」，再点图上的黑字或污渍；容差越大清除范围越宽。章体上的压字会自动补红，远离章体的杂色保持透明。</p>
          </div>
        </div>

        <div class="seal-step" style="margin-top:18px"><span class="step-no">③</span><span class="step-label">修版 · 补缺口</span></div>
        <div style="margin:8px 0 0 26px">
          <div class="option-row" data-seal-toolrow>
            <button class="opt ${e.tool === 'brush' ? 'active' : ''}" data-seal-tool="brush" type="button">🖌 画笔</button>
            <button class="opt ${e.tool === 'pick' ? 'active' : ''}" data-seal-tool="pick" type="button">💧 吸管</button>
            <button class="opt ${e.tool === 'erase' ? 'active' : ''}" data-seal-tool="erase" type="button">🧽 橡皮</button>
          </div>
          <div class="seal-colorbar">
            <span class="seal-swatch" data-seal-swatch style="background:${e.color}"></span>
            <span class="seal-hex" data-seal-hex>${e.color.toUpperCase()}</span>
            <button class="seal-mini" data-seal-undo type="button">撤销</button>
          </div>
          <div class="seal-slider">
            <div class="seal-slider-head"><span>笔尖大小</span><b data-seal-sizeval>${e.size} px</b></div>
            <input type="range" min="1" max="40" step="1" value="${e.size}" data-seal-size />
          </div>
          <div class="option-row" data-seal-zoomrow>
            ${[['fit', '适应'], ['1', '100%'], ['2', '200%'], ['3', '300%']].map(([v, t]) => `<button class="opt ${(e.zoom === 'fit' ? 'fit' : String(e.zoom)) === v ? 'active' : ''}" data-seal-zoom="${v}" type="button">${t}</button>`).join('')}
          </div>
          <p class="tip-line" style="margin-top:8px">压章的黑字被去掉后原位会留一道白缝：用「💧 吸管」点一下章上的红，再用「🖌 画笔」沿缺口描过去即可补上（Ctrl+Z 撤销）。</p>
        </div>

        <div class="seal-step" style="margin-top:18px"><span class="step-no">④</span><span class="step-label">导出</span></div>
        <div style="margin:8px 0 0 26px">
          <label class="seal-check" style="margin-top:0"><input type="checkbox" data-seal-crop ${e.crop ? 'checked' : ''} /> 裁到章体最小边框（4×4cm 居中）</label>
          <p class="tip-line" style="margin-top:8px" data-seal-outtip>输出 ${outPx}×${outPx} px · 4×4cm @300dpi</p>
        </div>
        <div class="seal-dlrow">
          <button class="btn btn-gray" data-seal-dl="white" type="button">下载白底</button>
          <button class="btn seal-dl-main" data-seal-dl="png" type="button">下载透明 PNG</button>
        </div>
      `)
    },

    bind(c) {
      bindShell(c)
      const e = sealEng
      const buf = sealBuffers
      const srcCv = buf.src
      const baseCv = buf.base
      const paintCv = buf.paint
      const compCv = buf.comp
      const outCv = c.querySelector('[data-seal-canvas]')
      const srcImg = c.querySelector('[data-seal-src]')
      const stageEl = c.querySelector('[data-seal-stage]')
      const emptyEl = c.querySelector('[data-seal-empty]')
      const infoEl = c.querySelector('[data-seal-info]')
      const swatchEl = c.querySelector('[data-seal-swatch]')
      const hexEl = c.querySelector('[data-seal-hex]')
      const noisePickBtn = c.querySelector('[data-seal-noise-pick]')
      const noiseSwatchEl = c.querySelector('[data-seal-noise-swatch]')
      const noiseHexEl = c.querySelector('[data-seal-noise-hex]')
      const noiseTolEl = c.querySelector('[data-seal-noise-tol]')
      const noiseValEl = c.querySelector('[data-seal-noise-val]')
      const fillNoiseEl = c.querySelector('[data-seal-fill-noise]')
      const noiseClearBtn = c.querySelector('[data-seal-noise-clear]')
      const input = c.querySelector('input[type=file]')
      let timer = 0

      const rgbHex = (r, g, b) => {
        const f = (n) => { const s = Math.max(0, Math.min(255, Math.round(n))).toString(16); return s.length < 2 ? '0' + s : s }
        return '#' + f(r) + f(g) + f(b)
      }
      const paintCtx = () => paintCv.getContext('2d')
      const isBrushTool = () => e.tool !== 'pick' && !e.noisePicking
      const brushCursor = global.attachBrushCursor
        ? global.attachBrushCursor(outCv, () => e.size, isBrushTool)
        : null

      function setColor(hex) {
        e.color = hex
        if (hexEl) hexEl.textContent = hex.toUpperCase()
        if (swatchEl) swatchEl.style.background = hex
      }

      const hexToRgb = (hex) => {
        const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '')
        return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [198, 24, 38]
      }
      const smoothStep = (a, b, x) => {
        const t = Math.max(0, Math.min(1, (x - a) / Math.max(0.0001, b - a)))
        return t * t * (3 - 2 * t)
      }

      function composite() {
        const x = outCv.getContext('2d')
        x.clearRect(0, 0, e.w, e.h)
        x.drawImage(baseCv, 0, 0)
        x.drawImage(paintCv, 0, 0)
      }

      function updateNoiseUI() {
        if (noiseSwatchEl) noiseSwatchEl.style.background = e.noise ? `rgb(${e.noise.join(',')})` : '#eee6dd'
        if (noiseHexEl) noiseHexEl.textContent = e.noise ? `RGB ${e.noise.join(',')}` : '未吸取'
        if (noiseTolEl) noiseTolEl.value = String(e.noiseTol)
        if (noiseValEl) noiseValEl.textContent = String(e.noiseTol)
        if (fillNoiseEl) fillNoiseEl.checked = !!e.fillNoise
        if (noisePickBtn) noisePickBtn.classList.toggle('active', !!e.noisePicking)
      }

      // 以原图取样杂色：章体附近的杂色按相似度补成印章红，其余杂色从抠图层擦除。
      function purifyNoise(bctx, fillRgb) {
        if (!e.noise || !e.img) return
        const w = e.w, h = e.h
        if (srcCv.width !== w || srcCv.height !== h) { srcCv.width = w; srcCv.height = h }
        const sctx = srcCv.getContext('2d')
        sctx.clearRect(0, 0, w, h)
        sctx.drawImage(e.img, 0, 0, w, h)

        const src = sctx.getImageData(0, 0, w, h).data
        const frame = bctx.getImageData(0, 0, w, h)
        const out = frame.data
        const [nr, ng, nb] = e.noise
        const radius = Math.max(4, Math.min(16, Math.round(Math.min(w, h) * 0.022)))
        const minRed = Math.max(4, Math.round((radius * 2 + 1) ** 2 * 0.035))

        const redMask = new Uint8Array(w * h)
        for (let i = 0, p = 3; i < redMask.length; i++, p += 4) {
          if (out[p] > 100) redMask[i] = 1
        }
        const stride = w + 1
        const integral = new Uint32Array(stride * (h + 1))
        for (let y = 0; y < h; y++) {
          let rowSum = 0
          for (let x = 0; x < w; x++) {
            rowSum += redMask[y * w + x]
            integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + rowSum
          }
        }
        const redCount = (x0, y0, x1, y1) => (
          integral[y1 * stride + x1] - integral[y0 * stride + x1] -
          integral[y1 * stride + x0] + integral[y0 * stride + x0]
        )

        for (let y = 0; y < h; y++) {
          const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1)
          for (let x = 0; x < w; x++) {
            const si = (y * w + x) * 4
            const dr = src[si] - nr, dg = src[si + 1] - ng, db = src[si + 2] - nb
            const cd = Math.sqrt(dr * dr + dg * dg + db * db)
            let sim
            if (e.noiseTol <= 1) sim = cd <= 2 ? 1 : 0
            else sim = 1 - smoothStep(e.noiseTol * 0.55, e.noiseTol, cd)
            if (sim <= 0.01) continue

            const oi = si + 3
            const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1)
            const nearSeal = redCount(x0, y0, x1, y1) >= minRed
            if (e.fillNoise && nearSeal) {
              out[si] = fillRgb[0]
              out[si + 1] = fillRgb[1]
              out[si + 2] = fillRgb[2]
              out[oi] = Math.max(out[oi], Math.round(sim * 255))
            } else if (out[oi] > 0) {
              out[oi] = Math.round(out[oi] * (1 - sim))
            }
          }
        }
        bctx.putImageData(frame, 0, 0)
      }

      function renderBase() {
        if (!e.img) return
        if (srcCv.width !== e.w || srcCv.height !== e.h) { srcCv.width = e.w; srcCv.height = e.h }
        srcCv.getContext('2d').drawImage(e.img, 0, 0, e.w, e.h)
        const bctx = baseCv.getContext('2d')
        CK.extractSealHSV(bctx, e.img, e.w, e.h, { tol: e.tol, sMin: e.sMin, vMin: e.vMin, soft: e.soft, normalize: e.norm })

        let fillRgb = hexToRgb(e.color)
        if (!e.userColor) {
          const d = bctx.getImageData(0, 0, e.w, e.h).data
          let ar = 0, ag = 0, ab = 0, aw = 0
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] > 200) { const w = d[i + 3]; ar += d[i] * w; ag += d[i + 1] * w; ab += d[i + 2] * w; aw += w }
          }
          if (aw) {
            fillRgb = [ar / aw, ag / aw, ab / aw]
            setColor(rgbHex(fillRgb[0], fillRgb[1], fillRgb[2]))
          }
        }
        if (e.noise) purifyNoise(bctx, fillRgb)
        composite()
        updateInfo()
      }

      function bboxOf() {
        const d = compCv.getContext('2d').getImageData(0, 0, e.w, e.h).data
        let minX = e.w, minY = e.h, maxX = -1, maxY = -1, kept = 0
        for (let y = 0; y < e.h; y++) {
          const row = y * e.w
          for (let x = 0; x < e.w; x++) {
            if (d[(row + x) * 4 + 3] > 8) {
              kept++
              if (x < minX) minX = x
              if (x > maxX) maxX = x
              if (y < minY) minY = y
              if (y > maxY) maxY = y
            }
          }
        }
        if (maxX < 0) return null
        return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, ratio: kept / (e.w * e.h) }
      }

      function updateInfo() {
        if (!e.img) { infoEl.textContent = '—'; return }
        const x = compCv.getContext('2d')
        x.clearRect(0, 0, e.w, e.h)
        x.drawImage(baseCv, 0, 0)
        x.drawImage(paintCv, 0, 0)
        const b = bboxOf()
        let txt = e.w + ' × ' + e.h
        if (b) {
          txt += ' · 保留红色 ' + (b.ratio * 100).toFixed(2) + '% · 章体 ' + b.w + ' × ' + b.h
          txt += e.crop ? ' → 4.0×4.0cm @' + e.dpi + 'dpi' : ' → 原尺寸输出'
        } else {
          txt += ' · 未检测到红色，试着调低饱和度/亮度下限'
        }
        infoEl.textContent = txt
      }

      function applyZoom() {
        if (e.zoom === 'fit') {
          stageEl.classList.remove('zoomed')
          outCv.style.width = ''
          outCv.style.height = ''
          srcImg.style.width = ''
          srcImg.style.height = ''
        } else {
          stageEl.classList.add('zoomed')
          const px = Math.round(e.w * e.zoom)
          const py = Math.round(e.h * e.zoom)
          outCv.style.width = px + 'px'
          outCv.style.height = py + 'px'
          srcImg.style.width = px + 'px'
          srcImg.style.height = py + 'px'
        }
      }

      function toImg(ev) {
        const r = outCv.getBoundingClientRect()
        return {
          x: (ev.clientX - r.left) / (r.width || 1) * e.w,
          y: (ev.clientY - r.top) / (r.height || 1) * e.h
        }
      }

      function drawSeg(stroke, from, to) {
        const x = paintCtx()
        x.save()
        x.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over'
        x.strokeStyle = stroke.color
        x.fillStyle = stroke.color
        x.lineWidth = stroke.size
        x.lineCap = 'round'
        x.lineJoin = 'round'
        if (from.x === to.x && from.y === to.y) {
          x.beginPath()
          x.arc(to.x, to.y, Math.max(0.5, stroke.size / 2), 0, Math.PI * 2)
          x.fill()
        } else {
          x.beginPath()
          x.moveTo(from.x, from.y)
          x.lineTo(to.x, to.y)
          x.stroke()
        }
        x.restore()
      }

      function repaint() {
        const x = paintCtx()
        x.clearRect(0, 0, e.w, e.h)
        e.strokes.forEach((sk) => {
          if (sk.pts.length === 1) drawSeg(sk, sk.pts[0], sk.pts[0])
          for (let i = 1; i < sk.pts.length; i++) drawSeg(sk, sk.pts[i - 1], sk.pts[i])
        })
        composite()
        updateInfo()
      }

      function undo() {
        if (!e.strokes.length) return
        e.strokes.pop()
        repaint()
      }

      function attachCanvas() {
        outCv.width = e.w
        outCv.height = e.h
        emptyEl.style.display = 'none'
        stageEl.classList.add('has-img')
        srcImg.src = e.src
        composite()
        applyZoom()
        updateInfo()
      }

      function loadSrc(src) {
        const img = new Image()
        img.onload = () => {
          const k = Math.min(1, 1800 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height))
          e.img = img
          e.src = src
          e.w = Math.max(1, Math.round((img.naturalWidth || img.width) * k))
          e.h = Math.max(1, Math.round((img.naturalHeight || img.height) * k))
          e.strokes = []
          e.userColor = false
          e.noise = null
          e.noisePicking = false
          ;[srcCv, baseCv, paintCv, compCv].forEach((cv) => { cv.width = e.w; cv.height = e.h })
          paintCtx().clearRect(0, 0, e.w, e.h)
          updateNoiseUI()
          const pickBtn = c.querySelector('[data-action="pick"]')
          if (pickBtn) pickBtn.textContent = '重新选择图片'
          renderBase()
          attachCanvas()
        }
        img.onerror = () => global.App.toast('图片加载失败，换一张试试')
        img.src = src
      }

      function pickColor(ev) {
        const p = toImg(ev)
        const x = Math.max(0, Math.min(e.w - 1, Math.round(p.x)))
        const y = Math.max(0, Math.min(e.h - 1, Math.round(p.y)))
        const d = baseCv.getContext('2d').getImageData(x, y, 1, 1).data
        if (d[3] < 9) {
          if (hexEl) hexEl.textContent = '点在空白处了，点章上的红'
          setTimeout(() => { if (hexEl) hexEl.textContent = e.color.toUpperCase() }, 1400)
          return
        }
        e.userColor = true
        setColor(rgbHex(d[0], d[1], d[2]))
        setTool('brush')
      }

      function pickNoise(ev) {
        const p = toImg(ev)
        const x = Math.max(0, Math.min(e.w - 1, Math.round(p.x)))
        const y = Math.max(0, Math.min(e.h - 1, Math.round(p.y)))
        if (srcCv.width !== e.w || srcCv.height !== e.h) {
          srcCv.width = e.w
          srcCv.height = e.h
          srcCv.getContext('2d').drawImage(e.img, 0, 0, e.w, e.h)
        }
        const d = srcCv.getContext('2d').getImageData(x, y, 1, 1).data
        e.noise = [d[0], d[1], d[2]]
        e.noisePicking = false
        updateNoiseUI()
        renderBase()
      }

      function setTool(t) {
        e.tool = t
        e.noisePicking = false
        updateNoiseUI()
        c.querySelectorAll('[data-seal-tool]').forEach((b) => b.classList.toggle('active', b.dataset.sealTool === t))
        outCv.style.cursor = t === 'pick' ? 'copy' : 'none'
        if (brushCursor) {
          if (t === 'pick') brushCursor.hide()
          else brushCursor.preview()
        }
      }

      // ---- 上传 ----
      c.querySelector('[data-action="pick"]').addEventListener('click', () => pickFile(input, (d) => loadSrc(d)))
      window.addEventListener('paste', onPaste)
      function onPaste(ev) {
        const items = (ev.clipboardData && ev.clipboardData.items) || []
        for (let i = 0; i < items.length; i++) {
          if (items[i].type && items[i].type.indexOf('image/') === 0) {
            const f = items[i].getAsFile()
            if (f) { global.Api.fileToDataURL(f).then((d) => loadSrc(d)); ev.preventDefault() }
            break
          }
        }
      }

      // ---- 参数 ----
      c.querySelectorAll('[data-seal-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = SEAL_PRESETS[btn.dataset.sealPreset]
          if (!p) return
          e.preset = btn.dataset.sealPreset
          e.tol = p.tol; e.sMin = p.sMin; e.vMin = p.vMin; e.soft = p.soft
          c.querySelectorAll('[data-seal-preset]').forEach((b) => b.classList.toggle('active', b === btn))
          const softEl = c.querySelector('[data-seal-soft]')
          if (softEl) softEl.checked = p.soft
          c.querySelectorAll('[data-seal-range]').forEach((el) => {
            const key = el.dataset.sealRange
            el.value = e[key === 'tol' ? 'tol' : key === 'sMin' ? 'sMin' : 'vMin']
            const lab = c.querySelector(`[data-seal-val="${key}"]`)
            if (lab) lab.textContent = key === 'tol' ? `±${el.value}°` : `${el.value}%`
          })
          renderBase()
        })
      })
      c.querySelectorAll('[data-seal-range]').forEach((el) => {
        el.addEventListener('input', () => {
          const key = el.dataset.sealRange
          const v = Number(el.value)
          if (key === 'tol') e.tol = v
          else if (key === 'sMin') e.sMin = v
          else e.vMin = v
          e.preset = ''
          const lab = c.querySelector(`[data-seal-val="${key}"]`)
          if (lab) lab.textContent = key === 'tol' ? `±${v}°` : `${v}%`
          c.querySelectorAll('[data-seal-preset]').forEach((b) => b.classList.remove('active'))
          clearTimeout(timer)
          timer = setTimeout(renderBase, 90)
        })
      })
      const softEl = c.querySelector('[data-seal-soft]')
      if (softEl) softEl.addEventListener('change', () => {
        e.soft = softEl.checked
        e.preset = ''
        c.querySelectorAll('[data-seal-preset]').forEach((b) => b.classList.remove('active'))
        renderBase()
      })
      const normEl = c.querySelector('[data-seal-norm]')
      if (normEl) normEl.addEventListener('change', () => {
        e.norm = normEl.checked
        e.userColor = false
        renderBase()
      })

      // ---- 杂色净化 ----
      if (noisePickBtn) noisePickBtn.addEventListener('click', () => {
        if (!e.img) return global.App.toast('请先选择图片')
        e.noisePicking = !e.noisePicking
        updateNoiseUI()
        outCv.style.cursor = (e.noisePicking || e.tool === 'pick') ? 'copy' : 'none'
        if (brushCursor) {
          if (e.noisePicking || e.tool === 'pick') brushCursor.hide()
          else brushCursor.preview()
        }
      })
      if (noiseTolEl) noiseTolEl.addEventListener('input', () => {
        e.noiseTol = Number(noiseTolEl.value)
        if (noiseValEl) noiseValEl.textContent = String(e.noiseTol)
        if (e.noise) {
          clearTimeout(timer)
          timer = setTimeout(renderBase, 90)
        }
      })
      if (fillNoiseEl) fillNoiseEl.addEventListener('change', () => {
        e.fillNoise = fillNoiseEl.checked
        if (e.noise) renderBase()
      })
      if (noiseClearBtn) noiseClearBtn.addEventListener('click', () => {
        e.noise = null
        e.noisePicking = false
        updateNoiseUI()
        renderBase()
      })
      updateNoiseUI()

      // ---- 修版工具 ----
      c.querySelectorAll('[data-seal-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.sealTool)))
      const sizeEl = c.querySelector('[data-seal-size]')
      sizeEl.addEventListener('input', () => {
        e.size = Number(sizeEl.value)
        const lab = c.querySelector('[data-seal-sizeval]')
        if (lab) lab.textContent = e.size + ' px'
        if (brushCursor) brushCursor.preview()
      })
      c.querySelector('[data-seal-undo]').addEventListener('click', undo)
      c.querySelectorAll('[data-seal-zoom]').forEach((b) => {
        b.addEventListener('click', () => {
          e.zoom = b.dataset.sealZoom === 'fit' ? 'fit' : parseFloat(b.dataset.sealZoom)
          c.querySelectorAll('[data-seal-zoom]').forEach((x) => x.classList.toggle('active', x === b))
          applyZoom()
        })
      })
      if (e.key) window.removeEventListener('keydown', e.key)
      e.key = (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'z' || ev.key === 'Z')) {
          if (!e.strokes.length) return
          ev.preventDefault()
          undo()
        }
      }
      window.addEventListener('keydown', e.key)

      // ---- 画布交互 ----
      outCv.style.cursor = (e.tool === 'pick' || e.noisePicking) ? 'copy' : 'none'
      outCv.addEventListener('pointerdown', (ev) => {
        if (!e.img) return
        if (e.noisePicking) { pickNoise(ev); return }
        if (e.tool === 'pick') { pickColor(ev); return }
        ev.preventDefault()
        try { outCv.setPointerCapture(ev.pointerId) } catch (err) { /* 忽略 */ }
        const sk = { color: e.color, size: e.size, erase: e.tool === 'erase', pts: [] }
        const p = toImg(ev)
        sk.pts.push(p)
        e.strokes.push(sk)
        e.cur = sk
        drawSeg(sk, p, p)
        composite()
      })
      outCv.addEventListener('pointermove', (ev) => {
        if (!e.cur) return
        const p = toImg(ev)
        const pts = e.cur.pts
        const last = pts[pts.length - 1]
        if (Math.abs(p.x - last.x) < 0.4 && Math.abs(p.y - last.y) < 0.4) return
        pts.push(p)
        drawSeg(e.cur, last, p)
        composite()
      })
      const endStroke = () => {
        if (!e.cur) return
        e.cur = null
        updateInfo()
      }
      outCv.addEventListener('pointerup', endStroke)
      outCv.addEventListener('pointercancel', endStroke)
      window.addEventListener('pointerup', endStroke)

      // ---- 按住看原图 ----
      const cmpBtn = c.querySelector('[data-seal-cmp]')
      const showSrc = () => stageEl.classList.add('show-src')
      const hideSrc = () => stageEl.classList.remove('show-src')
      cmpBtn.addEventListener('pointerdown', (ev) => { ev.preventDefault(); showSrc() })
      ;['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => cmpBtn.addEventListener(t, hideSrc))
      window.addEventListener('pointerup', hideSrc)

      // ---- 导出 ----
      const cropEl = c.querySelector('[data-seal-crop]')
      cropEl.addEventListener('change', () => { e.crop = cropEl.checked; updateInfo() })
      c.querySelectorAll('[data-seal-dl]').forEach((b) => {
        b.addEventListener('click', () => {
          if (!e.img) return global.App.toast('请先选择图片')
          const kind = b.dataset.sealDl
          updateInfo()
          let target
          let name
          if (e.crop) {
            const sq = CK.sealSquareFromCanvas(compCv, { dpi: e.dpi, cm: 4 })
            target = sq.canvas
            name = '公章-' + (kind === 'white' ? '白底' : '透明') + '-' + Math.round(4 / 2.54 * e.dpi) + 'px.png'
          } else {
            target = compCv
            name = '公章-' + (kind === 'white' ? '白底' : '透明') + '-' + e.w + 'x' + e.h + '.png'
          }
          if (kind === 'white') target = CK.whiteOfCanvas(target)
          CK.downloadCanvasPng(target, name, e.crop ? e.dpi : 0)
          global.App.toast('已开始下载')
        })
      })

      // 回到本页时恢复上次的图与笔画
      if (e.img) attachCanvas()
    }
  }

  // ---------- 图片无损放大（普通插值 + 可选浏览器 AI 超分） ----------
  const AI_UPSCALE_VERSION = { tf: '4.11.0', upscaler: '1.0.0', medium: '1.0.0' }
  let aiUpscalerPromise = null

  function loadExternalScript(src) {
    return new Promise((resolve, reject) => {
      const old = document.querySelector(`script[src="${src}"]`)
      if (old) {
        if (old.dataset.loaded === '1') return resolve()
        old.addEventListener('load', resolve)
        old.addEventListener('error', () => reject(new Error('脚本加载失败')))
        return
      }
      const el = document.createElement('script')
      el.src = src
      el.async = true
      el.onload = () => { el.dataset.loaded = '1'; resolve() }
      el.onerror = () => { el.remove(); reject(new Error('脚本加载失败')) }
      document.head.appendChild(el)
    })
  }

  function createAIUpscaler() {
    return new window.Upscaler({
      model: {
        ...window.ESRGANMedium2x,
        path: `https://cdn.jsdelivr.net/npm/@upscalerjs/esrgan-medium@${AI_UPSCALE_VERSION.medium}/models/x2/model.json`
      }
    })
  }

  async function loadAIUpscaler(onStatus) {
    if (window.Upscaler && window.ESRGANMedium2x && window.tf) return createAIUpscaler()
    if (aiUpscalerPromise) return aiUpscalerPromise
    aiUpscalerPromise = (async () => {
      if (onStatus) onStatus('正在加载 AI 引擎...')
      await loadExternalScript(`https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@${AI_UPSCALE_VERSION.tf}/dist/tf.min.js`)
      if (onStatus) onStatus('正在加载增强模型...')
      await loadExternalScript(`https://cdn.jsdelivr.net/npm/@upscalerjs/esrgan-medium@${AI_UPSCALE_VERSION.medium}/dist/umd/models/esrgan-medium/src/x2/index.min.js`)
      await loadExternalScript(`https://cdn.jsdelivr.net/npm/upscaler@${AI_UPSCALE_VERSION.upscaler}/dist/browser/umd/upscaler.min.js`)
      if (!window.Upscaler || !window.ESRGANMedium2x) throw new Error('AI 组件加载失败')
      return createAIUpscaler()
    })()
    try {
      return await aiUpscalerPromise
    } catch (e) {
      aiUpscalerPromise = null
      throw e
    }
  }

  const upscale = {
    render() {
      const s = ensure('upscale')
      s.scale = s.scale || 2
      s.engine = s.engine || 'standard'
      const isAI = s.engine === 'ai'
      const scales = [{ label: '1X', value: 1 }, { label: '2X', value: 2 }, { label: '4X', value: 4 }]
      return shell('图片无损放大', `
        <div class="pick-area">
          ${s.src ? `<img class="preview-img" data-preview="1" data-action="pick" />` : `<div class="pick-btn" data-action="pick">选择图片</div>`}
          <input type="file" accept="image/*" hidden />
        </div>
      `, `
        <p class="tip-line">${isAI
          ? 'AI 高清使用增强模型重建细节并做边缘锐化，固定 2X；首次需加载约 3MB 模型，大图处理较慢。'
          : '1X 原尺寸锐化，2X/4X 插值放大后增强边缘；纯本地处理，单边上限 4096px。'}</p>
        <div class="option-row">
          <div class="opt ${!isAI ? 'active' : ''}" data-engine="standard">普通放大</div>
          <div class="opt ${isAI ? 'active' : ''}" data-engine="ai">AI 高清</div>
        </div>
        <div class="option-row">
          ${scales.map((x) => `<div class="opt ${(!isAI && s.scale === x.value) || (isAI && x.value === 2) ? 'active' : ''} ${isAI && x.value !== 2 ? 'is-disabled' : ''}" data-scale="${x.value}">${x.label}</div>`).join('')}
        </div>
        <button class="start-btn" data-action="process" ${s.processing ? 'disabled' : ''}>${s.processing ? '处理中...' : (isAI ? '开始 AI 放大' : '开始放大')}</button>
      `)
    },
    bind(c) {
      bindShell(c)
      c.querySelector('.tool-page')?.classList.add('upscale-page')
      const s = ensure('upscale')
      setPreview(c, s)
      const input = c.querySelector('input[type=file]')
      c.querySelector('[data-action="pick"]').addEventListener('click', () =>
        pickFile(input, (d) => { s.src = d; global.App.rerender() }))
      c.querySelectorAll('[data-engine]').forEach((el) =>
        el.addEventListener('click', () => { s.engine = el.dataset.engine; global.App.rerender() }))
      c.querySelectorAll('[data-scale]').forEach((el) =>
        el.addEventListener('click', () => {
          if (s.engine === 'ai' && Number(el.dataset.scale) !== 2) return
          s.scale = Number(el.dataset.scale)
          global.App.rerender()
        }))
      c.querySelector('[data-action="process"]').addEventListener('click', () => this.onProcess(c, s))
    },
    async onProcess(c, s) {
      if (s.processing) return
      if (!s.src) return global.App.toast('请先选择图片')
      s.processing = true
      global.App.showLoading(s.engine === 'ai' ? 'AI 放大准备中...' : '放大中...')
      const setLoadingText = (text) => {
        const box = document.querySelector('.loading-box')
        if (box && text) box.textContent = text
      }
      try {
        let temp
        if (s.engine === 'ai') {
          const prepared = await CK.processImage(s.src, (ctx, img, w, h) => {
            ctx.drawImage(img, 0, 0, w, h)
          }, { maxSize: 1536, actualPixel: true })
          const upscaler = await loadAIUpscaler(setLoadingText)
          temp = await upscaler.upscale(prepared.temp, {
            patchSize: 128,
            padding: 8,
            awaitNextFrame: true,
            progress: (p) => setLoadingText(`AI 放大中 ${Math.round((p || 0) * 100)}%`)
          })
          setLoadingText('正在增强边缘...')
          const sharpened = await CK.processImage(temp, CK.upscale, {
            maxSize: 4096,
            outScale: 1,
            cap: 4096,
            actualPixel: true,
            sharpenAmount: 0.18
          })
          temp = sharpened.temp
        } else {
          const result = await CK.processImage(s.src, CK.upscale, {
            maxSize: 4096, outScale: s.scale, cap: 4096, actualPixel: true
          })
          temp = result.temp
        }
        goResult({ path: temp, type: 'image', title: '无损放大', edit: 'upscale' })
      } catch (e) {
        global.App.toast(String((e && e.message) || '处理失败，请重试').slice(0, 50))
      } finally { s.processing = false; global.App.hideLoading() }
    }
  }

  // ---------- 视频去水印 ----------
  const videodewm = {
    render() {
      const s = ensure('videodewm')
      return shell('视频去水印', '', `
        <p class="tip-line">粘贴抖音 / 小红书分享链接，支持无水印视频与图文解析。</p>
        <div class="field">
          <input class="text-input" id="linkInput" placeholder="粘贴抖音 / 小红书分享链接" value="${s.link || ''}" />
        </div>
        ${s.errorMsg ? `<div class="error">${s.errorMsg}</div>` : ''}
        <button class="start-btn" data-action="process" ${s.processing ? 'disabled' : ''}>${s.processing ? '解析中...' : '开始解析'}</button>
      `)
    },
    bind(c) {
      bindShell(c)
      const page = c.querySelector('.tool-page')
      if (page) page.classList.add('videodewm-page')
      const s = ensure('videodewm')
      setPreview(c, s)
      c.querySelector('#linkInput').addEventListener('input', (e) => { s.link = e.target.value })
      c.querySelector('[data-action="process"]').addEventListener('click', () => this.onProcess(c, s))
    },
    async onProcess(c, s) {
      const link = (s.link || '').trim()
      if (!link) return global.App.toast('请粘贴抖音分享链接')
      s.processing = true; s.errorMsg = ''; global.App.showLoading('解析中...')
      try {
        const r = await global.Api.callParseVideo(link)
        if (r.type === 'images' && Array.isArray(r.paths) && r.paths.length) {
          goResult({ paths: r.paths, type: 'images', title: '图文解析' })
        } else {
          const videoUrl = r.url || (Array.isArray(r.paths) ? r.paths[0] : '')
          if (!videoUrl) throw new Error('解析服务未返回可下载内容')
          goResult({ path: videoUrl, type: 'video', title: '视频去水印' })
        }
      } catch (e) {
        s.errorMsg = global.Api.friendlyError(e)
        global.App.toast(s.errorMsg.slice(0, 30))
        global.App.rerender()
      } finally { s.processing = false; global.App.hideLoading() }
    }
  }

  // ---------- 手写签名提取（纯本地，1000x1000） ----------
  const batch = {
    render() {
      const s = ensure('batch')
      return shell('手写签名提取', `
        <div class="pick-area">
          ${s.src ? `<img class="preview-img" data-preview="1" data-action="pick" />` : `<div class="pick-btn" data-action="pick">选择签名图片</div>`}
          <input type="file" accept="image/*" hidden />
        </div>
      `, `
        <p class="tip-line">纯本地抠取签名，输出固定 1000×1000 透明底 PNG。</p>
        <button class="start-btn" data-action="process" ${s.processing ? 'disabled' : ''}>${s.processing ? '提取中...' : '开始提取'}</button>
      `)
    },
    bind(c) {
      bindShell(c)
      const s = ensure('batch')
      setPreview(c, s)
      const input = c.querySelector('input[type=file]')
      c.querySelector('[data-action="pick"]').addEventListener('click', () =>
        pickFile(input, (d) => { s.src = d; global.App.rerender() }))
      c.querySelector('[data-action="process"]').addEventListener('click', () => this.onProcess(c, s))
    },
    async onProcess(c, s) {
      if (s.processing) return
      if (!s.src) return global.App.toast('请先选择图片')
      s.processing = true; global.App.showLoading('提取中...')
      try {
        const { temp } = await CK.processImage(s.src, CK.extractSignature, {
          outW: 1000, outH: 1000, actualPixel: true
        })
        goResult({ path: temp, type: 'image', title: '签名提取' })
      } catch (e) {
        global.App.toast('提取失败，请重试')
      } finally { s.processing = false; global.App.hideLoading() }
    }
  }

  // ---------- 证件照换底 ----------
  const idphoto = {
    render() {
      const s = ensure('idphoto')
      s.bgIndex = s.bgIndex == null ? 1 : s.bgIndex
      return shell('证件照换底', `
        <div class="pick-area">
          ${s.src ? `<img class="preview-img" data-preview="1" data-action="pick" />` : `<div class="pick-btn" data-action="pick">选择证件照</div>`}
          <input type="file" accept="image/*" hidden />
        </div>
      `, `
        <p class="tip-line">选择底色后本地算法换底，图片不上传、不调 AI；纯色背景效果最佳。</p>
        <div class="option-row">
          ${bgs.map((b, i) => `<div class="opt ${s.bgIndex === i ? 'active' : ''}" data-bg="${i}">${b.label}</div>`).join('')}
        </div>
        <div class="step-label" style="margin-top:18px">照片尺寸</div>
        <div class="option-row" style="margin-top:10px">
          ${ID_SIZES.map((z) => `<div class="opt ${(s.sizeKey||"std") === z.key ? "active" : ""}" data-size="${z.key}">${z.label}</div>`).join("")}
        </div>
        <button class="start-btn" data-action="process" ${s.processing ? 'disabled' : ''}>${s.processing ? '换底中...' : '开始换底'}</button>
      `)
    },
    bind(c) {
      bindShell(c)
      const s = ensure('idphoto')
      setPreview(c, s)
      const input = c.querySelector('input[type=file]')
      c.querySelector('[data-action="pick"]').addEventListener('click', () =>
        pickFile(input, (d) => { s.src = d; global.App.rerender() }))
      c.querySelectorAll('[data-bg]').forEach((el) =>
        el.addEventListener('click', () => { s.bgIndex = Number(el.dataset.bg); global.App.rerender() }))
      c.querySelectorAll('[data-size]').forEach((el) =>
        el.addEventListener('click', () => { s.sizeKey = el.dataset.size; global.App.rerender() }))
      c.querySelector('[data-action="process"]').addEventListener('click', () => this.onProcess(c, s))
    },
    async onProcess(c, s) {
      if (s.processing) return
      if (!s.src) return global.App.toast('请先选择图片')
      s.processing = true; global.App.showLoading('本地换底中...')
      try {
        const bg = bgs[s.bgIndex]
        let outPath = await replaceIdBgLocal(s.src, bg.hex)
        const sz = ID_SIZES.find((z) => z.key === (s.sizeKey || 'std'))
        if (sz && sz.w) {
          try {
            global.App.showLoading('裁剪为' + sz.label + '...')
            outPath = await cropIdPhoto(outPath, sz.w, sz.h)
          } catch (ce) {
            global.App.toast('尺寸裁剪失败，已返回换底图')
          }
        }
        goResult({ path: outPath, before: s.src, type: 'image', title: '证件照换底', edit: 'idphoto', bgHex: bg.hex })
      } catch (e) {
        global.App.toast(global.Api.friendlyError(e).slice(0, 40))
      } finally { s.processing = false; global.App.hideLoading() }
    }
  }

  global.Views = global.Views || {}
  Object.assign(global.Views, { restore, seal, upscale, videodewm, batch, idphoto })
})(window)
