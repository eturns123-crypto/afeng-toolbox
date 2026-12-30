/**
 * 图片改字（红框框选 + AI 改字），流程与原 textedit.js 一致
 * 差异：触摸事件改为鼠标/触摸统一的 pointer 事件；canvas 为 DOM 元素。
 */
(function (global) {
  const state = {
    src: '', imgW: 0, imgH: 0, dispW: 0, dispH: 0,
    editText: '', box: null, curBox: null,
    drawing: false, startX: 0, startY: 0, processing: false,
    _canvas: null, _ctx: null, _img: null
  }

  function friendlyError(e) {
    const msg = (e && e.message) || ''
    if (/counterfeit|credential|document|forg|fraud|illegal|security|sensitive|politic/i.test(msg)) {
      return '疑似证件/凭证，非法修改已被拦截'
    }
    return msg || 'AI改字失败，请重试'
  }

  function redraw() {
    const ctx = state._ctx
    if (!ctx || !state._img) return
    ctx.clearRect(0, 0, state.dispW, state.dispH)
    ctx.drawImage(state._img, 0, 0, state.dispW, state.dispH)
    const b = state.curBox || state.box
    if (b && b.w > 0 && b.h > 0) {
      ctx.strokeStyle = '#ff0000'
      ctx.lineWidth = 2
      ctx.fillStyle = 'rgba(255,0,0,0.1)'
      ctx.fillRect(b.x, b.y, b.w, b.h)
      ctx.strokeRect(b.x, b.y, b.w, b.h)
    }
  }

  function initCanvas() {
    const canvas = state._canvas
    const dpr = window.devicePixelRatio || 1
    canvas.width = state.dispW * dpr
    canvas.height = state.dispH * dpr
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    state._ctx = ctx
    const img = new Image()
    img.onload = () => { state._img = img; redraw() }
    img.src = state.src
  }

  function buildPrompt() {
    const box = state.box
    const sx = state.dispW ? state.imgW / state.dispW : 1
    const sy = state.dispH ? state.imgH / state.dispH : 1
    const imgBox = {
      x: Math.round(box.x * sx), y: Math.round(box.y * sy),
      w: Math.round(box.w * sx), h: Math.round(box.h * sy)
    }
    return (
      `修改图片文字：${state.editText}。只修改(${imgBox.x},${imgBox.y})到(${imgBox.x + imgBox.w},${imgBox.y + imgBox.h})这个矩形区域内的文字，` +
      '新文字的字体、字号、颜色、位置与原图完全一致，不放大不缩小，其他所有内容保持不变，保持原扫描件的质感和清晰度。'
    )
  }

  const view = {
    render() {
      return `
        <div class="tool-page">
          <div class="tool-nav">
            <span class="tool-back" data-action="back"><img src='data:image/png;base64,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' alt=''/></span>
            <h1 class="tool-title">图片改字</h1>
          </div>
          <div class="panel">
            <div class="cols">
              <div class="col-main">
                <div class="pick-area auto">
                  ${state.src
                    ? `<canvas id="editCanvas" class="edit-canvas" style="width:${state.dispW}px;height:${state.dispH}px"></canvas>`
                    : `<div class="pick-btn" data-action="pick">选择图片</div>`}
                  <input type="file" accept="image/*" hidden />
                </div>
              </div>
              <div class="col-side">
                <p class="tip-line">先选图，在图上按住鼠标拖出红框选中要改的文字，再输入新文字。</p>
                ${state.src ? `<input class="text-input" id="editText" placeholder="输入要改成的文字" value="${state.editText}" />` : ''}
                ${state.src ? `<button class="start-btn" data-action="edit" ${state.processing ? 'disabled' : ''}>${state.processing ? 'AI改字中...' : 'AI 无痕改字'}</button>` : ''}
              </div>
            </div>
          </div>
        </div>`
    },

    bind(c) {
      c.querySelector('[data-action="back"]').addEventListener('click', () => global.App.navigate('#/'))
      const input = c.querySelector('input[type=file]')

      const pickBtn = c.querySelector('[data-action="pick"]')
      if (pickBtn) pickBtn.addEventListener('click', () => {
        input.value = ''
        input.click()
        input.onchange = (e) => {
          const f = e.target.files && e.target.files[0]
          if (!f) return
          global.Api.fileToDataURL(f).then((d) => {
            const img = new Image()
            img.onload = () => {
              state.src = d
              state.imgW = img.width; state.imgH = img.height
              // 画布宽度跟随左栏容器（响应式），并留出 pick-area 边框余量
              const host = document.querySelector('.col-main')
              const avail = (host ? host.clientWidth : window.innerWidth) - 8
              state.dispW = Math.max(200, Math.round(Math.min(avail, 860)))
              state.dispH = Math.round((state.dispW * img.height) / img.width)
              state.box = null; state.curBox = null
              global.App.rerender()
            }
            img.src = d
          })
        }
      })

      const canvas = c.querySelector('#editCanvas')
      if (canvas) {
        state._canvas = canvas
        initCanvas()

        const pos = (e) => {
          const rect = canvas.getBoundingClientRect()
          return { x: e.clientX - rect.left, y: e.clientY - rect.top }
        }
        canvas.addEventListener('pointerdown', (e) => {
          if (!state.src) return
          const p = pos(e)
          state.drawing = true
          state.startX = p.x; state.startY = p.y
          state.curBox = { x: p.x, y: p.y, w: 0, h: 0 }
          canvas.setPointerCapture(e.pointerId)
        })
        canvas.addEventListener('pointermove', (e) => {
          if (!state.drawing) return
          const p = pos(e)
          const x1 = Math.min(state.startX, p.x)
          const y1 = Math.min(state.startY, p.y)
          state.curBox = { x: x1, y: y1, w: Math.abs(p.x - state.startX), h: Math.abs(p.y - state.startY) }
          redraw()
        })
        canvas.addEventListener('pointerup', () => {
          if (!state.drawing) return
          const box = state.curBox
          if (box && box.w > 20 && box.h > 10) state.box = box
          else state.curBox = null
          state.drawing = false
          redraw()
        })
      }

      const textInput = c.querySelector('#editText')
      if (textInput) textInput.addEventListener('input', (e) => { state.editText = e.target.value })

      const editBtn = c.querySelector('[data-action="edit"]')
      if (editBtn) editBtn.addEventListener('click', () => this.onEdit())
    },

    async onEdit() {
      if (state.processing) return
      if (!state.src) return global.App.toast('请先选择图片')
      if (!state.box) return global.App.toast('请先用红框框选要改的文字')
      if (!state.editText.trim()) return global.App.toast('请输入修改说明')

      state.processing = true; global.App.showLoading('AI改字中...')
      try {
        const prompt = buildPrompt()
        const r = await global.Api.callAi({ type: 'textedit', image: state.src, prompt })
        global.ResultStore.set({ path: r.url, type: 'image', title: '改字结果' })
        global.App.navigate('#/result')
      } catch (e) {
        global.App.toast(friendlyError(e).slice(0, 40))
      } finally {
        state.processing = false; global.App.hideLoading()
      }
    }
  }

  global.Views = global.Views || {}
  global.Views.textedit = view
})(window)
