let agendaPage = 0;
function findDay(date) {
  return view.days.find((d) => d.date === date) || view.upcoming.find((d) => d.date === date);
}
function dayCell(d) {
  const s = shift(d.id),
    today = d.date === view.today,
    outside = !d.date.startsWith(month);
  const load = s && d.absent.length,
    cls = d.vacation ? 'vac' : s ? shade(s.color) : 'off';
  const name = d.vacation ? 'Отпуск' : s ? s.name : 'Выходной';
  const marked = [...d.checks.filter((t) => t.enabled), ...d.personal];
  const allDone = marked.length && marked.every((t) => t.done);
  const hint = [
    fullDate(d.date),
    name,
    s ? range(s) + (isNight(s) ? ' (+1)' : '') : '',
    dutyFor(d)?.name,
    load ? 'Повышенная нагрузка. В отпуске — ' + d.absent.join(', ') : '',
    ...d.personal.map(({ index: j }) => cfg.personal[j].time + ' ' + cfg.personal[j].text),
    allDone ? 'Все задачи выполнены' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return `<button data-a="day:${d.date}" class="cell ${cls} ${outside ? 'outside' : ''} ${today ? 'today' : ''}" title="${esc(hint)}" aria-label="${esc(hint)}" ${today ? 'aria-current="date"' : ''}>
 <span class="date-row"><span class="number">${Number(d.date.slice(-2))}</span>
 <span class="day-icons">${allDone ? `<span class="checked">${icon('check', 14)}</span>` : ''}${d.personal.length ? icon('alarm', 15) : ''}${load ? `<span class="load">${icon('bolt', 14)}</span>` : ''}${s || d.vacation ? `<span class="day-symbol">${icon(d.vacation ? 'beach' : symbol(s), 17)}</span>` : ''}</span></span>
 <span class="slot ${cls}"><span class="slot-title"><span>${esc(name)}</span></span>
 ${s ? `<span class="slot-time">${range(s)}</span>` : ''}</span>${slotDuty(d)}</button>`;
}

function remaining(until, now = Date.now()) {
  const secs = Math.max(0, Math.ceil((until - now) / 1000));
  const d = Math.floor(secs / 86400);
  return (
    (d ? d + ' дн. ' : '') +
    [Math.floor(secs / 3600) % 24, Math.floor(secs / 60) % 60, secs % 60].map(pad).join(':')
  );
}
function hero() {
  const d = view.upcoming[view.active ? 1 : 0],
    s = d && shift(d.id);
  const tomorrow = dateOf(view.today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const when = d
    ? (d.date === view.today
        ? 'Сегодня'
        : d.date === iso(tomorrow)
          ? 'Завтра'
          : cap(fmt(d.date, { weekday: 'short' }))) +
      ', ' +
      fmt(d.date)
    : '';
  return `<section class="hero">${scenery(!s || isNight(s))}
 <div class="hero-content">
 <span class="kicker">${icon('clock', 15)} До следующей смены</span>
 <strong id="countdown" role="timer" aria-live="off">${s ? remaining(view.nextStart) : 'Нет смен'}</strong>
 ${
   s
     ? `<div class="hero-description"><h2 title="${esc(s.name)}">${esc(s.name)}</h2>
 <div class="hero-date">${when} · ${s.start}–${s.end}</div></div>`
     : ''
 }</div></section>`;
}
function monthText() {
  const [y, m] = month.split('-');
  return months[+m - 1] + ' ' + y;
}
function monthStats() {
  const list = view.days.filter((d) => d.date.startsWith(month)),
    work = list.filter((d) => d.id);
  const total = work.reduce((n, d) => n + duration(shift(d.id)), 0);
  const rest = list.filter((d) => !d.id && !d.vacation).length;
  return `<button class="panel totals" data-a="stats" title="Открыть подробную статистику">
 <span class="line"><strong>За ${months[Number(month.slice(5)) - 1].toLowerCase()}</strong>${icon('chart', 17)}</span>
 <span class="total-row">${[
   [work.length, 'Смены'],
   [(total / 60).toLocaleString('ru-RU', { maximumFractionDigits: 2 }), 'Часы'],
   [rest, 'Выходные'],
 ]
   .map(([n, s]) => `<span><b>${n}</b><small>${s}</small></span>`)
   .join('')}</span>
 </button>`;
}
function checkRow(d, t, index, short = false) {
  const title = t.done ? 'Отменить выполнение' : 'Выполнено';
  const label = title + ' · ' + t.text;
  return `<button type="button" class="check-row ${t.done ? 'done' : ''} ${short ? 'small-check' : ''}" data-a="complete:${d.date}:${index}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${t.done}">
 <span class="check-box">${icon('check', 14)}</span>
 <span class="check-text">${esc(t.text)}${!t.enabled ? '<small>Напоминание выключено</small>' : ''}</span>
 <b>${t.time}${t.offset === 1 ? ' +1' : t.offset === -1 ? ' −1' : ''}</b></button>`;
}
function shiftChecks(d) {
  const duty = dutyFor(d);
  if (!duty && !d.checks.length) return '';
  return `<section class="day-duty"><div class="line"><h3>${icon('duty')}${esc(duty?.name || 'Задачи смены')}</h3>
 ${duty ? ib('openDuty:' + duty.id, 'Настроить дежурство', 'edit') : ''}</div>
 ${d.checks.map((t, i) => checkRow(d, t, i)).join('') || '<p>На эту смену задач нет.</p>'}
 ${d.checks.length ? '<p>Отметьте выполненное, чтобы отменить сигнал только на эту смену. Повторное нажатие вернёт напоминание.</p>' : ''}
 ${d.checks.some((t) => t.offset) ? '<small>+1 — следующий день, −1 — накануне.</small>' : ''}</section>`;
}
function dayAlarms(d) {
  if (!d.personal.length) return '';
  return `<section class="day-duty day-alarms"><h3>Отдельные будильники</h3>${d.personal
    .map((item, i) => {
      const alarm = cfg.personal[item.index];
      const title =
        (item.done ? 'Вернуть сигнал' : 'Выполнено, отменить сигнал на эту дату') + ' · ' + alarm.text;
      const button = `<button type="button" class="check-row single-check ${item.done ? 'done' : ''}" data-a="completeAlarm:${d.date}:${i}" title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${item.done}"><span class="check-box">${icon('check', 14)}</span></button>`;
      return personalRow(alarm, item.index, false, button);
    })
    .join('')}<p>Галочка отменяет сигнал только на эту дату.</p></section>`;
}
async function completeOne(date, index, personal = false) {
  const d = findDay(date),
    t = d?.[personal ? 'personal' : 'checks'][index];
  if (!t) return;
  const inDialog = modal.open;
  const scroll = modal.scrollTop;
  busy = true;
  try {
    cfg.completed = await call('complete', JSON.stringify({ key: t.key, done: !t.done }));
    draft.completed = structuredClone(cfg.completed);
    for (const item of [...view.days, ...view.upcoming]) {
      if (item.date !== date) continue;
      for (const c of [...item.checks, ...item.personal]) c.done = !!cfg.completed[c.key];
    }
    const i = view.days.findIndex((day) => day.date === date);
    const el = app.querySelector('[data-a="day:' + date + '"]');
    if (el && i >= 0) el.outerHTML = dayCell(view.days[i]);
    if ($('.agenda')) $('.agenda').outerHTML = agenda();
    if (inDialog && modal.open) {
      const list = modal.querySelector(personal ? '.day-alarms' : '.day-duty');
      if (list) list.outerHTML = personal ? dayAlarms(d) : shiftChecks(d);
      modal.scrollTop = scroll;
      modal
        .querySelector(
          '[data-a="' + (personal ? 'completeAlarm' : 'complete') + ':' + date + ':' + index + '"]',
        )
        ?.focus({ preventScroll: true });
    } else toast(cfg.completed[t.key] ? 'Выполнено. Сигнал на эту смену отменён.' : 'Отметка снята');
  } finally {
    busy = false;
  }
}
function agenda() {
  const d = view.upcoming[0],
    duty = dutyFor(d);
  const entries = (d?.checks || []).map((t, i) => ({ t, i })).filter(({ t }) => t.enabled);
  const total = entries.length;
  const max = innerWidth <= 740 || innerHeight < 600 ? 1 : innerHeight < 740 ? 2 : innerHeight < 900 ? 3 : 4;
  const pages = Math.ceil(total / max);
  agendaPage = Math.max(0, Math.min(agendaPage, pages - 1));
  const header = view.active ? 'Текущая смена' : 'Ближайшие задачи';
  const suffix = duty?.name || shift(d?.id)?.name;
  const content = total
    ? entries
        .slice(agendaPage * max, (agendaPage + 1) * max)
        .map(({ t, i }) => checkRow(d, t, i, true))
        .join('')
    : `<div class="agenda-empty">${icon('duty', 24)}<span>Нет задач на смену</span>${action(duty ? 'openDuty:' + duty.id : 'nav:duty', duty ? 'Настроить задачи' : 'Добавить дежурство', '', 'link')}</div>`;
  return `<section class="panel agenda">
 <div class="line"><h3>${header}</h3>${d ? ib('day:' + d.date, 'Открыть смену', 'arrow') : ''}</div>
 ${d ? `<div class="agenda-sub truncate" title="${esc(suffix)}">${esc(suffix)} · ${short(d.date)}${total ? ' · ' + entries.filter((e) => e.t.done).length + ' из ' + total : ''}</div>` : ''}
 <div class="agenda-tasks">${content}</div>
 ${pages > 1 ? `<div class="pager row">${ib('agenda:-1', 'Предыдущие задачи', 'prev')}<small>${agendaPage + 1} / ${pages}</small>${ib('agenda:1', 'Следующие задачи', 'next')}</div>` : ''}
 </section>`;
}
function calendar() {
  return `<div class="line pagehead">
 <div class="row heading">${action('month', `<span id="monthLabel">${monthText()}</span>` + icon('down', 19), '', 'month')}
 <div class="row steps">${ib('move:-1', 'Предыдущий месяц', 'prev')}${ib('move:1', 'Следующий месяц', 'next')}</div>
 ${action('today', 'Сегодня')}</div>
 <div class="row commands">${action('personal:new', 'Будильник', 'plus', 'btn primary', 'title="Будильник" aria-label="Будильник"')}
 <div class="interval-quick">
 ${action('openInterval', '<span>Раз в ' + cfg.interval.minutes + ' мин</span>', 'bell', 'interval-link', 'title="Настроить повтор" aria-label="Настроить повтор каждые ' + cfg.interval.minutes + ' мин"')}
 ${toggle('id="quickInterval"', cfg.interval.enabled, 'Регулярное напоминание каждые ' + cfg.interval.minutes + ' мин')}</div></div></div>
 <div id="calendarBody">${calendarBody()}</div>`;
}
function monthDays() {
  return `<div class="days" style="--weeks:${view.days.length / 7}">${view.days.map(dayCell).join('')}</div>`;
}
function calendarBody() {
  return `<div class="dashboard"><div class="calendar-col">
 <section class="panel grid ${cfg.duties.length ? 'has-duties' : ''}" style="${frameVars(cfg.todayColor)}">
 <div class="week">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => '<span>' + d + '</span>').join('')}</div>
 <div class="month-viewport">${monthDays()}</div></section>
 <div class="legend"><span>${icon('alarm', 15)} Будильник</span><span>${icon('bolt', 14)} Повышенная нагрузка</span><span class="vac">${icon('beach', 16)} Отпуск</span><span>${icon('moon', 15)} Ночная смена</span></div>
 </div><aside>${hero()}${agenda()}${monthStats()}</aside></div>`;
}
function showDay(date) {
  const d = findDay(date);
  if (!d) return;
  const s = shift(d.id);
  const msg = d.vacation
    ? 'Личный отпуск. Смен и уведомлений нет.'
    : s
      ? range(s) + (isNight(s) ? ' · до следующего дня' : '') + ' · ' + hours(duration(s))
      : 'День отдыха по графику';
  showDialog(
    fullDate(date),
    `<p>${cap(fmt(date, { weekday: 'long' }))}</p>
 <div class="detail ${s ? shade(s.color) : d.vacation ? 'vac' : 'off'}">${icon(d.vacation ? 'beach' : symbol(s), 25)}
 <div><h3>${esc(s ? s.name : d.vacation ? 'Отпуск' : 'Выходной')}</h3>${msg}</div></div>
 ${shiftChecks(d)}
 ${dayAlarms(d)}
 ${d.absent.length ? `<p>${s ? '<strong>Повышенная нагрузка</strong><br>' : ''}В отпуске — ${esc(d.absent.join(', '))}</p>` : ''}
 ${s ? `<p>${cfg.enabled ? 'Сигналы смен включены' : 'Сигналы смен выключены'}<br>${s.open >= 0 ? 'Открытие · ' + leadText(s.open) : 'Открытие отключено'}<br>${s.close >= 0 ? 'Закрытие · ' + leadText(s.close) : 'Закрытие отключено'}</p>` : ''}
 <div class="row wrap">${!d.vacation ? action('personal:' + date, 'Будильник', 'plus', 'btn primary') : ''}${action('leave:' + date, 'Отпуск', 'beach')}${ib('nav:bell', 'Настройки уведомлений', 'tune')}</div>`,
  );
}

// One mouse detent changes one month. Accumulate smaller trackpad movements
// and ignore their trailing momentum until the gesture ends.
let wheelDistance = 0,
  wheelTime = 0,
  wheelMoved = false;
app.addEventListener(
  'wheel',
  (e) => {
    if (
      tab !== 'calendar' ||
      modal.open ||
      busy ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey ||
      !e.target.closest('.calendar-col') ||
      Math.abs(e.deltaY) <= Math.abs(e.deltaX)
    )
      return;
    e.preventDefault();
    const gap = e.timeStamp - wheelTime;
    const direction = Math.sign(e.deltaY);
    if (gap > 160 || Math.sign(wheelDistance) !== direction) {
      wheelDistance = 0;
      wheelMoved = false;
    }
    wheelTime = e.timeStamp;
    const notch = e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || Math.abs(e.deltaY) >= 80;
    if (wheelMoved && (!notch || gap < 55)) return;
    wheelDistance += e.deltaY;
    if (!notch && Math.abs(wheelDistance) < 40) return;
    wheelMoved = true;
    guard(scrollMonth)(direction);
  },
  { passive: false },
);

// Move the two grids together. The weekday labels and the sidebar stay mounted.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
let slide = null,
  pendingWheel = 0,
  scrolling = false;
async function slideMonth(direction) {
  const panel = $('.month-viewport');
  if (slide) slide.finish();
  panel.querySelector('[inert]')?.remove();
  if (lessMotion.matches) {
    panel.innerHTML = monthDays();
    return;
  }
  const old = panel.firstElementChild;
  old.inert = true;
  old.setAttribute('aria-hidden', 'true');
  panel.insertAdjacentHTML('afterbegin', monthDays());
  const incoming = panel.firstElementChild;
  const settings = { duration: 320, easing: 'cubic-bezier(.22,.74,.24,1)' };
  const offset = (step) => 'translateY(calc(' + step * 100 + '% + ' + step * 9 + 'px))';
  const outgoing = old.animate([{ transform: 'none' }, { transform: offset(-direction) }], settings);
  const active = incoming.animate([{ transform: offset(direction) }, { transform: 'none' }], settings);
  slide = active;
  try {
    await active.finished;
  } finally {
    old.remove();
    outgoing.cancel();
    if (slide === active) slide = null;
  }
}

// Keep at most one more wheel step in flight during a fast scroll.
async function scrollMonth(direction) {
  if (scrolling) {
    pendingWheel = direction;
    return;
  }
  scrolling = true;
  try {
    do {
      pendingWheel = 0;
      await changeMonth(direction);
      direction = pendingWheel;
    } while (direction && tab === 'calendar' && !modal.open && !busy);
  } finally {
    scrolling = false;
    pendingWheel = 0;
  }
}
let glowTimer;
async function highlightToday() {
  pendingWheel = 0;
  const now = iso(new Date());
  month = now.slice(0, 7);
  if ($('#calendarBody').dataset.month !== month || view.today !== now) await refresh();
  else if (slide) await slide.finished;
  if (tab !== 'calendar' || month !== now.slice(0, 7)) return;
  const cell = $('.days:not([inert]) .today');
  if (!cell) return;
  // Restart on every click, including when today was already in view.
  cell.classList.remove('locate');
  void cell.offsetWidth;
  cell.classList.add('locate');
  clearTimeout(glowTimer);
  glowTimer = setTimeout(() => cell.classList.remove('locate'), 1600);
}
