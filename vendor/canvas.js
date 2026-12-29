/**
 * 本地图像处理模块（由原小程序 utils/image.js 迁移，算法参数与阈值一律不改）
 * 差异仅在画布获取与导出：小程序用 selectorQuery + canvasToTempFilePath，
 * H5 用离屏 <canvas> + toDataURL，像素处理逻辑保持一致。
 */
(function (global) {
  function clamp(v, min = 0, max = 255) {
    return v < min ? min : v > max ? max : v
  }

  function limitSize(w, h, max) {
    const m = Math.max(w, h)
    if (m <= max) return { w: Math.round(w), h: Math.round(h) }
    const s = max / m
    return { w: Math.round(w * s), h: Math.round(h * s) }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('图片加载失败'))
      img.src = src
    })
  }

  function setup(canvas, w, h, dpr) {
    const ratio = dpr || 1
    canvas.width = w * ratio
    canvas.height = h * ratio
    const ctx = canvas.getContext('2d')
    ctx.scale(ratio, ratio)
    return ctx
  }

  // 统一处理入口：加载图片 -> 初始化画布 -> 执行 op -> 导出 dataURL
  // op(ctx, img, outW, outH, options, baseW, baseH) 必须为同步操作
  function processImage(src, op, options = {}) {
    return new Promise((resolve, reject) => {
      loadImage(src)
        .then((img) => {
          const limit = options.maxSize || 1200
          const base = limitSize(img.width, img.height, limit)
          let outW = options.outW || base.w
          let outH = options.outH || base.h
          if (options.outScale) {
            const cap = options.cap || 4096
            const maxDim = Math.max(base.w, base.h)
            const scale = Math.min(options.outScale, cap / maxDim)
            outW = Math.round(base.w * scale)
            outH = Math.round(base.h * scale)
          }
          const canvas = document.createElement('canvas')
          const ctx = setup(canvas, outW, outH, options.actualPixel ? 1 : undefined)
          const ret = op(ctx, img, outW, outH, options, base.w, base.h)
          const temp = canvas.toDataURL('image/png')
          resolve({ temp, w: outW, h: outH, crop: ret && ret.crop })
        })
        .catch(reject)
    })
  }

  // ---- 1. 印章提取：保留红色系，其余透明 ----
  function extractSeal(ctx, img, w, h) {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    const p = data.data
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i]
      const g = p[i + 1]
      const b = p[i + 2]
      const redScore = r - Math.max(g, b)
      if (redScore > 30) {
        p[i] = 220
        p[i + 1] = Math.min(g, 70)
        p[i + 2] = Math.min(b, 70)
        p[i + 3] = clamp(80 + redScore * 4)
      } else {
        p[i + 3] = 0
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  function drawFit(ctx, img, w, h, padRatio = 0.06) {
    const pad = Math.round(Math.min(w, h) * padRatio)
    const aw = w - pad * 2
    const ah = h - pad * 2
    const iw = img.width || 1
    const ih = img.height || 1
    const s = Math.min(aw / iw, ah / ih)
    const dw = iw * s
    const dh = ih * s
    const dx = (w - dw) / 2
    const dy = (h - dh) / 2
    ctx.drawImage(img, dx, dy, dw, dh)
    return { x: dx, y: dy, w: dw, h: dh }
  }

  // ---- 1b. 公章标准尺寸透明导出 ----
  function sealStandard(ctx, img, w, h) {
    ctx.clearRect(0, 0, w, h)
    drawFit(ctx, img, w, h, 0.05)
    const data = ctx.getImageData(0, 0, w, h)
    const p = data.data
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i]
      const g = p[i + 1]
      const b = p[i + 2]
      const redScore = r - Math.max(g, b)
      if (redScore > 30) {
        p[i] = 220
        p[i + 1] = Math.min(g, 70)
        p[i + 2] = Math.min(b, 70)
        p[i + 3] = clamp(80 + redScore * 4)
      } else {
        p[i + 3] = 0
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- 2. 证件照换背景：采样边缘颜色，按色距替换 ----
  function replaceBackground(ctx, img, w, h, options) {
    const target = options.bg || [58, 134, 255]
    const threshold = options.threshold || 150
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data

    const sampleBlock = (cx, cy) => {
      const R = 4
      let r = 0, g = 0, b = 0, n = 0
      for (let y = Math.max(0, cy - R); y < Math.min(ch, cy + R + 1); y++) {
        for (let x = Math.max(0, cx - R); x < Math.min(cw, cx + R + 1); x++) {
          const i = (y * cw + x) * 4
          r += p[i]; g += p[i + 1]; b += p[i + 2]; n++
        }
      }
      return [r / n, g / n, b / n]
    }
    const corners = [
      sampleBlock(4, 4), sampleBlock(cw - 5, 4),
      sampleBlock(4, ch - 5), sampleBlock(cw - 5, ch - 5)
    ]
    let sr = 0, sg = 0, sb = 0
    corners.forEach((c) => { sr += c[0]; sg += c[1]; sb += c[2] })
    sr /= 4; sg /= 4; sb /= 4

    for (let i = 0; i < p.length; i += 4) {
      const dr = p[i] - sr
      const dg = p[i + 1] - sg
      const db = p[i + 2] - sb
      const dist = Math.sqrt(dr * dr + dg * dg + db * db)
      if (dist < threshold) {
        p[i] = target[0]
        p[i + 1] = target[1]
        p[i + 2] = target[2]
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- 3. 无损放大：高质量插值 + 轻量边缘锐化 ----
  function upscale(ctx, img, w, h, options) {
    ctx.clearRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, w, h)

    const pixels = w * h
    if (w < 3 || h < 3 || pixels > 20000000) return
    const scale = (options && options.outScale) || 2
    const amount = (options && options.sharpenAmount) || (scale >= 4 ? 0.27 : scale >= 2 ? 0.22 : 0.14)
    const threshold = 1.8
    const src = ctx.getImageData(0, 0, w, h)
    const d = src.data
    const out = ctx.createImageData(w, h)
    const o = out.data
    o.set(d)

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4
        for (let ch = 0; ch < 3; ch++) {
          const k = i + ch
          const lap = 4 * d[k] - d[k - 4] - d[k + 4] - d[k - w * 4] - d[k + w * 4]
          const delta = amount * lap
          if (delta > threshold || delta < -threshold) o[k] = d[k] + delta
        }
      }
    }
    ctx.putImageData(out, 0, 0)
  }

  // ---- 4. 修改文字：擦除区域（周边平均色填充） ----
  function eraseRegion(ctx, img, w, h, options) {
    const rect = options.rect || { x: 0, y: 0, w: Math.round(w / 2), h: 60 }
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const bx = clamp(rect.x - 4, 0, w - 1)
    const by = clamp(rect.y - 4, 0, h - 1)
    const brw = clamp(rect.x + rect.w + 4, 0, w)
    const brh = clamp(rect.y + rect.h + 4, 0, h)
    const data = ctx.getImageData(bx, by, brw - bx, brh - by)
    const p = data.data
    let sr = 0, sg = 0, sb = 0, n = 0
    const bw = brw - bx
    const bh = brh - by
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const isBorder = x === 0 || y === 0 || x === bw - 1 || y === bh - 1
        if (!isBorder) continue
        const i = (y * bw + x) * 4
        sr += p[i]; sg += p[i + 1]; sb += p[i + 2]; n++
      }
    }
    if (n === 0) return
    sr = Math.round(sr / n); sg = Math.round(sg / n); sb = Math.round(sb / n)
    ctx.fillStyle = `rgb(${sr},${sg},${sb})`
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
  }

  // ---- 5. 修改文字：叠加新文字 ----
  function drawText(ctx, img, w, h, options) {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    if (!options.text) return
    ctx.fillStyle = options.color || '#000000'
    ctx.font = `${options.fontSize || 40}px sans-serif`
    ctx.textBaseline = 'top'
    ctx.fillText(options.text, options.x || 20, options.y || 20)
  }

  // ---- 6. 老照片修复：基础对比度/亮度/饱和度增强 ----
  function enhance(ctx, img, w, h, options) {
    const c = options.contrast || 1.12
    const b = options.brightness || 10
    const sat = options.saturation || 1.15
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    const p = data.data
    for (let i = 0; i < p.length; i += 4) {
      let r = c * (p[i] - 128) + 128 + b
      let g = c * (p[i + 1] - 128) + 128 + b
      let bl = c * (p[i + 2] - 128) + 128 + b
      const gray = 0.299 * r + 0.587 * g + 0.114 * bl
      r = gray + (r - gray) * sat
      g = gray + (g - gray) * sat
      bl = gray + (bl - gray) * sat
      p[i] = clamp(r); p[i + 1] = clamp(g); p[i + 2] = clamp(bl)
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- 1c. 公章提取（透明底PNG版） ----
  function extractSealWhite(ctx, img, w, h, options) {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data
    const N = cw * ch

    const sampleBlock = (cx, cy) => {
      const R = 5
      let r = 0, g = 0, b = 0, n = 0
      for (let y = Math.max(0, cy - R); y < Math.min(ch, cy + R + 1); y++) {
        for (let x = Math.max(0, cx - R); x < Math.min(cw, cx + R + 1); x++) {
          const i = (y * cw + x) * 4
          r += p[i]; g += p[i + 1]; b += p[i + 2]; n++
        }
      }
      return [r / n, g / n, b / n]
    }
    const corners = [
      sampleBlock(4, 4), sampleBlock(cw - 5, 4),
      sampleBlock(4, ch - 5), sampleBlock(cw - 5, ch - 5)
    ]
    const bgR = corners.reduce((s, c) => s + c[0], 0) / 4
    const bgG = corners.reduce((s, c) => s + c[1], 0) / 4
    const bgB = corners.reduce((s, c) => s + c[2], 0) / 4

    // 阈值可调：放宽色彩判定以保留更多边缘笔画；去掉过度压暗导致的“颜色发黑发深”
    const OPTS = options || {}
    const colorDistMin = OPTS.colorDistMin != null ? OPTS.colorDistMin : 18
    const warmMin = OPTS.warmMin != null ? OPTS.warmMin : 4
    const lumMin = OPTS.lumMin != null ? OPTS.lumMin : 80
    const mask = new Uint8Array(N)
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const idx = y * cw + x
        const i = idx * 4
        const r = p[i], g = p[i + 1], b = p[i + 2]
        const lum = 0.299 * r + 0.587 * g + 0.114 * b
        const dr = r - bgR, dg = g - bgG, db = b - bgB
        const dist = Math.sqrt(dr * dr + dg * dg + db * db)
        // 印泥偏红/偏紫红：红色通道需明显高于绿通道；对蓝色不做强约束以兼容紫红印泥
        const redness = r - g
        const isDarkText = lum < lumMin && redness < 12
        const isStamp = !isDarkText && dist > colorDistMin && redness > warmMin
        mask[idx] = isStamp ? 1 : 0
      }
    }

    const label = new Int32Array(N).fill(-1)
    const area = []
    const stack = []
    let cur = 0
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const idx = y * cw + x
        if (!mask[idx] || label[idx] !== -1) continue
        label[idx] = cur
        stack.length = 0
        stack.push(idx)
        let count = 0
        while (stack.length) {
          const u = stack.pop()
          count++
          const uy = Math.floor(u / cw)
          const ux = u % cw
          if (uy > 0) { const v = u - cw; if (mask[v] && label[v] === -1) { label[v] = cur; stack.push(v) } }
          if (uy < ch - 1) { const v = u + cw; if (mask[v] && label[v] === -1) { label[v] = cur; stack.push(v) } }
          if (ux > 0) { const v = u - 1; if (mask[v] && label[v] === -1) { label[v] = cur; stack.push(v) } }
          if (ux < cw - 1) { const v = u + 1; if (mask[v] && label[v] === -1) { label[v] = cur; stack.push(v) } }
        }
        area.push(count)
        cur++
      }
    }
    const MIN_AREA = OPTS.minArea != null ? OPTS.minArea : 3
    for (let idx = 0; idx < N; idx++) {
      const lb = label[idx]
      if (lb !== -1 && area[lb] < MIN_AREA) mask[idx] = 0
    }

    // 保留印章原始色彩（不再压成固定暗红），仅按“红度”给出自然透明度；
    // 可用 OPTS.colorBoost 轻微提亮，避免原图偏暗时成品发黑。
    const boost = OPTS.colorBoost != null ? OPTS.colorBoost : 0.15
    for (let idx = 0; idx < N; idx++) {
      const i = idx * 4
      if (mask[idx]) {
        const r = p[i], g = p[i + 1], b = p[i + 2]
        const redness = r - g
        const strength = clamp((redness - 4) / 25, 0, 1)
        // 轻微向明亮朱红靠近，保留原色调的同时避免发暗发紫
        p[i] = clamp(Math.round(r + (235 - r) * boost))
        p[i + 1] = clamp(Math.round(g + (60 - g) * boost))
        p[i + 2] = clamp(Math.round(b + (60 - b) * boost))
        p[i + 3] = clamp(Math.round(150 + strength * 105), 0, 255)
      } else {
        p[i] = 0; p[i + 1] = 0; p[i + 2] = 0; p[i + 3] = 0
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- 签名提取：只保留纯黑/中性深色手写墨迹，背景透明；固定正方形画布 ----
  function extractSignature(ctx, img, w, h) {
    const iw = img.width || 1
    const ih = img.height || 1
    const s = Math.min((w * 0.92) / iw, (h * 0.92) / ih)
    const dw = iw * s
    const dh = ih * s
    const dx = (w - dw) / 2
    const dy = (h - dh) / 2
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, dx, dy, dw, dh)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data
    const N = cw * ch
    const mask = new Uint8Array(N)

    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const idx = y * cw + x
        const i = idx * 4
        const r = p[i], g = p[i + 1], b = p[i + 2]
        const lum = 0.299 * r + 0.587 * g + 0.114 * b
        const sat = Math.max(r, g, b) - Math.min(r, g, b)
        mask[idx] = p[i + 3] > 100 && lum < 185 && sat < 70 ? 1 : 0
      }
    }

    // 移除横贯纸面的表格横线；用更宽松的灰度阈值找断续细线，并保留穿过横线的签名竖笔。
    const ruleSoft = new Uint8Array(N)
    for (let idx = 0; idx < N; idx++) {
      const i = idx * 4
      const r = p[i], g = p[i + 1], b = p[i + 2]
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      const sat = Math.max(r, g, b) - Math.min(r, g, b)
      if (p[i + 3] > 100 && lum < 225 && sat < 45) ruleSoft[idx] = 1
    }
    const ruleGap = Math.round(cw * 0.018)
    const minRuleLen = Math.round(cw * 0.42)
    const ruleNear = clamp(Math.round(ch * 0.03), 22, 34)
    const ruleFar = clamp(Math.round(ch * 0.012), 10, 16)
    for (let y = 0; y < ch; y++) {
      const rawRuns = []
      let x = 0
      while (x < cw) {
        if (!ruleSoft[y * cw + x]) { x++; continue }
        const start = x
        while (x < cw && ruleSoft[y * cw + x]) x++
        rawRuns.push([start, x])
      }
      const mergedRuns = []
      rawRuns.forEach(([x0, x1]) => {
        const last = mergedRuns[mergedRuns.length - 1]
        if (last && x0 - last[1] <= ruleGap) last[1] = x1
        else mergedRuns.push([x0, x1])
      })
      mergedRuns.forEach(([x0, x1]) => {
        if (x1 - x0 < minRuleLen) return
        for (let x = x0; x < x1; x++) {
          const idx = y * cw + x
          if (!mask[idx]) continue
          let verticalAbove = false
          let verticalBelow = false
          for (let yy = Math.max(0, y - ruleNear); yy <= y - ruleFar; yy++) {
            if (mask[yy * cw + x]) { verticalAbove = true; break }
          }
          for (let yy = y + ruleFar; yy <= Math.min(ch - 1, y + ruleNear); yy++) {
            if (mask[yy * cw + x]) { verticalBelow = true; break }
          }
          if (!(verticalAbove && verticalBelow)) mask[idx] = 0
        }
      })
    }

    // 8 连通域：签名笔画常以斜向牵丝相连，4 连通容易把同一笔拆成多个碎块。
    const labels = new Int32Array(N).fill(-1)
    const comps = []
    const stack = []
    let cur = 0
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const start = y * cw + x
        if (!mask[start] || labels[start] !== -1) continue
        labels[start] = cur
        stack.length = 0
        stack.push(start)
        let area = 0
        let minX = cw, minY = ch, maxX = -1, maxY = -1
        while (stack.length) {
          const u = stack.pop()
          area++
          const ux = u % cw
          const uy = (u - ux) / cw
          if (ux < minX) minX = ux
          if (ux > maxX) maxX = ux
          if (uy < minY) minY = uy
          if (uy > maxY) maxY = uy
          for (let dy = -1; dy <= 1; dy++) {
            const ny = uy + dy
            if (ny < 0 || ny >= ch) continue
            for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dy) continue
              const nx = ux + dx
              if (nx < 0 || nx >= cw) continue
              const v = ny * cw + nx
              if (mask[v] && labels[v] === -1) { labels[v] = cur; stack.push(v) }
            }
          }
        }
        comps.push({
          area, minX, minY, maxX, maxY,
          w: maxX - minX + 1, h: maxY - minY + 1,
          cx: (minX + maxX) / 2, cy: (minY + maxY) / 2,
          valid: area >= 4 && area <= Math.round(N * 0.06)
        })
        cur++
      }
    }

    const C = comps.length
    const bboxGap = (a, b) => {
      const dx = Math.max(a.minX - b.maxX, b.minX - a.maxX, 0)
      const dy = Math.max(a.minY - b.maxY, b.minY - a.maxY, 0)
      return Math.hypot(dx, dy)
    }

    const writeAllValid = () => {
      for (let idx = 0; idx < N; idx++) {
        const i = idx * 4
        const id = labels[idx]
        if (mask[idx] && id >= 0 && comps[id].valid) {
          p[i] = 0; p[i + 1] = 0; p[i + 2] = 0; p[i + 3] = 255
        } else {
          p[i] = 0; p[i + 1] = 0; p[i + 2] = 0; p[i + 3] = 0
        }
      }
      ctx.putImageData(data, 0, 0)
    }

    const sized = comps.filter((c) => c.valid && c.area >= 8 && c.h >= 8 && c.h <= ch * 0.15)
    if (!sized.length) { writeAllValid(); return }

    // 表单印刷字通常是全图较小且高度接近的一组；取偏低分位作为正文字高，避免被签名大字抬高。
    const heights = sized.map((c) => c.h).sort((a, b) => a - b)
    const textH = heights[Math.min(heights.length - 1, Math.floor(heights.length * 0.25))] || Math.round(ch * 0.045)

    // 先找明显大于印刷字的签名主笔画；即使签名是两个大字，也能作为聚类种子。
    const largeH = Math.max(textH * 1.45, ch * 0.05)
    const seed = new Uint8Array(C)
    let seedCount = 0
    comps.forEach((c, id) => {
      if (!c.valid) return
      const wideCursive = c.w >= textH * 2.4 && c.h >= textH * 0.8 && c.area >= textH * textH * 0.22
      if (c.h >= largeH || wideCursive) { seed[id] = 1; seedCount++ }
    })

    // 没有明显手写大字时不做“智能删除”，避免把小签名误判成印刷字。
    if (!seedCount) { writeAllValid(); return }

    const nearAnySeed = (c, limit) => {
      for (let id = 0; id < C; id++) {
        if (seed[id] && bboxGap(c, comps[id]) <= limit) return true
      }
      return false
    }

    // 识别成排、等高、规则排列的印刷表单文字（如“签字）”“月”）。
    const printed = new Uint8Array(C)
    const smallIds = []
    comps.forEach((c, id) => {
      if (!c.valid || seed[id]) return
      if (c.h <= textH * 1.35 && c.w <= textH * 3.4) smallIds.push(id)
    })
    const parent = smallIds.map((_, index) => index)
    const find = (x) => {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] }
      return x
    }
    const union = (a, b) => {
      const ra = find(a), rb = find(b)
      if (ra !== rb) parent[rb] = ra
    }
    for (let ii = 0; ii < smallIds.length; ii++) {
      const a = comps[smallIds[ii]]
      for (let jj = ii + 1; jj < smallIds.length; jj++) {
        const b = comps[smallIds[jj]]
        const verticalOverlap = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
        if (Math.abs(a.cy - b.cy) <= textH * 0.72 &&
            verticalOverlap >= -textH * 0.25 &&
            bboxGap(a, b) <= textH * 1.05) {
          union(ii, jj)
        }
      }
    }
    const lineGroups = new Map()
    smallIds.forEach((id, pos) => {
      const root = find(pos)
      if (!lineGroups.has(root)) lineGroups.set(root, [])
      lineGroups.get(root).push(id)
    })
    lineGroups.forEach((ids) => {
      if (ids.length < 2) return
      const hs = ids.map((id) => comps[id].h)
      const mean = hs.reduce((a, b) => a + b, 0) / hs.length
      const variance = hs.reduce((a, b) => a + (b - mean) ** 2, 0) / hs.length
      const cv = Math.sqrt(variance) / mean
      const minH = Math.min(...hs), maxH = Math.max(...hs)
      if (cv <= 0.42 && maxH / Math.max(1, minH) <= 1.9) {
        ids.forEach((id) => { printed[id] = 1 })
      }
    })

    // “月”等单个相邻表单字：紧贴已识别印刷行、且不在签名主笔画附近时一并标记。
    comps.forEach((c, id) => {
      if (!c.valid || printed[id] || seed[id] || c.h > textH * 1.5) return
      if (nearAnySeed(c, textH * 1.05)) return
      for (let pid = 0; pid < C; pid++) {
        if (printed[pid] && bboxGap(c, comps[pid]) <= textH * 0.85 &&
            Math.abs(c.cy - comps[pid].cy) <= textH * 1.35) {
          printed[id] = 1
          break
        }
      }
    })

    // 较大的手写笔画直接保留，点、钩等小笔画再从这些笔画邻近找回；远离签名的印刷小字不扩散。
    const accepted = new Uint8Array(C)
    const queue = []
    for (let id = 0; id < C; id++) {
      const c = comps[id]
      const handwritingSized = c.h >= textH * 1.12 || c.w >= textH * 2
      if (c.valid && !printed[id] && (seed[id] || handwritingSized)) {
        accepted[id] = 1
        queue.push(id)
      }
    }
    const grow = clamp(textH * 1.7, 34, 104)
    while (queue.length) {
      const u = queue.shift()
      for (let v = 0; v < C; v++) {
        if (accepted[v] || printed[v] || !comps[v].valid) continue
        if (bboxGap(comps[u], comps[v]) <= grow) {
          accepted[v] = 1
          queue.push(v)
        }
      }
    }

    let minX = cw, minY = ch, maxX = -1, maxY = -1, selectedArea = 0
    const out = ctx.createImageData(cw, ch)
    const op = out.data
    for (let idx = 0; idx < N; idx++) {
      const id = labels[idx]
      const i = idx * 4
      if (id >= 0 && accepted[id]) {
        op[i] = 0; op[i + 1] = 0; op[i + 2] = 0; op[i + 3] = 255
      }
    }
    comps.forEach((c, id) => {
      if (!accepted[id]) return
      selectedArea += c.area
      if (c.minX < minX) minX = c.minX
      if (c.minY < minY) minY = c.minY
      if (c.maxX > maxX) maxX = c.maxX
      if (c.maxY > maxY) maxY = c.maxY
    })

    // 选择异常为空时退回原算法，保证至少能出图。
    if (maxX < 0 || selectedArea < 20) { writeAllValid(); return }

    const inkCanvas = document.createElement('canvas')
    inkCanvas.width = cw; inkCanvas.height = ch
    inkCanvas.getContext('2d').putImageData(out, 0, 0)

    const bw = maxX - minX + 1
    const bh = maxY - minY + 1
    const pad = Math.round(cw * 0.08)
    const fitScale = Math.min((cw - pad * 2) / bw, (ch - pad * 2) / bh)
    const drawW = bw * fitScale
    const drawH = bh * fitScale
    const drawX = (cw - drawW) / 2
    const drawY = (ch - drawH) / 2
    ctx.clearRect(0, 0, cw, ch)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(inkCanvas, minX, minY, bw, bh, drawX, drawY, drawW, drawH)
  }

  // ---- 白底转透明 ----
  function whiteToTransparent(ctx, img, w, h) {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data

    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2]
      const mn = Math.min(r, g, b)
      const mx = Math.max(r, g, b)
      if (mn > 220 && mx - mn < 18) {
        p[i + 3] = 0
      } else if (mn > 195 && mx - mn < 12) {
        p[i + 3] = Math.round((195 - mn) / 15 * 255)
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- AI 公章成图后处理：白底转透明 + 暗紫红校正为鲜红（只调颜色，不动笔画结构）----
  function sealFromAI(ctx, img, w, h) {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2]
      const mn = Math.min(r, g, b)
      const mx = Math.max(r, g, b)
      // 1) 白/近白底转透明
      if (mn > 220 && mx - mn < 18) { p[i + 3] = 0; continue }
      if (mn > 195 && mx - mn < 12) {
        p[i + 3] = Math.round((195 - mn) / 15 * 255)
        if (p[i + 3] <= 0) continue
      }
      // 2) 只处理偏红的像素（红色明显高于绿、蓝），把暗紫红拉成鲜朱红
      if (r >= g + 6 && r >= b + 4) {
        const strength = r
        p[i]     = clamp(Math.round(strength + (255 - strength) * 0.5), 0, 255)
        p[i + 1] = clamp(Math.round(g * 0.30), 0, 255)
        p[i + 2] = clamp(Math.round(b * 0.30), 0, 255)
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- PNG 写入 DPI 元数据（pHYs chunk）----
  let _crcTable = null
  function crc32(buf) {
    if (!_crcTable) {
      _crcTable = new Uint32Array(256)
      for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
        _crcTable[n] = c >>> 0
      }
    }
    let crc = 0 ^ (-1)
    for (let i = 0; i < buf.length; i++) crc = _crcTable[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8)
    return (crc ^ (-1)) >>> 0
  }
  function setPngDpi(dataUrl, dpi) {
    try {
      const b64 = dataUrl.split(',')[1]
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const ppm = Math.round(dpi / 0.0254) // 300dpi -> 11811 px/m
      const phys = new Uint8Array(21)
      phys[0] = 0; phys[1] = 0; phys[2] = 0; phys[3] = 9      // chunk length
      phys[4] = 0x70; phys[5] = 0x48; phys[6] = 0x59; phys[7] = 0x73 // 'pHYs'
      phys[8] = (ppm >>> 24) & 0xff; phys[9] = (ppm >>> 16) & 0xff
      phys[10] = (ppm >>> 8) & 0xff; phys[11] = ppm & 0xff
      phys[12] = phys[8]; phys[13] = phys[9]; phys[14] = phys[10]; phys[15] = phys[11]
      phys[16] = 1 // 单位：米
      const crc = crc32(phys.subarray(4, 17))
      phys[17] = (crc >>> 24) & 0xff; phys[18] = (crc >>> 16) & 0xff
      phys[19] = (crc >>> 8) & 0xff; phys[20] = crc & 0xff
      // PNG: 8 字节签名 + IHDR(25 字节) = 33，pHYs 插在其后
      if (bytes.length < 33) return dataUrl
      const out = new Uint8Array(bytes.length + 21)
      out.set(bytes.subarray(0, 33), 0)
      out.set(phys, 33)
      out.set(bytes.subarray(33), 33 + 21)
      let s = ''
      for (let i = 0; i < out.length; i++) s += String.fromCharCode(out[i])
      return 'data:image/png;base64,' + btoa(s)
    } catch (e) {
      return dataUrl // 写入失败则退回无 DPI 的图，不影响主流程
    }
  }

  // ---- 公章标准输出：裁到最小外接框 → 正方形留白 → 4cm@300dpi(472x472) PNG ----
  // 返回 Promise<{temp, w, h, dpi}>；入参应为透明底成图（sealFromAI / extractSealWhite 的输出）
  function sealToStandard(src, options = {}) {
    const OUT = options.size || 472            // 4cm ÷ 2.54 × 300dpi ≈ 472px
    const PAD = options.pad != null ? options.pad : 0.06
    const dpi = options.dpi || 300
    return loadImage(src).then((img) => {
      const base = limitSize(img.width, img.height, 1600)
      const c = document.createElement('canvas')
      const ctx = setup(c, base.w, base.h, 1)
      ctx.clearRect(0, 0, base.w, base.h)
      ctx.drawImage(img, 0, 0, base.w, base.h)
      const data = ctx.getImageData(0, 0, base.w, base.h)
      const p = data.data
      let minX = base.w, minY = base.h, maxX = -1, maxY = -1
      for (let y = 0; y < base.h; y++) {
        for (let x = 0; x < base.w; x++) {
          if (p[(y * base.w + x) * 4 + 3] > 16) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      let sx, sy, side
      if (maxX < 0) { // 无有效透明信息：退回按整图居中方形
        side = Math.max(base.w, base.h)
        sx = (base.w - side) / 2; sy = (base.h - side) / 2
      } else {
        const sideRaw = Math.max(maxX - minX + 1, maxY - minY + 1)
        side = sideRaw * (1 + PAD)
        sx = (minX + maxX + 1) / 2 - side / 2
        sy = (minY + maxY + 1) / 2 - side / 2
      }
      const oc = document.createElement('canvas')
      const octx = setup(oc, OUT, OUT, 1)
      octx.clearRect(0, 0, OUT, OUT)
      octx.drawImage(c, sx, sy, side, side, 0, 0, OUT, OUT)
      const temp = setPngDpi(oc.toDataURL('image/png'), dpi)
      return { temp, w: OUT, h: OUT, dpi }
    })
  }

  // ---- 公章「保真提取」：纯颜色分离，只保留红色印泥像素，绝不重绘/臆造任何文字 ----
  // 蓝紫底 R-G≈-6、黑字 R-G≈0、红章 R-G≈50，用 R-G 色差即可干净分离。
  // 原像素 RGB 原样保留（仅对与蓝底混合的边缘轻微去蓝，避免发紫），alpha 按红度渐变抗锯齿。
  function extractSealFaithful(ctx, img, w, h, options) {
    const OPTS = options || {}
    const redMin = OPTS.redMin != null ? OPTS.redMin : 9     // R-G 最小阈值，越低保留越多淡笔画
    const redFull = OPTS.redFull != null ? OPTS.redFull : 46 // R-G 达到该值视为完全不透明
    const lumMin = OPTS.lumMin != null ? OPTS.lumMin : 38    // 过暗像素（黑字）剔除

    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2]
      const redness = r - g
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      if (redness <= redMin || lum < lumMin) { p[i + 3] = 0; continue }
      let a = Math.min(255, Math.round((redness - redMin) / (redFull - redMin) * 255))
      if (lum < 60) a = Math.round(a * (lum / 60))
      // 保真：主体原色不动；仅对混入蓝底的边缘轻微减蓝，避免成品偏紫
      if (b > g) {
        const excess = Math.min(b - g, 45)
        p[i + 2] = b - Math.round(excess * 0.5)
      }
      p[i + 3] = a
    }
    ctx.putImageData(data, 0, 0)
  }

  // 按 AI 给的归一化坐标框（0-1000）从原图裁切出印章区域，像素原样不重绘
  function cropByBox(src, box, maxSize = 1800) {
    return loadImage(src).then((img) => {
      const W = img.naturalWidth || img.width
      const H = img.naturalHeight || img.height
      const norm = (v) => Math.max(0, Math.min(1000, Number(v) || 0)) / 1000
      // 外扩 4%，避免把圆环切掉
      const padX = 0.04, padY = 0.04
      let x1 = Math.max(0, norm(box.x1) - padX)
      let y1 = Math.max(0, norm(box.y1) - padY)
      let x2 = Math.min(1, norm(box.x2) + padX)
      let y2 = Math.min(1, norm(box.y2) + padY)
      if (x2 - x1 < 0.05 || y2 - y1 < 0.05) throw new Error('定位框过小')
      const sx = Math.round(x1 * W)
      const sy = Math.round(y1 * H)
      const sw = Math.max(1, Math.round((x2 - x1) * W))
      const sh = Math.max(1, Math.round((y2 - y1) * H))
      const scale = Math.min(1, maxSize / Math.max(sw, sh))
      const dw = Math.max(1, Math.round(sw * scale))
      const dh = Math.max(1, Math.round(sh * scale))
      const canvas = document.createElement('canvas')
      const ctx = setup(canvas, dw, dh, 1)
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh)
      return canvas.toDataURL('image/png')
    })
  }

  // 透明 PNG 垫成纯白底（送给 AI 补齐前的预处理，不改像素）
  function flattenOnWhite(src, maxSize = 1800) {
    return processImage(src, (ctx, img, w, h) => {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
    }, { maxSize }).then((r) => r.temp)
  }

  // 成品化处理（不重画一个像素，只动颜色与 alpha）：
  // 1) 统一印章红（消除原扫描件发紫发暗）
  // 2) 把压在章上的黑字留下的暗缝填实（消除“盖”字残影）
  // 3) 小半径闭运算补断笔、毛刺、磨损缺口
  function repairSealGaps(src, radius) {
    return new Promise((resolve, reject) => {
      loadImage(src).then((img) => {
        const W = img.naturalWidth || img.width
        const H = img.naturalHeight || img.height
        // 修补半径固定为小像素值：不跟随图片尺寸放大，否则细笔画会被腐蚀断开
        const r = Math.max(1, Math.round(radius || 3))
        const canvas = document.createElement('canvas')
        const ctx = setup(canvas, W, H, 1)
        ctx.drawImage(img, 0, 0, W, H)
        const id = ctx.getImageData(0, 0, W, H)
        const d = id.data
        const N = W * H
        const a0 = new Uint8Array(N)
        for (let i = 0; i < N; i++) a0[i] = d[i * 4 + 3]
        // 实心笔画位置膨胀成“附近有印泥”的参考
        const strong = new Uint8Array(N)
        for (let i = 0; i < N; i++) if (a0[i] >= 215) strong[i] = 1
        const hasStrong = (x, y, dx, dy, k) => {
          for (let t = 1; t <= k; t++) {
            const xx = x + dx * t, yy = y + dy * t
            if (xx < 0 || xx >= W || yy < 0 || yy >= H) return false
            if (strong[yy * W + xx]) return true
          }
          return false
        }
        // 只填“两侧都是实心印泥”的窄缝（黑字压过留下的痕迹），单侧的笔画外缘不动
        const SW = 4
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const i = y * W + x
            if (a0[i] <= 25 || a0[i] >= 200) continue
            const two = (hasStrong(x, y, 1, 0, SW) && hasStrong(x, y, -1, 0, SW)) ||
              (hasStrong(x, y, 0, 1, SW) && hasStrong(x, y, 0, -1, SW))
            if (two) a0[i] = 210
          }
        }
        const m = new Uint8Array(N)
        for (let i = 0; i < N; i++) if (a0[i] > 60) m[i] = 1
        // 暗色封闭孔填充：被实心印泥包围、且孔内发暗（曾压着黑字）→ 填满；字腔内部是纸白，保持不动
        {
          const bgmark = new Uint8Array(N)
          const st = []
          for (let x = 0; x < W; x++) {
            for (const y of [0, H - 1]) { const i = y * W + x; if (!m[i] && !bgmark[i]) { bgmark[i] = 1; st.push(i) } }
          }
          for (let y = 0; y < H; y++) {
            for (const x of [0, W - 1]) { const i = y * W + x; if (!m[i] && !bgmark[i]) { bgmark[i] = 1; st.push(i) } }
          }
          while (st.length) {
            const p = st.pop(), x = p % W, y = (p - x) / W
            const nb = []
            if (x > 0) nb.push(p - 1)
            if (x < W - 1) nb.push(p + 1)
            if (y > 0) nb.push(p - W)
            if (y < H - 1) nb.push(p + W)
            for (const j of nb) if (!m[j] && !bgmark[j]) { bgmark[j] = 1; st.push(j) }
          }
          const seen = new Uint8Array(N)
          for (let i = 0; i < N; i++) {
            if (m[i] || bgmark[i] || seen[i]) continue
            const comp = [i]
            seen[i] = 1
            for (let k = 0; k < comp.length; k++) {
              const p = comp[k], x = p % W, y = (p - x) / W
              const nb = []
              if (x > 0) nb.push(p - 1)
              if (x < W - 1) nb.push(p + 1)
              if (y > 0) nb.push(p - W)
              if (y < H - 1) nb.push(p + W)
              for (const j of nb) if (!m[j] && !bgmark[j] && !seen[j]) { seen[j] = 1; comp.push(j) }
            }
            let sl = 0
            for (const p of comp) sl += 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2]
            if (sl / comp.length < 135) for (const p of comp) a0[p] = 235
          }
        }
        const dil = new Uint8Array(N)
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            if (!m[y * W + x]) continue
            for (let dy = -r; dy <= r; dy++) {
              const yy = y + dy
              if (yy < 0 || yy >= H) continue
              const row = yy * W
              for (let dx = -r; dx <= r; dx++) {
                const xx = x + dx
                if (xx < 0 || xx >= W) continue
                dil[row + xx] = 1
              }
            }
          }
        }
        // 腐蚀回来，只保留“被夹在笔画之间”的缺口
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const i = y * W + x
            let all = 1
            for (let dy = -r; dy <= r && all; dy++) {
              const yy = y + dy
              if (yy < 0 || yy >= H) { all = 0; break }
              const row = yy * W
              for (let dx = -r; dx <= r; dx++) {
                const xx = x + dx
                if (xx < 0 || xx >= W || !dil[row + xx]) { all = 0; break }
              }
            }
            if (all && !m[i]) a0[i] = 235
          }
        }
        // 统一为正红，笔画覆盖度（alpha）全部来自原图
        for (let i = 0; i < N; i++) {
          const a = a0[i]
          if (!a) { d[i * 4 + 3] = 0; continue }
          d[i * 4] = 198
          d[i * 4 + 1] = 24
          d[i * 4 + 2] = 38
          d[i * 4 + 3] = Math.min(255, Math.round(a * 1.15))
        }
        ctx.putImageData(id, 0, 0)
        resolve(canvas.toDataURL('image/png'))
      }).catch(reject)
    })
  }

  // AI 补齐结果与原图抠图合成：原图笔画一律原样保留，AI 只在原图完全没有笔画的空白处补缺口，
  // 从而既补上残缺，又不会出现重影圆环、文字变形。
  function mergeSealRepair(origSrc, aiSrc) {
    return Promise.all([loadImage(origSrc), loadImage(aiSrc)]).then(([oi, ai]) => {
      const W = oi.naturalWidth || oi.width
      const H = oi.naturalHeight || oi.height
      const canvas = document.createElement('canvas')
      const ctx = setup(canvas, W, H, 1)
      ctx.drawImage(oi, 0, 0, W, H)
      const od = ctx.getImageData(0, 0, W, H)
      const c2 = document.createElement('canvas')
      c2.width = W; c2.height = H
      const x2 = c2.getContext('2d')
      x2.drawImage(ai, 0, 0, W, H)
      const ad = x2.getImageData(0, 0, W, H)
      const o = od.data, a = ad.data
      const R = Math.max(2, Math.round(Math.max(W, H) * 0.006))
      // 原笔画位置膨胀成保护带：带内的 AI 像素一律丢弃
      const prot = new Uint8Array(W * H)
      for (let i = 0; i < W * H; i++) if (o[i * 4 + 3] > 24) prot[i] = 1
      const dil = new Uint8Array(W * H)
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (!prot[y * W + x]) continue
          for (let dy = -R; dy <= R; dy++) {
            const yy = y + dy
            if (yy < 0 || yy >= H) continue
            for (let dx = -R; dx <= R; dx++) {
              const xx = x + dx
              if (xx < 0 || xx >= W) continue
              dil[yy * W + xx] = 1
            }
          }
        }
      }
      // 取原图主色，给补上的缺口染色，避免出现两种红
      let sr = 0, sg = 0, sb = 0, n = 0
      for (let i = 0; i < W * H; i++) {
        if (o[i * 4 + 3] > 200) { sr += o[i * 4]; sg += o[i * 4 + 1]; sb += o[i * 4 + 2]; n++ }
      }
      const cr = n ? sr / n : 200, cg = n ? sg / n : 30, cb = n ? sb / n : 40
      for (let i = 0; i < W * H; i++) {
        if (o[i * 4 + 3] > 24) continue
        if (dil[i]) continue
        if (a[i * 4 + 3] > 60) {
          o[i * 4] = cr; o[i * 4 + 1] = cg; o[i * 4 + 2] = cb; o[i * 4 + 3] = 255
        }
      }
      ctx.putImageData(od, 0, 0)
      return canvas.toDataURL('image/png')
    })
  }

  // ---- 公章抠图（HSV 三阈值，来源于 getseal 抠图工具）：只留红色印泥，原像素不改 ----
  // tol=以正红(0°)为中心的色相容差；sMin/vMin=饱和度、亮度下限(%)；soft=边缘柔化
  function extractSealHSV(ctx, img, w, h, options = {}) {
    const tol = options.tol != null ? options.tol : 45
    const sMin = (options.sMin != null ? options.sMin : 9) / 100
    const vMin = (options.vMin != null ? options.vMin : 50) / 100
    const soft = !!options.soft
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const cw = ctx.canvas.width
    const ch = ctx.canvas.height
    const data = ctx.getImageData(0, 0, cw, ch)
    const p = data.data
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i] / 255, g = p[i + 1] / 255, b = p[i + 2] / 255
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b)
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b)
      const d = max - min
      let hh = 0
      if (d > 0) {
        if (max === r) hh = ((g - b) / d) % 6
        else if (max === g) hh = (b - r) / d + 2
        else hh = (r - g) / d + 4
        hh *= 60
        if (hh < 0) hh += 360
      }
      const s = max === 0 ? 0 : d / max
      const v = max
      let a = 0
      if (d > 0 && s >= sMin && v >= vMin) {
        const dist = hh > 180 ? 360 - hh : hh
        if (dist <= tol) a = 255
      } else if (soft) {
        const dom = (r - Math.max(g, b)) * 255
        if (dom > 20 && s > 0.08 && v > 0.15) a = Math.min(255, Math.round((dom - 20) * 4.2))
      }
      p[i + 3] = a
      if (a === 0) { p[i] = 0; p[i + 1] = 0; p[i + 2] = 0 }
    }
    // 颜色归一：把保留的印泥像素统一成鲜亮正红（只改颜色，不动笔画/字形/alpha 形状）
    if (options.normalize) {
      const nr = options.redR != null ? options.redR : 198
      const ng = options.redG != null ? options.redG : 24
      const nb = options.redB != null ? options.redB : 38
      for (let i = 0; i < p.length; i += 4) {
        if (p[i + 3] > 0) {
          p[i] = nr
          p[i + 1] = ng
          p[i + 2] = nb
          p[i + 3] = Math.min(255, Math.round(p[i + 3] * 1.12))
        }
      }
    }
    ctx.putImageData(data, 0, 0)
  }

  // ---- 公章导出：按章体最小外接框裁切 → 4cm 正方形画布（像素数由 dpi 决定，可写 DPI） ----
  function sealSquareFromCanvas(srcCanvas, options = {}) {
    const dpi = options.dpi || 300
    const outCm = options.cm || 4
    const outPx = Math.round(outCm / 2.54 * dpi)
    const W = srcCanvas.width
    const H = srcCanvas.height
    const sctx = srcCanvas.getContext('2d')
    const p = sctx.getImageData(0, 0, W, H).data
    let minX = W, minY = H, maxX = -1, maxY = -1
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (p[(y * W + x) * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    const c = document.createElement('canvas')
    c.width = outPx
    c.height = outPx
    const cx = c.getContext('2d')
    cx.clearRect(0, 0, outPx, outPx)
    if (maxX >= 0) {
      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      const k = outPx / Math.max(bw, bh)
      const dw = bw * k
      const dh = bh * k
      cx.imageSmoothingQuality = 'high'
      cx.drawImage(srcCanvas, minX, minY, bw, bh, (outPx - dw) / 2, (outPx - dh) / 2, dw, dh)
    }
    return { canvas: c, dpi, px: outPx }
  }

  // 把画布存成 PNG（可写入 DPI，Word/PS 里量出来就是 4cm）
  function downloadCanvasPng(canvas, name, dpi) {
    let url = canvas.toDataURL('image/png')
    if (dpi) url = setPngDpi(url, dpi)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  // 给画布垫白底（导出白底章用）
  function whiteOfCanvas(srcCanvas) {
    const c = document.createElement('canvas')
    c.width = srcCanvas.width
    c.height = srcCanvas.height
    const x = c.getContext('2d')
    x.fillStyle = '#ffffff'
    x.fillRect(0, 0, c.width, c.height)
    x.drawImage(srcCanvas, 0, 0)
    return c
  }

  global.CanvasKit = {
    extractSealHSV,
    sealSquareFromCanvas,
    downloadCanvasPng,
    whiteOfCanvas,
    clamp,
    limitSize,
    processImage,
    cropByBox,
    flattenOnWhite,
    repairSealGaps,
    mergeSealRepair,
    extractSeal,
    extractSealWhite,
    extractSealFaithful,
    extractSignature,
    whiteToTransparent,
    sealFromAI,
    sealToStandard,
    setPngDpi,
    sealStandard,
    replaceBackground,
    upscale,
    eraseRegion,
    drawText,
    enhance
  }
})(window)
