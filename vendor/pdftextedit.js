(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var drop = $('drop');
  var fileInput = $('fileInput');
  var loadingEl = $('loading');
  var errorBox = $('errorBox');
  var frame = $('frame');
  var pdfCanvas = $('pdfCanvas');
  var overlay = $('overlay');
  var pager = $('pager');
  var prevPageBtn = $('prevPage');
  var nextPageBtn = $('nextPage');
  var pageIndicator = $('pageIndicator');
  var fileBar = $('fileBar');
  var fileNameEl = $('fileName');
  var fileMetaEl = $('fileMeta');
  var removeFileBtn = $('removeFile');
  var addTextBtn = $('addTextBtn');
  var addCoverBtn = $('addCoverBtn');
  var exportBtn = $('exportBtn');
  var statusEl = $('status');
  var editPanel = $('editPanel');
  var editTitle = $('editTitle');
  var textFields = $('textFields');
  var editText = $('editText');
  var fontFamilySelect = $('fontFamily');
  var localFontGroup = $('localFontGroup');
  var fontSizeInput = $('fontSize');
  var fontSizeValue = $('fontSizeValue');
  var measureFontSizeBtn = $('measureFontSize');
  var fontColorInput = $('fontColor');
  var textDiffusionInput = $('textDiffusion');
  var textDiffusionValue = $('textDiffusionValue');
  var textBlurInput = $('textBlur');
  var textBlurValue = $('textBlurValue');
  var fontWeightSelect = $('fontWeight');
  var italicStyleInput = $('italicStyle');
  var coverFields = $('coverFields');
  var coverColorInput = $('coverColor');
  var coverFeatherInput = $('coverFeather');
  var coverFeatherValue = $('coverFeatherValue');
  var pickCoverColorBtn = $('pickCoverColor');
  var layerList = $('layerList');
  var layerCount = $('layerCount');
  var backBtn = $('backBtn');
  var zoomBar = $('zoomBar');
  var zoomRange = $('zoomRange');
  var zoomValue = $('zoomValue');
  var stage = $('stage');

  var FONT_STACKS = {
    default: '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
    yahei: '"Microsoft YaHei", "Noto Sans SC", "PingFang SC", sans-serif',
    hei: '"SimHei", "Heiti SC", "Noto Sans SC", sans-serif',
    song: '"SimSun", "Songti SC", "Noto Serif SC", serif',
    kai: '"KaiTi", "Kaiti SC", "STKaiti", "Noto Serif SC", serif',
    fangsong: '"FangSong", "STFangsong", "Noto Serif SC", serif',
    dengxian: '"DengXian", "等线", "Microsoft YaHei", sans-serif',
    youyuan: '"YouYuan", "幼圆", "Microsoft YaHei", sans-serif',
    lishu: '"LiSu", "隶书", "SimSun", serif',
    sourcehan: '"Source Han Sans SC", "Noto Sans CJK SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
    sourcehanserif: '"Source Han Serif SC", "Noto Serif CJK SC", "Noto Serif SC", "SimSun", serif'
  };
  var LOCAL_FONT_PREFIX = 'local:';

  var pdfBytes = null;
  var pdfDoc = null;
  var pageCount = 0;
  var pageIndex = 0;
  var baseViewport = null;
  var viewport = null;
  var textItems = [];
  var editsByPage = {};
  var selectedId = null;
  var colorPickEditId = null;
  var fontMeasureEditId = null;
  var measureDragEl = null;
  var renderToken = 0;
  var zoomFactor = 1;
  var zoomRenderTimer = null;
  var busy = false;

  function getHomeUrl() {
    var appMatch = location.pathname.match(/(app_[a-z0-9]+)/i);
    if (appMatch && /(^|\.)doubao\.link$/i.test(location.hostname)) {
      return location.origin + '/app/' + appMatch[1] + '/#/';
    }

    try {
      var saved = sessionStorage.getItem('afeng_home_url');
      if (saved) {
        var savedUrl = new URL(saved, location.href);
        if (savedUrl.origin === location.origin && /#\/?$/.test(savedUrl.hash)) {
          return savedUrl.href;
        }
      }
    } catch (e) {}

    return new URL('../index.html#/', new URL('./', location.href)).href;
  }

  var homeUrl = getHomeUrl();
  backBtn.href = homeUrl;
  backBtn.addEventListener('click', function (event) {
    event.preventDefault();
    location.replace(getHomeUrl());
  });

  if (window.pdfjsLib) {
    var vendorBase = window.__PDF_TEXT_VENDOR_URL__ || new URL('./', document.baseURI).href;
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdf.worker.min.js?v=20261228-pdf-text-edit',
      vendorBase
    ).href;
  }

  function setStatus(message, type) {
    statusEl.textContent = message || '';
    statusEl.className = 'status' + (type ? ' ' + type : '');
  }

  function setError(message) {
    if (!message) {
      errorBox.hidden = true;
      errorBox.textContent = '';
      return;
    }
    errorBox.hidden = false;
    errorBox.textContent = message;
  }

  function setBusy(value, message) {
    busy = value;
    exportBtn.disabled = value || !pdfBytes;
    exportBtn.textContent = value ? (message || '正在合成…') : '下载';
  }

  function uid() {
    return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function getLocalFontFamily(value) {
    if (!value || String(value).indexOf(LOCAL_FONT_PREFIX) !== 0) return '';
    return String(value).slice(LOCAL_FONT_PREFIX.length).replace(/["\\\r\n]/g, '').trim();
  }

  function getFontStack(value) {
    var localFamily = getLocalFontFamily(value);
    if (localFamily) {
      return '"' + localFamily + '", "Microsoft YaHei", "PingFang SC", sans-serif';
    }
    return FONT_STACKS[value] || FONT_STACKS.default;
  }

  var TEXT_STYLE_STORAGE_KEY = 'afeng_pdf_text_style_v1';
  var preferredTextStyle = loadPreferredTextStyle();

  function loadPreferredTextStyle() {
    var fallback = { fontFamily: 'song', fontWeight: 500, italic: false, color: '#1f2329' };
    try {
      var saved = JSON.parse(window.localStorage.getItem(TEXT_STYLE_STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        return {
          fontFamily: typeof saved.fontFamily === 'string' ? saved.fontFamily : fallback.fontFamily,
          fontWeight: Number(saved.fontWeight) || fallback.fontWeight,
          italic: !!saved.italic,
          color: typeof saved.color === 'string' ? saved.color : fallback.color
        };
      }
    } catch (error) { /* 隐私模式或禁用存储时使用默认值 */ }
    return fallback;
  }

  function rememberTextStyle(patch) {
    if (!patch) return;
    if (patch.fontFamily != null) preferredTextStyle.fontFamily = patch.fontFamily;
    if (patch.fontWeight != null) preferredTextStyle.fontWeight = Number(patch.fontWeight) || 500;
    if (patch.italic != null) preferredTextStyle.italic = !!patch.italic;
    if (patch.color != null) preferredTextStyle.color = patch.color;
    try { window.localStorage.setItem(TEXT_STYLE_STORAGE_KEY, JSON.stringify(preferredTextStyle)); } catch (error) { /* 忽略存储失败 */ }
  }

  function ensureFontOption(value) {
    var family = getLocalFontFamily(value);
    if (!family) return;
    var exists = false;
    Array.prototype.forEach.call(fontFamilySelect.options, function (option) {
      if (option.value === value) exists = true;
    });
    if (!exists) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = family;
      localFontGroup.appendChild(option);
      localFontGroup.hidden = false;
    }
  }

  function populateLocalFonts(families) {
    var unique = {};
    families.forEach(function (family) {
      family = String(family || '').trim();
      if (family) unique[family] = true;
    });
    var names = Object.keys(unique).sort(function (a, b) {
      return a.localeCompare(b, 'zh-Hans-CN');
    });
    localFontGroup.innerHTML = '';
    names.forEach(function (family) {
      var option = document.createElement('option');
      option.value = LOCAL_FONT_PREFIX + family;
      option.textContent = family;
      localFontGroup.appendChild(option);
    });
    localFontGroup.hidden = names.length === 0;
    return names.length;
  }

  function ensureEditFontLoaded(edit) {
    if (!edit || edit.kind !== 'text' || !getLocalFontFamily(edit.fontFamily)) return Promise.resolve();
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var fontSpec = getFontCss(edit, edit.fontSize || 42);
    return Promise.resolve(document.fonts.load(fontSpec, String(edit.text || ''))).catch(function () {});
  }

  function resolveFontWeight(edit) {
    var weight = Number(edit.fontWeight);
    if (weight >= 100 && weight <= 900) return String(weight);
    return edit.bold ? '700' : '500';
  }

  function getFontCss(edit, fontSize) {
    var size = fontSize || Number(edit.fontSize) || 12;
    return (edit.italic ? 'italic ' : '') +
      resolveFontWeight(edit) + ' ' +
      size + 'px ' + getFontStack(edit.fontFamily);
  }

  function normalizeHexColor(value, fallback) {
    var hex = String(value || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(hex)) return hex.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(hex)) {
      return '#' + hex.slice(1).split('').map(function (c) { return c + c; }).join('').toLowerCase();
    }
    return fallback || '#ffffff';
  }

  function hexToRgb01(hex) {
    var normalized = normalizeHexColor(hex, '#ffffff').slice(1);
    return {
      r: parseInt(normalized.slice(0, 2), 16) / 255,
      g: parseInt(normalized.slice(2, 4), 16) / 255,
      b: parseInt(normalized.slice(4, 6), 16) / 255
    };
  }

  function componentToHex(value) {
    return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
  }

  function medianChannel(values) {
    values.sort(function (a, b) { return a - b; });
    return values[Math.floor(values.length / 2)];
  }

  function samplePixelPaperColor(ctx, rect) {
    try {
      if (!ctx || !ctx.canvas || !rect) return '#ffffff';
      var canvas = ctx.canvas;
      var pad = Math.max(3, Math.min(rect.width, rect.height) * 0.08);
      var x = Math.max(0, Math.floor(rect.left - pad));
      var y = Math.max(0, Math.floor(rect.top - pad));
      var right = Math.min(canvas.width, Math.ceil(rect.left + rect.width + pad));
      var bottom = Math.min(canvas.height, Math.ceil(rect.top + rect.height + pad));
      var width = Math.max(1, right - x);
      var height = Math.max(1, bottom - y);

      var pixels = ctx.getImageData(x, y, width, height).data;
      var neutral = { r: [], g: [], b: [] };
      var light = { r: [], g: [], b: [] };

      for (var i = 0; i < pixels.length; i += 4) {
        var r = pixels[i];
        var g = pixels[i + 1];
        var b = pixels[i + 2];
        var max = Math.max(r, g, b);
        var min = Math.min(r, g, b);
        var luminance = r * 0.299 + g * 0.587 + b * 0.114;

        if (luminance > 185) {
          light.r.push(r); light.g.push(g); light.b.push(b);
        }
        if (luminance > 165 && max - min <= 38) {
          neutral.r.push(r); neutral.g.push(g); neutral.b.push(b);
        }
      }

      var chosen = neutral.r.length >= width * height * 0.15 ? neutral : light;
      if (!chosen.r.length) return '#ffffff';

      return '#' +
        componentToHex(medianChannel(chosen.r)) +
        componentToHex(medianChannel(chosen.g)) +
        componentToHex(medianChannel(chosen.b));
    } catch (error) {
      return '#ffffff';
    }
  }

  function samplePaperColor(rect) {
    try {
      if (!viewport || !pdfCanvas || !rect) return '#ffffff';
      var top1 = viewport.convertToViewportPoint(rect.x, rect.y);
      var top2 = viewport.convertToViewportPoint(rect.x + rect.w, rect.y);
      var bottom1 = viewport.convertToViewportPoint(rect.x, rect.y - rect.h);
      var left = Math.min(top1[0], top2[0], bottom1[0]);
      var top = Math.min(top1[1], top2[1], bottom1[1]);
      var right = Math.max(top1[0], top2[0]);
      var bottom = Math.max(top1[1], bottom1[1]);
      return samplePixelPaperColor(pdfCanvas.getContext('2d'), {
        left: left,
        top: top,
        width: right - left,
        height: bottom - top
      });
    } catch (error) {
      return '#ffffff';
    }
  }

  function getTextCoverMetrics(edit) {
    var coverFontSize = edit.origFontSize || edit.fontSize;
    var padX = Math.max(2, coverFontSize * 0.08);
    var padY = Math.max(2, coverFontSize * 0.08);
    var x = edit.x - padX;
    var w = (edit.origWidth || edit.w) + padX * 2;
    var topY = edit.y + coverFontSize * 0.9 + padY;
    var h = coverFontSize * 1.2 + padY * 2;
    return {
      fontSize: coverFontSize,
      x: x,
      w: w,
      topY: topY,
      h: h,
      bottomY: topY - h
    };
  }

  function getTextCoverRect(edit) {
    var metrics = getTextCoverMetrics(edit);
    return { x: metrics.x, y: metrics.topY, w: metrics.w, h: metrics.h };
  }

  function applyTextCoverStyle(coverLayer, edit) {
    if (!coverLayer || !edit) return;
    var metrics = getTextCoverMetrics(edit);
    var boxTopY = edit.y + edit.fontSize * 0.84;
    var topOffset = boxTopY - metrics.topY;
    coverLayer.style.background = normalizeHexColor(edit.coverColor, '#ffffff');
    coverLayer.style.width = 'calc(' + metrics.w / baseViewport.width * 100 + 'cqw)';
    coverLayer.style.height = 'calc(' + metrics.h / baseViewport.width * 100 + 'cqw)';
    coverLayer.style.top = 'calc(' + topOffset / baseViewport.width * 100 + 'cqw)';
  }

  function refreshTextCoverColor() {
    // 文字层本身保持透明；需要擦除原文时使用独立遮盖层。
  }

  function getPageShortSide() {
    return baseViewport ? Math.min(baseViewport.width, baseViewport.height) : 595;
  }

  function getDefaultFontSize() {
    return Math.min(300, Math.max(14, Math.round(42 * getPageShortSide() / 595)));
  }

  function getMaxFontSize() {
    return Math.min(1200, Math.max(300, Math.round(getPageShortSide() * 0.6)));
  }

  function clampFontSize(size) {
    var max = getMaxFontSize();
    return Math.min(max, Math.max(8, Math.round(Number(size) || getDefaultFontSize())));
  }

  function getPageEdits(index) {
    if (!editsByPage[index]) editsByPage[index] = [];
    return editsByPage[index];
  }

  function findEdit(id) {
    var list = getPageEdits(pageIndex);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  var LAYER_EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"></path><circle cx="12" cy="12" r="2.8"></circle></svg>';
  var LAYER_EYE_CLOSED_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4.5 20 19.5"></path><path d="M9.9 6.2A8.7 8.7 0 0 1 12 5.8c6 0 9.5 6.2 9.5 6.2a16.8 16.8 0 0 1-3.1 3.8M6.2 7.4A15.8 15.8 0 0 0 2.5 12S6 18.2 12 18.2c1.2 0 2.3-.3 3.3-.7"></path><path d="M9.9 9.9a2.8 2.8 0 0 0 3.9 3.9"></path></svg>';

  function getLayerDisplayName(edit, coverNumber) {
    if (edit.kind === 'cover') return '遮盖层 ' + coverNumber;
    var text = String(edit.text || '').replace(/\s+/g, ' ').trim();
    return text || '空白文字层';
  }

  function renderLayerList() {
    if (!layerList) return;
    var list = getPageEdits(pageIndex);
    layerList.innerHTML = '';
    if (layerCount) layerCount.textContent = list.length ? list.length + ' 层 · 可拖动排序' : '0 层';

    if (!list.length) {
      var empty = document.createElement('div');
      empty.className = 'layer-empty';
      empty.textContent = '添加文字层或遮盖层后，会在这里显示；点击图层可在右侧编辑。';
      layerList.appendChild(empty);
      return;
    }

    var textNumber = 0;
    var coverNumber = 0;
    var numbers = {};
    list.forEach(function (edit) {
      if (edit.kind === 'cover') {
        coverNumber += 1;
        numbers[edit.id] = coverNumber;
      } else {
        textNumber += 1;
        numbers[edit.id] = textNumber;
      }
    });

    list.slice().reverse().forEach(function (edit) {
      var hidden = edit.visible === false;
      var item = document.createElement('div');
      item.className = 'layer-item';
      item.draggable = true;
      item.title = '拖动可调整图层上下顺序';
      if (edit.id === selectedId) item.classList.add('is-active');
      if (hidden) item.classList.add('is-hidden');
      item.dataset.id = edit.id;

      var eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'layer-eye';
      eye.innerHTML = hidden ? LAYER_EYE_CLOSED_SVG : LAYER_EYE_OPEN_SVG;
      eye.title = hidden ? '显示该图层' : '隐藏该图层';
      eye.setAttribute('aria-label', eye.title);
      eye.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        toggleLayerVisible(edit.id);
      });

      var select = document.createElement('button');
      select.type = 'button';
      select.className = 'layer-select';
      select.addEventListener('click', function () { selectEdit(edit.id); });

      var icon = document.createElement('span');
      icon.className = 'layer-type-icon ' + (edit.kind === 'cover' ? 'cover' : 'text');
      icon.textContent = edit.kind === 'cover' ? '▭' : 'T';

      var copy = document.createElement('span');
      copy.className = 'layer-copy';
      var name = document.createElement('span');
      name.className = 'layer-name';
      name.textContent = getLayerDisplayName(edit, numbers[edit.id] || 1);
      var kind = document.createElement('span');
      kind.className = 'layer-kind';
      kind.textContent = edit.kind === 'cover' ? '矩形遮盖层' : '文字层';

      copy.appendChild(name);
      copy.appendChild(kind);
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'layer-delete';
      remove.innerHTML = '&times;';
      remove.title = edit.kind === 'cover' ? '删除该遮盖层' : '删除该文字层';
      remove.setAttribute('aria-label', remove.title);
      remove.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        deleteLayerById(edit.id);
      });

      select.appendChild(icon);
      select.appendChild(copy);
      item.appendChild(eye);
      item.appendChild(select);
      item.appendChild(remove);
      layerList.appendChild(item);
    });
  }

  function toggleLayerVisible(id) {
    var edit = findEdit(id);
    if (!edit) return;
    edit.visible = edit.visible === false;
    renderOverlay();
  }

  var dragLayerId = null;

  function getDragAfterLayer(clientY) {
    var rows = Array.prototype.slice.call(layerList.querySelectorAll('.layer-item:not(.is-dragging)'));
    var closest = { offset: -Infinity, element: null };
    rows.forEach(function (row) {
      var box = row.getBoundingClientRect();
      var offset = clientY - box.top - box.height / 2;
      if (offset < 0 && offset > closest.offset) {
        closest = { offset: offset, element: row };
      }
    });
    return closest.element;
  }

  function commitLayerOrder(topFirstIds, selectedDragId) {
    var list = getPageEdits(pageIndex);
    var byId = {};
    list.forEach(function (edit) { byId[edit.id] = edit; });

    var reordered = topFirstIds
      .slice()
      .reverse()
      .map(function (id) { return byId[id]; })
      .filter(Boolean);

    if (reordered.length !== list.length) return;
    list.length = 0;
    reordered.forEach(function (edit) { list.push(edit); });

    selectedId = selectedDragId;
    renderOverlay();
    if (selectedDragId) selectEdit(selectedDragId);
  }

  layerList.addEventListener('dragstart', function (event) {
    var item = event.target.closest ? event.target.closest('.layer-item') : null;
    if (!item || !layerList.contains(item)) return;
    if (event.target.closest('.layer-eye, .layer-delete')) {
      event.preventDefault();
      return;
    }

    dragLayerId = item.dataset.id;
    item.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', dragLayerId);
    }
  });

  layerList.addEventListener('dragover', function (event) {
    if (!dragLayerId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

    var dragging = layerList.querySelector('.layer-item.is-dragging');
    if (!dragging) return;

    var after = getDragAfterLayer(event.clientY);
    layerList.querySelectorAll('.layer-item.is-drag-over').forEach(function (row) {
      row.classList.remove('is-drag-over');
    });
    if (after) {
      after.classList.add('is-drag-over');
      layerList.insertBefore(dragging, after);
    } else {
      layerList.appendChild(dragging);
    }
  });

  layerList.addEventListener('drop', function (event) {
    if (!dragLayerId) return;
    event.preventDefault();
    event.stopPropagation();

    var draggedId = dragLayerId;
    var ids = Array.prototype.map.call(
      layerList.querySelectorAll('.layer-item'),
      function (row) { return row.dataset.id; }
    );
    dragLayerId = null;
    commitLayerOrder(ids, draggedId);
  });

  layerList.addEventListener('dragend', function () {
    dragLayerId = null;
    layerList.querySelectorAll('.layer-item').forEach(function (row) {
      row.classList.remove('is-dragging', 'is-drag-over');
    });
    renderLayerList();
  });

  function readFileAsArrayBuffer(file) {
    if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('读取文件失败')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function isPdfFile(file) {
    return !!file && (/\.pdf$/i.test(file.name) || file.type === 'application/pdf');
  }

  function isSupportedImageFile(file) {
    return !!file && (
      /^image\/(?:png|jpe?g)$/i.test(file.type) ||
      /\.(?:png|jpe?g)$/i.test(file.name)
    );
  }

  function loadImageElement(objectUrl) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('图片读取失败')); };
      image.src = objectUrl;
    });
  }

  async function imageFileToPdfBytes(file) {
    if (!window.PDFLib) throw new Error('PDF 组件尚未加载完成');
    var objectUrl = URL.createObjectURL(file);
    var canvas = document.createElement('canvas');
    try {
      var image = await loadImageElement(objectUrl);
      var width = image.naturalWidth || image.width;
      var height = image.naturalHeight || image.height;
      if (!width || !height) throw new Error('图片尺寸无效');

      canvas.width = width;
      canvas.height = height;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);

      var blob = await new Promise(function (resolve) {
        canvas.toBlob(resolve, 'image/jpeg', 0.95);
      });
      if (!blob) throw new Error('图片转换失败');
      var imageBytes = await blob.arrayBuffer();

      var pdfDocument = await PDFLib.PDFDocument.create();
      var page = pdfDocument.addPage([width, height]);
      var embedded = await pdfDocument.embedJpg(imageBytes);
      page.drawImage(embedded, { x: 0, y: 0, width: width, height: height });
      return await pdfDocument.save();
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(2) + ' MB';
  }

  function dataUrlToBytes(dataUrl) {
    var base64 = dataUrl.split(',')[1];
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function rectToPercent(r) {
    var p1 = viewport.convertToViewportPoint(r.x, r.y);
    var p2 = viewport.convertToViewportPoint(r.x + r.w, r.y - r.h);
    var left = Math.min(p1[0], p2[0]);
    var top = Math.min(p1[1], p2[1]);
    var width = Math.abs(p2[0] - p1[0]);
    var height = Math.abs(p2[1] - p1[1]);
    return {
      left: left / viewport.width * 100,
      top: top / viewport.height * 100,
      width: width / viewport.width * 100,
      height: height / viewport.height * 100
    };
  }

  function applyBoxStyle(el, edit) {
    var rect = edit.kind === 'text'
      ? { x: edit.x, y: edit.y + edit.fontSize * 0.84, w: edit.w, h: edit.fontSize * 1.25 }
      : edit;
    var pct = rectToPercent(rect);
    el.style.left = pct.left + '%';
    el.style.top = pct.top + '%';
    el.style.width = pct.width + '%';
    if (edit.kind === 'cover') {
      el.style.height = pct.height + '%';
      el.style.minHeight = '';
      el.style.background = 'transparent';
      var coverShape = el.querySelector('.cover-shape');
      if (coverShape) {
        var feather = Number(edit.feather) || 0;
        coverShape.style.background = normalizeHexColor(edit.color, '#ffffff');
        coverShape.style.filter = feather > 0
          ? 'blur(' + (feather / baseViewport.width * 100) + 'cqw)'
          : 'none';
      }
    } else {
      el.style.minHeight = pct.height + '%';
      el.style.height = 'auto';
      el.style.fontSize = 'calc(' + edit.fontSize / baseViewport.width * 100 + 'cqw)';
      el.style.lineHeight = '1.25';
      el.style.color = edit.color || '#1f2329';
      el.style.fontFamily = getFontStack(edit.fontFamily);
      el.style.fontWeight = resolveFontWeight(edit);
      el.style.fontStyle = edit.italic ? 'italic' : 'normal';
      applyTextEffectStyle(el, edit);
    }
  }

  function createResizeHandle() {
    var handle = document.createElement('i');
    handle.className = 'resize-handle';
    return handle;
  }

  function bindDrag(el, edit) {
    el.addEventListener('pointerdown', function (event) {
      if (event.target.classList.contains('resize-handle')) return;
      event.preventDefault();
      event.stopPropagation();
      selectEdit(edit.id);

      var startX = event.clientX;
      var startY = event.clientY;
      var start = { x: edit.x, y: edit.y };
      var rect = frame.getBoundingClientRect();

      function move(ev) {
        var dx = (ev.clientX - startX) / rect.width * baseViewport.width;
        var dy = (ev.clientY - startY) / rect.height * baseViewport.height;
        edit.x = start.x + dx;
        edit.y = start.y - dy;
        applyBoxStyle(el, edit);
      }
      function up() {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (edit.kind === 'text') {
          refreshTextCoverColor(edit, el.querySelector('.text-cover-layer'));
        }
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });

    var handle = el.querySelector('.resize-handle');
    if (handle) {
      handle.addEventListener('pointerdown', function (event) {
        event.preventDefault();
        event.stopPropagation();
        selectEdit(edit.id);
        if (edit.kind === 'text') edit.manualWidth = true;

        var startX = event.clientX;
        var startY = event.clientY;
        var start = { w: edit.w, h: edit.h };
        var rect = frame.getBoundingClientRect();

        function move(ev) {
          var dx = (ev.clientX - startX) / rect.width * baseViewport.width;
          var dy = (ev.clientY - startY) / rect.height * baseViewport.height;
          edit.w = Math.max(36, start.w + dx);
          if (edit.kind === 'cover') edit.h = Math.max(24, start.h + dy);
          applyBoxStyle(el, edit);
        }
        function up() {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          if (edit.kind === 'text') {
            refreshTextCoverColor(edit, el.querySelector('.text-cover-layer'));
          }
        }
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
    }
  }

  function renderOverlay() {
    overlay.innerHTML = '';
    renderLayerList();
    if (!viewport || !baseViewport) return;

    textItems.forEach(function (item, index) {
      if (item.linkedKey) return;
      var fs = Math.hypot(item.transform[2], item.transform[3]) || item.height || 12;
      var rect = {
        x: item.transform[4],
        y: item.transform[5] + fs * 0.86,
        w: item.width || fs * String(item.str).length,
        h: fs * 1.28
      };
      if (rect.w <= 0 || rect.h <= 0) return;
      var pct = rectToPercent(rect);
      var hit = document.createElement('button');
      hit.type = 'button';
      hit.className = 'text-hit';
      hit.title = '点击修改：' + item.str;
      hit.style.left = pct.left + '%';
      hit.style.top = pct.top + '%';
      hit.style.width = pct.width + '%';
      hit.style.height = pct.height + '%';
      hit.addEventListener('click', function () {
        var textId = uid();
        var padX = Math.max(2, fs * 0.08);
        var padY = Math.max(2, fs * 0.08);
        var coverX = rect.x - padX;
        var coverTopY = item.transform[5] + fs * 0.9 + padY;
        var coverW = (item.width || rect.w) + padX * 2;
        var coverH = fs * 1.2 + padY * 2;
        var coverRect = { x: coverX, y: coverTopY, w: coverW, h: coverH };
        var coverEdit = {
          id: uid(),
          kind: 'cover',
          x: coverX,
          y: coverTopY,
          w: coverW,
          h: coverH,
          color: samplePaperColor(coverRect),
          feather: 0
        };
        var edit = {
          id: textId,
          kind: 'text',
          itemKey: index,
          x: rect.x,
          y: item.transform[5],
          w: rect.w,
          h: rect.h,
          text: item.str,
          fontSize: Math.max(8, Math.round(fs)),
          origFontSize: fs,
          origWidth: item.width || rect.w,
          fontFamily: 'default',
          color: '#1f2329',
          fontWeight: 500,
          bold: false,
          italic: false,
          cover: false
        };
        item.linkedKey = edit.id;
        getPageEdits(pageIndex).push(coverEdit, edit);
        renderOverlay();
        selectEdit(edit.id);
      });
      overlay.appendChild(hit);
    });

    getPageEdits(pageIndex).forEach(function (edit) {
      if (edit.visible === false) return;
      var el = document.createElement('div');
      el.className = 'edit-box';
      if (edit.kind === 'cover') el.classList.add('is-cover');
      if (edit.id === selectedId) el.classList.add('is-selected');
      el.dataset.id = edit.id;
      if (edit.kind === 'cover') {
        el.appendChild(document.createElement('i')).className = 'cover-shape';
      }
      if (edit.kind === 'text') {
        fitEditWidth(edit, baseViewport.width);
        var textSpan = document.createElement('span');
        textSpan.className = 'text-content';
        textSpan.textContent = edit.text;
        el.appendChild(textSpan);
      }
      el.appendChild(createResizeHandle());
      applyBoxStyle(el, edit);
      bindDrag(el, edit);
      overlay.appendChild(el);
    });
  }

  function updateFrameCursor() {
    frame.style.cursor = (colorPickEditId || fontMeasureEditId) ? 'crosshair' : '';
  }

  function setColorPickMode(editId) {
    colorPickEditId = editId || null;
    var active = !!colorPickEditId;
    pickCoverColorBtn.classList.toggle('active', active);
    pickCoverColorBtn.textContent = active ? '请在 PDF 上点击底色' : '可从 PDF 吸色';
    updateFrameCursor();
  }

  function removeMeasureDragRect() {
    if (measureDragEl && measureDragEl.parentNode) measureDragEl.parentNode.removeChild(measureDragEl);
    measureDragEl = null;
  }

  function setFontMeasureMode(editId) {
    fontMeasureEditId = editId || null;
    var active = !!fontMeasureEditId;
    if (measureFontSizeBtn) {
      measureFontSizeBtn.classList.toggle('active', active);
      measureFontSizeBtn.textContent = active ? '请紧贴原文字上下边缘拖动' : '框选原文量字号';
    }
    if (!active) removeMeasureDragRect();
    updateFrameCursor();
  }

  function paintRangeFill(input) {
    if (!input || input.type !== 'range') return;
    var min = Number(input.min) || 0;
    var max = Number(input.max) || 100;
    var value = Number(input.value) || 0;
    var percent = max > min ? Math.max(0, Math.min(100, (value - min) / (max - min) * 100)) : 0;
    input.style.background =
      'linear-gradient(to right, #ff6a00 0%, #ff6a00 ' + percent + '%, #f3d6bd ' + percent + '%, #f3d6bd 100%)';
  }

  function selectEdit(id) {
    setColorPickMode(null);
    setFontMeasureMode(null);
    selectedId = id;
    var edit = findEdit(id);
    overlay.querySelectorAll('.edit-box').forEach(function (el) {
      el.classList.toggle('is-selected', el.dataset.id === id);
    });
    if (!edit) {
      editPanel.hidden = true;
      renderLayerList();
      return;
    }
    editPanel.hidden = false;
    if (edit.kind === 'cover') {
      editTitle.textContent = '遮盖块';
      textFields.hidden = true;
      coverFields.hidden = false;
      coverColorInput.value = normalizeHexColor(edit.color, '#ffffff');
      coverFeatherInput.value = edit.feather || 0;
      coverFeatherValue.textContent = String(edit.feather || 0);
      paintRangeFill(coverFeatherInput);
    } else {
      editTitle.textContent = '修改文字';
      textFields.hidden = false;
      coverFields.hidden = true;
      editText.value = edit.text || '';
      ensureFontOption(edit.fontFamily);
      fontFamilySelect.value = edit.fontFamily || 'default';
      fontSizeInput.value = edit.fontSize || 42;
      fontSizeValue.value = edit.fontSize || 42;
      paintRangeFill(fontSizeInput);
      fontColorInput.value = normalizeHexColor(edit.color, '#1f2329');
      fontWeightSelect.value = resolveFontWeight(edit);
      italicStyleInput.checked = !!edit.italic;
      var diffusion = clampTextEffect(edit.diffusion, 20);
      var textBlur = clampTextEffect(edit.textBlur, 20);
      textDiffusionInput.value = diffusion;
      textBlurInput.value = textBlur;
      textDiffusionValue.textContent = String(diffusion);
      textBlurValue.textContent = String(textBlur);
      paintRangeFill(textDiffusionInput);
      paintRangeFill(textBlurInput);
      rememberTextStyle({
        fontFamily: edit.fontFamily,
        fontWeight: resolveFontWeight(edit),
        italic: !!edit.italic,
        color: edit.color
      });
    }
    renderLayerList();
  }

  function clearSelection() {
    setColorPickMode(null);
    setFontMeasureMode(null);
    selectedId = null;
    editPanel.hidden = true;
    overlay.querySelectorAll('.edit-box.is-selected').forEach(function (el) {
      el.classList.remove('is-selected');
    });
    renderLayerList();
  }

  var panState = null;

  function isBlankPreviewTarget(target) {
    return target === overlay || target === stage || target === pdfCanvas || target === frame;
  }

  function isOnStageScrollbar(event) {
    return event.target === stage &&
      (event.offsetX > stage.clientWidth || event.offsetY > stage.clientHeight);
  }

  function updatePanAvailability() {
    if (!frame || frame.hidden) {
      stage.classList.remove('is-pannable');
      return;
    }
    var canPan = stage.scrollWidth > stage.clientWidth + 2 ||
      stage.scrollHeight > stage.clientHeight + 2;
    stage.classList.toggle('is-pannable', canPan);
  }

  function handleStagePointerDown(event) {
    if (!isBlankPreviewTarget(event.target)) return;
    if (colorPickEditId || fontMeasureEditId) return;
    clearSelection();

    if (event.button !== 0 || event.pointerType === 'touch' || isOnStageScrollbar(event)) return;
    if (stage.scrollWidth <= stage.clientWidth + 2 &&
        stage.scrollHeight <= stage.clientHeight + 2) return;

    panState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: stage.scrollLeft,
      scrollTop: stage.scrollTop,
      moved: false
    };
    stage.classList.add('is-panning');
    if (stage.setPointerCapture) {
      try { stage.setPointerCapture(event.pointerId); } catch (error) { /* 忽略不支持的捕获 */ }
    }
    event.preventDefault();
  }

  function handleStagePointerMove(event) {
    if (!panState || event.pointerId !== panState.pointerId) return;
    var dx = event.clientX - panState.startX;
    var dy = event.clientY - panState.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) panState.moved = true;
    stage.scrollLeft = panState.scrollLeft - dx;
    stage.scrollTop = panState.scrollTop - dy;
    event.preventDefault();
  }

  function endStagePan(event) {
    if (!panState) return;
    if (event && event.pointerId !== panState.pointerId) return;
    if (stage.releasePointerCapture) {
      try { stage.releasePointerCapture(panState.pointerId); } catch (error) { /* 忽略已释放状态 */ }
    }
    panState = null;
    stage.classList.remove('is-panning');
  }

  stage.addEventListener('pointerdown', handleStagePointerDown);
  stage.addEventListener('pointermove', handleStagePointerMove);
  stage.addEventListener('pointerup', endStagePan);
  stage.addEventListener('pointercancel', endStagePan);

  function getFitFrameWidth() {
    var styles = window.getComputedStyle(stage);
    var paddingX = parseFloat(styles.paddingLeft || 0) + parseFloat(styles.paddingRight || 0);
    var available = stage.clientWidth - paddingX;
    if (!(available > 0)) available = 760;
    return Math.max(120, Math.min(760, available));
  }

  function applyZoomLayout() {
    if (!baseViewport) return;
    if (Math.abs(zoomFactor - 1) < 0.001) {
      frame.style.width = '';
      frame.style.maxWidth = '';
    } else {
      frame.style.maxWidth = 'none';
      frame.style.width = Math.round(getFitFrameWidth() * zoomFactor) + 'px';
    }
    window.requestAnimationFrame(updatePanAvailability);
  }

  function getPreviewRenderScale() {
    return Math.max(2, Math.min(6, 2 * zoomFactor));
  }

  async function renderPreviewBitmap(page) {
    var scale = getPreviewRenderScale();
    viewport = page.getViewport({ scale: scale });
    pdfCanvas.width = Math.floor(viewport.width);
    pdfCanvas.height = Math.floor(viewport.height);
    var ctx = pdfCanvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
  }

  function scheduleZoomRender() {
    if (zoomRenderTimer) window.clearTimeout(zoomRenderTimer);
    zoomRenderTimer = window.setTimeout(function () {
      if (!pdfDoc || !baseViewport) return;
      pdfDoc.getPage(pageIndex + 1).then(function (page) {
        return renderPreviewBitmap(page);
      }).catch(function () {
        // 缩放重绘被翻页或新的缩放替代时无需提示。
      });
    }, 180);
  }

  function setZoom(value, shouldRender) {
    var next = Number(value);
    if (!isFinite(next)) next = 1;
    zoomFactor = Math.min(3, Math.max(0.5, next));
    zoomRange.value = String(Math.round(zoomFactor * 100));
    zoomValue.textContent = Math.round(zoomFactor * 100) + '%';
    applyZoomLayout();
    if (shouldRender !== false) scheduleZoomRender();
  }

  async function renderPage() {
    if (!pdfDoc) return;
    var token = ++renderToken;
    setError('');
    loadingEl.hidden = false;
    frame.hidden = true;

    try {
      var page = await pdfDoc.getPage(pageIndex + 1);
      baseViewport = page.getViewport({ scale: 1 });
      fontSizeInput.max = String(getMaxFontSize());
      if (token !== renderToken) return;

      await renderPreviewBitmap(page);

      var content = await page.getTextContent();
      if (token !== renderToken) return;
      textItems = content.items.filter(function (item) {
        return item && item.str && item.transform && item.str.trim();
      });

      frame.style.aspectRatio = baseViewport.width + ' / ' + baseViewport.height;
      applyZoomLayout();
      frame.hidden = false;
      loadingEl.hidden = true;
      pageIndicator.textContent = (pageIndex + 1) + ' / ' + pageCount;
      prevPageBtn.disabled = pageIndex <= 0;
      nextPageBtn.disabled = pageIndex >= pageCount - 1;
      pager.hidden = false;
      renderOverlay();
      clearSelection();
      window.requestAnimationFrame(updatePanAvailability);
    } catch (error) {
      if (token !== renderToken) return;
      loadingEl.hidden = true;
      setError(error && error.message ? error.message : 'PDF 渲染失败');
    }
  }

  async function handleFile(file) {
    if (!file || (!isPdfFile(file) && !isSupportedImageFile(file))) {
      setError('请选择 PDF、JPG 或 PNG 文件。');
      return;
    }
    try {
      var sourceIsImage = isSupportedImageFile(file) && !isPdfFile(file);
      setBusy(true, sourceIsImage ? '正在转换图片…' : '正在读取 PDF…');
      setError('');
      loadingEl.textContent = sourceIsImage ? '正在转换图片…' : '正在读取 PDF…';
      loadingEl.hidden = false;
      if (sourceIsImage) {
        pdfBytes = await imageFileToPdfBytes(file);
      } else {
        var buffer = await readFileAsArrayBuffer(file);
        pdfBytes = buffer.slice(0);
      }
      var task = window.pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
      pdfDoc = await task.promise;
      pageCount = pdfDoc.numPages;
      pageIndex = 0;
      editsByPage = {};
      selectedId = null;

      drop.hidden = true;
      stage.classList.remove('is-empty');
      fileBar.hidden = false;
      zoomBar.hidden = false;
      fileNameEl.textContent = file.name;
      fileMetaEl.textContent = formatSize(file.size) + ' · 共 ' + pageCount + ' 页';
      addTextBtn.disabled = false;
      addCoverBtn.disabled = false;
      exportBtn.disabled = false;
      setStatus('文件已就绪，点击左侧文字开始修改。', 'success');
      await renderPage();
    } catch (error) {
      pdfBytes = null;
      pdfDoc = null;
      loadingEl.hidden = true;
      setError(error && error.message ? error.message : 'PDF 读取失败，请确认文件未加密或损坏。');
      setStatus('PDF 读取失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  function resetFile() {
    renderToken++;
    if (zoomRenderTimer) window.clearTimeout(zoomRenderTimer);
    zoomRenderTimer = null;
    setZoom(1, false);
    zoomBar.hidden = true;
    setColorPickMode(null);
    setFontMeasureMode(null);
    pdfBytes = null;
    pdfDoc = null;
    pageCount = 0;
    pageIndex = 0;
    baseViewport = null;
    viewport = null;
    textItems = [];
    editsByPage = {};
    selectedId = null;
    overlay.innerHTML = '';
    renderLayerList();
    frame.hidden = true;
    pager.hidden = true;
    fileBar.hidden = true;
    drop.hidden = false;
    stage.classList.add('is-empty');
    loadingEl.hidden = true;
    addTextBtn.disabled = true;
    addCoverBtn.disabled = true;
    exportBtn.disabled = true;
    editPanel.hidden = true;
    setError('');
    setStatus('所有处理均在本机浏览器完成，不会上传文件。');
    fileInput.value = '';
  }

  function measureNaturalWidth(edit) {
    var fontSize = Number(edit.fontSize) || 12;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    ctx.font = getFontCss(edit, fontSize);
    var maxWidth = 0;
    String(edit.text || '').split('\n').forEach(function (line) {
      maxWidth = Math.max(maxWidth, ctx.measureText(line).width);
    });
    return Math.ceil(maxWidth + fontSize * 0.12);
  }

  function fitEditWidth(edit, pageWidth) {
    if (!edit || edit.kind !== 'text' || edit.manualWidth) return;
    var naturalWidth = measureNaturalWidth(edit);
    var rightLimit = pageWidth ? pageWidth - edit.x : naturalWidth;
    var maxWidth = rightLimit > 80 ? rightLimit : naturalWidth;
    edit.w = Math.max(48, Math.min(naturalWidth, maxWidth));
  }

  function wrapLines(ctx, text, maxWidth) {
    var result = [];
    String(text || '').split('\n').forEach(function (paragraph) {
      if (!paragraph) {
        result.push('');
        return;
      }
      var line = '';
      Array.from(paragraph).forEach(function (char) {
        var test = line + char;
        if (line && ctx.measureText(test).width > maxWidth) {
          result.push(line);
          line = char;
        } else {
          line = test;
        }
      });
      result.push(line);
    });
    return result.length ? result : [''];
  }

  var TEXT_FX_SVG_NS = 'http://www.w3.org/2000/svg';
  var TEXT_FX_NOISE_FREQUENCY = 0.35;
  var textFxDefs = null;

  function clampTextEffect(value, max) {
    var number = Number(value);
    if (!isFinite(number) || number < 0) return 0;
    return Math.min(max, number);
  }

  function getTextFxScale() {
    return frame.clientWidth && baseViewport ? frame.clientWidth / baseViewport.width : 1;
  }

  function hashTextFxSeed(id) {
    var text = String(id || 'text');
    var hash = 0;
    for (var i = 0; i < text.length; i++) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return Math.abs(hash % 997) + 1;
  }

  function getTextFxFilterId(edit) {
    return 'afeng-text-fx-' + String(edit.id || 'layer').replace(/[^a-zA-Z0-9_-]/g, '');
  }

  function ensureTextFxDefs() {
    if (textFxDefs) return textFxDefs;
    var svg = document.createElementNS(TEXT_FX_SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
    textFxDefs = document.createElementNS(TEXT_FX_SVG_NS, 'defs');
    svg.appendChild(textFxDefs);
    document.body.appendChild(svg);
    return textFxDefs;
  }

  function ensureTextFxFilter(edit) {
    var defs = ensureTextFxDefs();
    var id = getTextFxFilterId(edit);
    var filter = document.getElementById(id);
    if (filter) {
      return {
        filter: filter,
        turbulence: filter.querySelector('feTurbulence'),
        displacement: filter.querySelector('feDisplacementMap'),
        blur: filter.querySelector('feGaussianBlur')
      };
    }

    filter = document.createElementNS(TEXT_FX_SVG_NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('x', '-60%');
    filter.setAttribute('y', '-60%');
    filter.setAttribute('width', '220%');
    filter.setAttribute('height', '220%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');

    var turbulence = document.createElementNS(TEXT_FX_SVG_NS, 'feTurbulence');
    turbulence.setAttribute('type', 'fractalNoise');
    turbulence.setAttribute('baseFrequency', '0.3');
    turbulence.setAttribute('numOctaves', '1');
    turbulence.setAttribute('seed', String(hashTextFxSeed(edit.id)));
    turbulence.setAttribute('result', 'noise');

    var displacement = document.createElementNS(TEXT_FX_SVG_NS, 'feDisplacementMap');
    displacement.setAttribute('in', 'SourceGraphic');
    displacement.setAttribute('in2', 'noise');
    displacement.setAttribute('scale', '0');
    displacement.setAttribute('xChannelSelector', 'R');
    displacement.setAttribute('yChannelSelector', 'G');
    displacement.setAttribute('result', 'diffused');

    var blur = document.createElementNS(TEXT_FX_SVG_NS, 'feGaussianBlur');
    blur.setAttribute('in', 'diffused');
    blur.setAttribute('stdDeviation', '0');

    filter.appendChild(turbulence);
    filter.appendChild(displacement);
    filter.appendChild(blur);
    defs.appendChild(filter);
    return { filter: filter, turbulence: turbulence, displacement: displacement, blur: blur };
  }

  function applyTextEffectStyle(el, edit) {
    if (!el || !edit || edit.kind !== 'text') return;
    var span = el.querySelector('.text-content');
    if (!span) return;

    var diffusion = clampTextEffect(edit.diffusion, 20);
    var blurRadius = clampTextEffect(edit.textBlur, 20);
    var active = diffusion > 0 || blurRadius > 0;
    el.classList.toggle('has-text-fx', active);

    if (!active) {
      span.style.filter = 'none';
      return;
    }

    var nodes = ensureTextFxFilter(edit);
    var scale = getTextFxScale();
    nodes.turbulence.setAttribute('baseFrequency', String(TEXT_FX_NOISE_FREQUENCY / scale));
    nodes.displacement.setAttribute('scale', String(diffusion * scale));
    nodes.blur.setAttribute('stdDeviation', String(blurRadius * scale));
    span.style.filter = 'url(#' + getTextFxFilterId(edit) + ')';
  }

  function updateAllTextEffects() {
    if (!baseViewport) return;
    getPageEdits(pageIndex).forEach(function (edit) {
      if (edit.kind !== 'text') return;
      var el = overlay.querySelector('[data-id="' + edit.id + '"]');
      if (el) applyTextEffectStyle(el, edit);
    });
  }

  if (window.ResizeObserver) {
    new ResizeObserver(updateAllTextEffects).observe(frame);
  }

  function buildExportTextFilterUrl(edit, diffusion, blurRadius, dpr) {
    var frequency = TEXT_FX_NOISE_FREQUENCY / dpr;
    var seed = hashTextFxSeed(edit && edit.id);
    var svg =
      '<svg xmlns="' + TEXT_FX_SVG_NS + '">' +
        '<filter id="afeng-export-text-fx" x="-60%" y="-60%" width="220%" height="220%" color-interpolation-filters="sRGB">' +
          '<feTurbulence type="fractalNoise" baseFrequency="' + frequency + '" numOctaves="1" seed="' + seed + '" result="noise"/>' +
          '<feDisplacementMap in="SourceGraphic" in2="noise" scale="' + (diffusion * dpr) + '" xChannelSelector="R" yChannelSelector="G" result="diffused"/>' +
          '<feGaussianBlur in="diffused" stdDeviation="' + (blurRadius * dpr) + '"/>' +
        '</filter>' +
      '</svg>';
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '#afeng-export-text-fx")';
  }

  function getTextEffectPadding(edit) {
    var diffusion = clampTextEffect(edit.diffusion, 20);
    var blurRadius = clampTextEffect(edit.textBlur, 20);
    if (diffusion <= 0 && blurRadius <= 0) return 0;
    return Math.ceil(blurRadius * 3 + diffusion * 2 + 1);
  }

  function getTextLineMetrics(ctx, edit, fontSize) {
    var lineHeight = fontSize * 1.25;
    var ascent = fontSize * 0.88;
    var descent = fontSize * 0.12;
    try {
      var metrics = ctx.measureText('汉Ag');
      if (metrics.fontBoundingBoxAscent) ascent = metrics.fontBoundingBoxAscent;
      if (metrics.fontBoundingBoxDescent) descent = metrics.fontBoundingBoxDescent;
    } catch (error) { /* 使用通用中文字体度量 */ }
    // 与浏览器 inline 格式化一致：半行距 + 字体上升部，得到首行字母基线。
    var baseline = (lineHeight - ascent - descent) / 2 + ascent;
    return { lineHeight: lineHeight, baseline: baseline };
  }

  function layoutText(edit) {
    var fontSize = Number(edit.fontSize) || 12;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    ctx.font = getFontCss(edit, fontSize);
    var lineMetrics = getTextLineMetrics(ctx, edit, fontSize);
    var lines = wrapLines(ctx, edit.text, edit.w);
    return {
      lines: lines,
      fontSize: fontSize,
      lineHeight: lineMetrics.lineHeight,
      baseline: lineMetrics.baseline,
      height: Math.max(lineMetrics.lineHeight, lines.length * lineMetrics.lineHeight)
    };
  }

  function renderTextImage(edit, layout, pixelScale) {
    var dpr = Math.max(3, Math.ceil(pixelScale || 3));
    var diffusion = clampTextEffect(edit.diffusion, 20);
    var blurRadius = clampTextEffect(edit.textBlur, 20);
    var effectPad = getTextEffectPadding(edit);
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil((edit.w + effectPad * 2) * dpr));
    canvas.height = Math.max(1, Math.ceil((layout.height + effectPad * 2) * dpr));
    var ctx = canvas.getContext('2d');
    var fontScale = layout.fontSize * dpr;
    ctx.font = getFontCss(edit, fontScale);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = edit.color || '#1f2329';
    if (diffusion > 0 || blurRadius > 0) {
      ctx.filter = buildExportTextFilterUrl(edit, diffusion, blurRadius, dpr);
    }
    var firstBaseline = typeof layout.baseline === 'number' ? layout.baseline : layout.fontSize * 0.84;
    layout.lines.forEach(function (line, index) {
      var x = effectPad * dpr;
      var y = (effectPad + firstBaseline + index * layout.lineHeight) * dpr;
      ctx.fillText(line, x, y);
    });
    return {
      dataUrl: canvas.toDataURL('image/png'),
      pad: effectPad
    };
  }

  function renderCoverImage(edit) {
    var feather = Number(edit.feather) || 0;
    var dpr = 3;
    var pad = Math.ceil(feather * 2);
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil((edit.w + pad * 2) * dpr));
    canvas.height = Math.max(1, Math.ceil((edit.h + pad * 2) * dpr));
    var ctx = canvas.getContext('2d');
    ctx.filter = 'blur(' + feather * dpr + 'px)';
    ctx.fillStyle = normalizeHexColor(edit.color, '#ffffff');
    ctx.fillRect(pad * dpr, pad * dpr, edit.w * dpr, edit.h * dpr);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      pad: pad
    };
  }

  function loadCanvasImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('文字图层生成失败')); };
      img.src = src;
    });
  }

  function pdfRectToCanvas(vp, x, bottomY, width, height) {
    var p1 = vp.convertToViewportPoint(x, bottomY);
    var p2 = vp.convertToViewportPoint(x + width, bottomY + height);
    return {
      left: Math.min(p1[0], p2[0]),
      top: Math.min(p1[1], p2[1]),
      width: Math.abs(p2[0] - p1[0]),
      height: Math.abs(p2[1] - p1[1])
    };
  }

  function pdfObjectName(obj) {
    try {
      if (!obj) return '';
      if (typeof obj.encodedName === 'string') return obj.encodedName;
      if (typeof obj.getName === 'function') return obj.getName();
      return String(obj);
    } catch (e) {
      return '';
    }
  }

  function pdfNumberValue(obj) {
    if (!obj) return 0;
    if (typeof obj.asNumber === 'function') return obj.asNumber();
    if (typeof obj.number === 'number') return obj.number;
    var value = Number(obj.toString());
    return Number.isFinite(value) ? value : 0;
  }

  function collectImageScale(dict, context, vp, depth) {
    if (!dict || typeof dict.get !== 'function' || depth > 3) return 0;
    var scale = 0;
    var subtype = pdfObjectName(dict.get(PDFLib.PDFName.of('Subtype')));
    if (subtype === '/Image') {
      var width = pdfNumberValue(dict.get(PDFLib.PDFName.of('Width')));
      var height = pdfNumberValue(dict.get(PDFLib.PDFName.of('Height')));
      if (width > 0 && height > 0) {
        scale = Math.max(width / vp.width, height / vp.height);
      }
    }

    var xObject = dict.get(PDFLib.PDFName.of('XObject'));
    var xDict = xObject && typeof xObject.entries === 'function' ? xObject : null;
    if (!xDict && xObject) {
      try { xDict = context.lookup(xObject); } catch (e) { xDict = null; }
    }
    if (xDict && typeof xDict.entries === 'function') {
      xDict.entries().forEach(function (entry) {
        try {
          var stream = context.lookup(entry[1]);
          if (stream && stream.dict) {
            scale = Math.max(scale, collectImageScale(stream.dict, context, vp, depth + 1));
          }
        } catch (e) {}
      });
    }
    return scale;
  }

  async function getRasterExportScale(pdfDocument, pdfPage, vp) {
    var scale = 0;
    try {
      var node = pdfPage.node;
      var resources = typeof node.Resources === 'function' ? node.Resources() : node.Resources;
      if (resources) scale = collectImageScale(resources, pdfDocument.context, vp, 0);
    } catch (e) {
      scale = 0;
    }
    if (!(scale > 0)) scale = 300 / 72;
    var maxCanvasSide = 8000;
    var canvasLimit = maxCanvasSide / Math.max(vp.width, vp.height);
    return Math.max(1, Math.min(scale, canvasLimit));
  }

  async function exportFlattenedPdf(pdfDocument) {
    var output = await PDFLib.PDFDocument.create();

    for (var pageIndexExport = 0; pageIndexExport < pageCount; pageIndexExport++) {
      setStatus('正在高清成像第 ' + (pageIndexExport + 1) + ' / ' + pageCount + ' 页…');
      await new Promise(function (resolve) { setTimeout(resolve, 30); });

      var pdfJsPage = await pdfDoc.getPage(pageIndexExport + 1);
      var baseVp = pdfJsPage.getViewport({ scale: 1 });
      var pdfLibPage = pdfDocument.getPages()[pageIndexExport];
      var scale = await getRasterExportScale(pdfDocument, pdfLibPage, baseVp);
      var vp = pdfJsPage.getViewport({ scale: scale });

      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pdfJsPage.render({ canvasContext: ctx, viewport: vp }).promise;

      var edits = editsByPage[pageIndexExport] || [];
      for (var j = 0; j < edits.length; j++) {
        var edit = edits[j];
        if (edit.visible === false) continue;

        if (edit.kind === 'cover') {
          var coverRect = pdfRectToCanvas(vp, edit.x, edit.y - edit.h, edit.w, edit.h);
          ctx.save();
          if (Number(edit.feather) > 0) ctx.filter = 'blur(' + (Number(edit.feather) * scale) + 'px)';
          ctx.fillStyle = normalizeHexColor(edit.color, '#ffffff');
          ctx.fillRect(coverRect.left, coverRect.top, coverRect.width, coverRect.height);
          ctx.restore();
          continue;
        }

        fitEditWidth(edit, baseVp.width);
        await ensureEditFontLoaded(edit);
        var layout = layoutText(edit);
        var fontSize = layout.fontSize;
        var imageBottomY = edit.y - layout.height + fontSize * 0.84;

        if (!String(edit.text || '').trim()) continue;
        var renderedText = renderTextImage(edit, layout, scale);
        var textImage = await loadCanvasImage(renderedText.dataUrl);
        var textPad = renderedText.pad || 0;
        var textRect = pdfRectToCanvas(
          vp,
          edit.x - textPad,
          imageBottomY - textPad,
          edit.w + textPad * 2,
          layout.height + textPad * 2
        );
        ctx.drawImage(textImage, textRect.left, textRect.top, textRect.width, textRect.height);
      }

      var jpegUrl = canvas.toDataURL('image/jpeg', 0.95);
      var embeddedImage = await output.embedJpg(dataUrlToBytes(jpegUrl));
      var outputPage = output.addPage([baseVp.width, baseVp.height]);
      outputPage.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height
      });
    }

    var bytes = await output.save();
    var originalName = (fileNameEl.textContent || 'document.pdf').replace(/\.pdf$/i, '');
    downloadBlob(new Blob([bytes], { type: 'application/pdf' }), originalName + '-位图修改.pdf');
    setStatus('已按原页面分辨率生成并开始下载。', 'success');
  }

  async function exportPdf() {
    if (busy || !pdfBytes || !window.PDFLib) return;
    setBusy(true, '正在合成位图 PDF…');
    setStatus('正在将原页面、遮盖和文字合并为高清图片…');
    try {
      var pdfDocument = await PDFLib.PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
      await exportFlattenedPdf(pdfDocument);
    } catch (error) {
      var message = error && error.message ? error.message : 'PDF 生成失败';
      if (/encrypt|password/i.test(message)) message = '该 PDF 已加密，无法写入，请先解除密码。';
      setStatus(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  fileInput.addEventListener('change', async function () {
    var file = fileInput.files && fileInput.files[0];
    try {
      if (file) await handleFile(file);
    } finally {
      fileInput.value = '';
    }
  });
  ['dragenter', 'dragover'].forEach(function (name) {
    drop.addEventListener(name, function (e) { e.preventDefault(); drop.classList.add('drag'); });
  });
  ['dragleave', 'drop'].forEach(function (name) {
    drop.addEventListener(name, function (e) { e.preventDefault(); drop.classList.remove('drag'); });
  });
  drop.addEventListener('drop', function (e) {
    if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  removeFileBtn.addEventListener('click', resetFile);
  prevPageBtn.addEventListener('click', function () {
    if (pageIndex > 0) { pageIndex--; renderPage(); }
  });
  nextPageBtn.addEventListener('click', function () {
    if (pageIndex < pageCount - 1) { pageIndex++; renderPage(); }
  });
  zoomRange.addEventListener('input', function () {
    setZoom(Number(zoomRange.value) / 100);
  });
  zoomValue.addEventListener('click', function () {
    setZoom(1);
  });
  window.addEventListener('resize', function () {
    if (baseViewport) applyZoomLayout();
  });

  addTextBtn.addEventListener('click', function () {
    if (!baseViewport) return;
    var fs = getDefaultFontSize();
    var w = Math.min(320 * getPageShortSide() / 595, baseViewport.width * 0.55);
    var h = fs * 1.4;
    var edit = {
      id: uid(), kind: 'text', x: (baseViewport.width - w) / 2,
      y: baseViewport.height / 2 + fs * 0.35, w: w, h: h,
      text: '新文字', fontSize: fs,
      fontFamily: preferredTextStyle.fontFamily,
      color: preferredTextStyle.color,
      fontWeight: preferredTextStyle.fontWeight,
      bold: Number(preferredTextStyle.fontWeight) >= 600,
      italic: preferredTextStyle.italic,
      cover: false
    };
    fitEditWidth(edit, baseViewport.width);
    getPageEdits(pageIndex).push(edit);
    renderOverlay();
    selectEdit(edit.id);
  });

  addCoverBtn.addEventListener('click', function () {
    if (!baseViewport) return;
    var w = Math.min(260, baseViewport.width * 0.45);
    var h = 70;
    var coverY = baseViewport.height / 2 + h / 2;
    var edit = {
      id: uid(), kind: 'cover', x: (baseViewport.width - w) / 2,
      y: coverY, w: w, h: h,
      color: samplePaperColor({ x: (baseViewport.width - w) / 2, y: coverY, w: w, h: h }),
      feather: 0
    };
    getPageEdits(pageIndex).push(edit);
    renderOverlay();
    selectEdit(edit.id);
  });

  editText.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.text = editText.value;
    fitEditWidth(edit, baseViewport ? baseViewport.width : 0);
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    if (el) {
      var textSpan = el.querySelector('.text-content');
      if (textSpan) textSpan.textContent = edit.text;
      applyBoxStyle(el, edit);
    }
    renderLayerList();
  });
  fontFamilySelect.addEventListener('change', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.fontFamily = fontFamilySelect.value;
    rememberTextStyle({ fontFamily: edit.fontFamily });
    renderOverlay();
    selectEdit(edit.id);
    ensureEditFontLoaded(edit).then(function () {
      if (selectedId === edit.id) {
        renderOverlay();
        selectEdit(edit.id);
      }
    });
  });
  fontSizeInput.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.fontSize = Number(fontSizeInput.value);
    fontSizeValue.value = edit.fontSize;
    renderOverlay();
    selectEdit(edit.id);
  });
  fontSizeValue.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    var size = Number(fontSizeValue.value);
    var min = Number(fontSizeInput.min) || 8;
    var max = Number(fontSizeInput.max) || 1200;
    if (!Number.isFinite(size) || size < min || size > max) return;
    edit.fontSize = Math.round(size);
    fontSizeInput.value = edit.fontSize;
    paintRangeFill(fontSizeInput);
    renderOverlay();
  });
  fontSizeValue.addEventListener('change', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    var min = Number(fontSizeInput.min) || 8;
    var max = Number(fontSizeInput.max) || 1200;
    var size = Number(fontSizeValue.value);
    if (!Number.isFinite(size)) size = edit.fontSize;
    size = Math.round(Math.max(min, Math.min(max, size)));
    edit.fontSize = size;
    fontSizeInput.value = size;
    fontSizeValue.value = size;
    paintRangeFill(fontSizeInput);
    renderOverlay();
    selectEdit(edit.id);
  });
  fontColorInput.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.color = fontColorInput.value;
    rememberTextStyle({ color: edit.color });
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    if (el) el.style.color = edit.color;
  });
  fontWeightSelect.addEventListener('change', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.fontWeight = Number(fontWeightSelect.value);
    edit.bold = edit.fontWeight >= 600;
    rememberTextStyle({ fontWeight: edit.fontWeight });
    renderOverlay();
    selectEdit(edit.id);
    ensureEditFontLoaded(edit).then(function () {
      if (selectedId === edit.id) {
        renderOverlay();
        selectEdit(edit.id);
      }
    });
  });
  italicStyleInput.addEventListener('change', function () {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.italic = italicStyleInput.checked;
    rememberTextStyle({ italic: edit.italic });
    renderOverlay();
    selectEdit(edit.id);
  });
  textDiffusionInput.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit || edit.kind !== 'text') return;
    edit.diffusion = clampTextEffect(textDiffusionInput.value, 20);
    textDiffusionValue.textContent = String(edit.diffusion);
    paintRangeFill(textDiffusionInput);
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    applyTextEffectStyle(el, edit);
  });
  textBlurInput.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit || edit.kind !== 'text') return;
    edit.textBlur = clampTextEffect(textBlurInput.value, 20);
    textBlurValue.textContent = String(edit.textBlur);
    paintRangeFill(textBlurInput);
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    applyTextEffectStyle(el, edit);
  });
  coverColorInput.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit || edit.kind !== 'cover') return;
    edit.color = coverColorInput.value;
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    var shape = el && el.querySelector('.cover-shape');
    if (shape) shape.style.background = edit.color;
  });
  coverFeatherInput.addEventListener('input', function () {
    var edit = findEdit(selectedId);
    if (!edit || edit.kind !== 'cover') return;
    edit.feather = Number(coverFeatherInput.value) || 0;
    coverFeatherValue.textContent = String(edit.feather);
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    var shape = el && el.querySelector('.cover-shape');
    if (shape) {
      shape.style.filter = edit.feather > 0
        ? 'blur(' + (edit.feather / baseViewport.width * 100) + 'cqw)'
        : 'none';
    }
  });
  pickCoverColorBtn.addEventListener('click', function () {
    var edit = findEdit(selectedId);
    if (!edit || edit.kind !== 'cover') return;
    if (colorPickEditId === edit.id) {
      setColorPickMode(null);
      setStatus('已取消吸色。');
      return;
    }
    setFontMeasureMode(null);
    setColorPickMode(edit.id);
    setStatus('请在左侧 PDF 上点击要匹配的底色。');
  });
  frame.addEventListener('pointerdown', function (event) {
    if (!fontMeasureEditId) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    var editId = fontMeasureEditId;
    var startX = event.clientX;
    var startY = event.clientY;
    var frameRect = frame.getBoundingClientRect();
    removeMeasureDragRect();
    measureDragEl = document.createElement('i');
    measureDragEl.className = 'font-measure-rect';
    frame.appendChild(measureDragEl);

    function updateRect(clientX, clientY) {
      var left = Math.min(startX, clientX) - frameRect.left;
      var top = Math.min(startY, clientY) - frameRect.top;
      var width = Math.abs(clientX - startX);
      var height = Math.abs(clientY - startY);
      measureDragEl.style.left = left + 'px';
      measureDragEl.style.top = top + 'px';
      measureDragEl.style.width = width + 'px';
      measureDragEl.style.height = height + 'px';
    }
    function move(ev) { updateRect(ev.clientX, ev.clientY); }
    function up(ev) {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      var cssHeight = Math.abs(ev.clientY - startY);
      removeMeasureDragRect();
      var edit = findEdit(editId);
      if (edit && cssHeight >= 4 && baseViewport) {
        var pdfHeight = cssHeight / frameRect.height * baseViewport.height;
        var measuredSize = clampFontSize(pdfHeight / 0.86);
        edit.fontSize = measuredSize;
        fitEditWidth(edit, baseViewport.width);
        renderOverlay();
        selectEdit(edit.id);
        setStatus('已按框选文字高度设置为 ' + measuredSize + '。', 'success');
      } else {
        setFontMeasureMode(null);
      }
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, true);
  frame.addEventListener('pointerdown', function (event) {
    if (!colorPickEditId) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    var edit = findEdit(colorPickEditId);
    if (edit) {
      var rect = pdfCanvas.getBoundingClientRect();
      var px = Math.floor((event.clientX - rect.left) / rect.width * pdfCanvas.width);
      var py = Math.floor((event.clientY - rect.top) / rect.height * pdfCanvas.height);
      var ctx = pdfCanvas.getContext('2d');
      var sampleSize = 3;
      var startX = Math.max(0, Math.min(pdfCanvas.width - sampleSize, px - 1));
      var startY = Math.max(0, Math.min(pdfCanvas.height - sampleSize, py - 1));
      var data = ctx.getImageData(startX, startY, sampleSize, sampleSize).data;
      var r = 0, g = 0, b = 0, count = 0;
      for (var i = 0; i < data.length; i += 4) {
        r += data[i]; g += data[i + 1]; b += data[i + 2]; count++;
      }
      var toHex = function (value) {
        return Math.round(value / count).toString(16).padStart(2, '0');
      };
      var hex = '#' + toHex(r) + toHex(g) + toHex(b);
      edit.color = hex;
      coverColorInput.value = hex;
      var el = overlay.querySelector('[data-id="' + edit.id + '"]');
      var shape = el && el.querySelector('.cover-shape');
      if (shape) shape.style.background = hex;
      setStatus('已吸取颜色 ' + hex.toUpperCase() + '。', 'success');
    }
    setColorPickMode(null);
  }, true);
  function deleteLayerById(id) {
    if (!id) return;
    if (colorPickEditId === id) setColorPickMode(null);
    if (fontMeasureEditId === id) setFontMeasureMode(null);

    var list = getPageEdits(pageIndex);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        if (list[i].itemKey != null && textItems[list[i].itemKey]) {
          delete textItems[list[i].itemKey].linkedKey;
        }
        list.splice(i, 1);
        break;
      }
    }

    if (selectedId === id) {
      selectedId = null;
      editPanel.hidden = true;
    }
    renderOverlay();
  }
  function isEditableKeyboardTarget(target) {
    var tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    return tag === 'input' || tag === 'textarea' || tag === 'select' ||
      !!(target && target.isContentEditable);
  }

  function nudgeSelectedEdit(dx, dy) {
    var edit = findEdit(selectedId);
    if (!edit) return;
    edit.x += dx;
    edit.y += dy;
    var el = overlay.querySelector('[data-id="' + edit.id + '"]');
    if (el) {
      applyBoxStyle(el, edit);
      if (edit.kind === 'text') refreshTextCoverColor(edit, el.querySelector('.text-cover-layer'));
    }
  }

  document.addEventListener('keydown', function (event) {
    if (!selectedId) return;

    var target = event.target;
    if (isEditableKeyboardTarget(target)) return;

    var step = event.shiftKey ? 10 : 1;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      nudgeSelectedEdit(-step, 0);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      nudgeSelectedEdit(step, 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      nudgeSelectedEdit(0, step);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      nudgeSelectedEdit(0, -step);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      deleteLayerById(selectedId);
    }
  });

  document.querySelectorAll('input[type="range"]').forEach(function (input) {
    paintRangeFill(input);
    input.addEventListener('input', function () { paintRangeFill(input); });
  });

  exportBtn.addEventListener('click', exportPdf);
})();
