// The Go plan supplies the duty and actual task occurrences per date.
// This editor owns only the current draft and selection.
let selectedDuty = '';
const dutyFor = (day) => day && cfg.duties.find((d) => d.id === day.duty);
const dutyKey = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const newDuty = (name) => ({ id: dutyKey(), name, tasks: [] });
function currentDuty() {
  return draft.duties.find((d) => d.id === selectedDuty) || draft.duties[0];
}
function slotDuty(d) {
  const duty = dutyFor(d);
  if (!duty) return '';
  return `<span class="slot-duty">${icon('duty', 14)}<span class="truncate">${esc(duty.name)}</span></span>`;
}
function dutyDetail(d) {
  const duty = dutyFor(d);
  if (!duty) return '';
  return `<section class="day-duty"><div class="line"><h3>${icon('duty')} ${esc(duty.name)}</h3>
 ${ib('openDuty:' + duty.id, 'Настроить дежурство', 'edit')}</div>
 ${d.tasks.map((t) => `<div class="row brief-task"><b>${t.time}${t.nextDay ? ' +1' : ''}</b><span class="grow">${esc(t.text)}</span>${!t.enabled ? '<small>Выкл.</small>' : ''}</div>`).join('') || '<p>На эту смену задач нет.</p>'}
 ${d.tasks.some((t) => t.nextDay) ? '<small>+1 означает следующий календарный день.</small>' : ''}</section>`;
}
function upcomingDuty() {
  const d = view.upcoming[0],
    duty = dutyFor(d);
  if (!duty) return '';
  const tasks = d.tasks.filter((t) => t.enabled);
  return `<section class="panel mini duty-summary"><div class="line"><h3>Дежурство</h3>${ib('openDuty:' + duty.id, 'Настроить дежурство', 'arrow')}</div>
 <div class="row summary-name">${icon('duty', 19)}<strong class="truncate" title="${esc(duty.name)}">${esc(duty.name)}</strong></div>
 ${
   tasks
     .slice(0, 3)
     .map(
       (t) =>
         `<div class="row brief-task"><b>${t.time}${t.nextDay ? ' +1' : ''}</b><span class="truncate" title="${esc(t.text)}">${esc(t.text)}</span></div>`,
     )
     .join('') || '<p>На эту смену задач нет.</p>'
 }
 ${tasks.length > 3 ? '<p>Ещё задач — ' + (tasks.length - 3) + '</p>' : ''}</section>`;
}
function assignments() {
  const byShift = draft.dutyMode === 'shift';
  return `<section class="panel block assign">
 <h2>Порядок дежурств</h2>
 <div class="segments">${[
   ['rotate', 'По кругу'],
   ['shift', 'По виду смены'],
 ]
   .map(([v, label]) => action('mode:' + v, label, '', 'segment', `aria-pressed="${v === draft.dutyMode}"`))
   .join('')}</div>
 ${
   byShift
     ? `<p>Закрепите дежурство за каждым видом смены.</p>
 ${draft.shifts
   .map(
     (
       s,
     ) => `<label class="mapping"><span class="row ${s.color}">${icon(symbol(s), 16)}<span class="truncate" title="${esc(s.name)}">${esc(s.name)}</span></span>
 <select aria-label="${esc(s.name)}" data-map="${s.id}">${options([['', 'Без дежурства'], ...draft.duties.map((d) => [d.id, d.name])], draft.dutyMap[s.id] || '')}</select></label>`,
   )
   .join('')}`
     : `<p>Каждую рабочую смену дежурство меняется. Выходные и личный отпуск пропускаются.</p>
 <label class="field">Первое дежурство с даты${inputDate('dutyStart', draft.dutyStart || draft.anchor)}</label>
 <small>Если это выходной, отсчёт начнётся с ближайшей рабочей смены.</small>`
 }
 </section>`;
}
function dutyList() {
  const active = currentDuty();
  return `<section class="panel block duty-list">
 <div class="line"><h2>Мои дежурства</h2>${action('duty:new', 'Добавить', 'plus', 'link')}</div>
 ${draft.duties
   .map(
     (d, i) => `<div class="line duty-row ${d === active ? 'selected' : ''}">
 <button data-a="selectDuty:${d.id}" aria-pressed="${d === active}" class="duty-pick grow"><span class="index">${i + 1}</span><span class="grow">${esc(d.name)}<small>${d.tasks.length ? d.tasks.length + ' ' + word(d.tasks.length, ['задача', 'задачи', 'задач']) : 'Нет задач'}</small></span></button>
 <div class="row">${i ? ib('moveDuty:' + i + ':-1', 'Переместить выше', 'up') : ''}${i < draft.duties.length - 1 ? ib('moveDuty:' + i + ':1', 'Переместить ниже', 'down') : ''}</div></div>`,
   )
   .join('')}
 </section>`;
}
function possibleShifts(duty) {
  return draft.shifts.filter(
    (s) => draft.cycle.includes(s.id) && (draft.dutyMode === 'rotate' || draft.dutyMap[s.id] === duty.id),
  );
}
function fitsTask(s, time) {
  return isNight(s) ? time >= s.start || time <= s.end : time >= s.start && time <= s.end;
}
function taskPanel(d) {
  const shifts = possibleShifts(d);
  return `<section class="panel block task-panel">
 <div class="line"><div class="row grow"><span class="tile indigo">${icon('duty', 24)}</span><div class="grow"><small>Дежурство</small><h2>${esc(d.name)}</h2></div></div>
 <div class="row">${ib('duty:edit', 'Переименовать', 'edit')}${ib('deleteDuty', 'Удалить дежурство', 'trash', 'delete')}</div></div>
 <div class="line task-head"><h3>Задачи</h3>${action('task:new', 'Добавить задачу', 'plus', 'btn primary compact')}</div>
 ${!shifts.length ? '<p class="warn">Назначьте это дежурство хотя бы одной смене из графика.</p>' : ''}
 ${
   d.tasks
     .map(
       (t, i) => `<div class="line task-item">
 <button class="grow row task-open" data-a="task:${i}" title="Изменить задачу"><b>${t.time}</b>
 <span class="grow">${esc(t.text)}${shifts.length && !shifts.some((s) => fitsTask(s, t.time)) ? '<small class="warn">Вне часов назначенных смен</small>' : ''}</span></button>
 <div class="row">${toggle('data-task="' + i + '"', t.enabled, 'Напоминать о задаче ' + t.text)}${ib('task:' + i, 'Изменить задачу', 'edit')}${ib('deleteTask:' + i, 'Удалить задачу', 'trash', 'delete')}</div>
 </div>`,
     )
     .join('') ||
   `<div class="no-tasks">${icon('alarm', 33)}<h3>Когда напомнить о деле?</h3><p>Например, в 10:30 проверить температуру плиты.</p></div>`
 }
 <div class="hint">${icon('info')} Задачи повторяются только на этом дежурстве и в часы смены. Для ночной смены время после полуночи переносится на следующий день.</div>
 </section>
 <section class="panel block"><div class="line"><h3>Все уведомления</h3>${toggle('id="enabled"', draft.enabled, 'Все уведомления')}</div>
 <p>${draft.enabled ? 'Напоминания о задачах, сменах и будильники включены.' : 'Общий переключатель выключен. Включите его и сохраните настройки, чтобы получать напоминания.'}</p>
 </section>`;
}
function dutiesPage() {
  const active = currentDuty();
  const title = pageTitle(
    'Дежурства',
    'Выберите, чем вы занимаетесь на смене и о чём напомнить.',
    active || changed() ? saveButtons() : '',
  );
  if (!active)
    return (
      title +
      `<section class="panel block duty-empty">
 <span class="tile indigo">${icon('duty', 34)}</span>
 <h2>Добавьте первое дежурство</h2>
 <p>Например, «Плита», «Посуда» или «Касса». Для каждого дежурства можно задать свой список задач и время напоминаний.</p>
 <div class="row wrap">${action('duty:new', 'Создать дежурство', 'plus', 'btn primary')}${action('dutyExamples', 'Взять три примера', 'cycle')}</div></section>`
    );
  return (
    title +
    `<div class="editor duties"><div class="stack">${dutyList()}${assignments()}</div><div class="stack">${taskPanel(active)}</div></div>`
  );
}
function editDuty(isNew) {
  const d = currentDuty();
  if (isNew && draft.duties.length >= 100) throw Error('Можно создать до 100 дежурств.');
  showDialog(
    isNew ? 'Новое дежурство' : 'Название дежурства',
    `<label class="field">Название<input id="dutyName" placeholder="Например, Касса" maxlength="40" required value="${isNew ? '' : esc(d.name)}"></label>`,
    isNew ? 'Добавить' : 'Готово',
    () => {
      const name = $('#dutyName').value.trim();
      if (!name) throw Error('Укажите название дежурства.');
      if (draft.duties.some((x) => (isNew || x !== d) && x.name.toLowerCase() === name.toLowerCase()))
        throw Error('Такое дежурство уже есть.');
      if (isNew) {
        const item = newDuty(name);
        draft.duties.push(item);
        selectedDuty = item.id;
      } else d.name = name;
      modal.close();
      render();
    },
  );
  $('#dutyName').focus();
}
function editTask(key) {
  const d = currentDuty(),
    old = d.tasks[+key];
  if (!old && d.tasks.length >= 64) throw Error('На одно дежурство можно добавить до 64 задач.');
  const shifts = possibleShifts(d);
  showDialog(
    old ? 'Изменить задачу' : 'Новая задача',
    `
 <p>Дежурство «${esc(d.name)}»</p>
 <label class="field">Что нужно сделать<input id="taskText" required maxlength="120" placeholder="Например, пополнить запас салфеток" value="${esc(old?.text)}"></label>
 <label class="field">Время напоминания<input type="time" required id="taskTime" value="${old?.time || shifts[0]?.start || '09:00'}"></label>
 <div class="line">Напоминать о задаче ${toggle('id="taskEnabled"', old?.enabled ?? true, 'Напоминать о задаче')}</div>
 <p id="taskHint"></p>`,
    old ? 'Готово' : 'Добавить',
    () => {
      const text = $('#taskText').value.trim(),
        time = $('#taskTime').value;
      if (!text) throw Error('Введите текст напоминания.');
      const task = { id: old?.id || dutyKey(), text, time, enabled: $('#taskEnabled').checked };
      if (old) d.tasks[+key] = task;
      else d.tasks.push(task);
      d.tasks.sort((a, b) => a.time.localeCompare(b.time));
      modal.close();
      render();
    },
  );
  const update = () => {
    const time = $('#taskTime').value;
    const matches = shifts.filter((s) => fitsTask(s, time));
    $('#taskHint').textContent = matches.length
      ? 'Подходит для смен — ' +
        matches.map((s) => s.name + (time < s.start ? ' (+1 день)' : '')).join(', ') +
        '.'
      : shifts.length
        ? 'В это время нет подходящей смены. Уведомление не сработает, пока часы не совпадут.'
        : 'Сначала закрепите дежурство за сменой в графике.';
    $('#taskHint').classList.toggle('warn', !matches.length);
  };
  $('#taskTime').oninput = update;
  update();
  $('#taskText').focus();
}
function handleDuty(op, key, n) {
  const d = currentDuty();
  const i = +key;
  switch (op) {
    case 'openDuty':
      selectedDuty = key;
      modal.close();
      goTab('duty');
      return;
    case 'selectDuty':
      selectedDuty = key;
      break;
    case 'mode':
      draft.dutyMode = key;
      break;
    case 'dutyExamples':
      draft.duties = ['Плита', 'Посуда', 'Касса'].map(newDuty);
      selectedDuty = draft.duties[0].id;
      break;
    case 'duty':
      return editDuty(key === 'new');
    case 'moveDuty': {
      const target = i + Number(n);
      if (!draft.duties[target]) return;
      selectedDuty = d.id;
      [draft.duties[i], draft.duties[target]] = [draft.duties[target], draft.duties[i]];
      break;
    }
    case 'deleteDuty':
      return showDialog(
        'Удалить дежурство?',
        `<p>Дежурство «${esc(d.name)}» и его задачи будут удалены.</p>`,
        'Удалить',
        () => {
          draft.duties = draft.duties.filter((x) => x !== d);
          for (const [id, value] of Object.entries(draft.dutyMap))
            if (value === d.id) delete draft.dutyMap[id];
          selectedDuty = '';
          modal.close();
          render();
        },
        true,
      );
    case 'task':
      return editTask(key);
    case 'deleteTask':
      return showDialog(
        'Удалить задачу?',
        `<p>${d.tasks[i].time} · ${esc(d.tasks[i].text)}</p>`,
        'Удалить',
        () => {
          d.tasks.splice(i, 1);
          modal.close();
          render();
        },
        true,
      );
    default:
      return;
  }
  render();
}
