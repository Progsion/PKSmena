let alertPanel = 'shift',
  shiftIndex = 0,
  monitors = [];
function repeatOptions(c) {
  return [
    ['once', 'Только в эту дату'],
    ['rest', 'Каждый выходной по графику'],
    ['daily', 'Каждый день'],
    ...c.shifts.map((s) => ['shift:' + s.id, 'В дни смены «' + s.name + '»']),
  ];
}
function personalRow(a, i, editable = true, button = '') {
  const rule = a.repeat === 'shift' ? 'shift:' + a.shift : a.repeat;
  const c = editable ? draft : cfg;
  const subtitle = a.repeat === 'once' ? fullDate(a.from) : repeatOptions(c).find((x) => x[0] === rule)?.[1];
  return `<div class="line personal-row">${button}
 <button type="button" class="row grow" data-a="alarmEdit:${i}" title="Изменить будильник"><b>${a.time}</b><span class="grow">${esc(a.text)}<small>${esc(subtitle)}</small></span></button>
 ${editable ? toggle('data-personal="' + i + '"', a.enabled, 'Будильник ' + a.text) : ''}${ib('alarmDel:' + i, 'Удалить будильник', 'trash', 'delete')}
 </div>`;
}
async function commitAlarm(c) {
  if (tab === 'calendar') return save(c);
  draft = c;
  modal.close();
  render();
}
function editPersonal(date, index = null) {
  const c = structuredClone(tab === 'calendar' ? cfg : draft);
  const old = c.personal[index];
  const now = new Date(),
    next = new Date(now.getTime() + 3600000);
  const from = date || iso(next);
  const time = from === iso(now) || !date ? pad(next.getHours()) + ':' + pad(next.getMinutes()) : '18:00';
  const a = old || {
    id: dutyKey(),
    text: '',
    from,
    time: from === iso(now) && iso(next) !== from ? '23:59' : time,
    repeat: 'once',
    shift: '',
    enabled: true,
  };
  const mode = a.repeat === 'shift' ? 'shift:' + a.shift : a.repeat;
  showDialog(
    old ? 'Изменить будильник' : 'Новый будильник',
    `
 <label class="field">О чём напомнить<input required maxlength="120" type="text" id="personalText" placeholder="Например, сегодня вечером смена" value="${esc(a.text)}"></label>
 <div class="two"><label class="field"><span id="alarmDateLabel">Дата</span>${inputDate('personalDate', a.from)}</label>
 <label class="field">Время<input required id="personalTime" type="time" value="${a.time}"></label></div>
 <label class="field">Повтор<select id="personalRepeat">${options(repeatOptions(c), mode)}</select></label>
 <div class="line">Будильник включён ${toggle('id="personalEnabled"', a.enabled, 'Будильник включён')}</div>
 ${!c.enabled ? `<div class="line master-alarm">Включить сигналы смен и будильники ${toggle('id="alarmEnableAll"', false, 'Включить сигналы смен и будильники')}</div><p id="masterHint">Сигналы смен и будильники выключены.</p>` : ''}
 <p id="personalHint"></p>`,
    tab === 'calendar' ? 'Сохранить' : 'Готово',
    async () => {
      const text = $('#personalText').value.trim(),
        from = $('#personalDate').value,
        time = $('#personalTime').value;
      const [repeat, shiftId = ''] = $('#personalRepeat').value.split(':');
      if (!text) throw Error('Введите текст напоминания.');
      if (repeat === 'once' && $('#personalEnabled').checked) {
        const now = new Date();
        if (from + 'T' + time < iso(now) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes()))
          throw Error('Это время уже прошло. Укажите будущую дату и время.');
        if (c.leaves.some((l) => !l.name && l.from <= from && l.to >= from))
          throw Error('На эту дату назначен личный отпуск. Выберите другую дату.');
      }
      const entry = {
        id: a.id,
        from,
        time,
        text,
        repeat,
        shift: shiftId,
        enabled: $('#personalEnabled').checked,
      };
      if (old) c.personal[index] = entry;
      else c.personal.push(entry);
      if ($('#alarmEnableAll')?.checked) c.enabled = true;
      await commitAlarm(c);
      if (tab === 'calendar' && !c.enabled && entry.enabled)
        toast('Будильник сохранён. Включите «Смены и будильники».');
    },
  );
  const update = () => {
    const rule = $('#personalRepeat').value;
    $('#alarmDateLabel').textContent = rule === 'once' ? 'Дата' : 'Начиная с';
    $('#personalHint').textContent =
      rule === 'rest'
        ? 'Сигнал прозвучит в дни без назначенной смены. Личный отпуск пропускается.'
        : rule.startsWith('shift:')
          ? 'Сигнал прозвучит в дату начала смены. Можно выбрать время до её начала.'
          : 'Не зависит от часов работы. В личном отпуске сигналы отключены.';
  };
  if ($('#alarmEnableAll'))
    $('#alarmEnableAll').onchange = (e) => {
      $('#masterHint').textContent = e.target.checked
        ? 'После сохранения включатся и сигналы смен.'
        : 'Сигналы смен и будильники выключены.';
    };
  $('#personalRepeat').onchange = update;
  update();
  $('#personalText').focus();
}
function removePersonal(index) {
  const c = structuredClone(tab === 'calendar' ? cfg : draft),
    a = c.personal[index];
  showDialog(
    'Удалить будильник?',
    `<p>${a.time} · ${esc(a.text)}</p>${a.repeat === 'once' ? '' : '<p>Все повторы этого будильника будут удалены.</p>'}`,
    'Удалить',
    () => {
      c.personal.splice(index, 1);
      return commitAlarm(c);
    },
    true,
  );
}
function monitorOptions() {
  if (monitors.length < 2) return '';
  const found = monitors.some((m) => m.id === draft.monitor);
  const pairs = [['', 'Основной экран'], ...monitors.map((m) => [m.id, m.label])];
  return `<label class="field">Монитор<select id="monitorSelect">${options(pairs, found ? draft.monitor : '')}</select></label>
 ${draft.monitor && !found ? '<small>Выбранный экран отключён. Используется основной.</small>' : ''}`;
}
async function updateMonitors() {
  const items = await call('monitors');
  if (JSON.stringify(items) === JSON.stringify(monitors)) return;
  monitors = items;
  if (tab === 'bell' && $('#monitorOptions')) $('#monitorOptions').innerHTML = monitorOptions();
}
function shiftAlarms() {
  shiftIndex = Math.min(draft.shifts.length - 1, shiftIndex);
  const i = shiftIndex,
    s = draft.shifts[i];
  return `<div class="field"><label for="alarmShift">Вид смены</label>
 <select id="alarmShift">${options(
   draft.shifts.map((s, i) => [i, s.name + ' · ' + range(s)]),
   i,
 )}</select></div>
 ${reminder(s, i, 'open')}${reminder(s, i, 'close')}
 <div class="line alarm-head"><h3>Будильники смены</h3>${action('addAlarm:' + i, 'Добавить', 'plus', 'link')}</div>
 <div class="alarm-items">${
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
     .join('') || '<p>Напоминания для конкретных задач можно настроить в разделе «Дежурства».</p>'
 }</div>
 <div class="hint">${icon('clock')}При позднем запуске приложение напомнит проверить открытие или закрытие текущей смены.</div>`;
}
function personalPanel() {
  const rows = draft.personal
    .map((a, i) => ({ a, i }))
    .sort(
      (l, r) =>
        Number(l.a.repeat === 'once' && l.a.from < view.today) -
          Number(r.a.repeat === 'once' && r.a.from < view.today) ||
        l.a.from.localeCompare(r.a.from) ||
        l.a.time.localeCompare(r.a.time),
    );
  return `<div class="line alarm-head"><h3>Мои будильники</h3>${action('personal:new', 'Добавить', 'plus', 'link')}</div>
 <div class="personal-list">${rows.map(({ a, i }) => personalRow(a, i)).join('') || `<div class="no-tasks">${icon('alarm', 35)}<h3>Пока нет будильников</h3><p>Создайте разовый сигнал или выберите повтор по выходным, каждый день или в дни конкретной смены.</p></div>`}</div>`;
}
let settingsPanel = 'popup';
function startupHint() {
  return draft.autoStart && !draft.enabled
    ? 'Для будильников включите «Смены и будильники».'
    : 'При входе в систему приложение запустится в трее.';
}
function startupRow() {
  return `<div class="line startup-row">
 <div class="row"><span class="startup-icon">${icon('startup', 21)}</span><div><h2>Автозапуск с Windows</h2><p id="startupHint">${startupHint()}</p></div></div>
 ${toggle('id="autoStart"', draft.autoStart, 'Автозапуск с Windows в трее')}</div>`;
}
function soundControls(alarm) {
  const mode = alarm ? 'alarmSound' : 'sound',
    name = alarm ? 'alarmFile' : 'file',
    level = alarm ? 'alarmVolume' : 'volume';
  const title = alarm ? 'Будильники' : 'Уведомления';
  const muted = draft[mode] === 'mute',
    custom = draft[mode] === 'file';
  const description = alarm
    ? 'Будильники смен, задачи и отдельные сигналы'
    : 'Открытие и закрытие смены, регулярный повтор';
  return `<section class="tone-group" aria-label="${title}">
 <div class="line"><h3>${icon(alarm ? 'alarm' : 'bell', 19)}${title}</h3>
 ${action(alarm ? 'test:alarm' : 'test', 'Проверить', 'play', 'btn compact')}</div>
 <p>${description}</p>
 <div class="tone-mode ${custom ? 'custom-mode' : ''}">
 <select id="${mode}" aria-label="Звук · ${title}">${options(
   [
     ['beep', 'Системный звук Windows'],
     ['tone', 'Встроенный сигнал'],
     ['mute', 'Без звука'],
     ['file', 'Свой файл'],
   ],
   draft[mode],
 )}</select>
 ${custom ? `<label class="file" title="${esc(draft[name] || 'Выберите MP3 или WAV до 12 МБ')}">${icon('volume', 17)}<span class="truncate">${esc(draft[name] || 'Выбрать MP3 / WAV')}</span><input type="file" id="${mode}File" accept=".wav,.mp3,audio/mpeg,audio/wav" aria-label="Выбрать MP3 или WAV для группы «${title}»"></label>` : ''}</div>
 <label class="volume-row ${muted ? 'muted' : ''}"><span>Громкость</span><input type="range" min="0" max="100" step="1" id="${level}" value="${draft[level]}" aria-label="Громкость · ${title}" ${muted ? 'disabled' : ''}>
 <output id="${level}Value">${muted ? 'Выкл.' : draft[level] + '%'}</output></label></section>`;
}
function notifications() {
  return (
    pageTitle('Уведомления', 'Настройте напоминания, звук и запуск вместе с Windows.', saveButtons()) +
    `
 <div class="editor alerts">
 <section class="panel block alert-list">
 <div class="line"><h2>Смены и будильники</h2>${toggle('id="enabled"', draft.enabled, 'Смены и будильники')}</div>
 <p>${draft.enabled ? 'Напоминания и будильники включены.' : 'Сигналы смен и будильники выключены.'}</p>
 <div class="segments">${[
   ['shift', 'Для смен'],
   ['personal', 'Отдельные будильники'],
 ]
   .map(([key, title]) =>
     action('alertPanel:' + key, title, '', 'segment', `aria-pressed="${alertPanel === key}"`),
   )
   .join('')}</div>
 ${alertPanel === 'shift' ? shiftAlarms() : personalPanel()}
 </section>
 <section class="panel block pop-settings">${startupRow()}
 <div class="segments setting-tabs">${[
   ['popup', 'Окно', 'tune'],
   ['sounds', 'Звуки', 'volume'],
   ['interval', 'Повтор', 'clock'],
 ]
   .map(([key, title, icon]) =>
     action('settingsPanel:' + key, title, icon, 'segment', `aria-pressed="${settingsPanel === key}"`),
   )
   .join('')}</div>
 ${settingsPanel === 'popup' ? popupSettings() : settingsPanel === 'interval' ? intervalPanel() : soundControls(false) + soundControls(true)}
 </section></div>`
  );
}
function popupSettings() {
  return `<div class="line"><h3>Всплывающее окно</h3>${action('test', 'Проверить', 'play', 'btn compact')}</div>
 <div class="monitor"><div class="screen"><div class="sample ${draft.position}" style="opacity:${1 - draft.transparency / 100}">${icon('bell', 17)}<div><b></b><i></i></div></div></div></div>
 <div id="monitorOptions">${monitorOptions()}</div>
 <div class="two"><label class="field">Положение<select id="position">${options(
   [
     ['br', 'Справа внизу'],
     ['bl', 'Слева внизу'],
     ['tr', 'Справа вверху'],
     ['tl', 'Слева вверху'],
     ['center', 'По центру'],
   ],
   draft.position,
 )}</select></label>
 <label class="field">Скрывать<select id="timeout">${options(
   [
     [10, 'Через 10 секунд'],
     [30, 'Через 30 секунд'],
     [60, 'Через минуту'],
     [300, 'Через 5 минут'],
     [0, 'По нажатию'],
   ],
   draft.timeout,
 )}</select></label></div>
 <label class="field alpha"><span class="line">Прозрачность <output id="alphaValue">${draft.transparency}%</output></span>
 <input id="transparency" type="range" min="0" max="80" step="1" value="${draft.transparency}" aria-label="Прозрачность уведомления"></label>
`;
}

