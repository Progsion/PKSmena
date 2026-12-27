'use strict';
const $ = (q) => document.querySelector(q);
const app = $('#app'),
  modal = $('#modal');
const tabs = [
  ['calendar', 'Календарь'],
  ['cycle', 'График смен'],
  ['duty', 'Дежурства'],
  ['bell', 'Уведомления'],
  ['beach', 'Отпуска'],
];
const months = 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'.split(' ');
const colors = ['amber', 'indigo', 'blue', 'teal', 'rose', 'purple'];
const colorNames = ['Янтарный', 'Индиго', 'Голубой', 'Бирюзовый', 'Розовый', 'Фиолетовый'];
const pad = (x) => String(x).padStart(2, '0');
const iso = (t) => [t.getFullYear(), pad(t.getMonth() + 1), pad(t.getDate())].join('-');
const dateOf = (d) => new Date(d + 'T12:00:00');
const fmt = (d, opts = { day: 'numeric', month: 'long' }) => dateOf(d).toLocaleDateString('ru-RU', opts);
const fullDate = (d) => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
const short = (d) => fmt(d, { day: 'numeric', month: 'short' }).replace('.', '');
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  );
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const duration = (s) => (minutes(s.end) - minutes(s.start) + 1440) % 1440 || 1440;
const hours = (n) => Math.floor(n / 60) + (n % 60 ? ' ч ' + (n % 60) + ' мин' : ' ч');
const range = (s) => s.start + '–' + s.end;
const isNight = (s) => s.end <= s.start;
const symbol = (s) => (s ? (isNight(s) ? 'moon' : 'sun') : 'rest');
const word = (n, forms) =>
  forms[n % 100 > 10 && n % 100 < 20 ? 2 : n % 10 === 1 ? 0 : n % 10 > 1 && n % 10 < 5 ? 1 : 2];
