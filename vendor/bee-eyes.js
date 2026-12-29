/* 阿锋工具箱首屏蜜蜂：瞳孔跟随 + 自然眨眼。
   静态位图上的小范围 Canvas 增强：只重绘瞳孔/高光与眨眼眼睑。 */
(function () {
  'use strict';

  var canvas = document.querySelector('.bee-eyes');
  var hero = document.querySelector('.hero');
  if (!canvas || !canvas.getContext) return;

  var NW = 1925, NH = 821;
  canvas.width = NW;
  canvas.height = NH;
  var ctx = canvas.getContext('2d');
  var reduceMotion = false;
  try {
    reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {}

  // 复用横幅原图中的虹膜纹理；只做裁剪位移，不读取像素。
  var irisImage = new Image();
  if (hero) irisImage.src = hero.currentSrc || hero.src;

  var EYES = [
    {
      x: 1257, y: 185, rx: 28, ry: 23, clipRx: 26, clipRy: 22,
      pupilRx: 16.5, pupilRy: 18.5,
      glints: [[6, -12, 6.5, 4.2, -0.35], [-7, -4, 2.4, 2.0, 0]]
    },
    {
      x: 1345, y: 164, rx: 29, ry: 22, clipRx: 27, clipRy: 21,
      pupilRx: 17.5, pupilRy: 19.5,
      glints: [[1, -12, 8.5, 5.2, -0.12], [-8, -3, 2.3, 1.9, 0]]
    }
  ];
  var MAX_MOVE_X = 2.1;
  var MAX_MOVE_Y = 1.3;

  var mouse = { x: window.innerWidth * 0.72, y: window.innerHeight * 0.28, active: false };
  var gaze = EYES.map(function () { return { x: 0, y: 0 }; });
  var blinkStart = -1;
  var blinkDuration = 190;
  var nextBlink = performance.now() + 1800 + Math.random() * 2600;
  var secondBlinkAt = 0;

  // 眼睑绒毛纹理：离线生成一次，避免每帧随机闪烁。
  var furPattern = (function () {
    var c = document.createElement('canvas');
    c.width = 96; c.height = 96;
    var f = c.getContext('2d');
    f.fillStyle = '#efb326';
    f.fillRect(0, 0, 96, 96);
    var colors = [
      'rgba(126,72,12,.16)', 'rgba(255,224,116,.22)',
      'rgba(176,101,18,.14)', 'rgba(255,241,166,.16)'
    ];
    for (var i = 0; i < 520; i++) {
      var x = Math.random() * 96;
      var y = Math.random() * 96;
      var len = 1.5 + Math.random() * 3.2;
      var ang = -0.9 + Math.random() * 1.8;
      f.strokeStyle = colors[i % colors.length];
      f.lineWidth = 0.7 + Math.random() * 0.7;
      f.beginPath();
      f.moveTo(x, y);
      f.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      f.stroke();
    }
    return ctx.createPattern(c, 'repeat');
  })();

  window.addEventListener('pointermove', function (e) {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.active = true;
  }, { passive: true });

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function ease(v) { return v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2; }

  function eyeCenterOnScreen(e, rect) {
    return {
      x: rect.left + e.x * rect.width / NW,
      y: rect.top + e.y * rect.height / NH
    };
  }

  function targetGaze(e, rect, now) {
    if (reduceMotion) return { x: 0, y: 0 };
    if (!mouse.active) {
      return {
        x: Math.sin(now * 0.00065 + e.x * 0.01) * 0.7,
        y: Math.sin(now * 0.00105 + e.y * 0.02) * 0.35
      };
    }
    var c = eyeCenterOnScreen(e, rect);
    var dx = mouse.x - c.x;
    var dy = mouse.y - c.y;
    var dist = Math.sqrt(dx * dx + dy * dy) || 1;
    var strength = clamp(dist / 240, 0, 1);
    var k = 0.25 + 0.75 * strength;
    return {
      x: dx / dist * MAX_MOVE_X * k,
      y: dy / dist * MAX_MOVE_Y * k
    };
  }

  function blinkAmount(now) {
    if (reduceMotion) return 0;
    if (blinkStart < 0) {
      if (now >= nextBlink) blinkStart = now;
      return 0;
    }
    var t = now - blinkStart;
    if (t >= blinkDuration) {
      blinkStart = -1;
      nextBlink = secondBlinkAt || (now + 2300 + Math.random() * 3600);
      secondBlinkAt = 0;
      return 0;
    }
    var p = t / blinkDuration;
    if (p < 0.48) return ease(p / 0.48);
    return 1 - ease((p - 0.48) / 0.52);
  }

  function drawIris(e, g) {
    var x = e.x, y = e.y;

    // 位移后露出的边缘用虹膜棕色调补齐，避免出现黑瞳残影或白边。
    var base = ctx.createRadialGradient(x, y, e.pupilRx * 0.35, x, y, e.clipRx);
    base.addColorStop(0, '#321708');
    base.addColorStop(0.55, '#6d3510');
    base.addColorStop(0.82, '#9b5a18');
    base.addColorStop(1, '#c07a24');
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.ellipse(x, y, e.clipRx, e.clipRy, 0, 0, Math.PI * 2);
    ctx.fill();

    if (irisImage.complete && irisImage.naturalWidth > 0 && irisImage.naturalHeight > 0) {
      var kx = irisImage.naturalWidth / NW;
      var ky = irisImage.naturalHeight / NH;
      var sx = x - e.clipRx - 1;
      var sy = y - e.clipRy - 1;
      var sw = e.clipRx * 2 + 2;
      var sh = e.clipRy * 2 + 2;
      ctx.drawImage(
        irisImage,
        sx * kx, sy * ky, sw * kx, sh * ky,
        sx + g.x, sy + g.y, sw, sh
      );
    } else {
      drawPupil(e, g);
    }
  }

  function softenIrisEdge(e) {
    var r = e.clipRx;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.translate(e.x, e.y);
    ctx.scale(1, e.clipRy / e.clipRx);
    var fade = ctx.createRadialGradient(0, 0, r * 0.46, 0, 0, r);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.58, 'rgba(0,0,0,0.06)');
    fade.addColorStop(0.78, 'rgba(0,0,0,0.26)');
    fade.addColorStop(0.93, 'rgba(0,0,0,0.70)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = fade;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPupil(e, g) {
    var x = e.x, y = e.y;
    var px = x + g.x, py = y + g.y;
    var pr = Math.max(e.pupilRx, e.pupilRy) + 2.5;

    var iris = ctx.createRadialGradient(x, y, e.pupilRx * 0.35, x, y, pr);
    iris.addColorStop(0, 'rgba(58, 28, 10, 1)');
    iris.addColorStop(0.58, 'rgba(91, 43, 13, 1)');
    iris.addColorStop(0.82, 'rgba(143, 78, 20, .96)');
    iris.addColorStop(1, 'rgba(143, 78, 20, 0)');
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.ellipse(x, y, pr, pr * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();

    var pupil = ctx.createRadialGradient(px - 4, py - 5, 2, px, py, e.pupilRy + 2);
    pupil.addColorStop(0, '#050302');
    pupil.addColorStop(0.68, '#0b0604');
    pupil.addColorStop(1, '#2a1508');
    ctx.fillStyle = pupil;
    ctx.beginPath();
    ctx.ellipse(px, py, e.pupilRx, e.pupilRy, 0, 0, Math.PI * 2);
    ctx.fill();

    e.glints.forEach(function (q) {
      var gx = x + q[0], gy = y + q[1];
      var gg = ctx.createRadialGradient(gx, gy, 0.5, gx, gy, q[2] * 1.4);
      gg.addColorStop(0, 'rgba(255,255,255,.92)');
      gg.addColorStop(0.55, 'rgba(235,240,245,.72)');
      gg.addColorStop(1, 'rgba(235,240,245,0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.ellipse(gx, gy, q[2], q[3], q[4], 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawLid(e, amount) {
    if (amount <= 0.02) return;
    var top = e.y - e.ry;
    var bottom = e.y + e.ry;
    var edgeY = top + (bottom - top) * ease(amount);

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(e.x, e.y, e.rx, e.ry, 0, 0, Math.PI * 2);
    ctx.clip();

    var lidH = Math.max(0, edgeY - top + 2);
    ctx.fillStyle = furPattern;
    ctx.fillRect(e.x - e.rx - 2, top - 2, e.rx * 2 + 4, lidH);

    // 眨眼眼皮整体压暗约 30%，避免绒毛纹理偏亮。
    ctx.fillStyle = 'rgba(48, 26, 7, 0.30)';
    ctx.fillRect(e.x - e.rx - 2, top - 2, e.rx * 2 + 4, lidH);

    var shade = ctx.createLinearGradient(0, top, 0, edgeY);
    shade.addColorStop(0, 'rgba(92, 52, 10, .42)');
    shade.addColorStop(0.55, 'rgba(214, 145, 24, .10)');
    shade.addColorStop(1, 'rgba(255, 218, 92, .04)');
    ctx.fillStyle = shade;
    ctx.fillRect(e.x - e.rx - 2, top - 2, e.rx * 2 + 4, lidH);

    if (amount < 0.82) {
      ctx.strokeStyle = 'rgba(54, 31, 15,' + (0.55 * amount) + ')';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(e.x - e.rx * 0.72, edgeY);
      ctx.quadraticCurveTo(e.x, edgeY + 4 * amount, e.x + e.rx * 0.72, edgeY);
      ctx.stroke();
    } else {
      var a = clamp((amount - 0.82) / 0.18, 0, 1);
      ctx.strokeStyle = 'rgba(54, 31, 15,' + (0.72 * a) + ')';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(e.x - e.rx * 0.68, e.y + 1);
      ctx.quadraticCurveTo(e.x, e.y + 6, e.x + e.rx * 0.68, e.y + 1);
      ctx.stroke();
    }
    ctx.restore();
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(48, now - last || 16);
    last = now;
    var rect = canvas.getBoundingClientRect();
    if (rect.width > 10 && rect.height > 10) {
      ctx.clearRect(0, 0, NW, NH);
      var lid = blinkAmount(now);
      for (var i = 0; i < EYES.length; i++) {
        var e = EYES[i];
        if (lid < 0.96) {
          var t = targetGaze(e, rect, now);
          var k = 1 - Math.exp(-dt / 115);
          gaze[i].x += (t.x - gaze[i].x) * k;
          gaze[i].y += (t.y - gaze[i].y) * k;
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(e.x, e.y, e.clipRx, e.clipRy, 0, 0, Math.PI * 2);
          ctx.clip();
          drawIris(e, gaze[i]);
          softenIrisEdge(e);
          ctx.restore();
        }
        drawLid(e, lid);
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