function intervalPanel() {
  const r = draft.interval;
  return `<section class="interval-panel">
 <div class="line"><h3>Регулярное напоминание</h3>${toggle('id="intervalEnabled"', r.enabled, 'Регулярное напоминание')}</div>
 <label class="field">Текст уведомления<input id="intervalText" data-interval="text" type="text" required maxlength="120" pattern=".*\\S.*" value="${esc(r.text)}"></label>
 <div class="two interval-options">
 <label class="field">Интервал, мин<input id="intervalMinutes" type="number" min="1" max="1440" step="1" data-interval="minutes" value="${r.minutes}" required></label>
 <label class="field">Когда напоминать<select id="intervalScope">${options(
   [
     ['any', 'В любое время'],
     ['shift', 'Только на смене'],
     ['hours', 'В заданные часы'],
   ],
   r.scope,
 )}</select></label></div>
 <fieldset class="two" id="intervalHours" ${r.scope === 'hours' ? '' : 'hidden disabled'}>
 <label class="field">С<input type="time" data-interval="from" required value="${esc(r.from)}"></label>
 <label class="field">До<input type="time" data-interval="to" required value="${esc(r.to)}"></label></fieldset>
 <p>Отсчёт начинается при включении. В личном отпуске повтор приостанавливается.</p>
 <div class="line"><small>Звук из группы «Уведомления»</small>${action('test:interval', 'Проверить', 'play', 'btn compact')}</div>
 </section>`;
}
