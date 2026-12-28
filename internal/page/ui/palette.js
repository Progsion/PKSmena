// Named presets keep the established selectable palette on older profiles.
// For custom colors, store only the exact RGB value and derive readable text.
const presetHex = ['#F39A1E', '#7462E6', '#3587D4', '#10A2A4', '#E15481', '#B455D1'];
const validHex = (value) => /^#[0-9a-f]{6}$/i.test(value);
const shade = (color) => (validHex(color) ? 'shade-' + color.slice(1) : color);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (channels) =>
  '#' +
  channels
    .map((n) => Math.round(n).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
const blend = (from, to, n) => from.map((v, i) => Math.round(v + (to[i] - v) * n));
function luminance(channels) {
  const [r, g, b] = channels.map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function readable(base, background, dark, ratio) {
  const target = dark ? [255, 255, 255] : [0, 0, 0];
  const bg = luminance(background) + 0.05;
  for (let i = 0; i <= 100; i += 2) {
    const color = blend(base, target, i / 100);
    const fg = luminance(color) + 0.05;
    if (Math.max(fg / bg, bg / fg) >= ratio) return toHex(color);
  }
  return toHex(target);
}
function tintVars(hex, dark) {
  const base = rgb(hex);
  const surface = dark ? [25, 29, 45] : [255, 255, 255];
  const background = blend(surface, base, dark ? 0.24 : 0.15);
  return `--bgc:${toHex(background)};--ic:${readable(base, background, dark, 3)};--c:${readable(base, background, dark, 4.6)};--bar:${hex};`;
}
function updateTints(config) {
  const selected = new Set(config.shifts.map((s) => s.color).filter(validHex));
  $('#shiftColors').textContent = Array.from(
    selected,
    (hex) =>
      `.${shade(hex)}{${tintVars(hex, false)}}[data-theme="dark"] .${shade(hex)}{${tintVars(hex, true)}}`,
  ).join('\n');
}
function frameVars(color) {
  if (!validHex(color)) return '';
  const light = luminance(rgb(color)) > 0.179;
  return `--frame:${color};--badge:${color};--badge-text:${light ? '#000' : '#fff'};--edge:${light ? '#17193655' : '#ffffff55'};`;
}
function toHSV(hex) {
  const [r, g, b] = rgb(hex).map((n) => n / 255);
  const v = Math.max(r, g, b),
    delta = v - Math.min(r, g, b);
  if (!delta) return [0, 0, v];
  const h = v === r ? (g - b) / delta : v === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return [((h + 6) % 6) * 60, delta / v, v];
}
function fromHSV(h, s, v) {
  return toHex(
    [5, 3, 1].map((n) => {
      const k = (n + h / 60) % 6;
      return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
    }),
  );
}

function paletteMarkup(frame) {
  return `<section class="palette" aria-label="Выбор цвета">
 <div class="line"><strong>${frame ? 'Цвет рамки' : 'Цвет в календаре'}</strong>
 ${frame ? '<button type="button" class="link" id="resetFrame">По теме</button>' : ''}</div>
 <div class="palette-row">
 <div class="swatches" role="group" aria-label="Готовые цвета">${colors
   .map(
     (c, i) =>
       `<button type="button" data-preset="${i}" style="--swatch:${presetHex[i]}" aria-label="${colorNames[i]}" title="${colorNames[i]}">${icon('check', 16)}</button>`,
   )
   .join('')}</div>
 <label class="hex-box"><i></i><input id="hexValue" aria-label="Цвет в формате HEX" required pattern="#?[A-Fa-f0-9]{6}" maxlength="7" spellcheck="false" autocomplete="off" title="Шесть цифр или букв от A до F, например #18A681"></label>
 <div class="color-controls">
 <div id="colorPlane" tabindex="0" role="group" aria-label="Насыщенность и яркость. Используйте стрелки для выбора цвета."><i></i></div>
 <input id="hue" type="range" min="0" max="360" step="1" aria-label="Оттенок">
 </div>
 <div id="dayPreview" aria-label="Пример в календаре"><div class="line"><span>${Number(view.today.slice(-2))}</span><i></i></div><b class="truncate"></b><small></small></div>
 </div></section>`;
}
function bindPalette(initial, frame) {
  const plane = $('#colorPlane'),
    hue = $('#hue'),
    hex = $('#hexValue'),
    card = $('#dayPreview');
  const dark = cfg.theme === 'dark';
  const swatches = [...modal.querySelectorAll('[data-preset]')];
  let h, s, v;
  const state = { value: initial, preview };
  function preview() {
    const sample = frame
      ? shift(findDay(view.today)?.id, draft)
      : {
          name: $('#sname').value.trim() || 'Новая смена',
          start: $('#start').value,
          end: $('#end').value,
        };
    const tone = frame ? sample?.color || 'off' : state.value;
    card.className = (frame ? 'frame-preview ' : '') + shade(tone);
    card.style.cssText = (validHex(tone) ? tintVars(tone, dark) : '') + (frame ? frameVars(state.value) : '');
    card.querySelector('i').innerHTML = icon(sample ? symbol(sample) : 'rest', 17);
    card.querySelector('b').textContent = sample?.name || 'Сегодня';
    card.querySelector('small').textContent = sample ? range(sample) : 'Календарь';
  }
  function draw(value, source) {
    const index = colors.indexOf(value);
    const selected = index >= 0 ? presetHex[index] : value || (dark ? '#ABA5FF' : '#584BD9');
    state.value = frame && index >= 0 ? selected : value;
    if (source !== 'slider') [h, s, v] = toHSV(selected);
    if (source !== 'hex') hex.value = selected;
    hex.setCustomValidity('');
    hue.value = Math.round(h);
    plane.parentNode.style.setProperty('--pure', 'hsl(' + h + ' 100% 50%)');
    plane.style.setProperty('--x', s * 100 + '%');
    plane.style.setProperty('--y', (1 - v) * 100 + '%');
    $('.hex-box').style.setProperty('--chosen', selected);
    swatches.forEach((b, i) =>
      b.setAttribute('aria-pressed', String(frame ? presetHex[i] === selected : i === index)),
    );
    if (frame) $('#resetFrame').setAttribute('aria-pressed', String(!value));
    preview();
  }
  swatches.forEach((b, i) => (b.onclick = () => draw(colors[i])));
  if (frame) $('#resetFrame').onclick = () => draw('');
  hex.oninput = () => {
    const chosen = '#' + hex.value.replace(/^#/, '').toUpperCase();
    if (validHex(chosen)) draw(chosen, 'hex');
    else hex.setCustomValidity('Введите шесть знаков HEX, например #18A681.');
  };
  hex.onblur = () => {
    if (hex.validity.valid) hex.value = '#' + hex.value.replace(/^#/, '').toUpperCase();
  };
  const clamp = (n) => Math.min(1, Math.max(0, n));
  function adjust(x, y) {
    s = clamp(x);
    v = clamp(y);
    draw(fromHSV(h, s, v), 'slider');
  }
  hue.oninput = () => {
    h = Number(hue.value);
    adjust(s, v);
  };
  function locate(e) {
    const rect = plane.getBoundingClientRect();
    adjust((e.clientX - rect.left) / rect.width, 1 - (e.clientY - rect.top) / rect.height);
  }
  plane.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    plane.setPointerCapture(e.pointerId);
    locate(e);
  };
  plane.onpointermove = (e) => {
    if (plane.hasPointerCapture(e.pointerId)) locate(e);
  };
  plane.onkeydown = (e) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const movement = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }[e.key];
    if (!movement) return;
    e.preventDefault();
    adjust(s + movement[0], v + movement[1]);
  };
  draw(initial);
  return state;
}
function editFrame() {
  showDialog('Рамка сегодняшнего дня', paletteMarkup(true), 'Готово', () => {
    draft.todayColor = palette.value;
    modal.close();
    render();
  });
  const palette = bindPalette(draft.todayColor, true);
}
