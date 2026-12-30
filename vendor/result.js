/**
 * 结果页（对应原 result 页）：前后对比展示 + 下载
 * 载体差异：小程序保存到系统相册，H5 用浏览器下载（图片 dataURL 直接存，视频直链新窗口打开后长按保存）。
 */
(function (global) {
  function attachBrushCursor(cv, getSize, isBrushTool) {
    const wrap = cv.closest('.seal-cwrap') || cv.parentElement
    if (!wrap) return { update() {}, preview() {}, hide() {} }
    const ring = document.createElement('i')
    ring.className = 'brush-cursor'
    wrap.appendChild(ring)

    let x = wrap.clientWidth / 2
    let y = wrap.clientHeight / 2
    let hasPoint = false
    let hovering = false
    let timer = 0

    const scale = () => {
      const rect = cv.getBoundingClientRect()
      return rect.width / (cv.width || rect.width || 1)
    }
    const draw = () => {
      if (!isBrushTool()) { ring.classList.remove('is-visible'); return }
      const diameter = Math.max(5, Number(getSize()) * scale())
      ring.style.width = diameter + 'px'
      ring.style.height = diameter + 'px'
      ring.style.left = x + 'px'
      ring.style.top = y + 'px'
    }
    const show = () => {
      draw()
      ring.classList.add('is-visible')
    }
    const hide = () => {
      hovering = false
      ring.classList.remove('is-visible')
    }
    const move = (e) => {
      if (!isBrushTool()) return hide()
      const rect = wrap.getBoundingClientRect()
      x = e.clientX - rect.left
      y = e.clientY - rect.top
      hasPoint = true
      hovering = true
      clearTimeout(timer)
      show()
    }
    const preview = () => {
      if (!isBrushTool()) return hide()
      if (!hasPoint) {
        x = wrap.clientWidth / 2
        y = wrap.clientHeight / 2
      }
      clearTimeout(timer)
      show()
      timer = setTimeout(() => { if (!hovering) ring.classList.remove('is-visible') }, 900)
    }

    cv.addEventListener('pointerenter', move)
    cv.addEventListener('pointermove', move)
    cv.addEventListener('pointerdown', move)
    cv.addEventListener('pointerleave', hide)
    window.addEventListener('resize', draw)

    return { update: draw, preview, hide }
  }

  const view = {
    render() {
      const result = global.ResultStore.get()
      if (!result) {
        return `
          <div class="tool-page">
            <div class="empty">暂无处理结果，请从首页选择一个工具开始。</div>
            <button class="btn btn-gray" data-action="home">返回首页</button>
          </div>`
      }
      if (result.edit === 'seal') return this.renderSeal(result)
      if (result.edit === 'idphoto') return this.renderIdPhoto(result)
      const paths = result.paths || (result.path ? [result.path] : [])
      const type = result.type || 'image'
      const before = result.before || ''

      const isIdPhoto = result.title === '证件照换底'
      const isSignature = result.edit === 'signature' || result.title === '签名提取'
      const isUpscale = result.edit === 'upscale' || result.title === '无损放大'
      let body = ''
      if (isSignature) {
        body = `
          <div class="seal-stage sig-stage">
            <div class="seal-cwrap"><canvas data-sig-canvas></canvas></div>
            <div class="seal-loading" data-sig-loading>载入中...</div>
          </div>
          <div class="seal-toolbar sig-toolbar">
            <div class="seal-slider">
              <div class="seal-slider-head"><span>橡皮擦大小</span><b data-sig-sizeval>34 px</b></div>
              <input type="range" min="8" max="140" step="1" value="34" data-sig-size />
            </div>
            <div class="seal-toolrow2">
              <button class="btn btn-gray" data-sig-undo type="button">撤销</button>
              <button class="btn btn-gray" data-sig-reset type="button">重置</button>
            </div>
            <p class="tip-line" style="margin-top:10px">直接在签名上涂抹即可擦除杂点；擦错可撤销或重置，保存时导出当前透明 PNG。</p>
          </div>`
      } else if (before) {
        body += `
          <div class="cmp">
            <div class="side"><span class="tag">修复前</span><img data-idx="b" /></div>
            <div class="ar">›</div>
            <div class="side"><span class="tag">修复后</span><img data-idx="0" /></div>
          </div>`
      } else if (type === 'images') {
        body += `<div class="result-grid">${paths.map((p, i) => `<img data-idx="${i}" />`).join('')}</div>`
      } else if (type === 'video') {
        body += `<div class="preview result-img"><video src="${paths[0]}" controls playsinline></video></div>`
      } else {
        body += `<div class="preview result-img"><img data-idx="0" /></div>`
      }

      return `
        <div class="tool-page${isIdPhoto ? ' result-idphoto' : ''}${isSignature ? ' result-signature' : ''}${isUpscale ? ' result-upscale' : ''}">
          <div class="tool-nav">
            <span class="tool-back" data-action="home"><img src='data:image/png;base64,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' alt=''/></span>
            <h1 class="card-title">${result.title || '处理结果'}</h1>
          </div>
          <div class="panel">
            ${body}
            ${isSignature ? '<p class="seal-info">棋盘格代表透明区域，保存后的 PNG 不带白底。</p>' : ''}
            <div class="result-actions">
              <button class="btn" data-action="download">保存到相册</button>
              ${(isIdPhoto || isSignature || isUpscale) ? '' : '<button class="btn btn-gray" data-action="home">返回首页</button>'}
            </div>
            <div class="save-error" id="saveError"></div>
          </div>
        </div>`
    },

    // ---------- 证件照专用：残留底色净化（吸管取色 + 柔边净化笔）----------
    renderIdPhoto(result) {
      const bgHex = result.bgHex || '#E63946'
      return `
        <div class="tool-page result-idphoto">
          <header class="idp-topbar">
            <button class="idp-back" data-action="home" type="button" aria-label="返回首页">
              <img src="assets/idphoto-back.png?v=20261230" alt="" />
            </button>
            <h1>证件照换底</h1>
          </header>

          <main class="idp-editor">
            <section class="idp-preview" aria-label="证件照预览">
              <div class="seal-cwrap">
                <canvas data-idp-canvas></canvas>
              </div>
              <div class="seal-loading" data-idp-loading>载入中...</div>
            </section>

            <aside class="idp-controls">
              <div class="idp-field">
                <div class="idp-field-head">
                  <div class="idp-label">
                    <span class="idp-label-main">笔刷大小：</span><span class="idp-label-sub">(柔边)</span>
                  </div>
                  <output data-idp-sizeval>36px</output>
                </div>
                <input class="idp-range" type="range" min="8" max="120" step="1" value="36" data-idp-size />
              </div>

              <div class="idp-field">
                <div class="idp-field-head">
                  <div class="idp-label">
                    <span class="idp-label-main">颜色容差：</span><span class="idp-label-sub">(调到 0 只清除与取样完全一致的颜色）</span>
                  </div>
                  <output data-idp-tolval>38</output>
                </div>
                <input class="idp-range" type="range" min="0" max="120" step="1" value="38" data-idp-tol />
              </div>

              <div class="idp-replace">
                <div class="idp-label-main">替换颜色：</div>
                <div class="idp-color-row">
                  <div class="idp-color-square idp-source-box" data-idp-swatch style="background:#FC5A5A" title="点击吸管后，再点照片吸取颜色">
                    <input class="idp-source-color" type="color" data-idp-pick-color value="#FC5A5A" aria-label="残留颜色" tabindex="-1" aria-hidden="true" />
                    <button class="idp-source-pick" data-idp-tool="pick" type="button" aria-label="吸管取色">
                      <img src="assets/idphoto-pick.svg?v=20261230-pick-fix" alt="" />
                    </button>
                  </div>

                  <div class="idp-replace-arrow" aria-hidden="true">
                    <span>替换</span>
                    <svg viewBox="0 0 54 19" fill="none">
                      <path d="M1 7.2h50.5M40.5 1.5 52 7.2 40.5 12.9" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
                      <path d="M1 17h52" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
                    </svg>
                  </div>

                  <label class="idp-color-square idp-target-box" title="替换成的目的颜色">
                    <input type="color" data-idp-target value="${bgHex}" aria-label="替换目的颜色" />
                  </label>
                </div>
                <p class="idp-hint" data-idp-hex>先用吸管吸取需要净化的颜色，再替换成目的颜色，最后在需要净化颜色的地方进行涂抹！</p>
              </div>

              <button class="idp-download" data-action="download" type="button">下载证件照</button>

              <div class="idp-undo-row">
                <button class="idp-undo" data-idp-undo type="button">
                  <img src="assets/idphoto-undo.png?v=20261230" alt="" />
                  <span>撤销操作</span>
                </button>
              </div>

              <div class="save-error" id="saveError"></div>
              <button type="button" data-idp-tool="brush" hidden>净化涂抹</button>
              <output data-idp-targetval hidden>${bgHex}</output>
            </aside>
          </main>
        </div>`
    },

    // ---------- 公章专用：修版（画笔/吸管/橡皮 + 撤销 + 缩放 + 按住看原图）----------
    renderSeal(result) {
      const dpi = result.dpi || 300
      return `
        <div class="tool-page">
          <div class="tool-nav">
            <span class="tool-back" data-action="home"><img src='data:image/png;base64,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' alt=''/></span>
            <h1 class="card-title">${result.title || '公章提取'}</h1>
          </div>
          <div class="panel">
            <div class="seal-edit">
              <div class="seal-stage" data-seal-stage>
                <div class="seal-cwrap">
                  <canvas data-seal-canvas></canvas>
                  <img class="seal-src" data-seal-src alt="" />
                </div>
                <div class="seal-loading" data-seal-loading>载入中...</div>
              </div>
              <div class="seal-toolbar">
                <div class="option-row" data-seal-toolrow>
                  <button class="opt active" data-seal-tool="brush" type="button">🖌 画笔</button>
                  <button class="opt" data-seal-tool="pick" type="button">💧 吸管</button>
                  <button class="opt" data-seal-tool="erase" type="button">🧽 橡皮</button>
                </div>
                <div class="seal-slider">
                  <div class="seal-slider-head"><span>笔尖大小</span><b data-seal-sizeval>8 px</b></div>
                  <input type="range" min="1" max="40" step="1" value="8" data-seal-size />
                </div>
                <div class="seal-toolrow2">
                  <div class="option-row" data-seal-zoomrow>
                    <button class="opt active" data-seal-zoom="fit" type="button">适应</button>
                    <button class="opt" data-seal-zoom="1" type="button">100%</button>
                    <button class="opt" data-seal-zoom="2" type="button">200%</button>
                    <button class="opt" data-seal-zoom="3" type="button">300%</button>
                  </div>
                  <button class="btn btn-gray" data-seal-undo type="button">撤销</button>
                </div>
                <button class="btn btn-gray seal-cmp" data-seal-cmp type="button">按住看原图</button>
                <p class="tip-line" style="margin-top:8px">压章的黑字/表格线被去掉后会留下白缝：用「💧 吸管」点一下章上的红，再用「🖌 画笔」沿缺口描过去即可补齐（Ctrl+Z 撤销）。画笔是独立图层，不影响已抠好的字。</p>
                <div class="seal-colorbar">
                  <span class="seal-swatch" data-seal-swatch></span>
                  <span class="seal-hex" data-seal-hex>#C61826</span>
                  <span class="seal-dpi">输出 4×4cm @${dpi}dpi（${Math.round(4 / 2.54 * dpi)}px）</span>
                </div>
              </div>
            </div>
            <div class="result-actions">
              <button class="btn" data-seal-dl="png" type="button">下载透明 PNG</button>
              <button class="btn btn-gray" data-seal-dl="white" type="button">下载白底</button>
              <button class="btn btn-gray" data-action="home" type="button">返回首页</button>
            </div>
            <div class="save-error" id="saveError"></div>
          </div>
        </div>`
    },

    bindSignature(c, result) {
      const cv = c.querySelector('[data-sig-canvas]')
      const ctx = cv.getContext('2d')
      const loading = c.querySelector('[data-sig-loading]')
      const sizeEl = c.querySelector('[data-sig-size]')
      const sizeVal = c.querySelector('[data-sig-sizeval]')
      const undoBtn = c.querySelector('[data-sig-undo]')
      const resetBtn = c.querySelector('[data-sig-reset]')
      const dl = c.querySelector('[data-action="download"]')
      let size = Number(sizeEl && sizeEl.value) || 34
      let loaded = false
      let drawing = false
      let last = null
      const undoStack = []
      const initialURL = result.path

      const loadURL = (url) => new Promise((resolve, reject) => {
        const img = new Image()
        img.onload = () => {
          cv.width = img.naturalWidth || 1000
          cv.height = img.naturalHeight || 1000
          ctx.clearRect(0, 0, cv.width, cv.height)
          ctx.drawImage(img, 0, 0, cv.width, cv.height)
          loaded = true
          if (loading) loading.style.display = 'none'
          resolve()
        }
        img.onerror = reject
        img.src = url
      })

      const persist = () => {
        if (!loaded) return
        result.path = cv.toDataURL('image/png')
        global.ResultStore.set(result)
      }

      loadURL(result.path).catch(() => {
        if (loading) loading.textContent = '签名载入失败'
      })

      const brushCursor = attachBrushCursor(cv, () => size, () => true)
      if (sizeEl) {
        sizeEl.addEventListener('input', () => {
          size = Number(sizeEl.value) || 34
          if (sizeVal) sizeVal.textContent = size + ' px'
          brushCursor.preview()
        })
      }

      const point = (e) => {
        const rect = cv.getBoundingClientRect()
        return {
          x: (e.clientX - rect.left) * cv.width / rect.width,
          y: (e.clientY - rect.top) * cv.height / rect.height
        }
      }

      const eraseDot = (p) => {
        ctx.globalCompositeOperation = 'destination-out'
        ctx.fillStyle = '#000'
        ctx.beginPath()
        ctx.arc(p.x, p.y, size / 2, 0, Math.PI * 2)
        ctx.fill()
      }

      const eraseLine = (a, b) => {
        ctx.globalCompositeOperation = 'destination-out'
        ctx.strokeStyle = '#000'
        ctx.lineWidth = size
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }

      cv.addEventListener('pointerdown', (e) => {
        if (!loaded) return
        e.preventDefault()
        undoStack.push(cv.toDataURL('image/png'))
        if (undoStack.length > 12) undoStack.shift()
        drawing = true
        last = point(e)
        try { cv.setPointerCapture(e.pointerId) } catch (err) { /* 忽略 */ }
        eraseDot(last)
      })
      cv.addEventListener('pointermove', (e) => {
        if (!drawing || !loaded) return
        e.preventDefault()
        const p = point(e)
        eraseLine(last, p)
        last = p
      })
      const end = () => {
        if (!drawing) return
        drawing = false
        last = null
        persist()
      }
      cv.addEventListener('pointerup', end)
      cv.addEventListener('pointercancel', end)
      cv.addEventListener('pointerleave', end)

      if (undoBtn) undoBtn.addEventListener('click', async () => {
        const url = undoStack.pop()
        if (!url) return global.App.toast('没有可撤销的擦除')
        loaded = false
        await loadURL(url)
        persist()
      })

      if (resetBtn) resetBtn.addEventListener('click', async () => {
        if (!loaded || !result.path) return
        undoStack.push(cv.toDataURL('image/png'))
        if (undoStack.length > 12) undoStack.shift()
        loaded = false
        await loadURL(initialURL)
        persist()
      })

      if (dl) dl.addEventListener('click', () => {
        if (!loaded) return global.App.toast('图片还在载入，稍等一下')
        persist()
        if (global.CanvasKit && global.CanvasKit.downloadCanvasPng) {
          global.CanvasKit.downloadCanvasPng(cv, '签名提取.png')
        } else {
          const a = document.createElement('a')
          a.href = result.path
          a.download = '签名提取.png'
          a.click()
        }
        global.App.toast('已开始下载')
      })

      c.querySelectorAll('[data-action="home"]').forEach((el) => {
        el.addEventListener('click', () => {
          global.ResultStore.clear()
          global.App.navigate('#/')
        })
      })
    },

    bindIdPhoto(c, result) {
      const cv = c.querySelector('[data-idp-canvas]')
      const ctx = cv.getContext('2d', { willReadFrequently: true })
      const loading = c.querySelector('[data-idp-loading]')
      const sizeEl = c.querySelector('[data-idp-size]')
      const tolEl = c.querySelector('[data-idp-tol]')
      const sizeVal = c.querySelector('[data-idp-sizeval]')
      const tolVal = c.querySelector('[data-idp-tolval]')
      const hexEl = c.querySelector('[data-idp-hex]')
      const swatchEl = c.querySelector('[data-idp-swatch]')
      const pickColorEl = c.querySelector('[data-idp-pick-color]')
      const targetEl = c.querySelector('[data-idp-target]')
      const targetVal = c.querySelector('[data-idp-targetval]')
      const st = {
        w: 0, h: 0, frame: null, tool: 'brush', size: 36, tol: 38,
        picked: null, target: null, drawing: false, last: null, dirty: null, undo: []
      }

      const hexToRgb = (hex) => {
        const m = String(hex || '').replace('#', '')
        if (m.length !== 6) return null
        return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)]
      }
      const rgbHex = (r, g, b) => {
        const f = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
        return '#' + f(r) + f(g) + f(b)
      }
      const smooth = (a, b, x) => {
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)
      }

      st.target = hexToRgb(result.bgHex) || [230, 57, 70]
      const setTarget = (hex) => {
        const rgb = hexToRgb(hex)
        if (!rgb) return
        st.target = rgb
        const norm = rgbHex(rgb[0], rgb[1], rgb[2])
        if (targetEl) targetEl.value = norm
        if (targetVal) targetVal.textContent = norm.toUpperCase()
      }
      if (targetEl) targetEl.addEventListener('input', () => setTarget(targetEl.value))
      setTarget(result.bgHex || '#E63946')

      const img = new Image()
      img.onload = () => {
        st.w = img.naturalWidth
        st.h = img.naturalHeight
        cv.width = st.w
        cv.height = st.h
        ctx.drawImage(img, 0, 0)
        st.frame = ctx.getImageData(0, 0, st.w, st.h)
        if (!st.target) {
          const d = st.frame.data
          st.target = [d[0], d[1], d[2]]
        }
        loading.style.display = 'none'
      }
      img.src = result.path

      const toImg = (e) => {
        const r = cv.getBoundingClientRect()
        return {
          x: (e.clientX - r.left) / (r.width || 1) * st.w,
          y: (e.clientY - r.top) / (r.height || 1) * st.h
        }
      }

      let loupe = null
      let loupeCtx = null
      const loupeWrap = cv.closest('.seal-cwrap') || cv.parentElement
      const LOUPE_SRC = 17
      const ensureLoupe = () => {
        if (!loupeWrap) return null
        if (loupe && loupe.isConnected) return loupe
        loupe = document.createElement('canvas')
        loupe.className = 'pick-loupe'
        loupe.width = 170
        loupe.height = 170
        loupeCtx = loupe.getContext('2d')
        loupeWrap.appendChild(loupe)
        return loupe
      }
      const hideLoupe = () => {
        if (!loupe) return
        loupe.classList.remove('is-visible')
        loupe.style.display = 'none'
      }
      const destroyLoupe = () => {
        if (!loupe) return
        loupe.remove()
        loupe = null
        loupeCtx = null
      }
      const drawLoupe = (e, p) => {
        if (st.tool !== 'pick' || !st.w || !st.frame || !loupeWrap) return destroyLoupe()
        const el = ensureLoupe()
        if (!el || !loupeCtx) return
        const lctx = loupeCtx
        const wrapRect = loupeWrap.getBoundingClientRect()
        const cssSize = el.offsetWidth || 132
        const x = Math.max(cssSize / 2, Math.min(loupeWrap.clientWidth - cssSize / 2, e.clientX - wrapRect.left))
        const y = Math.max(cssSize / 2, Math.min(loupeWrap.clientHeight - cssSize / 2, e.clientY - wrapRect.top))
        el.style.left = x + 'px'
        el.style.top = y + 'px'

        const half = Math.floor(LOUPE_SRC / 2)
        const cell = el.width / LOUPE_SRC
        const cx = Math.max(0, Math.min(st.w - 1, Math.round(p.x)))
        const cy = Math.max(0, Math.min(st.h - 1, Math.round(p.y)))
        const di = (cy * st.w + cx) * 4
        const data = st.frame.data
        const sx0 = Math.round(p.x) - half
        const sy0 = Math.round(p.y) - half
        const srcX = Math.max(0, sx0)
        const srcY = Math.max(0, sy0)
        const srcR = Math.min(st.w, sx0 + LOUPE_SRC)
        const srcB = Math.min(st.h, sy0 + LOUPE_SRC)

        lctx.imageSmoothingEnabled = false
        lctx.clearRect(0, 0, el.width, el.height)
        lctx.fillStyle = `rgb(${data[di]},${data[di + 1]},${data[di + 2]})`
        lctx.fillRect(0, 0, el.width, el.height)
        if (srcR > srcX && srcB > srcY) {
          lctx.drawImage(
            cv,
            srcX, srcY, srcR - srcX, srcB - srcY,
            (srcX - sx0) * cell, (srcY - sy0) * cell,
            (srcR - srcX) * cell, (srcB - srcY) * cell
          )
        }
        const c = half * cell
        lctx.strokeStyle = 'rgba(255,106,0,.95)'
        lctx.lineWidth = 2
        lctx.strokeRect(c + 1, c + 1, cell - 2, cell - 2)
        el.style.display = 'block'
        el.classList.add('is-visible')
      }
      cv.addEventListener('pointermove', (e) => {
        if (st.tool === 'pick') drawLoupe(e, toImg(e))
      })
      cv.addEventListener('pointerleave', hideLoupe)
      cv.addEventListener('pointerup', destroyLoupe)
      cv.addEventListener('pointercancel', destroyLoupe)
      cv.addEventListener('click', destroyLoupe)

      const setPicked = (rgb, manual = false) => {
        if (!rgb) return
        destroyLoupe()
        st.picked = rgb
        const hex = rgbHex(rgb[0], rgb[1], rgb[2])
        if (swatchEl) swatchEl.style.background = hex
        if (pickColorEl) pickColorEl.value = hex
        if (hexEl) {
          hexEl.textContent = (manual ? '已自定义 ' : '已吸取 ') + hex + '，开始涂抹残留'
        }
        st.tool = 'brush'
        c.querySelectorAll('[data-idp-tool]').forEach((b) =>
          b.classList.toggle('active', b.dataset.idpTool === 'brush'))
        cv.style.cursor = 'none'
        if (brushCursor) brushCursor.preview()
      }
      const pick = (p) => {
        const x = Math.max(0, Math.min(st.w - 1, Math.round(p.x)))
        const y = Math.max(0, Math.min(st.h - 1, Math.round(p.y)))
        const i = (y * st.w + x) * 4
        const d = st.frame.data
        setPicked([d[i], d[i + 1], d[i + 2]])
      }
      if (pickColorEl) {
        pickColorEl.addEventListener('input', () => {
          setPicked(hexToRgb(pickColorEl.value), true)
        })
      }

      const markDirty = (x, y, rad) => {
        const x0 = Math.max(0, Math.floor(x - rad)), y0 = Math.max(0, Math.floor(y - rad))
        const x1 = Math.min(st.w, Math.ceil(x + rad)), y1 = Math.min(st.h, Math.ceil(y + rad))
        if (!st.dirty) st.dirty = { x: x0, y: y0, x1, y1 }
        else {
          st.dirty.x = Math.min(st.dirty.x, x0); st.dirty.y = Math.min(st.dirty.y, y0)
          st.dirty.x1 = Math.max(st.dirty.x1, x1); st.dirty.y1 = Math.max(st.dirty.y1, y1)
        }
      }
      const flushDirty = () => {
        if (!st.dirty) return
        const { x, y, x1, y1 } = st.dirty
        ctx.putImageData(st.frame, 0, 0, x, y, x1 - x, y1 - y)
        st.dirty = null
      }

      // 柔边笔刷：只替换圆内、颜色接近吸管色的像素；硬度为 0，边缘自然过渡
      const stamp = (cx, cy) => {
        if (!st.frame || !st.picked || !st.target) return
        const rad = st.size / 2
        const x0 = Math.max(0, Math.floor(cx - rad)), y0 = Math.max(0, Math.floor(cy - rad))
        const x1 = Math.min(st.w, Math.ceil(cx + rad)), y1 = Math.min(st.h, Math.ceil(cy + rad))
        const p = st.frame.data, [pr, pg, pb] = st.picked, [tr, tg, tb] = st.target
        const tol = st.tol
        const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b
        const pY = lum(pr, pg, pb)
        const pCr = pr - pY, pCg = pg - pY, pCb = pb - pY
        const pC2 = pCr * pCr + pCg * pCg + pCb * pCb
        const pDom = pr >= pg && pr >= pb ? 0 : (pg >= pb ? 1 : 2)
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const dx = x - cx, dy = y - cy
            const distP = Math.sqrt(dx * dx + dy * dy)
            if (distP > rad) continue
            const brushA = 1 - smooth(rad * 0.25, rad, distP)
            if (brushA <= 0.01) continue
            const i = (y * st.w + x) * 4
            let nr = p[i], ng = p[i + 1], nb = p[i + 2]
            const dr = nr - pr, dg = ng - pg, db = nb - pb
            const cd = Math.sqrt(dr * dr + dg * dg + db * db)
            let sim
            if (tol <= 1) sim = cd <= 2 ? 1 : 0
            else sim = 1 - smooth(tol * 0.55, tol, cd)
            const replaceA = brushA * sim
            let changed = false
            if (replaceA > 0.01) {
              nr = nr * (1 - replaceA) + tr * replaceA
              ng = ng * (1 - replaceA) + tg * replaceA
              nb = nb * (1 - replaceA) + tb * replaceA
              changed = true
            } else if (pC2 > 900) {
              // 深色发丝内部的旧底色溢色：不把黑发整片改成证件照底色，只中和同色偏。
              const cy0 = lum(nr, ng, nb)
              if (cy0 <= pY + 12) {
                const cr = nr - cy0, cg = ng - cy0, cb = nb - cy0
                const dot = cr * pCr + cg * pCg + cb * pCb
                const c2 = cr * cr + cg * cg + cb * cb
                const q = dot / pC2
                const align = c2 > 1 ? dot / Math.sqrt(c2 * pC2) : 0
                const sameDom = pDom === 0 ? (nr >= ng && nr >= nb)
                  : pDom === 1 ? (ng >= nr && ng >= nb)
                  : (nb >= nr && nb >= ng)
                if (q > 0.04 && align > 0.5 && sameDom) {
                  const castA = brushA * smooth(0.03, 0.16, q) * 0.96
                  const domV = pDom === 0 ? nr : (pDom === 1 ? ng : nb)
                  const otherMax = pDom === 0 ? Math.max(ng, nb)
                    : pDom === 1 ? Math.max(nr, nb) : Math.max(nr, ng)
                  const excess = Math.max(0, domV - otherMax)
                  if (castA > 0.01 && excess > 1) {
                    const remove = excess * castA
                    if (pDom === 0) nr -= remove
                    else if (pDom === 1) ng -= remove
                    else nb -= remove
                    changed = true
                  }
                }
              }
            }
            if (changed) {
              p[i] = nr
              p[i + 1] = ng
              p[i + 2] = nb
              markDirty(x, y, 1)
            }
          }
        }
      }
      const strokeTo = (from, to) => {
        const dist = Math.hypot(to.x - from.x, to.y - from.y)
        const step = Math.max(1, st.size * 0.18)
        const n = Math.max(1, Math.ceil(dist / step))
        for (let k = 1; k <= n; k++) {
          const t = k / n
          stamp(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t)
        }
        flushDirty()
      }

      const brushCursor = attachBrushCursor(cv, () => st.size, () => st.tool !== 'pick')
      c.querySelectorAll('[data-idp-tool]').forEach((b) => {
        b.addEventListener('click', () => {
          st.tool = b.dataset.idpTool
          c.querySelectorAll('[data-idp-tool]').forEach((x) => x.classList.toggle('active', x === b))
          cv.style.cursor = st.tool === 'pick' ? 'crosshair' : 'none'
          if (st.tool === 'pick') {
            destroyLoupe()
            brushCursor.hide()
            if (hexEl) hexEl.textContent = '请点击左侧照片上要吸取的残留颜色'
          } else {
            destroyLoupe()
            brushCursor.preview()
          }
        })
      })
      cv.style.cursor = 'none'
      const updateRangeFill = (el) => {
        if (!el) return
        const min = Number(el.min) || 0
        const max = Number(el.max) || 100
        const value = Number(el.value) || 0
        const percent = Math.max(0, Math.min(100, (value - min) / (max - min) * 100))
        el.style.setProperty('--range-fill', percent + '%')
      }
      updateRangeFill(sizeEl)
      updateRangeFill(tolEl)
      sizeEl.addEventListener('input', () => {
        st.size = Number(sizeEl.value)
        sizeVal.textContent = st.size + 'px'
        brushCursor.preview()
        updateRangeFill(sizeEl)
      })
      tolEl.addEventListener('input', () => {
        st.tol = Number(tolEl.value)
        tolVal.textContent = String(st.tol)
        updateRangeFill(tolEl)
      })
      c.querySelector('[data-idp-undo]').addEventListener('click', () => {
        if (!st.w || !img.complete || !img.naturalWidth) return
        st.drawing = false
        st.last = null
        st.dirty = null
        st.undo.length = 0
        ctx.clearRect(0, 0, st.w, st.h)
        ctx.drawImage(img, 0, 0)
        st.frame = ctx.getImageData(0, 0, st.w, st.h)
        global.App.toast('已恢复初始状态')
      })

      cv.addEventListener('pointerdown', (e) => {
        if (!st.w) return
        e.preventDefault()
        try { cv.setPointerCapture(e.pointerId) } catch (err) { /* 忽略 */ }
        const p = toImg(e)
        if (st.tool === 'pick') { pick(p); return }
        if (!st.picked) { global.App.toast('请先用吸管吸取要净化的残留颜色'); return }
        st.drawing = true
        st.last = p
        stamp(p.x, p.y)
        flushDirty()
      })
      cv.addEventListener('pointermove', (e) => {
        if (!st.drawing || !st.last) return
        const p = toImg(e)
        strokeTo(st.last, p)
        st.last = p
      })
      const end = () => { st.drawing = false; st.last = null }
      cv.addEventListener('pointerup', end)
      cv.addEventListener('pointercancel', end)

      const dl = c.querySelector('[data-action="download"]')
      if (dl) dl.addEventListener('click', () => {
        if (!st.w) return global.App.toast('图片还在载入，稍等一下')
        global.CanvasKit.downloadCanvasPng(cv, '证件照-净化.png')
        global.App.toast('已开始下载')
      })
    },

    bindSeal(c, result) {
      const CK = global.CanvasKit
      const dpi = result.dpi || 300
      const outCv = c.querySelector('[data-seal-canvas]')
      const srcImg = c.querySelector('[data-seal-src]')
      const stageEl = c.querySelector('[data-seal-stage]')
      const baseCv = document.createElement('canvas')
      const paintCv = document.createElement('canvas')
      const compCv = document.createElement('canvas')
      const swatchEl = c.querySelector('[data-seal-swatch]')
      const hexEl = c.querySelector('[data-seal-hex]')
      const st = {
        w: 0, h: 0, color: '#C61826', userColor: false, size: 8, tool: 'brush',
        strokes: [], drawing: false, cur: null, zoom: 'fit'
      }

      const rgbaHex = (r, g, b) => {
        const f = (n) => { const s = Math.max(0, Math.min(255, Math.round(n))).toString(16); return s.length < 2 ? '0' + s : s }
        return '#' + f(r) + f(g) + f(b)
      }
      const paintCtx = () => paintCv.getContext('2d')
      const compCtx = () => compCv.getContext('2d')

      function composite() {
        const x = outCv.getContext('2d')
        x.clearRect(0, 0, st.w, st.h)
        x.drawImage(baseCv, 0, 0)
        x.drawImage(paintCv, 0, 0)
      }
      function buildComp() {
        const x = compCtx()
        x.clearRect(0, 0, st.w, st.h)
        x.drawImage(baseCv, 0, 0)
        x.drawImage(paintCv, 0, 0)
        return compCv
      }
      function applyZoom() {
        if (st.zoom === 'fit') {
          stageEl.classList.remove('zoomed')
          outCv.style.width = ''
          outCv.style.height = ''
          srcImg.style.width = ''
          srcImg.style.height = ''
        } else {
          stageEl.classList.add('zoomed')
          const px = Math.round(st.w * st.zoom)
          const py = Math.round(st.h * st.zoom)
          outCv.style.width = px + 'px'
          outCv.style.height = py + 'px'
          srcImg.style.width = px + 'px'
          srcImg.style.height = py + 'px'
        }
      }
      function toImg(e) {
        const r = outCv.getBoundingClientRect()
        return {
          x: (e.clientX - r.left) / (r.width || 1) * st.w,
          y: (e.clientY - r.top) / (r.height || 1) * st.h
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
        x.clearRect(0, 0, st.w, st.h)
        st.strokes.forEach((sk) => {
          if (sk.pts.length === 1) drawSeg(sk, sk.pts[0], sk.pts[0])
          for (let i = 1; i < sk.pts.length; i++) drawSeg(sk, sk.pts[i - 1], sk.pts[i])
        })
        composite()
      }
      function setColor(hex) {
        st.color = hex
        hexEl.textContent = hex.toUpperCase()
        swatchEl.style.background = hex
      }

      // 载入成图
      const img = new Image()
      img.onload = () => {
        st.w = img.naturalWidth
        st.h = img.naturalHeight
        ;[baseCv, paintCv, compCv].forEach((cv) => { cv.width = st.w; cv.height = st.h })
        outCv.width = st.w
        outCv.height = st.h
        baseCv.getContext('2d').drawImage(img, 0, 0)
        // 画笔初始色取章上平均红，补缺口时颜色自然一致
        const d = baseCv.getContext('2d').getImageData(0, 0, st.w, st.h).data
        let ar = 0, ag = 0, ab = 0, aw = 0
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] > 200) { const w = d[i + 3]; ar += d[i] * w; ag += d[i + 1] * w; ab += d[i + 2] * w; aw += w }
        }
        if (aw) setColor(rgbaHex(ar / aw, ag / aw, ab / aw))
        composite()
        applyZoom()
        srcImg.src = result.before || ''
        const ld = c.querySelector('[data-seal-loading]')
        if (ld) ld.style.display = 'none'
        stageEl.classList.add('has-img')
      }
      img.src = result.path

      // 工具切换
      const brushCursor = attachBrushCursor(outCv, () => st.size, () => st.tool !== 'pick')
      c.querySelectorAll('[data-seal-tool]').forEach((b) => {
        b.addEventListener('click', () => {
          st.tool = b.dataset.sealTool
          c.querySelectorAll('[data-seal-tool]').forEach((x) => x.classList.toggle('active', x === b))
          outCv.style.cursor = st.tool === 'pick' ? 'copy' : 'none'
          if (st.tool === 'pick') brushCursor.hide()
          else brushCursor.preview()
        })
      })
      outCv.style.cursor = 'none'

      // 笔尖
      const sizeEl = c.querySelector('[data-seal-size]')
      sizeEl.addEventListener('input', () => {
        st.size = Number(sizeEl.value)
        c.querySelector('[data-seal-sizeval]').textContent = st.size + ' px'
        brushCursor.preview()
      })

      // 缩放
      c.querySelectorAll('[data-seal-zoom]').forEach((b) => {
        b.addEventListener('click', () => {
          st.zoom = b.dataset.sealZoom === 'fit' ? 'fit' : parseFloat(b.dataset.sealZoom)
          c.querySelectorAll('[data-seal-zoom]').forEach((x) => x.classList.toggle('active', x === b))
          applyZoom()
        })
      })

      // 撤销
      const undo = () => {
        if (!st.strokes.length) return
        st.strokes.pop()
        repaint()
      }
      c.querySelector('[data-seal-undo]').addEventListener('click', undo)
      const onKey = (e) => {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
          if (!st.strokes.length) return
          e.preventDefault()
          undo()
        }
      }
      window.addEventListener('keydown', onKey)

      // 按住看原图
      const cmpBtn = c.querySelector('[data-seal-cmp]')
      const showSrc = () => stageEl.classList.add('show-src')
      const hideSrc = () => stageEl.classList.remove('show-src')
      cmpBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); showSrc() })
      ;['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => cmpBtn.addEventListener(t, hideSrc))
      window.addEventListener('pointerup', hideSrc)

      // 吸管
      function pickColor(e) {
        const p = toImg(e)
        const x = Math.max(0, Math.min(st.w - 1, Math.round(p.x)))
        const y = Math.max(0, Math.min(st.h - 1, Math.round(p.y)))
        const d = baseCv.getContext('2d').getImageData(x, y, 1, 1).data
        if (d[3] < 9) {
          hexEl.textContent = '点在空白处了，点章上的红'
          setTimeout(() => { hexEl.textContent = st.color.toUpperCase() }, 1400)
          return
        }
        setColor(rgbaHex(d[0], d[1], d[2]))
        st.userColor = true
        st.tool = 'brush'
        c.querySelectorAll('[data-seal-tool]').forEach((x) => x.classList.toggle('active', x.dataset.sealTool === 'brush'))
      }

      // 画笔/橡皮
      outCv.addEventListener('pointerdown', (e) => {
        if (!st.w) return
        if (st.tool === 'pick') { pickColor(e); return }
        e.preventDefault()
        try { outCv.setPointerCapture(e.pointerId) } catch (err) { /* 忽略 */ }
        st.drawing = true
        const sk = { color: st.color, size: st.size, erase: st.tool === 'erase', pts: [] }
        const p = toImg(e)
        sk.pts.push(p)
        st.strokes.push(sk)
        st.cur = sk
        drawSeg(sk, p, p)
        composite()
      })
      outCv.addEventListener('pointermove', (e) => {
        if (!st.drawing || !st.cur) return
        const p = toImg(e)
        const pts = st.cur.pts
        const last = pts[pts.length - 1]
        if (Math.abs(p.x - last.x) < 0.4 && Math.abs(p.y - last.y) < 0.4) return
        pts.push(p)
        drawSeg(st.cur, last, p)
        composite()
      })
      const endStroke = () => { if (!st.drawing) return; st.drawing = false; st.cur = null }
      outCv.addEventListener('pointerup', endStroke)
      outCv.addEventListener('pointercancel', endStroke)
      window.addEventListener('pointerup', endStroke)

      // 下载
      c.querySelectorAll('[data-seal-dl]').forEach((b) => {
        b.addEventListener('click', () => {
          if (!st.w) return global.App.toast('图片还在载入，稍等一下')
          const kind = b.dataset.sealDl
          const sq = CK.sealSquareFromCanvas(buildComp(), { dpi, cm: 4 })
          const name = '公章-' + (kind === 'white' ? '白底' : '透明') + '-' + Math.round(4 / 2.54 * dpi) + 'px.png'
          const target = kind === 'white' ? CK.whiteOfCanvas(sq.canvas) : sq.canvas
          CK.downloadCanvasPng(target, name, dpi)
          global.App.toast('已开始下载')
        })
      })

      // 离开页面时清理键盘监听，避免切页后 Ctrl+Z 触发旧画布
      view._cleanup = () => window.removeEventListener('keydown', onKey)
    },

    bind(c) {
      // 成图 dataURL 可能十几 MB，渲染后再赋值，避免 innerHTML 解析截断
      const result = global.ResultStore.get() || {}
      if (result.edit === 'seal') {
        if (typeof view._cleanup === 'function') { try { view._cleanup() } catch (e) { /* 忽略 */ } }
        c.querySelectorAll('[data-action="home"]').forEach((el) => {
          el.addEventListener('click', () => {
            global.ResultStore.clear()
            global.App.navigate('#/')
          })
        })
        this.bindSeal(c, result)
        return
      }
      if (result.edit === 'idphoto') {
        c.querySelectorAll('[data-action="home"]').forEach((el) => {
          el.addEventListener('click', () => {
            global.ResultStore.clear()
            global.App.navigate('#/')
          })
        })
        this.bindIdPhoto(c, result)
        return
      }
      if (result.edit === 'signature' || result.title === '签名提取') {
        this.bindSignature(c, result)
        return
      }
      const list = result.paths || (result.path ? [result.path] : [])
      c.querySelectorAll('[data-idx]').forEach((el) => {
        const k = el.dataset.idx
        el.src = k === 'b' ? (result.before || '') : (list[Number(k)] || '')
      })
      c.querySelectorAll('[data-action="home"]').forEach((el) => {
        el.addEventListener('click', () => {
          global.ResultStore.clear()
          global.App.navigate('#/')
        })
      })
      const dl = c.querySelector('[data-action="download"]')
      if (dl) dl.addEventListener('click', () => this.onDownload(c))
    },

    onDownload(c) {
      const result = global.ResultStore.get()
      if (!result) return global.App.toast('没有可下载的内容')
      const paths = result.paths || (result.path ? [result.path] : [])
      const type = result.type || 'image'
      const saveError = c.querySelector('#saveError')

      const downloadOne = (url, name) =>
        new Promise((resolve, reject) => {
          const a = document.createElement('a')
          a.href = url
          a.download = name
          a.target = '_blank'
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          // dataURL 一般可直接下载；外链视频浏览器可能拦截 download，回退新窗口
          resolve()
        })

      ;(type === 'video'
        ? downloadOne(paths[0], (result.title || 'video') + '.mp4')
        : paths.reduce((p, url) => p.then(() => downloadOne(url, (result.title || 'image') + '.png')), Promise.resolve())
      ).then(
        () => global.App.toast('已开始下载，可在相册/下载记录中查看'),
        (e) => {
          saveError.textContent = '保存失败原因：' + String((e && e.message) || e)
          global.App.toast('保存失败，请重试')
        }
      )
    }
  }

  global.Views = global.Views || {}
  global.Views.result = view
  global.attachBrushCursor = attachBrushCursor
})(window)
