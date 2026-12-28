// Both indicators reflect the last saved state, including the independent repeat.
function statusButton() {
  const active = cfg.enabled || cfg.interval.enabled;
  const rows = [
    ['alerts', 'bell', !cfg.enabled && cfg.interval.enabled ? 'Только повтор' : 'Уведомления', active],
    ['startup', 'startup', 'Автозапуск', cfg.autoStart],
  ];
  const title = rows.map(([, , name, on]) => name + ' ' + (on ? 'вкл.' : 'выкл.')).join(' · ');
  return action(
    'nav:bell',
    rows
      .map(
        ([key, glyph, label, on]) =>
          `<span class="state-row" data-state="${key}" data-on="${on}">${icon(glyph, 17)}<i class="dot ${on ? 'on' : ''}"></i><span>${label}</span><b>${on ? 'вкл.' : 'выкл.'}</b></span>`,
      )
      .join(''),
    '',
    'state-pair',
    `title="${title}" aria-label="${title}. Открыть настройки уведомлений"`,
  );
}

const appearanceFields = [
  ['accentColor', 'Основной цвет', 'Основной цвет'],
  ['todayColor', 'Рамка «Сегодня»', 'Цвет рамки'],
  ['restColor', 'Выходные', 'Цвет выходных'],
  ['vacationColor', 'Отпуск', 'Цвет отпуска'],
];

function defaultColor(key, values) {
  const dark = cfg.theme === 'dark';
  switch (key) {
    case 'todayColor':
      return values.accentColor || defaultColor('accentColor', values);
    case 'restColor':
      return dark ? '#9EAAC4' : '#99A3B8';
    case 'vacationColor':
      return dark ? '#53D4AA' : '#1CA784';
    default:
      return dark ? '#ABA5FF' : '#584BD9';
  }
}

// Keep the selected fill exact. Adapt the label and lighter surfaces for
// contrast instead of using one color for every foreground and background.
function accentVars(hex, dark) {
  const color = rgb(hex);
  const surface = dark ? [25, 29, 45] : [255, 255, 255];
  const soft = blend(surface, color, dark ? 0.17 : 0.11);
  const ink = readable(color, soft, dark, 4.6);
  const onFill = luminance(color) > 0.179 ? '#000' : '#fff';
  const hover = toHex(blend(color, onFill === '#fff' ? [0, 0, 0] : [255, 255, 255], 0.12));
  // Reduce the brightness of highly luminous hues under the white countdown.
  const [h, s] = toHSV(hex);
  const intensity = luminance(rgb(fromHSV(h, s, 1)));
  const skyLightness = Math.round(46 - 14 * Math.max(0, intensity - 0.25));
  const landscape = (lightness) => `hsl(${h.toFixed(2)} ${Math.round(s * 80)}% ${lightness}%)`;
  const layers = [33, 68, 56, 45, 75, 87, 36, 29, 24, 19, 17, 22];
  return `--accent:${ink};--current:${ink};--soft:${toHex(soft)};--hover:${toHex(blend(surface, color, dark ? 0.12 : 0.07))};
    --brand-fill:${hex};--on-fill:${onFill};--fill-hover:${hover};
    --land-sky:${landscape(skyLightness)};${layers.map((l, i) => '--land-' + i + ':' + landscape(l) + ';').join('')}`;
}
function applyAppearance(values) {
  const dark = cfg.theme === 'dark';
  const custom = validHex(values.accentColor);
  const css = [];
  document.documentElement.toggleAttribute('data-custom-accent', custom);
  if (custom) css.push(`:root[data-theme]{${accentVars(values.accentColor, dark)}}`);
  if (validHex(values.restColor)) {
    css.push(`:root .off,:root .grid .days .off{${tintVars(values.restColor, dark)}}
      .grid .days .cell.off:not(.outside){background:color-mix(in srgb,var(--bgc) 72%,var(--surface))}
      .grid .days .cell.off .slot-title{font-weight:600}`);
  }
  if (validHex(values.vacationColor)) css.push(`:root .vac{${tintVars(values.vacationColor, dark)}}`);
  const frame = values.todayColor || values.accentColor;
  if (validHex(frame)) css.push(`.grid,.frame-preview{${frameVars(frame)}}`);
  const style = $('#appColors');
  const rules = css.join('\n');
  if (style.textContent !== rules) style.textContent = rules;
}
function appearancePreview(card, key) {
  const accent = key === 'accentColor',
    today = key === 'todayColor',
    vacation = key === 'vacationColor';
  const day = findDay(view.today);
  const sample = today && day ? shift(day.id) : null;
  const tone = vacation || (today && day?.vacation) ? 'vac' : sample ? shade(sample.color) : 'off';
  card.className = accent ? 'accent-preview' : tone + (today ? ' frame-preview' : '');
  card.querySelector('i').innerHTML = icon(
    accent ? 'check' : tone === 'vac' ? 'beach' : sample ? symbol(sample) : 'rest',
    17,
  );
  card.querySelector('b').textContent = accent
    ? 'Смена'
    : sample?.name || (tone === 'vac' ? 'Отпуск' : 'Выходной');
  card.querySelector('small').textContent = accent
    ? 'Сегодня'
    : sample
      ? range(sample)
      : today
        ? 'Сегодня'
        : '';
}
// A temporary palette previews the actual UI. Close, Escape and Cancel all
// restore persisted colors. Only the appearance command crosses the bridge.
function editAppearance() {
  const local = Object.fromEntries(appearanceFields.map(([key]) => [key, cfg[key] || '']));
  const buttons = appearanceFields
    .map(
      ([key, label]) =>
        `<button type="button" data-paint="${key}"><i></i><span>${label}</span>${icon('check', 16)}</button>`,
    )
    .join('');
  showDialog(
    'Оформление',
    `
    <div class="paint-options" role="group" aria-label="Что изменить">${buttons}</div>
    ${paletteMarkup(true)}`,
    'Сохранить',
    async () => {
      if (busy) return;
      busy = true;
      try {
        const saved = await call('appearance', JSON.stringify(local));
        Object.assign(cfg, saved);
        Object.assign(draft, saved);
        applyAppearance(cfg);
        modal.close();
        toast('Оформление сохранено');
      } finally {
        busy = false;
      }
    },
  );
  const targets = [...modal.querySelectorAll('[data-paint]')];
  function select(key) {
    $('#paletteTitle').textContent = appearanceFields.find(([field]) => field === key)[2];
    bindPalette(local[key], {
      fallback: defaultColor(key, local),
      update(value, card) {
        local[key] = value;
        for (const target of targets) {
          const id = target.dataset.paint;
          target.setAttribute('aria-pressed', String(id === key));
          target.style.setProperty('--swatch', local[id] || defaultColor(id, local));
        }
        applyAppearance(local);
        appearancePreview(card, key);
      },
    });
  }
  for (const target of targets)
    target.onclick = () => {
      if ($('#hexValue').reportValidity()) select(target.dataset.paint);
    };
  modal.addEventListener('close', () => applyAppearance(cfg), { once: true });
  select('accentColor');
}
