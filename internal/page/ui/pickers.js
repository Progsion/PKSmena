// A wrapping label forwards clicks from the caption, gap and unused row width.
// Name the input without making anything outside its visible border clickable.
function pickerField(type, id, caption, value, attrs) {
  return `<div class="field"><span id="${id}Label">${esc(caption)}</span>
    <input type="${type}" id="${id}" aria-labelledby="${id}Label" value="${esc(value)}" ${attrs} required></div>`;
}
const dateField = (id, caption, value) =>
  pickerField('date', id, caption, value, 'min="1900-01-01" max="2199-12-31"');
const timeField = (id, caption, value, attrs = '') => pickerField('time', id, caption, value, attrs);

// The form fields remain the source of truth for validation and saved values.
// The same picker works in the main editor and on top of a modal form.
function decorateFields(root) {
  for (const input of root.querySelectorAll('input[type="time"],input[type="date"]')) {
    const time = input.type === 'time';
    const wrap = document.createElement('span');
    wrap.className = 'picker-field';
    input.before(wrap);
    wrap.append(input);
    wrap.insertAdjacentHTML(
      'beforeend',
      `<span aria-hidden="true" class="picker-display"><span></span>${icon(time ? 'clock' : 'calendar', 17)}</span>`,
    );
    const display = wrap.querySelector('.picker-display span');
    function sync() {
      display.textContent = time
        ? input.value || '––:––'
        : input.value.split('-').reverse().join('.') || 'дд.мм.гггг';
    }
    input.setAttribute('aria-haspopup', 'dialog');
    input.setAttribute('aria-expanded', 'false');
    input.addEventListener('input', sync);
    sync();
    input.addEventListener('click', (e) => {
      e.preventDefault();
      openFieldPicker(input);
    });
    input.addEventListener('keydown', (e) => {
      const digit = time && /^\d$/.test(e.key);
      if (digit || ['Enter', ' ', 'F4', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        openFieldPicker(input, digit ? e.key : null);
      }
    });
  }
}

function setFieldValue(input, value) {
  input.value = value;
  for (const name of ['input', 'change']) input.dispatchEvent(new Event(name, { bubbles: true }));
}

function openFieldPicker(input, digit = null) {
  if (input.matches(':disabled') || $('.value-picker')) return;
  const box = document.createElement('dialog');
  const time = input.type === 'time';
  box.className = 'value-picker ' + (time ? 'time-picker' : 'date-picker');
  box.setAttribute('aria-label', time ? 'Выберите время' : 'Выберите дату');
  document.body.append(box);
  const finish = (value) => {
    if (value !== undefined) setFieldValue(input, value);
    box.close();
  };
  const place = () => {
    const r = input.getBoundingClientRect(),
      w = box.offsetWidth,
      h = box.offsetHeight,
      gap = 8;
    const fit = (n, limit) => Math.max(gap, Math.min(n, limit - gap));
    let x = r.left + (r.width - w) / 2,
      y = r.bottom + gap;
    if (y + h + gap > innerHeight) {
      if (r.top - h >= 2 * gap) y = r.top - h - gap;
      else {
        y = r.top + (r.height - h) / 2;
        if (r.right + w + gap * 2 <= innerWidth) x = r.right + gap;
        else if (r.left - w >= gap * 2) x = r.left - w - gap;
      }
    }
    box.style.left = Math.round(fit(x, innerWidth - w)) + 'px';
    box.style.top = Math.round(fit(y, innerHeight - h)) + 'px';
  };
  const focusPicker = time ? buildTimePicker(box, input, finish) : buildDatePicker(box, input, finish);
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-dismiss]')) finish();
    else if (e.target === box) {
      const r = box.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) finish();
    }
  });
  box.addEventListener(
    'close',
    () => {
      window.removeEventListener('resize', place);
      input.setAttribute('aria-expanded', 'false');
      box.remove();
      if (input.isConnected) input.focus({ preventScroll: true });
    },
    { once: true },
  );
  input.setAttribute('aria-expanded', 'true');
  box.showModal();
  place();
  window.addEventListener('resize', place);
  focusPicker(digit);
}

