(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var drop = $('drop');
  var fileInput = $('fileInput');
  var fileInfo = $('fileInfo');
  var fileName = $('fileName');
  var fileMeta = $('fileMeta');
  var removeFile = $('removeFile');
  var uploadError = $('uploadError');
  var generateBtn = $('generateBtn');
  var previewCanvas = $('previewCanvas');
  var previewEmpty = drop;
  var previewLoading = $('previewLoading');
  var previewError = $('previewError');
  var previewTip = $('previewTip');
  var previewPager = $('previewPager');
  var prevPageBtn = $('prevPage');
  var nextPageBtn = $('nextPage');
  var pageIndicator = $('pageIndicator');
  var statusEl = $('status');
  var textInput = $('watermarkText');
  var modeAll = $('modeAll');
  var modeCustom = $('modeCustom');
  var rangeInput = $('pageRange');
  var rangeHint = $('rangeHint');
  var pagePicker = $('pagePicker');
  var pageCheckboxList = $('pageCheckboxList');
  var layoutSelect = $('layout');
  var fontSizeInput = $('fontSize');
  var fontSizeValue = $('fontSizeValue');
  var fontFamilySelect = $('fontFamily');
  var opacityInput = $('opacity');
  var opacityValue = $('opacityValue');
  var rotateInput = $('rotate');
  var rotateValue = $('rotateValue');
  var colorInput = $('color');

  var selectedFile = null;
  var pdfBytes = null;
  var pageCount = 0;
  var selectedPageIndexes = new Set();
  var busy = false;

  function setStatus(message, type) {
    statusEl.textContent = message || '';
    statusEl.className = 'status' + (type ? ' ' + type : '');
  }

  function setBusy(value, message) {
    busy = value;
    generateBtn.disabled = value || !pdfBytes;
    generateBtn.textContent = value ? (message || '正在处理…') : '生成并下载 PDF';
  }

  function showUploadError(message) {
    uploadError.textContent = message || '';
    uploadError.hidden = !message;
    if (message) {
      try { uploadError.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
    }
  }

  function readFileAsArrayBuffer(file) {
    if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('文件读取失败')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function syncRangeState() {
    rangeInput.disabled = !modeCustom.checked;
    if (pagePicker) pagePicker.hidden = !modeCustom.checked;
  }

  function getSelectedIndexes() {
    return Array.from(selectedPageIndexes)
      .filter(function (index) { return Number.isInteger(index) && index >= 0 && index < pageCount; })
      .sort(function (a, b) { return a - b; });
  }

  function updatePagePickerHint() {
    if (!rangeHint) return;
    if (!pageCount) {
      rangeHint.textContent = '上传 PDF 后可勾选需要加水印的页面。';
    } else if (selectedPageIndexes.size) {
      rangeHint.textContent = '已选 ' + selectedPageIndexes.size + ' / ' + pageCount + ' 页，仅勾选页面会添加水印。';
    } else {
      rangeHint.textContent = '请勾选需要加水印的页面。';
    }
  }

  function renderPagePicker() {
    if (!pageCheckboxList) return;
    pageCheckboxList.innerHTML = '';

    var fragment = document.createDocumentFragment();
    for (var i = 0; i < pageCount; i++) {
      var label = document.createElement('label');
      label.className = 'page-checkbox';

      var checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = String(i);
      checkbox.checked = selectedPageIndexes.has(i);
      checkbox.setAttribute('aria-label', '第 ' + (i + 1) + ' 页');

      var text = document.createElement('span');
      text.textContent = '第' + (i + 1) + '页';

      label.appendChild(checkbox);
      label.appendChild(text);
      fragment.appendChild(label);
    }
    pageCheckboxList.appendChild(fragment);
    updatePagePickerHint();
  }

  function paintRangeFill(input) {
    var min = Number(input.min);
    var max = Number(input.max);
    var value = Number(input.value);
    if (!Number.isFinite(min)) min = 0;
    if (!Number.isFinite(max) || max <= min) max = 100;
    if (!Number.isFinite(value)) value = min;
    var percent = ((value - min) / (max - min)) * 100;
    percent = Math.max(0, Math.min(100, percent));
    input.style.setProperty('--fill', percent + '%');
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  }

  function hexToRgb(hex) {
    var value = String(hex || '#999999').replace('#', '');
    if (value.length === 3) {
      value = value.split('').map(function (c) { return c + c; }).join('');
    }
    var num = parseInt(value, 16);
    if (Number.isNaN(num) || value.length !== 6) {
      return { r: 153, g: 153, b: 153 };
    }
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function dataUrlToBytes(dataUrl) {
    var base64 = dataUrl.split(',')[1];
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  var FONT_STACKS = {
    default: '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
    yahei: '"Microsoft YaHei", "Noto Sans SC", "PingFang SC", sans-serif',
    hei: '"SimHei", "Heiti SC", "Noto Sans SC", sans-serif',
    song: '"SimSun", "Songti SC", "Noto Serif SC", serif',
    kai: '"KaiTi", "Kaiti SC", "STKaiti", "Noto Serif SC", serif',
    fangsong: '"FangSong", "STFangsong", "Noto Serif SC", serif'
  };

  function getFontStack(value) {
    return FONT_STACKS[value] || FONT_STACKS.default;
  }

  function getPageFontScale(width, height) {
    var shortSide = Math.min(Number(width) || 595, Number(height) || 595);
    return shortSide / 595;
  }

  function makeStamp(text, options) {
    var fontSize = options.fontSize;
    var rotation = options.rotation;
    var rgb = hexToRgb(options.color);
    var alpha = Math.max(0.05, Math.min(1, options.opacity / 100));
    var font = '700 ' + fontSize + 'px ' + getFontStack(options.fontFamily);

    var measureCanvas = document.createElement('canvas');
    var measureCtx = measureCanvas.getContext('2d');
    measureCtx.font = font;
    var textWidth = measureCtx.measureText(text).width;
    var textHeight = fontSize * 1.25;
    var pad = fontSize * 0.45;

    var rad = rotation * Math.PI / 180;
    var cos = Math.abs(Math.cos(rad));
    var sin = Math.abs(Math.sin(rad));
    var width = Math.ceil(textWidth * cos + textHeight * sin + pad * 2);
    var height = Math.ceil(textWidth * sin + textHeight * cos + pad * 2);
    var dpr = 2;

    var canvas = document.createElement('canvas');
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.translate(width / 2, height / 2);
    ctx.rotate(rad);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + alpha + ')';
    ctx.fillText(text, 0, 0);

    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: width,
      height: height,
      textWidth: textWidth
    };
  }

  function parsePageRanges(input, total) {
    var result = [];
    var seen = {};
    var tokens = String(input || '').split(/[,，;；\s]+/).filter(Boolean);

    if (!tokens.length) {
      throw new Error('请填写页码，例如 1 或 1,3,5-8');
    }

    tokens.forEach(function (token) {
      var match = token.match(/^(\d+)(?:-(\d+))?$/);
      if (!match) {
        throw new Error('页码格式不正确：' + token);
      }
      var start = parseInt(match[1], 10);
      var end = match[2] ? parseInt(match[2], 10) : start;
      if (start > end) {
        var tmp = start;
        start = end;
        end = tmp;
      }
      if (start < 1 || end > total) {
        throw new Error('页码超出范围，当前 PDF 共 ' + total + ' 页');
      }
      for (var p = start; p <= end; p++) {
        if (!seen[p]) {
          seen[p] = true;
          result.push(p - 1);
        }
      }
    });

    return result.sort(function (a, b) { return a - b; });
  }

  function getAllIndexes(total) {
    return Array.from({ length: total }, function (_, i) { return i; });
  }

  function resolveTargetIndexes(total) {
    if (modeAll.checked) {
      return getAllIndexes(total);
    }

    var indexes = getSelectedIndexes().filter(function (index) { return index < total; });
    if (!indexes.length) {
      throw new Error('请勾选需要加水印的页面。');
    }
    return indexes;
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  async function handleFile(file) {
    if (!file) return;

    selectedFile = file;
    pdfBytes = null;
    pageCount = 0;
    fileName.textContent = file.name || '未命名 PDF';
    fileMeta.textContent = formatSize(file.size) + ' · 正在读取…';
    fileInfo.hidden = false;
    generateBtn.disabled = true;
    showUploadError('');
    setBusy(true, '正在读取 PDF…');
    setStatus('正在读取文件，请稍候。');

    try {
      var buffer = await readFileAsArrayBuffer(file);
      if (!buffer || buffer.byteLength < 4) {
        throw new Error('文件内容为空或读取不完整，请重新选择文件。');
      }
      if (!window.PDFLib) {
        throw new Error('PDF 处理组件未加载完成，请刷新页面后再试。');
      }

      var headBytes = new Uint8Array(buffer.slice(0, Math.min(1024, buffer.byteLength)));
      var headText = String.fromCharCode.apply(null, headBytes);
      if (headText.indexOf('%PDF') === -1) {
        throw new Error('这不是有效的 PDF 文件（文件头缺少 %PDF 标识）。如果是微信/QQ 文件，请先保存到本地后再选择。');
      }

      var probe = await PDFLib.PDFDocument.load(buffer.slice(0), { ignoreEncryption: true });
      pdfBytes = buffer;
      pageCount = probe.getPageCount();
      selectedPageIndexes = new Set(pageCount ? [0] : []);
      renderPagePicker();

      fileMeta.textContent = formatSize(file.size) + ' · 共 ' + pageCount + ' 页';
      generateBtn.disabled = false;
      setStatus('文件已就绪，左侧可实时预览。', 'success');
      schedulePreview(120);
    } catch (error) {
      pdfBytes = null;
      pageCount = 0;
      selectedPageIndexes.clear();
      renderPagePicker();
      generateBtn.disabled = true;
      fileMeta.textContent = formatSize(file.size) + ' · 读取失败';

      var message = error && error.message ? error.message : 'PDF 读取失败';
      if (/encrypt|password/i.test(message)) {
        message = '该 PDF 已加密或需要打开密码，请先解除密码后再添加水印。';
      } else if (/Invalid PDF structure|Failed to parse PDF|missing PDF header/i.test(message)) {
        message = 'PDF 结构无法解析，可能文件已损坏、是扫描封装异常，或来自特殊加密格式。请用 WPS/Adobe 打开后“另存为 PDF”再上传。原始错误：' + message;
      }
      showUploadError(message);
      setStatus(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function prepareRender() {
    var text = textInput.value.trim();
    if (!text) {
      setStatus('请输入水印文字。', 'error');
      textInput.focus();
      return null;
    }

    var options = {
      fontSize: parseInt(fontSizeInput.value, 10),
      fontFamily: fontFamilySelect.value,
      opacity: parseInt(opacityInput.value, 10),
      rotation: parseInt(rotateInput.value, 10),
      color: colorInput.value
    };

    try {
      return {
        text: text,
        options: options,
        indexes: resolveTargetIndexes(pageCount)
      };
    } catch (error) {
      setStatus(error.message, 'error');
      return null;
    }
  }

  async function drawWatermarks(pdfDoc, indexes, text, options, onProgress) {
    var pages = pdfDoc.getPages();
    var firstSize = pages[indexes[0]].getSize();
    var pageScale = getPageFontScale(firstSize.width, firstSize.height);
    var drawOptions = Object.assign({}, options, {
      fontSize: options.fontSize * pageScale
    });
    var stamp = makeStamp(text, drawOptions);
    var stampBytes = dataUrlToBytes(stamp.dataUrl);
    var stampImage = await pdfDoc.embedPng(stampBytes);
    var layout = layoutSelect.value;

    for (var i = 0; i < indexes.length; i++) {
      var page = pages[indexes[i]];
      var size = page.getSize();
      var width = size.width;
      var height = size.height;

      if (layout === 'center') {
        var drawWidth = stamp.width;
        var drawHeight = stamp.height;
        page.drawImage(stampImage, {
          x: (width - drawWidth) / 2,
          y: (height - drawHeight) / 2,
          width: drawWidth,
          height: drawHeight
        });
      } else {
        var xStep = Math.max(drawOptions.fontSize * 5.2, stamp.textWidth * 1.18);
        var yStep = Math.max(drawOptions.fontSize * 3.8, stamp.height * 0.95);
        var row = 0;
        for (var y = -height * 0.12; y <= height * 1.12; y += yStep) {
          var xOffset = (row % 2) * xStep * 0.48;
          for (var x = -width * 0.18 + xOffset; x <= width * 1.18; x += xStep) {
            page.drawImage(stampImage, {
              x: x - stamp.width / 2,
              y: y - stamp.height / 2,
              width: stamp.width,
              height: stamp.height
            });
          }
          row++;
        }
      }

      if (i % 3 === 0 || i === indexes.length - 1) {
        if (onProgress) onProgress(i + 1, indexes.length);
        await new Promise(function (resolve) { setTimeout(resolve, 0); });
      }
    }
  }

  async function generateWatermark() {
    if (busy || !pdfBytes) return;

    var render = prepareRender();
    if (!render) return;

    setBusy(true, '正在添加水印…');
    setStatus('正在处理 0/' + render.indexes.length + ' 页…');

    try {
      var pdfDoc = await PDFLib.PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
      await drawWatermarks(
        pdfDoc,
        render.indexes,
        render.text,
        render.options,
        function (done, total) {
          setStatus('正在处理 ' + done + '/' + total + ' 页…');
        }
      );

      var outputBytes = await pdfDoc.save();
      var outputName = selectedFile.name.replace(/\.pdf$/i, '') + '-加水印.pdf';
      downloadBlob(new Blob([outputBytes], { type: 'application/pdf' }), outputName);
      setStatus('已生成并开始下载：' + outputName, 'success');
    } catch (error) {
      var message = error && error.message ? error.message : '水印生成失败';
      if (/encrypt|password/i.test(message)) {
        message = '该 PDF 已加密，无法直接写入水印，请先解除密码。';
      }
      setStatus(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  var PREVIEW_SCALE = 2;
  var previewToken = 0;
  var previewTimer = null;
  var previewSourceCanvas = document.createElement('canvas');
  var previewSourceKey = '';
  var previewSourceSize = { width: 0, height: 0 };
  var previewStampImage = null;
  var previewStampKey = '';
  var previewIndexes = [];
  var previewPosition = 0;
  var previewRangeKey = '';

  function setPreviewMode(mode, message) {
    previewEmpty.hidden = mode !== 'empty';
    previewLoading.hidden = mode !== 'loading';
    previewError.hidden = mode !== 'error';
    previewCanvas.hidden = mode !== 'canvas';

    if (mode === 'loading') {
      previewLoading.textContent = message || '正在渲染预览…';
    } else if (mode === 'error') {
      previewError.textContent = message || '预览失败';
    }
  }

  function resetPreview(message) {
    previewToken++;
    clearTimeout(previewTimer);
    previewTimer = null;
    previewSourceKey = '';
    previewSourceCanvas.width = 0;
    previewSourceCanvas.height = 0;
    previewStampImage = null;
    previewStampKey = '';
    previewIndexes = [];
    previewPosition = 0;
    previewRangeKey = '';
    previewTip.textContent = message || '上传 PDF 后显示水印效果';
    pageIndicator.textContent = '第 1 / 1 页';
    prevPageBtn.disabled = true;
    nextPageBtn.disabled = true;
    previewPager.hidden = true;
    setPreviewMode('empty');
  }

  function getPreviewContext() {
    if (!pdfBytes) return { error: '请先选择 PDF 文件。' };

    var text = textInput.value.trim();
    if (!text) return { error: '请输入水印文字。' };

    var options = {
      fontSize: parseInt(fontSizeInput.value, 10),
      fontFamily: fontFamilySelect.value,
      opacity: parseInt(opacityInput.value, 10),
      rotation: parseInt(rotateInput.value, 10),
      color: colorInput.value
    };

    return {
      text: text,
      options: options,
      indexes: getAllIndexes(pageCount),
      targetIndexes: modeAll.checked ? getAllIndexes(pageCount) : getSelectedIndexes()
    };
  }

  function loadPreviewStamp(stamp) {
    if (previewStampKey === stamp.dataUrl && previewStampImage) {
      return Promise.resolve(previewStampImage);
    }

    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () {
        previewStampKey = stamp.dataUrl;
        previewStampImage = image;
        resolve(image);
      };
      image.onerror = function () { reject(new Error('水印预览生成失败')); };
      image.src = stamp.dataUrl;
    });
  }

  async function ensurePreviewPage(pageIndex) {
    var key = pdfBytes.byteLength + ':' + pageIndex;
    if (previewSourceKey === key) return;

    if (!window.pdfjsLib) {
      throw new Error('PDF 预览组件未加载完成，请刷新页面。');
    }

    if (window.__PDF_VENDOR_URL__ && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'pdf.worker.min.js?v=20261228-live-preview',
        window.__PDF_VENDOR_URL__
      ).href;
    }

    var loadingTask = window.pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    var pdfDoc = await loadingTask.promise;
    var page = await pdfDoc.getPage(pageIndex + 1);
    var viewport = page.getViewport({ scale: PREVIEW_SCALE });
    var context = previewSourceCanvas.getContext('2d');

    previewSourceCanvas.width = Math.floor(viewport.width);
    previewSourceCanvas.height = Math.floor(viewport.height);
    context.clearRect(0, 0, previewSourceCanvas.width, previewSourceCanvas.height);

    await page.render({ canvasContext: context, viewport: viewport }).promise;
    previewSourceSize = {
      width: viewport.width / PREVIEW_SCALE,
      height: viewport.height / PREVIEW_SCALE
    };
    previewSourceKey = key;
  }

  function drawPreviewStamp(image, stamp, options, width, height) {
    var context = previewCanvas.getContext('2d');
    var scale = PREVIEW_SCALE;
    var layout = layoutSelect.value;

    if (layout === 'center') {
      var drawWidth = stamp.width;
      var drawHeight = stamp.height;
      var pdfX = (width - drawWidth) / 2;
      var pdfBottomY = (height - drawHeight) / 2;
      var topY = height - pdfBottomY - drawHeight;

      context.drawImage(
        image,
        pdfX * scale,
        topY * scale,
        drawWidth * scale,
        drawHeight * scale
      );
      return;
    }

    var xStep = Math.max(options.fontSize * 5.2, stamp.textWidth * 1.18);
    var yStep = Math.max(options.fontSize * 3.8, stamp.height * 0.95);
    var row = 0;

    for (var y = -height * 0.12; y <= height * 1.12; y += yStep) {
      var xOffset = (row % 2) * xStep * 0.48;
      for (var x = -width * 0.18 + xOffset; x <= width * 1.18; x += xStep) {
        var drawX = x - stamp.width / 2;
        var top = height - y - stamp.height / 2;
        context.drawImage(
          image,
          drawX * scale,
          top * scale,
          stamp.width * scale,
          stamp.height * scale
        );
      }
      row++;
    }
  }

  function updatePager(pageIndex) {
    previewPager.hidden = false;
    prevPageBtn.disabled = previewPosition <= 0;
    nextPageBtn.disabled = previewPosition >= previewIndexes.length - 1;
    pageIndicator.textContent = '第 ' + (pageIndex + 1) + ' / ' + pageCount + ' 页';
  }

  async function renderPreview() {
    if (!pdfBytes) {
      resetPreview();
      return;
    }

    var render = getPreviewContext();
    if (render.error) {
      previewTip.textContent = '请检查水印设置';
      pageIndicator.textContent = '预览不可用';
      prevPageBtn.disabled = true;
      nextPageBtn.disabled = true;
      previewPager.hidden = false;
      setPreviewMode('error', render.error);
      return;
    }

    var rangeKey = 'browse:#total=' + pageCount;
    if (rangeKey !== previewRangeKey) {
      previewRangeKey = rangeKey;
      previewPosition = 0;
    }
    if (previewPosition >= render.indexes.length) previewPosition = 0;

    previewIndexes = render.indexes;
    var pageIndex = previewIndexes[previewPosition];
    var sourceKey = pdfBytes.byteLength + ':' + pageIndex;
    var token = ++previewToken;
    updatePager(pageIndex);

    if (previewSourceKey !== sourceKey) {
      setPreviewMode('loading');
    }

    try {
      await ensurePreviewPage(pageIndex);
      if (token !== previewToken) return;

      var pageScale = getPageFontScale(previewSourceSize.width, previewSourceSize.height);
      var previewOptions = Object.assign({}, render.options, {
        fontSize: render.options.fontSize * pageScale
      });

      previewCanvas.width = previewSourceCanvas.width;
      previewCanvas.height = previewSourceCanvas.height;
      var context = previewCanvas.getContext('2d');
      context.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      context.drawImage(previewSourceCanvas, 0, 0);

      var shouldDrawWatermark = modeAll.checked || render.targetIndexes.indexOf(pageIndex) !== -1;
      if (shouldDrawWatermark) {
        var stamp = makeStamp(render.text, previewOptions);
        var image = await loadPreviewStamp(stamp);
        if (token !== previewToken) return;
        drawPreviewStamp(
          image,
          stamp,
          previewOptions,
          previewSourceSize.width,
          previewSourceSize.height
        );
      }
      previewCanvas.parentElement.scrollTop = 0;

      previewTip.style.color = '';
      if (modeAll.checked) {
        previewTip.textContent = '全部页面 · 第 ' + (pageIndex + 1) + ' 页';
      } else {
        previewTip.textContent = '指定页面 · 第 ' + (pageIndex + 1) + ' / ' + pageCount + ' 页' +
          (shouldDrawWatermark ? '（加水印）' : '（不加水印）');
      }
      setPreviewMode('canvas');
    } catch (error) {
      if (token !== previewToken) return;
      var message = error && error.message ? error.message : '预览渲染失败';
      if (/encrypt|password/i.test(message)) {
        message = '该 PDF 已加密，无法生成预览，请先解除密码。';
      }
      previewTip.textContent = '预览不可用';
      setPreviewMode('error', message);
    }
  }

  function goPreviewPage(delta) {
    var nextPosition = previewPosition + delta;
    if (nextPosition < 0 || nextPosition >= previewIndexes.length) return;
    previewPosition = nextPosition;
    renderPreview();
  }

  function schedulePreview(delay) {
    if (!pdfBytes) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, delay == null ? 120 : delay);
  }

  function openFilePicker() {
    if (fileInput && !busy) fileInput.click();
  }

  drop.addEventListener('click', openFilePicker);
  drop.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openFilePicker();
    }
  });

  fileInput.addEventListener('change', async function () {
    var file = fileInput.files && fileInput.files[0];
    try {
      await handleFile(file);
    } finally {
      fileInput.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach(function (eventName) {
    drop.addEventListener(eventName, function (event) {
      event.preventDefault();
      drop.classList.add('drag');
    });
  });
  ['dragleave', 'drop'].forEach(function (eventName) {
    drop.addEventListener(eventName, function (event) {
      event.preventDefault();
      drop.classList.remove('drag');
    });
  });
  drop.addEventListener('drop', function (event) {
    if (event.dataTransfer && event.dataTransfer.files) {
      handleFile(event.dataTransfer.files[0]);
    }
  });

  removeFile.addEventListener('click', function () {
    selectedFile = null;
    pdfBytes = null;
    pageCount = 0;
    selectedPageIndexes.clear();
    renderPagePicker();
    fileInfo.hidden = true;
    generateBtn.disabled = true;
    showUploadError('');
    resetPreview();
    setStatus('');
  });

  modeAll.addEventListener('change', function () {
    syncRangeState();
    schedulePreview();
  });
  modeCustom.addEventListener('change', function () {
    syncRangeState();
    schedulePreview();
  });
  pageCheckboxList.addEventListener('change', function (event) {
    var checkbox = event.target;
    if (!checkbox || !checkbox.matches('input[type="checkbox"]')) return;

    var pageIndex = parseInt(checkbox.value, 10);
    if (!Number.isInteger(pageIndex)) return;
    if (checkbox.checked) {
      selectedPageIndexes.add(pageIndex);
    } else {
      selectedPageIndexes.delete(pageIndex);
    }
    updatePagePickerHint();
    schedulePreview();
  });
  fontSizeInput.addEventListener('input', function () {
    fontSizeValue.textContent = fontSizeInput.value + 'px';
    schedulePreview();
  });
  fontFamilySelect.addEventListener('change', schedulePreview);
  opacityInput.addEventListener('input', function () {
    opacityValue.textContent = opacityInput.value + '%';
    schedulePreview();
  });
  rotateInput.addEventListener('input', function () {
    rotateValue.textContent = rotateInput.value + '°';
    schedulePreview();
  });
  textInput.addEventListener('input', schedulePreview);
  layoutSelect.addEventListener('change', schedulePreview);
  colorInput.addEventListener('input', schedulePreview);
  rangeInput.addEventListener('input', schedulePreview);
  prevPageBtn.addEventListener('click', function () { goPreviewPage(-1); });
  nextPageBtn.addEventListener('click', function () { goPreviewPage(1); });
  generateBtn.addEventListener('click', generateWatermark);

  document.querySelectorAll('input[type="range"]').forEach(function (input) {
    paintRangeFill(input);
    input.addEventListener('input', function () { paintRangeFill(input); });
  });

  resetPreview();
  renderPagePicker();
  syncRangeState();
})();
