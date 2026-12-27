// Run from the project root after go run ./cmd/build -ui-test.
// Requires Node.js, Playwright and its Chromium browser.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const page = await browser.newPage({ viewport: { width: 1360, height: 840 }, locale: 'ru-RU' });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const L = (s) => page.locator(s);
  const click = (a) =>
    L('[data-a="' + a + '"]')
      .first()
      .click();
  const submit = () => L('dialog [type=submit]').click();
  const saved = async () => {
    await L('.cell.today').waitFor();
    await L('#toast.show:not(.err)').waitFor();
  };
  const day = () => L('.cell.today');
  try {
    await page.goto(pathToFileURL(path.resolve('dist/Smena-preview.html')).href);
    await day().waitFor();
    const today = (await day().getAttribute('data-a')).split(':')[1];
    assert.match(await day().innerText(), /Дневная/);
    // The wheel only affects the calendar. A trackpad gesture advances once,
    // a reversal goes back and scrolling over the agenda does nothing.
    const original = today.slice(0, 7);
    const after = await page.evaluate(() => {
      const d = dateOf(month + '-01');
      d.setMonth(d.getMonth() + 1);
      return iso(d).slice(0, 7);
    });
    const checkMonth = (m) => L('#calendarBody[data-month="' + m + '"]').waitFor();
    await L('.grid').hover();
    await page.mouse.wheel(0, 100);
    await checkMonth(after);
    await page.mouse.wheel(0, -100);
    await checkMonth(original);
    const skip = await page.evaluate(async () => {
      const send = (target, init = {}) =>
        $(target).dispatchEvent(
          new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, ...init }),
        );
      if (!send('.agenda') || !send('.grid', { ctrlKey: true }) || !send('.grid', { deltaX: 150 }))
        return false;
      showDay(view.today);
      const ignored = send('.grid');
      modal.close();
      for (let i = 0; i < 35; i++) send('.grid', { deltaY: 5 });
      return ignored;
    });
    assert.ok(skip);
    await checkMonth(after);
    await click('today');
    await checkMonth(original);
    assert.equal(await L('#quickInterval').isChecked(), false);
    assert.match(await L('.interval-link').innerText(), /30 мин/);
    await L('#quickInterval + span').click();
    await page.waitForFunction(() => cfg.interval.enabled && !busy);
    assert.equal(await page.evaluate(() => cfg.enabled), false);
    const started = await page.evaluate(() => cfg.interval.startedAt);
    assert.ok(started > 0);
    await page.reload();
    await day().waitFor();
    assert.equal(await L('#quickInterval').isChecked(), true);
    assert.equal(await page.evaluate(() => cfg.interval.startedAt), started);
    await click('openInterval');
    assert.equal(await L('#intervalEnabled').isChecked(), true);
    assert.equal(await L('#intervalScope').inputValue(), 'any');
    assert.equal(await L('#intervalHours').isVisible(), false);
    await L('#intervalScope').selectOption('hours');
    await L('[data-interval=from]').fill('21:00');
    await L('[data-interval=to]').fill('07:30');
    await L('#intervalText').fill('Проверить <плиту>');
    await L('#intervalMinutes').fill('0');
    await click('save');
    assert.ok(await L('#intervalMinutes').evaluate((el) => !el.validity.valid));
    await L('#intervalMinutes').fill('25');
    for (const [width, height] of [
      [774, 515],
      [840, 651],
      [950, 650],
      [1360, 840],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await L('.pop-settings').evaluate(
          (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
        ),
        'interval overflow ' + width,
      );
    }
    await click('test:interval');
    assert.match(await L('.browser-notice').innerText(), /Проверить <плиту>/);
    await L('.browser-notice').click();
    assert.equal(await page.evaluate(() => cfg.interval.startedAt), started);
    await click('settingsPanel:sounds');
    for (const input of ['#sound', '#alarmSound']) {
      assert.equal(await L(input).inputValue(), 'beep');
      assert.equal(await L(input + ' option:checked').innerText(), 'Системный звук Windows');
    }
    await click('settingsPanel:interval');
    assert.equal(await L('#intervalText').inputValue(), 'Проверить <плиту>');
    await click('save');
    await saved();
    assert.match(await L('.interval-link').innerText(), /25 мин/);
    assert.ok((await page.evaluate(() => cfg.interval.startedAt)) > started);
    await L('#quickInterval + span').click();
    await page.waitForFunction(() => !cfg.interval.enabled && !busy);
    await page.reload();
    await day().waitFor();
    assert.equal(await L('#quickInterval').isChecked(), false);
    assert.deepEqual(
      await page.evaluate(() => [
        cfg.interval.scope,
        cfg.interval.from,
        cfg.interval.to,
        cfg.interval.startedAt,
      ]),
      ['hours', '21:00', '07:30', 0],
    );
    // Track coordinates and focus through short/long titles, year transitions
    // and calendar grids that vary between four and six rows.
    for (const [width, height] of [
      [1920, 1080],
      [1360, 840],
      [1024, 640],
      [840, 720],
      [774, 515],
      [420, 820],
    ]) {
      await page.setViewportSize({ width, height });
      const result = await page.evaluate(async () => {
        const controls = ['.month', '[data-a="move:-1"]', '[data-a="move:1"]', '[data-a="today"]'];
        const positions = () =>
          controls.map((sel) => {
            const { x, y, width, height } = document.querySelector(sel).getBoundingClientRect();
            return [x, y, width, height];
          });
        const quick = document.querySelector('.interval-quick').getBoundingClientRect();
        if (
          quick.right > innerWidth ||
          quick.width < 70 ||
          quick.bottom > document.querySelector('.grid').getBoundingClientRect().top + 1
        )
          return 'quick repeat misplaced';
        const first = positions();
        const arrow = document.querySelector('[data-a="move:1"]');
        arrow.focus();
        for (let i = 0; i < 13; i++) {
          await changeMonth(1);
          if (JSON.stringify(first) !== JSON.stringify(positions())) return 'moved ' + month;
          if (document.activeElement !== arrow) return 'focus lost';
          const title = document.querySelector('.month');
          if (title.scrollWidth > title.clientWidth + 1) return 'title overflow ' + month;
          if (document.documentElement.scrollWidth > innerWidth) return 'width ' + month;
          if (document.documentElement.scrollHeight > innerHeight || document.body.scrollHeight > innerHeight)
            return (
              'height ' +
              month +
              ' ' +
              [document.documentElement.scrollHeight, document.body.scrollHeight, innerHeight]
            );
          for (const el of document.querySelectorAll('.days,aside,.hero-content,.agenda,.cell')) {
            const r = el.getBoundingClientRect();
            if (r.bottom > innerHeight + 1 || r.height < 1 || el.scrollHeight > el.clientHeight + 1)
              return 'content overflow ' + el.className + ' ' + month;
          }
        }
        return 'ok';
      });
      assert.equal(result, 'ok', 'width ' + width + ': ' + result);
      await click('today');
      await day().waitFor();
    }
    await page.setViewportSize({ width: 774, height: 515 });
    await click('personal:new');
    assert.ok(
      await L('dialog').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      'alarm dialog overflow',
    );
    await click('cancel');
    await page.setViewportSize({ width: 1360, height: 840 });
    assert.equal(await page.evaluate(() => remaining(90061000, 0)), '1 дн. 01:01:01');
    assert.match(await L('#countdown').textContent(), /\d{2}:\d{2}:\d{2}/);
    const initialTimer = await L('#countdown').textContent();
    await page.waitForFunction(
      (initial) => document.querySelector('#countdown')?.textContent !== initial,
      initialTimer,
    );
    await click('theme');
    await L('html[data-theme="dark"]').waitFor();
    await click('nav:duty');
    await click('dutyExamples');
    await click('task:new');
    await L('#taskText').fill('Проверить <плиту>');
    await L('#taskTime').fill('11:25');
    await submit();
    await click('duty:new');
    await L('#dutyName').fill('Раздача');
    await submit();
    await click('moveDuty:3:-1');
    assert.match(await L('.duty-pick').nth(2).innerText(), /Раздача/);
    await click('deleteDuty');
    await submit();
    assert.equal(await L('.duty-pick').count(), 3);
    await click('theme');
    await L('html[data-theme="light"]').waitFor();
    assert.equal(await L('.duty-pick').count(), 3);
    await click('theme');
    await L('html[data-theme="dark"]').waitFor();
    await click('save');
    await saved();
    assert.match(await day().innerText(), /Плита/);
    await day().click();
    assert.match(await L('dialog').innerText(), /Проверить <плиту>/);
    const check = L('dialog .check-row').first();
    await check.click();
    assert.equal(await check.getAttribute('aria-pressed'), 'true');
    await click('cancel');
    await page.reload();
    await day().waitFor();
    await day().click();
    assert.equal(await check.getAttribute('aria-pressed'), 'true');
    await check.click();
    assert.equal(await check.getAttribute('aria-pressed'), 'false');
    await click('cancel');
    await click('personal:new');
    await L('#personalText').fill('Отдых <и спорт>');
    await L('#personalDate').fill(today);
    await L('#personalTime').fill('17:50');
    await L('#personalRepeat').selectOption('rest');
    await submit();
    await saved();
    const offDate = await page.evaluate(() => {
      const d = dateOf(view.today);
      d.setDate(d.getDate() + 2);
      return iso(d);
    });
    await page.evaluate(async (date) => {
      month = date.slice(0, 7);
      await refresh();
    }, offDate);
    await click('day:' + offDate);
    assert.match(await L('dialog .personal-row').innerText(), /Отдых <и спорт>/);
    await L('.personal-row .single-check').click();
    assert.equal(await L('.personal-row .single-check').getAttribute('aria-pressed'), 'true');
    await L('.personal-row .single-check').click();
    assert.equal(await L('.personal-row .single-check').getAttribute('aria-pressed'), 'false');
    await click('cancel');
    await click('today');
    await day().waitFor();
    assert.equal(await L('html').getAttribute('data-theme'), 'dark');
    await click('nav:duty');
    await click('mode:shift');
    await L('[data-map="day"]').selectOption({ label: 'Касса' });
    await L('[data-map="night"]').selectOption({ label: 'Посуда' });
    await L('.duty-pick').nth(1).click();
    await click('task:new');
    await L('#taskText').fill('Помыть посуду');
    await L('#taskTime').fill('03:10');
    assert.match(await L('#taskHint').innerText(), /\+1 день/);
    await submit();
    await click('save');
    await saved();
    assert.match(await day().innerText(), /Касса/);
    await click('nav:duty');
    await click('mode:rotate');
    await click('save');
    await saved();
    assert.match(await day().innerText(), /Плита/);
    await click('move:1');
    await click('today');
    await day().waitFor();
    await click('month');
    await click('year:1');
    await click('pick:03');
    await click('today');
    await click('nav:cycle');
    await click('shift:0');
    await L('#sname').fill('Склад <A>');
    await L('#start').fill('06:20');
    await L('#end').fill('15:05');
    await submit();
    await click('shift:new');
    await L('#sname').fill('Дежурство');
    await L('#start').fill('07:30');
    await submit();
    await click('preset:1');
    assert.equal(await L('[data-step]').count(), 7);
    await click('build');
    await L('#rotate').selectOption('block');
    await submit();
    assert.equal(await L('[data-step]').count(), 12);
    await click('empty');
    await click('append:day');
    await click('append:night');
    await click('append:');
    await click('append:');
    await L('[data-step="2"]').selectOption({ label: 'Дежурство' });
    await click('save');
    await L('#toast.err').waitFor();
    assert.match(await L('#toast').textContent(), /пересекаются/);
    await L('[data-step="2"]').selectOption('');
    await click('save');
    await saved();
    assert.match(await day().innerText(), /Склад <A>/);
    assert.match(await day().innerText(), /06:20–15:05/);
    await day().click();
    await click('leave:' + today);
    await L('#who').selectOption('other');
    await L('#person').fill('Елена');
    await submit();
    await L('.today .load').waitFor();
    await day().click();
    assert.match(await L('dialog').innerText(), /Елена/);
    await click('cancel');
    await click('leave:new');
    await submit();
    await L('.today .vac').waitFor();
    assert.equal(await L('.today .slot-duty').count(), 0);
    assert.equal(await L('.today .load').count(), 0);
    assert.doesNotMatch(await day().innerText(), /Склад/);
    await click('nav:beach');
    await click('deleteLeave:1');
    await submit();
    await L('dialog').waitFor({ state: 'hidden' });
    await click('nav:calendar');
    await L('.today .load').waitFor();
    await click('nav:bell');
    await L('#enabled + span').click();
    await click('alertPanel:personal');
    assert.match(await L('.personal-list').innerText(), /Отдых <и спорт>/);
    await click('alarmEdit:0');
    await L('#personalRepeat').selectOption('shift:night');
    await L('#personalText').fill('Сегодня вечером смена');
    await submit();
    await click('alertPanel:shift');
    assert.equal(await L('#monitorSelect').count(), 0);
    // Simulate hot-plug in the host bridge. The actual screen geometry is tested in Go.
    await page.evaluate(async () => {
      const real = window.smenaCall;
      window.smenaCall = (method, body) =>
        method === 'monitors'
          ? JSON.stringify({
              value: [
                { id: 'one', label: 'Экран 1', primary: true },
                { id: 'two', label: 'Экран 2', primary: false },
              ],
            })
          : real(method, body);
      await updateMonitors();
    });
    await L('#monitorSelect').selectOption('two');
    await L('#transparency').fill('37');
    assert.equal(await L('#alphaValue').textContent(), '37%');
    assert.equal(await L('.sample').evaluate((el) => el.style.opacity), '0.63');
    await L('#alarmShift').selectOption('1');
    await click('addAlarm:1');
    await L('[data-time="1:0"]').fill('03:40');
    await L('[data-offset="1:0"]').selectOption('1');
    await L('#alarmShift').selectOption('0');
    await L('[data-mins="0:open"]').fill('17');
    await L('#position').selectOption('tl');
    await L('#timeout').selectOption('60');
    assert.equal(await L('#autoStart').isChecked(), false);
    await L('#autoStart + span').click();
    await click('settingsPanel:sounds');
    await L('#volume').fill('24');
    await L('#alarmVolume').fill('71');
    assert.equal(await L('#volumeValue').innerText(), '24%');
    assert.equal(await L('#alarmVolumeValue').innerText(), '71%');
    await L('#alarmSound').selectOption('file');
    await L('#alarmSoundFile').setInputFiles({
      name: 'задачи.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('ID3alarm-audio-test'),
    });
    await L('label.file').filter({ hasText: 'задачи.mp3' }).waitFor();
    await L('#sound').selectOption('file');
    await L('#soundFile').setInputFiles({
      name: 'пример.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('RIFF1234WAVEdata'),
    });
    await L('label.file').filter({ hasText: 'пример.wav' }).waitFor();
    for (const [width, height] of [
      [774, 515],
      [790, 560],
      [840, 625],
      [980, 700],
      [1024, 640],
      [1080, 745],
      [1280, 720],
      [1360, 840],
      [1440, 900],
      [1920, 1080],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await L('.pop-settings').evaluate(
          (e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1,
        ),
        'sound settings overflow ' + width,
      );
    }
    await page.setViewportSize({ width: 1360, height: 840 });
    await click('test:alarm');
    await L('.browser-notice.tl').filter({ hasText: 'Проверка будильника' }).waitFor();
    assert.equal(await page.evaluate(() => playing.volume), 0.71);
    await L('.browser-notice.tl').filter({ hasText: 'Проверка будильника' }).click();
    await click('test');
    await L('.browser-notice.tl').filter({ hasText: 'Проверка уведомлений' }).waitFor();
    assert.equal(await page.evaluate(() => playing.volume), 0.24);
    await L('.browser-notice.tl').filter({ hasText: 'Проверка уведомлений' }).click();
    await L('#sound').selectOption('mute');
    assert.ok(await L('#volume').isDisabled());
    assert.equal(await L('#alarmVolume').inputValue(), '71');
    await click('test');
    assert.equal(
      await L('.browser-notice.tl')
        .first()
        .evaluate((el) => el.style.opacity),
      '0.63',
    );
    await L('.browser-notice.tl').first().click();
    await click('save');
    await saved();
    await page.reload();
    await L('.today .load').waitFor();
    assert.match(await day().innerText(), /Склад/);
    await click('nav:bell');
    assert.equal(await L('#enabled').isChecked(), true);
    assert.equal(await L('#transparency').inputValue(), '37');
    assert.equal(await L('#monitorSelect').count(), 0);
    assert.equal(await page.evaluate(() => cfg.monitor), 'two');
    await click('alertPanel:personal');
    assert.match(await L('.personal-list').innerText(), /Сегодня вечером смена/);
    await click('alarmDel:0');
    await submit();
    assert.equal(await L('.personal-row').count(), 0);
    await click('alertPanel:shift');
    await L('#alarmShift').selectOption('1');
    assert.equal(await L('[data-time="1:0"]').inputValue(), '03:40');
    assert.equal(await L('[data-offset="1:0"]').inputValue(), '1');
    await L('#alarmShift').selectOption('0');
    assert.equal(await L('[data-mins="0:open"]').inputValue(), '17');
    assert.equal(await L('#position').inputValue(), 'tl');
    assert.equal(await L('#autoStart').isChecked(), true);
    await click('settingsPanel:sounds');
    assert.equal(await L('#sound').inputValue(), 'mute');
    assert.equal(await L('#volume').inputValue(), '24');
    assert.equal(await L('#alarmVolume').inputValue(), '71');
    assert.equal(await L('#alarmSound').inputValue(), 'file');
    assert.match(await L('.tone-group').last().innerText(), /задачи.mp3/);
    await L('#autoStart + span').click();
    await L('#enabled + span').click();
    await click('nav:cycle');
    await L('dialog[open]').waitFor();
    await click('cancel');
    await click('discard');
    for (const width of [1360, 1200, 1100, 1024, 900, 790, 420]) {
      await page.setViewportSize({ width, height: 820 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'layout overflow ' + width,
      );
    }
    await page.setViewportSize({ width: 1360, height: 840 });
    await click('nav:calendar');
    const offsets = await page.evaluate(() => {
      const previous = view.upcoming[0].checks;
      const item = { time: '11:00', offset: 0, text: 'Проверить задачу', enabled: true, done: false };
      const offsets = [];
      for (let n = 1; n <= 2; n++) {
        view.upcoming[0].checks = Array(n).fill(item);
        document.querySelector('.agenda').outerHTML = agenda();
        const top = document.querySelector('.agenda-tasks').getBoundingClientRect().top;
        const rows = [...document.querySelectorAll('.agenda .check-row')].map((e) =>
          e.getBoundingClientRect(),
        );
        offsets.push(Math.abs(rows[0].top - top));
        if (n === 2) offsets.push(Math.abs(rows[1].top - rows[0].bottom));
      }
      view.upcoming[0].checks = previous;
      document.querySelector('.agenda').outerHTML = agenda();
      return offsets;
    });
    assert.ok(
      offsets.every((n) => n < 1),
      'task rows should start at top and follow each other',
    );
    assert.equal(await page.evaluate(() => cfg.autoStart), true, 'discarding draft changed startup');
    assert.deepEqual(errors, []);
    console.log(
      'Passed: wheel navigation, repeat switch, repeat settings, Windows sound defaults, fixed navigation, theme, duty rotation, shift mapping, tasks, calendar, cycle editor, validation, leave overlap, shift completion, personal alarms, popup opacity, screen selection, countdown, startup settings, independent audio previews, task alignment, persistence and responsive layout.',
    );
  } catch (err) {
    console.error(errors, (await L('body').innerText()).slice(-800));
    throw err;
  } finally {
    await browser.close();
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