// Keep individual mouse detents precise. A fast series accelerates the time
// dials. Fine touchpad deltas already encode speed, so integrate them once.
function pickerWheel(element, move, accelerate = false) {
  let remainder = 0,
    last = -Infinity,
    direction = 0,
    streak = 0;
  element.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const sign = Math.sign(e.deltaY);
      const gap = e.timeStamp - last;
      const reset = gap > 170 || sign !== direction;
      if (reset) {
        remainder = 0;
        streak = 0;
      }
      direction = sign;
      last = e.timeStamp;
      const amount = Math.abs(e.deltaY);
      let steps;
      if (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL && amount < 48) {
        const unit = accelerate ? 42 : 86;
        remainder += amount;
        steps = Math.floor(remainder / unit);
        remainder -= steps * unit;
        streak = 0;
      } else {
        remainder = 0;
        const unit =
          e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 1 : 110;
        steps = Math.max(1, Math.round(amount / unit));
        streak = gap < 85 ? streak + 1 : 1;
        if (accelerate && streak >= 2) {
          steps *= streak >= 3 && gap < 42 ? 3 : 2;
        }
      }
      if (steps) move(sign * Math.min(steps, accelerate ? 6 : 3));
    },
    { passive: false },
  );
}

// Critically damped motion in units of rows. Retarget the current position and
// velocity instead of queuing an animation for every wheel event.
function pickerMotion(box, initial, paint) {
  let position = initial,
    goal = initial,
    velocity = 0,
    frame = 0,
    last = 0;
  function tick(now) {
    frame = 0;
    if (!box.open) return;
    const dt = Math.max(0, now - last) / 1000;
    last = now;
    const distance = position - goal;
    const rate = 25 + Math.min(22, Math.abs(distance) * 2.5);
    const decay = Math.exp(-rate * dt);
    const b = velocity + rate * distance;
    position = goal + (distance + b * dt) * decay;
    velocity = (velocity - rate * b * dt) * decay;
    if (
      lessMotion.matches ||
      (position - goal) * distance <= 0 ||
      (Math.abs(goal - position) < 0.002 && Math.abs(velocity) < 0.08)
    ) {
      position = goal;
      velocity = 0;
    } else frame = requestAnimationFrame(tick);
    paint(position);
  }
  function to(next, immediate = false) {
    goal = next;
    if (immediate || lessMotion.matches || goal === position) {
      cancelAnimationFrame(frame);
      frame = velocity = 0;
      position = goal;
      paint(position);
      return;
    }
    if ((goal - position) * velocity < 0) velocity = 0;
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  box.addEventListener('close', () => cancelAnimationFrame(frame), { once: true });
  return {
    to,
    get position() {
      return position;
    },
    get goal() {
      return goal;
    },
  };
}

// Recycle only the rows behind the drum. The current row crosses the same
// fixed highlight on every frame, including at the midnight boundary.
function timeDrum(box, dial, count, value) {
  const track = dial.firstElementChild;
  const wrap = (n) => ((n % count) + count) % count;
  const rows = Array.from({ length: 9 }, () => track.appendChild(document.createElement('span')));
  const motion = pickerMotion(box, value, (position) => {
    const center = Math.round(position);
    rows.forEach((row, i) => {
      const step = ((((i - center + 4) % 9) + 9) % 9) - 4;
      const n = center + step;
      if (row.dataset.step !== String(step)) row.dataset.step = step;
      const text = pad(wrap(n));
      if (row.textContent !== text) row.textContent = text;
      const distance = n - position;
      const angle = distance * 0.34;
      const focus = Math.max(0, 1 - Math.abs(distance));
      const y = (Math.sin(angle) / 0.34) * 100;
      row.style.transform = `translateY(${y}%) rotateX(${-angle}rad) scale(${0.75 + 0.25 * focus})`;
      row.style.opacity = Math.max(0, 1 - Math.max(0, Math.abs(distance) - 1) * 0.52);
      row.style.setProperty('--focus', focus * 100 + '%');
    });
  });
  const select = (n, instant = false) => {
    dial.setAttribute('aria-valuenow', wrap(Math.round(n)));
    motion.to(n, instant);
  };
  select(value, true);
  return { motion, select, wrap };
}

function buildTimePicker(box, input, finish) {
  const values = (input.value || '00:00').split(':').map(Number);
  box.innerHTML = `
 <div class="picker-head"><strong>${icon('clock', 18)}Выберите время</strong>
 <button type="button" class="ib" data-dismiss aria-label="Закрыть">${icon('x')}</button></div>
 <div class="dial-labels"><span>Часы</span><span>Минуты</span></div>
 <div class="dials">
 ${['Часы', 'Минуты'].map((name, i) => `<div class="dial" role="spinbutton" tabindex="0" aria-label="${name}" aria-valuemin="0" aria-valuemax="${i ? 59 : 23}"><div class="dial-track" aria-hidden="true"></div></div>`).join('<b aria-hidden="true">:</b>')}
 </div>
 <div class="picker-foot"><button type="button" class="picker-link" data-now>Сейчас</button>
 <button type="button" class="btn primary" data-accept>${icon('check', 16)}Готово</button></div>`;
  const dials = box.querySelectorAll('.dial');
  const accept = () => finish(values.map(pad).join(':'));
  box.querySelector('[data-accept]').onclick = accept;
  const now = box.querySelector('[data-now]');
  const draw = [];
  let pending = '',
    typedAt = 0;
  function typeDigit(i, digit) {
    const max = i ? 59 : 23;
    if (performance.now() - typedAt > 1300) pending = '';
    typedAt = performance.now();
    const pair = pending + digit;
    values[i] = +pair > max ? +digit : +pair;
    draw[i]();
    pending = pair.length === 2 || +digit > Math.floor(max / 10) ? '' : digit;
    if (!pending && !i) dials[1].focus();
  }
  dials.forEach((dial, i) => {
    const { motion, select, wrap } = timeDrum(box, dial, i ? 60 : 24, values[i]);
    draw[i] = () => select(values[i], true);
    const go = (n) => {
      pending = '';
      values[i] = wrap(Math.round(n));
      select(Math.round(n));
    };
    const move = (step) => {
      const ahead = motion.goal - motion.position;
      // Reverse from what is on screen without first completing a long flick.
      const base = ahead * step < 0 && Math.abs(ahead) > 1 ? Math.round(motion.position) : motion.goal;
      go(base + step);
    };
    pickerWheel(dial, move, true);
    dial.onblur = () => {
      pending = '';
    };
    dial.onkeydown = (e) => {
      const steps = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 };
      if (e.key in steps) move(steps[e.key]);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') dials[1 - i].focus();
      else if (e.key === 'Enter') accept();
      else if (/^\d$/.test(e.key)) typeDigit(i, e.key);
      else return;
      e.preventDefault();
    };
    let origin, start, clicked, dragging;
    dial.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      dial.focus();
      dial.setPointerCapture(e.pointerId);
      origin = e.clientY;
      start = motion.position;
      dragging = false;
      const rect = dial.getBoundingClientRect();
      const offset = (e.clientY - rect.top) / (rect.height / 5) - 2.5;
      clicked =
        e.target.dataset.step === undefined
          ? Math.round(start + offset)
          : Math.round(start) + Number(e.target.dataset.step);
    };
    dial.onpointermove = (e) => {
      if (!dial.hasPointerCapture(e.pointerId)) return;
      if (!dragging && Math.abs(origin - e.clientY) < 4) return;
      dragging = true;
      const pos = start + (origin - e.clientY) / (dial.clientHeight / 5);
      values[i] = wrap(Math.round(pos));
      select(lessMotion.matches ? Math.round(pos) : pos, true);
    };
    dial.onpointerup = (e) => {
      if (dial.hasPointerCapture(e.pointerId)) go(dragging ? motion.position : clicked);
      dragging = false;
    };
    dial.onlostpointercapture = () => {
      if (dragging) go(motion.position);
      dragging = false;
    };
  });
  now.onclick = () => {
    const t = new Date();
    values[0] = t.getHours();
    values[1] = t.getMinutes();
    draw.forEach((update) => update());
    dials[0].focus();
  };
  return (digit) => {
    dials[0].focus();
    if (digit !== null) typeDigit(0, digit);
  };
}