const days = (n) => n + ' ' + word(n, ['день', 'дня', 'дней']);
const options = (pairs, v) =>
  pairs
    .map(
      ([value, label]) =>
        `<option value="${esc(value)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('');
const action = (a, label, i = '', cl = 'btn', attrs = '') =>
  `<button type="button" class="${cl}" data-a="${a}" ${attrs}>${i ? icon(i) : ''}${label}</button>`;
const ib = (a, label, i, cl = '') =>
  action(a, '', i, 'ib ' + cl, `aria-label="${esc(label)}" title="${esc(label)}"`);
const inputDate = (id, d) =>
  `<input type="date" id="${id}" value="${esc(d)}" min="1900-01-01" max="2199-12-31" required>`;
const toggle = (attrs, on, label) =>
  `<label class="switch"><input type="checkbox" ${attrs} aria-label="${esc(label)}" ${on ? 'checked' : ''}><span></span></label>`;
let cfg,
  draft,
  view,
  tab = 'calendar',
  month = iso(new Date()).slice(0, 7),
  audio = '',
  busy = false,
  toastTimer,
  dialogAction,
  yearPicker;
let lastMinute = '',
  tickID = 0;
const shift = (id, c = cfg) => c.shifts.find((s) => s.id === id);
const changed = () => !!audio || JSON.stringify(cfg) !== JSON.stringify(draft);
async function call(method, body = '') {
  const resp = JSON.parse(await window.smenaCall(method, body));
  if (resp.error) throw new Error(resp.error);
  return resp.value;
}
function toast(text, err = false) {
  clearTimeout(toastTimer);
  const t = $('#toast');
  t.textContent = text;
  t.className = err ? 'show err' : 'show';
  toastTimer = setTimeout(() => (t.className = ''), err ? 5500 : 2700);
}
function report(err) {
  const msg = err.message || String(err);
  if (modal.open && $('#dialogError')) {
    $('#dialogError').textContent = msg;
    return;
  }
  toast(msg, true);
}
function guard(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(report);
}
async function switchTheme() {
  busy = true;
  try {
    const value = await call('theme', cfg.theme === 'dark' ? 'light' : 'dark');
    cfg.theme = draft.theme = value;
    renderHeader();
  } finally {
    busy = false;
  }
}
function renderHeader() {
  const dark = cfg.theme === 'dark';
  document.documentElement.dataset.theme = cfg.theme;
  $('#top').innerHTML = `<button class="brand" data-a="nav:calendar">${logo}Смена</button>
 <nav>${tabs.map(([id, text]) => action('nav:' + id, text, id, 'nav ' + (id === tab ? 'active' : ''), id === tab ? 'aria-current="page"' : '')).join('')}</nav>
 <div class="tools">${action('nav:bell', `<span class="dot ${cfg.enabled ? 'on' : ''}"></span>${cfg.enabled ? 'Уведомления вкл.' : 'Уведомления выкл.'}`, '', 'status')}${ib('theme', dark ? 'Светлая тема' : 'Тёмная тема', dark ? 'sun' : 'moon', 'theme-button')}${ib('help', 'Как работает Смена', 'info')}</div>`;
}
async function refresh() {
  const id = ++tickID;
  const data = await call('month', month);
  if (id !== tickID) return;
  view = data;
  if (tab === 'calendar') {
    // Preserve navigation buttons and their keyboard focus on month changes.
    if ($('#calendarBody')) {
      $('#monthLabel').textContent = monthText();
      $('#calendarBody').innerHTML = calendarBody();
      renderHeader();
    } else render();
  }
}
function render() {
  renderHeader();
  app.innerHTML = { calendar, cycle: schedule, duty: dutiesPage, bell: notifications, beach: leaves }[tab]();
}
function goTab(name) {
  tab = name;
  audio = '';
  draft = structuredClone(cfg);
  render();
  window.scrollTo(0, 0);
}
function askLeave(fn) {
  if (!changed()) return fn();
  showDialog(
    'Выйти без сохранения?',
    `<p>Изменения на этой странице будут потеряны.</p>`,
    'Выйти без сохранения',
    () => {
      modal.close();
      fn();
    },
    true,
  );
}
async function save(next = structuredClone(draft), target = 'calendar') {
  if (busy) return;
  busy = true;
  try {
    cfg = await call('save', JSON.stringify({ config: next, audio }));
    audio = '';
    draft = structuredClone(cfg);
    modal.close();
    tab = target;
    await refresh();
    if (tab !== 'calendar') render();
    window.scrollTo(0, 0);
    toast('Изменения сохранены');
  } finally {
    busy = false;
  }
}
function showDialog(title, body, ok = '', onSubmit = null, danger = false) {
  dialogAction = onSubmit;
  modal.innerHTML = `<form id="form"><div class="line"><h2>${esc(title)}</h2>${ib('cancel', 'Закрыть', 'x')}</div>
 ${body}<div class="error" id="dialogError" role="alert"></div>
 ${ok ? `<div class="row end">${action('cancel', 'Отмена')}<button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${ok}</button></div>` : ''}</form>`;
  if (!modal.open) modal.showModal();
  $('#form').onsubmit = guard(async (e) => {
    if (dialogAction) await dialogAction(e);
  });
  $('#form').addEventListener('submit', (e) => e.preventDefault());
}
modal.addEventListener('click', (e) => {
  if (e.target === modal) modal.close();
});
function changeMonth(offset) {
  const d = dateOf(month + '-01');
  d.setMonth(d.getMonth() + offset);
  if (d.getFullYear() < 1900 || d.getFullYear() > 2199) return;
  month = iso(d).slice(0, 7);
  return refresh();
}
function picker(year) {
  yearPicker = Math.min(2199, Math.max(1900, year));
  showDialog(
    'Выберите месяц',
    `<div class="line year">${ib('year:-1', 'Предыдущий год', 'prev')}<strong>${yearPicker}</strong>${ib('year:1', 'Следующий год', 'next')}</div>
 <div class="months">${months.map((m, i) => action('pick:' + pad(i + 1), m, '', 'btn ' + (month === yearPicker + '-' + pad(i + 1) ? 'primary' : ''))).join('')}</div>`,
  );
}
function dayCell(d) {
  const s = shift(d.id),
    today = d.date === view.today,
    outside = !d.date.startsWith(month);
  const load = s && d.absent.length;
  const cls = d.vacation ? 'vac' : s ? s.color : 'off';
  const name = d.vacation ? 'Отпуск' : s ? s.name : 'Выходной';
  const hint = [
    fullDate(d.date),
    name,
    s ? range(s) + (isNight(s) ? ' (+1)' : '') : '',
    dutyFor(d)?.name,
    load ? 'Повышенная нагрузка. В отпуске — ' + d.absent.join(', ') : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return `<button data-a="day:${d.date}" class="cell ${outside ? 'outside' : ''} ${today ? 'today' : ''}" title="${esc(hint)}" aria-label="${esc(hint)}">
 <span class="date-row"><span class="number">${Number(d.date.slice(-2))}</span>${load ? `<span class="load">${icon('bolt', 15)}</span>` : ''}</span>
 <span class="slot ${cls}"><span class="slot-title">${s || d.vacation ? icon(d.vacation ? 'beach' : symbol(s), 15) : ''}<span>${esc(name)}</span></span>
 ${s ? `<span class="slot-time">${range(s)}</span>` : ''}</span>${slotDuty(d)}</button>`;
}
function hero() {
  const d = view.upcoming[0],
    s = d && shift(d.id);
  const tomorrow = dateOf(view.today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const when = d
    ? (d.date === view.today
        ? 'Сегодня'
        : d.date === iso(tomorrow)
          ? 'Завтра'
          : cap(fmt(d.date, { weekday: 'long' }))) +
      ', ' +
      fmt(d.date)
    : '';
  return `<section class="hero">${scenery(!s || isNight(s))}
 <div class="hero-content"><span class="kicker"><i></i>${view.active ? 'Сейчас на смене' : 'Ближайшая смена'}</span>
 <div><h2 title="${esc(s?.name)}">${s ? esc(s.name) : 'Нет смен'}</h2>
 ${
   s
     ? `<div class="hero-time">${icon('clock', 18)} ${s.start} – ${s.end} ${isNight(s) ? '<sup>+1</sup>' : ''}</div>
 <div class="hero-date">${when}</div>`
     : ''
 }</div></div></section>`;
}
function stats(label) {
  const list = view.days.filter((d) => d.date.startsWith(month));
  const counts = cfg.shifts.map((s) => ({
    name: s.name,
    color: s.color,
    count: list.filter((d) => d.id === s.id).length,
    icon: symbol(s),
  }));
  counts.push(
    { name: 'Выходные', color: 'off', count: list.filter((d) => !d.id && !d.vacation).length, icon: 'rest' },
    { name: 'Отпуск', color: 'vac', count: list.filter((d) => d.vacation).length, icon: 'beach' },
  );
  const work = list.filter((d) => d.id);
  const total = work.reduce((n, d) => n + duration(shift(d.id)), 0);
  return `<section class="panel stats"><h3>Итоги за ${label.toLowerCase()}</h3>
 <div class="metrics"><div><strong>${work.length}</strong><span>Смены</span></div>
 <div><strong>${(total / 60).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}</strong><span>Часы</span></div></div>
 <div class="bar" title="По дням месяца">${counts
   .filter((c) => c.count)
   .map((c) => `<i class="${c.color}" style="flex:${c.count}"></i>`)
   .join('')}</div>
 ${counts
   .filter((c) => c.count)
   .map(
     (c) =>
       `<div class="line stat"><div class="row ${c.color}">${icon(c.icon, 17)}<span class="truncate">${esc(c.name)}</span></div><b>${c.count}</b></div>`,
   )
   .join('')}</section>`;
}
function upcomingLeave() {
  const l = cfg.leaves.filter((l) => l.to >= view.today).sort((a, b) => a.from.localeCompare(b.from))[0];
  return `<section class="panel mini"><div class="line"><h3>Отпуска</h3>${ib('nav:beach', 'Все отпуска', 'arrow')}</div>
 ${
   l
     ? `<div class="row"><span class="tile vac">${icon(l.name ? 'people' : 'beach', 20)}</span><div class="truncate"><b>${esc(l.name || 'Мой отпуск')}</b><p>${short(l.from)} – ${short(l.to)}</p></div></div>`
     : `<p>Пока нет запланированных отпусков</p>${action('leave:new', 'Добавить отпуск', 'plus', 'link')}`
 }</section>`;
}
function monthText() {
  const [y, m] = month.split('-');
  return months[+m - 1] + ' ' + y;
}
function calendar() {
  return `<div class="line pagehead">
 <div class="row heading">${action('month', `<span id="monthLabel">${monthText()}</span>` + icon('down', 19), '', 'month')}
 <div class="row steps">${ib('move:-1', 'Предыдущий месяц', 'prev')}${ib('move:1', 'Следующий месяц', 'next')}</div>
 ${action('today', 'Сегодня')}</div>
 <div class="row commands">${action('nav:cycle', 'Настроить график', 'tune')}${action('leave:new', 'Добавить отпуск', 'plus', 'btn primary')}</div></div>
 <div id="calendarBody">${calendarBody()}</div>`;
}
function calendarBody() {
  const weeks = view.days.length / 7,
    label = months[Number(month.slice(5)) - 1];
  return `<div class="dashboard"><div class="calendar-col">
 <section class="panel grid ${cfg.duties.length ? 'has-duties' : ''}" style="--weeks:${weeks}">
 <div class="week">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => '<span>' + d + '</span>').join('')}</div>
 <div class="days">${view.days.map(dayCell).join('')}</div></section>
 <div class="legend"><span>${icon('bolt', 15)} Повышенная нагрузка</span><span class="vac">${icon('beach', 17)} Отпуск</span><span>${icon('moon', 16)} Окончание на следующий день</span></div>
 </div><aside>${hero()}${upcomingDuty()}${stats(label)}${upcomingLeave()}</aside></div>`;
}
function showDay(date) {
  const d = view.days.find((x) => x.date === date),
    s = shift(d.id);
  const msg = d.vacation
    ? 'Личный отпуск. Смен и уведомлений нет.'
    : s
      ? range(s) + (isNight(s) ? ' · до следующего дня' : '') + ' · ' + hours(duration(s))
      : 'День отдыха по графику';
  showDialog(
    fullDate(date),
    `<p>${cap(fmt(date, { weekday: 'long' }))}</p>
 <div class="detail ${s ? s.color : d.vacation ? 'vac' : 'off'}">${icon(d.vacation ? 'beach' : symbol(s), 25)}
 <div><h3>${esc(s ? s.name : d.vacation ? 'Отпуск' : 'Выходной')}</h3>${msg}</div></div>
 ${dutyDetail(d)}
 ${d.absent.length ? `<p>${s ? '<strong>Повышенная нагрузка</strong><br>' : ''}В отпуске — ${esc(d.absent.join(', '))}</p>` : ''}
 ${s ? `<p>${cfg.enabled ? 'Напоминания включены' : 'Уведомления выключены'}<br>${s.open >= 0 ? 'Открытие · ' + leadText(s.open) : 'Открытие отключено'}<br>${s.close >= 0 ? 'Закрытие · ' + leadText(s.close) : 'Закрытие отключено'}${s.alarms.map((a) => '<br>Будильник · ' + a.time + ' · ' + offsetName(a.offset)).join('')}</p>` : ''}
 <div class="row wrap">${action('leave:' + date, 'Добавить отпуск', 'plus', 'btn primary')}${action('nav:' + (s ? 'bell' : 'cycle'), s ? 'Уведомления' : 'График смен', s ? 'bell' : 'cycle')}</div>`,
  );
}
function pageTitle(title, sub, buttons = '') {
  return `<div class="line pagehead editorhead"><div><h1>${title}</h1><p>${sub}</p></div><div class="row">${buttons}</div></div>`;
}
function saveButtons() {
  return action('discard', 'Отмена') + action('save', 'Сохранить', 'check', 'btn primary');
}
function schedule() {
  const shifts = draft.shifts;
  return (
    pageTitle('График смен', 'Создайте виды смен и задайте порядок их повторения.', saveButtons()) +
    `
 <div class="editor"><section class="panel block">
 <div class="line"><h2>Виды смен</h2>${action('shift:new', 'Новая смена', 'plus', 'link')}</div>
 <div class="shift-list">${shifts
   .map(
     (s, i) => `<div class="line item">
 <span class="tile ${s.color}">${icon(symbol(s), 23)}</span><div class="grow"><h3>${esc(s.name)}</h3><p>${range(s)}${isNight(s) ? ' (+1)' : ''} · ${hours(duration(s))}</p></div>
 ${ib('shift:' + i, 'Изменить смену', 'edit')}${ib('removeShift:' + i, 'Удалить смену', 'trash', 'delete')}</div>`,
   )
   .join('')}</div>
 <div class="hint">${icon('info')} Если конец совпадает с началом, смена длится 24 часа. Более раннее время окончания означает переход через полночь.</div>
 </section>
 <section class="panel block"><h2>Повторяющийся цикл</h2>
 <label class="field">Первый день цикла${inputDate('anchor', draft.anchor)}</label>
 <div class="field">Шаблоны<div class="row wrap">${['2/2', '5/2', '1/3', '3/3', 'День → ночь → 2 выходных'].map((s, i) => action('preset:' + i, s, '', 'btn compact')).join('')}${action('build', 'Свой график', 'cycle', 'btn compact custom')}</div></div>
 <div class="line"><h3>Порядок дней · ${days(draft.cycle.length)}</h3>${action('empty', 'Очистить', '', 'link subtle')}</div>
 <div class="order">${
   draft.cycle
     .map((id, i) => {
       const s = shift(id, draft);
       return `<div class="step ${s ? s.color : 'off'}"><span>${i + 1}</span><select data-step="${i}" aria-label="День ${i + 1}">${options([...shifts.map((s) => [s.id, s.name]), ['', 'Выходной']], id)}</select>${ib('drop:' + i, 'Убрать день', 'x')}</div>`;
     })
     .join('') || '<p>Добавьте дни кнопками ниже.</p>'
 }</div>
 <div class="field">Добавить в конец цикла<div class="row wrap">${[...shifts, { id: '', color: 'off', name: 'Выходной' }].map((s) => action('append:' + s.id, esc(s.name), 'plus', 'btn chip ' + s.color)).join('')}</div></div>
 <div class="hint">${icon('cycle')} После последнего дня цикл повторяется с первого. Отпуска не сдвигают график.</div>
 </section></div>`
  );
}
function editShift(key) {
  const isNew = key === 'new';
  if (isNew && draft.shifts.length >= 24) return toast('Можно создать до 24 видов смен.', true);
  const s = isNew
    ? {
        id: 's' + Date.now(),
        name: '',
        color: colors[draft.shifts.length % 6],
        start: '09:00',
        end: '18:00',
        open: 5,
        close: 5,
        alarms: [],
      }
    : draft.shifts[+key];
  showDialog(
    isNew ? 'Новая смена' : 'Изменить смену',
    `<label class="field">Название<input id="sname" maxlength="40" required value="${esc(s.name)}" placeholder="Например, Смена 3"></label>
 <div class="two"><label class="field">Начало<input type="time" required id="start" value="${s.start}"></label>
 <label class="field">Конец<input type="time" required id="end" value="${s.end}"></label></div>
 <p id="duration"></p><div class="field">Цвет в календаре<div class="row swatches">${colors.map((c, i) => `<label class="${c}" title="${colorNames[i]}"><input name="color" value="${c}" type="radio" aria-label="${colorNames[i]}" ${s.color === c ? 'checked' : ''}><span>${icon('check')}</span></label>`).join('')}</div></div>`,
    isNew ? 'Добавить' : 'Готово',
    () => {
      const name = $('#sname').value.trim();
      if (!name) throw Error('Введите название смены.');
      const value = {
        ...s,
        name,
        start: $('#start').value,
        end: $('#end').value,
        color: $('input[name=color]:checked').value,
      };
      if (value.close >= duration(value)) {
        value.close = Math.max(0, duration(value) - 1);
        toast('Время напоминания о закрытии сокращено до ' + value.close + ' мин.');
      }
      if (isNew) draft.shifts.push(value);
      else draft.shifts[+key] = value;
      modal.close();
      render();
    },
  );
  const update = () => {
    const v = { start: $('#start').value, end: $('#end').value };
    $('#duration').textContent =
      v.start && v.end
        ? 'Длительность — ' + hours(duration(v)) + (isNight(v) ? ', до следующего дня' : '')
        : '';
  };
  $('#start').oninput = $('#end').oninput = update;
  update();
}
function buildCycle() {
  showDialog(
    'Свой график',
    `
 <p>Укажите, сколько дней подряд вы работаете и сколько отдыхаете. Смены будут идти по кругу в порядке из списка.</p>
 <div class="two"><label class="field">Рабочих дней<input id="workCount" type="number" min="1" max="366" required value="2"></label>
 <label class="field">Выходных<input id="restCount" type="number" min="0" max="365" required value="2"></label></div>
 <label class="field">Чередовать виды смен<select id="rotate"><option value="day">Каждый рабочий день</option><option value="block">После блока рабочих дней</option><option value="same">Только выбранная смена</option></select></label>
 <label class="field">Начать со смены<select id="firstShift">${options(
   draft.shifts.map((s, i) => [i, s.name]),
   0,
 )}</select></label>
 <p id="cyclePreview"></p>`,
    'Применить',
    () => {
      const result = pattern();
      if (!result)
        throw Error('Цикл длиннее 366 дней. Уменьшите число дней или выберите другой способ чередования.');
      draft.cycle = result;
      modal.close();
      render();
    },
  );
  function pattern() {
    const work = Number($('#workCount').value),
      rest = Number($('#restCount').value),
      mode = $('#rotate').value;
    if (!Number.isInteger(work) || !Number.isInteger(rest) || work < 1 || rest < 0 || work + rest > 366)
      return null;
    let index = 0,
      result = [];
    const first = +$('#firstShift').value,
      count = draft.shifts.length;
    do {
      if (result.length + work + rest > 366) return null;
      for (let j = 0; j < work; j++) {
        result.push(draft.shifts[(first + index) % count].id);
        if (mode === 'day') index = (index + 1) % count;
      }
      for (let j = 0; j < rest; j++) result.push('');
      if (mode === 'block') index = (index + 1) % count;
    } while (index !== 0);
    return result;
  }
  const preview = () => {
    const r = pattern();
    $('#cyclePreview').textContent = r
      ? 'Цикл на ' +
        days(r.length) +
        '. ' +
        r
          .slice(0, 8)
          .map((id) => shift(id, draft)?.name || 'Отдых')
          .join(' → ') +
        (r.length > 8 ? ' …' : '')
      : 'Проверьте число дней. В цикле может быть до 366 дней.';
  };
  $('#form').oninput = preview;
  preview();
}
function preset(i) {
  const a = draft.shifts[0].id;
  if (i === 4 && draft.shifts.length === 1)
    draft.shifts.push({
      id: 's' + Date.now(),
      name: 'Ночная',
      start: '20:00',
      end: '08:00',
      color: 'indigo',
      open: 5,
      close: 5,
      alarms: [],
    });
  draft.cycle = [
    [a, a, '', ''],
    [a, a, a, a, a, '', ''],
    [a, '', '', ''],
    [a, a, a, '', '', ''],
    [a, draft.shifts[1]?.id, '', ''],
  ][i];
  render();
}

const offsetName = (n) => ['Накануне', 'В день смены', 'На следующий день'][n + 1];
const leadText = (m) => (m === 0 ? 'в момент события' : 'за ' + m + ' мин');
function reminder(s, i, kind) {
  const m = s[kind],
    title = kind === 'open' ? 'Открыть смену' : 'Закрыть смену';
  return `<div class="line reminder">${toggle('data-lead="' + i + ':' + kind + '"', m >= 0, title)}<span class="grow">${title}</span>
 ${m >= 0 ? `<span class="row lead">за <input type="number" min="0" max="${kind === 'open' ? 1440 : duration(s) - 1}" data-mins="${i}:${kind}" value="${m}" aria-label="Минут до события"> мин</span>` : '<small>Отключено</small>'}</div>`;
}
function notifications() {
  return (
    pageTitle('Уведомления', 'Для каждого вида смены можно задать своё время.', saveButtons()) +
    `
 <div class="editor alerts"><div class="stack"><section class="panel block">
 <div class="line"><h2>Все уведомления</h2>${toggle('id="enabled"', draft.enabled, 'Все уведомления')}</div>
 <p>${draft.enabled ? 'Напоминания и будильники активны.' : 'Сейчас уведомления отключены. Включите их и сохраните настройки.'}</p>
 <div class="hint">${icon('info')}${window.browserPreview ? 'В браузерном демо окно появится внутри открытой страницы. В Windows напоминания работают и в трее.' : 'Окно можно закрыть крестиком. Программа продолжит работу в трее. Полный выход — через меню значка «Смена».'}</div>
 </section>
 ${draft.shifts
   .map(
     (
       s,
       i,
     ) => `<section class="panel block"><div class="row"><span class="tile ${s.color}">${icon(symbol(s), 23)}</span><div><h2>${esc(s.name)}</h2><p>${range(s)}${isNight(s) ? ' (+1)' : ''}</p></div></div>
 ${reminder(s, i, 'open')}${reminder(s, i, 'close')}
 <div class="line alarm-head"><h3>Будильники смены</h3>${action('addAlarm:' + i, 'Добавить', 'plus', 'link')}</div>
 ${
   s.alarms
     .map(
       (
         a,
         j,
       ) => `<div class="row alarm"><input type="time" required data-time="${i}:${j}" value="${a.time}" aria-label="Время будильника">
 <select data-offset="${i}:${j}" aria-label="День будильника">${options(
   [-1, 0, 1].map((n) => [n, offsetName(n)]),
   a.offset,
 )}</select>${ib('delAlarm:' + i + ':' + j, 'Удалить будильник', 'trash', 'delete')}</div>`,
     )
     .join('') || '<p>Задачи с текстом и временем добавляются в разделе «Дежурства».</p>'
 }
 </section>`,
   )
   .join('')}</div>
 <div class="stack"><section class="panel block"><h2>Всплывающее окно</h2>
 <label class="field">Положение на экране<select id="position">${options(
   [
     ['br', 'Справа внизу'],
     ['bl', 'Слева внизу'],
     ['tr', 'Справа вверху'],
     ['tl', 'Слева вверху'],
     ['center', 'По центру'],
   ],
   draft.position,
 )}</select></label>
 <div class="monitor"><div class="screen"><div class="sample ${draft.position}">${icon('bell', 17)}<div><b></b><i></i></div></div></div></div>
 <label class="field">Скрывать уведомление<select id="timeout">${options(
   [
     [10, 'Через 10 секунд'],
     [30, 'Через 30 секунд'],
     [60, 'Через минуту'],
     [300, 'Через 5 минут'],
     [0, 'Только по нажатию'],
   ],
   draft.timeout,
 )}</select></label>
 <label class="field">Звук<select id="sound">${options(
   [
     ['beep', 'Системный сигнал'],
     ['mute', 'Без звука'],
     ['file', 'Свой файл'],
   ],
   draft.sound,
 )}</select></label>
 ${draft.sound === 'file' ? `<label class="file">${icon('volume')}${esc(draft.file || 'Выберите MP3 или WAV')}<input type="file" id="soundFile" accept=".wav,.mp3,audio/mpeg,audio/wav"></label><p>До 12 МБ. Файл копируется в профиль.</p>` : ''}
 ${action('test', 'Проверить уведомление', 'play', 'btn wide')}</section>
 <div class="hint">${icon('clock')} Если запустить приложение во время смены, оно напомнит проверить открытие. В конце смены приоритет получит напоминание о закрытии. Значение 0 означает точное время события.</div></div></div>`
  );
}
function leaves() {
  const rows = cfg.leaves
    .map((l, i) => ({ ...l, i }))
    .sort((a, b) => (a.to < view.today) - (b.to < view.today) || a.from.localeCompare(b.from));
  return (
    pageTitle(
      'Отпуска',
      'Начальная и конечная даты включены в отпуск.',
      action('leave:new', 'Добавить отпуск', 'plus', 'btn primary'),
    ) +
    `
 <div class="editor leave-page"><section class="panel block"><h2>Все периоды</h2>
 ${
   rows
     .map(
       (
         l,
       ) => `<div class="line item"><span class="tile ${l.name ? 'amber' : 'vac'}">${icon(l.name ? 'people' : 'beach', 23)}</span>
 <div class="grow"><h3>${esc(l.name || 'Мой отпуск')}</h3><p>${fullDate(l.from)} — ${fullDate(l.to)} ${l.to < view.today ? ' · Завершён' : ''}</p></div>
 ${ib('editLeave:' + l.i, 'Изменить отпуск', 'edit')}${ib('deleteLeave:' + l.i, 'Удалить отпуск', 'trash', 'delete')}</div>`,
     )
     .join('') ||
   `<div class="empty"><span class="tile vac">${icon('beach', 32)}</span><h3>Здесь появятся отпуска</h3><p>Отметьте свой отпуск или отсутствие коллеги.</p></div>`
 }
 </section><div class="stack"><section class="panel block">
 <div class="row vac">${icon('beach', 22)}<h3>Мой отпуск</h3></div><p>В календаре вместо смен появится отпуск. Будильники и напоминания отключатся. Цикл продолжится по плану.</p></section>
 <section class="panel block"><div class="row amber">${icon('bolt', 19)}<h3>Отпуск коллеги</h3></div><p>На рабочих днях появится молния. Нажмите на дату, чтобы посмотреть, кто отдыхает.</p></section></div></div>`
  );
}
function editLeave(index, date) {
  const existing = index != null,
    l = existing ? cfg.leaves[index] : { name: '', from: date || view.today, to: date || view.today };
  showDialog(
    existing ? 'Изменить отпуск' : 'Добавить отпуск',
    `
 <label class="field">Кто уходит в отпуск<select id="who">${options(
   [
     ['me', 'Я'],
     ['other', 'Коллега'],
   ],
   l.name ? 'other' : 'me',
 )}</select></label>
 <label class="field" id="colleague">Имя коллеги<input id="person" maxlength="60" placeholder="Например, Ирина" value="${esc(l.name)}"></label>
 <div class="two"><label class="field">С ${inputDate('from', l.from)}</label><label class="field">По ${inputDate('to', l.to)}</label></div>
 <p id="leaveHint"></p>`,
    existing ? 'Сохранить' : 'Добавить',
    async () => {
      const other = $('#who').value === 'other',
        name = other ? $('#person').value.trim() : '';
      if (other && !name) throw Error('Введите имя коллеги.');
      const value = { name, from: $('#from').value, to: $('#to').value };
      const next = structuredClone(cfg);
      if (existing) next.leaves[index] = value;
      else next.leaves.push(value);
      const prev = month;
      if (tab === 'calendar' && (value.to < month + '-01' || value.from.slice(0, 7) > month))
        month = value.from.slice(0, 7);
      try {
        await save(next, tab);
      } catch (e) {
        month = prev;
        throw e;
      }
    },
  );
  const update = () => {
    const other = $('#who').value === 'other';
    $('#colleague').hidden = !other;
    $('#leaveHint').textContent = other
      ? 'На рабочих днях появится значок повышенной нагрузки.'
      : 'Смены и уведомления за эти даты будут скрыты.';
  };
  $('#who').onchange = update;
  update();
  $('#from').onchange = () => {
    if ($('#from').value > $('#to').value) $('#to').value = $('#from').value;
  };
}
function help() {
  showDialog(
    'Смена · версия 0.2.0',
    `<p>В «Графике смен» укажите названия, часы и первый день цикла. Порядок повторяется в обе стороны от этой даты.</p>
 <p>В «Дежурствах» добавьте свои обязанности, выберите порядок и задайте текст и время задач. Тему можно переключить значком солнца или луны.</p>
 <p>В «Уведомлениях» включите общий переключатель, выберите время для каждой смены и нажмите «Сохранить».</p>
 <p>${window.browserPreview ? 'Это демо. Уведомления видны внутри страницы. Браузер может приостанавливать их в фоне. Данные хранятся отдельно от Windows-приложения.' : 'Закрытие окна сворачивает приложение в область уведомлений. Для полного выхода нажмите правой кнопкой на значок «Смена» и выберите «Выход». После перезагрузки запустите программу снова.'}</p>
 <p>Календарь использует местное время. При выключенном компьютере и в режиме сна сигналы не звучат.</p>${action('cancel', 'Понятно', '', 'btn primary wide')}`,
  );
}
function checkFields() {
  const invalid = app.querySelector(':invalid');
  if (invalid) {
    invalid.reportValidity();
    return false;
  }
  return true;
}
async function handle(a) {
  const [op, key, n] = a.split(':'),
    i = +key;
  if (busy) return;
  switch (op) {
    case 'nav':
      modal.close();
      if (tab === key) return;
      return askLeave(() => goTab(key));
    case 'theme':
      return switchTheme();
    case 'help':
      return help();
    case 'move':
      return changeMonth(i);
    case 'month':
      return picker(+month.slice(0, 4));
    case 'year':
      return picker(yearPicker + i);
    case 'pick':
      month = yearPicker + '-' + key;
      modal.close();
      return refresh();
    case 'today':
      month = iso(new Date()).slice(0, 7);
      return refresh();
    case 'day':
      return showDay(key);
    case 'cancel':
      modal.close();
      return;
    case 'discard':
      goTab('calendar');
      return;
    case 'save':
      if (checkFields()) return save();
      return;
    case 'leave':
      return editLeave(null, key === 'new' ? null : key);
    case 'editLeave':
      return editLeave(i);
    case 'deleteLeave':
      return showDialog(
        'Удалить отпуск?',
        `<p>${esc(cfg.leaves[i].name || 'Мой отпуск')} · ${short(cfg.leaves[i].from)} – ${short(cfg.leaves[i].to)}</p>`,
        'Удалить',
        () => {
          const c = structuredClone(cfg);
          c.leaves.splice(i, 1);
          return save(c, tab);
        },
        true,
      );
    case 'shift':
      return editShift(key);
    case 'removeShift':
      if (draft.shifts.length === 1) return toast('Оставьте хотя бы один вид смены.', true);
      return showDialog(
        'Удалить смену?',
        `<p>Дни смены «${esc(draft.shifts[i].name)}» станут выходными. Её будильники будут удалены.</p>`,
        'Удалить',
        () => {
          const [s] = draft.shifts.splice(i, 1);
          delete draft.dutyMap[s.id];
          draft.cycle = draft.cycle.map((id) => (id === s.id ? '' : id));
          modal.close();
          render();
        },
        true,
      );
    case 'build':
      return buildCycle();
    case 'preset':
      return preset(i);
    case 'empty':
      draft.cycle = [];
      break;
    case 'append':
      if (draft.cycle.length >= 366) return toast('Максимум 366 дней в цикле.', true);
      draft.cycle.push(key);
      break;
    case 'drop':
      draft.cycle.splice(i, 1);
      break;
    case 'addAlarm':
      if (draft.shifts[i].alarms.length >= 12) return toast('Максимум 12 будильников на смену.', true);
      draft.shifts[i].alarms.push({ time: '07:00', offset: 0 });
      break;
    case 'delAlarm':
      draft.shifts[i].alarms.splice(+n, 1);
      break;
    case 'test':
      if (checkFields()) await call('test', JSON.stringify({ config: draft, audio }));
      return;
    default:
      return handleDuty(op, key, n);
  }
  render();
}
document.addEventListener(
  'click',
  guard((e) => {
    const button = e.target.closest('button[data-a]');
    if (button) return handle(button.dataset.a);
  }),
);
app.addEventListener('input', (e) => {
  const el = e.target,
    v = el.value;
  if (el.id === 'anchor') draft.anchor = v;
  if (el.id === 'dutyStart') draft.dutyStart = v;
  for (const k of ['mins', 'time', 'offset']) {
    if (el.dataset[k] == null) continue;
    const [i, j] = el.dataset[k].split(':'),
      s = draft.shifts[+i];
    if (k === 'mins') s[j] = +v;
    else s.alarms[+j][k] = k === 'offset' ? +v : v;
  }
});
app.addEventListener(
  'change',
  guard(async (e) => {
    const el = e.target,
      v = el.value;
    if (el.dataset.map != null) {
      if (v) draft.dutyMap[el.dataset.map] = v;
      else delete draft.dutyMap[el.dataset.map];
    } else if (el.dataset.task != null) {
      currentDuty().tasks[+el.dataset.task].enabled = el.checked;
      return;
    } else if (el.dataset.step != null) draft.cycle[+el.dataset.step] = v;
    else if (el.dataset.lead) {
      const [i, k] = el.dataset.lead.split(':'),
        s = draft.shifts[+i];
      s[k] = el.checked ? (k === 'close' ? Math.min(duration(s) - 1, 5) : 5) : -1;
    } else if (['enabled', 'position', 'sound', 'timeout'].includes(el.id)) {
      draft[el.id] = el.id === 'enabled' ? el.checked : el.id === 'timeout' ? +v : v;
    } else if (el.id === 'soundFile') {
      const f = el.files[0];
      if (!f) return;
      if (!/\.(mp3|wav)$/i.test(f.name) || f.size > 12 * 1024 * 1024 || !f.size)
        throw Error('Выберите непустой MP3 или WAV до 12 МБ.');
      const current = draft;
      const data = await new Promise((ok, fail) => {
        const reader = new FileReader();
        reader.onload = () => ok(reader.result);
        reader.onerror = () => fail(Error('Не удалось прочитать файл.'));
        reader.readAsDataURL(f);
      });
      if (current !== draft) return;
      draft.file = f.name;
      audio = data.split(',')[1];
    } else return;
    render();
  }),
);
window.startApp = guard(async () => {
  cfg = await call('load');
  draft = structuredClone(cfg);
  await refresh();
  setInterval(
    guard(async () => {
      const now = new Date(),
        key = iso(now) + ' ' + now.getHours() + ':' + now.getMinutes();
      if (lastMinute === key || modal.open) return;
      lastMinute = key;
      if (view.today !== iso(now) && month === view.today.slice(0, 7)) month = iso(now).slice(0, 7);
      await refresh();
    }),
    5000,
  );
});
