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
            <span class="tool-back" data-action="back">‹</span>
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