function buildDatePicker(box, input, finish) {
  const today = iso(new Date()),
    selected = input.value || today;
  const min = input.min,
    max = input.max;
  const clampDate = (s) => (s < min ? min : s > max ? max : s);
  let cursor = clampDate(selected),
    level = 0;
  box.innerHTML = `
 <div class="picker-head">
 <button class="ib" data-back type="button" aria-label="Назад">${icon('prev')}</button>
 <button type="button" class="picker-title" aria-live="polite"></button>
 <button class="ib" data-forward type="button" aria-label="Вперёд">${icon('next')}</button>
 </div>
 <div class="mini-viewport"><div class="mini-sheet"></div></div>
 <div class="picker-foot"><button type="button" data-now class="picker-link">Сегодня</button>
 <button type="button" class="picker-link" data-dismiss>Отмена</button></div>`;
  const sheet = box.querySelector('.mini-sheet'),
    title = box.querySelector('.picker-title');
  const back = box.querySelector('[data-back]'),
    forward = box.querySelector('[data-forward]');
  const focusCursor = () => sheet.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  const group = (y) => 1900 + Math.floor((y - 1900) / 12) * 12;
  function setMonth(year, month) {
    const day = Math.min(dateOf(cursor).getDate(), new Date(year, month + 1, 0, 12).getDate());
    cursor = clampDate(iso(new Date(year, month, day, 12)));
  }
  function move(step) {
    if (step < 0 ? back.disabled : forward.disabled) return;
    const d = dateOf(cursor),
      old = cursor;
    setMonth(d.getFullYear(), d.getMonth() + step * [1, 12, 144][level]);
    if (old !== cursor) renderPage(step);
  }
  // Page numbers are continuous across December, year and 12-year boundaries.
  // Keep the weekday labels and the hit areas fixed while each number rolls.
  function pageNumber() {
    const d = dateOf(cursor),
      y = d.getFullYear();
    return [12 * y + d.getMonth(), y, Math.floor((y - 1900) / 12)][level];
  }
  function pageData(page) {
    if (level === 2) {
      const start = 1900 + page * 12;
      return {
        title: start + ' – ' + (start + 11),
        cells: Array.from({ length: 12 }, (_, i) => [start + i, start + i]),
      };
    }
    if (level === 1) return { title: page, cells: months.map((month, i) => [i, month.slice(0, 3)]) };
    const year = Math.floor(page / 12),
      m = page % 12;
    const start = new Date(year, m, 1, 12);
    start.setDate(1 - ((start.getDay() + 6) % 7));
    return {
      title: months[m] + ' ' + year,
      cells: Array.from({ length: 42 }, (_, i) => {
        const day = new Date(start);
        day.setDate(start.getDate() + i);
        return [iso(day), day.getDate()];
      }),
    };
  }
  let rollingPair;
  function paintPages(position) {
    if (position === pages.goal) {
      box.classList.remove('rolling-date', 'rolling-far');
      rollingPair = undefined;
      return;
    }
    const first = Math.floor(position),
      fraction = position - first;
    if (rollingPair !== first) {
      rollingPair = first;
      const a = pageData(first),
        b = pageData(first + 1);
      const pair = (el, from, to) => {
        el.dataset.earlier = from;
        el.dataset.later = to;
      };
      pair(title.firstElementChild, a.title, b.title);
      sheet.querySelectorAll('.mini-digit').forEach((el, i) => pair(el, a.cells[i][1], b.cells[i][1]));
    }
    box.classList.add('rolling-date');
    // Keep both faces inside the cell as they turn. Only make the destination
    // clickable when its numbers are in view.
    box.classList.toggle('rolling-far', Math.abs(position - pages.goal) > 0.2);
    function face(name, progress, direction) {
      const angle = (progress * Math.PI) / 2;
      const scale = Math.cos(angle);
      box.style.setProperty(
        '--' + name + '-transform',
        `translateY(${direction * 36 * Math.sin(angle)}%) scaleY(${scale})`,
      );
      box.style.setProperty('--' + name + '-opacity', scale * scale);
    }
    face('earlier', fraction, -1);
    face('later', 1 - fraction, 1);
  }
  const pages = pickerMotion(box, pageNumber(), paintPages);
  const calendarLabel = new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: 'long', day: 'numeric' });
  function renderPage(step = 0) {
    const number = pageNumber(),
      data = pageData(number);
    const focused = sheet.contains(document.activeElement);
    const titleLabel = String(data.title);
    title.innerHTML = '<span class="mini-digit"><span>' + titleLabel + '</span></span>' + icon('down', 15);
    title.title = ['Выбрать месяц', 'Выбрать год', 'К дням месяца'][level];
    title.setAttribute('aria-label', titleLabel + ' · ' + title.title);
    const edge = (value) => [value.slice(0, 7), value.slice(0, 4), group(+value.slice(0, 4))][level];
    back.disabled = edge(cursor) === edge(min);
    forward.disabled = edge(cursor) === edge(max);
    const keyOf = (value) =>
      level === 0 ? value : level === 1 ? +value.slice(5, 7) - 1 : +value.slice(0, 4);
    const current = keyOf(cursor),
      marked = level === 1 && selected.slice(0, 4) !== cursor.slice(0, 4) ? null : keyOf(selected);
    const week = level
      ? ''
      : `<div class="mini-week">${'Пн Вт Ср Чт Пт Сб Вс'
          .split(' ')
          .map((s) => '<span>' + s + '</span>')
          .join('')}</div>`;
    sheet.innerHTML =
      week +
      `<div class="${level ? 'mini-choices' : 'mini-grid'}">${data.cells
        .map(([key, text]) => {
          const attrs = level
            ? ''
            : `class="${key.slice(0, 7) === cursor.slice(0, 7) ? '' : 'adjacent'}" ${key === today ? 'aria-current="date"' : ''} ${key < min || key > max ? 'disabled' : ''}`;
          const label = level === 0 ? calendarLabel.format(dateOf(key)) : level === 1 ? months[key] : text;
          return `<button type="button" data-value="${key}" aria-label="${label}" aria-pressed="${key === marked}" tabindex="${key === current ? 0 : -1}" ${attrs}><span class="mini-digit"><span>${text}</span></span></button>`;
        })
        .join('')}</div>`;
    rollingPair = undefined;
    pages.to(number, !step);
    if (step && pages.position !== number && !lessMotion.matches) {
      // Paint the previous values before the browser draws the new buttons.
      paintPages(pages.position);
    }
    if (focused) focusCursor();
  }
  function choose(value) {
    if (!level) {
      finish(value);
      return;
    }
    const d = dateOf(cursor);
    if (level === 2) setMonth(+value, d.getMonth());
    else setMonth(d.getFullYear(), +value);
    level--;
    renderPage();
    focusCursor();
  }
  title.onclick = () => {
    level = (level + 1) % 3;
    renderPage();
    focusCursor();
  };
  back.onclick = () => move(-1);
  forward.onclick = () => move(1);
  sheet.onclick = (e) => {
    const button = e.target.closest('button[data-value]');
    if (button && !button.disabled) choose(button.dataset.value);
  };
  sheet.onkeydown = (e) => {
    const row = level ? 3 : 7;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[e.key];
    if (!delta) return;
    e.preventDefault();
    const prev = pageNumber();
    const d = dateOf(cursor);
    if (level) setMonth(d.getFullYear(), d.getMonth() + delta * (level === 1 ? 1 : 12));
    else {
      d.setDate(d.getDate() + delta);
      cursor = clampDate(iso(d));
    }
    renderPage(pageNumber() - prev);
  };
  box.onkeydown = (e) => {
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      move(e.key === 'PageUp' ? -1 : 1);
    }
  };
  pickerWheel(box, move);
  box.querySelector('[data-now]').onclick = () => finish(clampDate(iso(new Date())));
  renderPage();
  return focusCursor;
}
