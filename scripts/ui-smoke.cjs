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
  const day = () => L('.days:not([inert]) .cell.today');
  const picker = L('.value-picker');
  // Use real pointer coordinates: dispatching click() on the input would miss
  // a wrapping label that also activates it from the surrounding whitespace.
  const checkedFields = new Set();
  const checkPickerBounds = async (field, kind) => {
    if (checkedFields.has(field)) return;
    const input = L(field);
    await input.scrollIntoViewIfNeeded();
    const area = await input.evaluate((el) => {
      const rect = (node) => node?.getBoundingClientRect().toJSON();
      const label = document.getElementById(el.getAttribute('aria-labelledby'));
      const display = el.nextElementSibling;
      return {
        label: rect(label),
        name: label?.textContent || el.getAttribute('aria-label'),
        input: rect(el),
        display: rect(display),
        row: rect(el.closest('.field')),
        icon: rect(display.querySelector('svg')),
      };
    });
    const { input: r, label, row, icon } = area;
    assert.ok(area.name, field + ' missing accessible name');
    for (const key of ['left', 'right', 'top', 'bottom'])
      assert.ok(Math.abs(r[key] - area.display[key]) <= 1, field + ' display ' + key);
    if (label) {
      const outside = [
        [label.left + 5, label.top + label.height / 2],
        [r.left + 12, r.top - 2],
      ];
      if (row.right - r.right > 12)
        outside.push([r.right + 4, r.top + r.height / 2], [row.right - 5, r.top + r.height / 2]);
      for (const [x, y] of outside) {
        await page.mouse.click(x, y);
        assert.equal(await picker.count(), 0, field + ' opened outside at ' + x + ', ' + y);
      }
    }
    await page.mouse.click(icon.left + icon.width / 2, icon.top + icon.height / 2);
    await L('.' + kind + '-picker[open]').waitFor();
    await cancelPicker();
    if (field === '#anchor' || field === '#start') {
      for (const x of [r.left + 2, r.right - 2]) {
        await page.mouse.click(x, r.top + r.height / 2);
        await L('.' + kind + '-picker[open]').waitFor();
        await cancelPicker();
      }
      await input.press('Enter');
      await L('.' + kind + '-picker[open]').waitFor();
      await cancelPicker();
    }
    checkedFields.add(field);
  };
  const openPicker = async (field, kind) => {
    await checkPickerBounds(field, kind);
    await L(field).click();
    await L('.' + kind + '-picker[open]').waitFor();
    assert.ok(
      await picker.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.top >= 0 &&
          r.bottom <= innerHeight + 1 &&
          r.right <= innerWidth + 1 &&
          el.scrollWidth <= el.clientWidth + 1 &&
          el.scrollHeight <= el.clientHeight + 1
        );
      }),
      field + ' picker overflow',
    );
  };
  const cancelPicker = async () => {
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached' });
  };
  const checkDismiss = async (field, kind) => {
    const before = await L(field).inputValue();
    await openPicker(field, kind);
    await cancelPicker();
    assert.equal(await L(field).inputValue(), before);
  };
  const acceptTime = async (field, value) => {
    await openPicker(field, 'time');
    await page.keyboard.type(value.replace(':', ''));
    await L('[data-accept]').click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await L(field).inputValue(), value);
  };
  try {
    await page.goto(pathToFileURL(path.resolve('dist/Smena-preview.html')).href);
    await day().waitFor();
    const today = (await day().getAttribute('data-a')).split(':')[1];
    assert.match(await day().innerText(), /Дневная/);
    // The wheel only affects the calendar. A trackpad gesture advances once,
    // a reversal goes back and scrolling over the agenda does nothing.
    const original = today.slice(0, 7);
    const state = (key) => L('[data-state="' + key + '"]').getAttribute('data-on');
    assert.equal(await state('startup'), 'false');
    assert.equal(await state('alerts'), 'false');
    assert.equal(await L('[data-a="theme"] + [data-a="appearance"]').count(), 1);
    const paint = (key) => L('[data-paint="' + key + '"]').click();
    const variable = (selector, key) =>
      L(selector)
        .first()
        .evaluate((el, k) => getComputedStyle(el).getPropertyValue(k).trim(), key);
    await page.evaluate(() => window.syncInterval(true, Date.now()));
    assert.equal(await L('#quickInterval').isChecked(), true);
    assert.equal(await state('alerts'), 'true');
    await page.evaluate(() => window.syncInterval(false, 0));
    assert.equal(await L('#quickInterval').isChecked(), false);
    assert.equal(await state('alerts'), 'false');
    await click('appearance');
    assert.equal(await L('.paint-options button').count(), 4);
    for (const [color, textColor] of [
      ['#FFFFFF', '#000'],
      ['#000000', '#fff'],
    ]) {
      await L('#hexValue').fill(color);
      assert.equal(await variable('html', '--on-fill'), textColor);
      assert.equal(await variable('html', '--brand-fill'), color);
    }
    await L('#resetColor').click();
    assert.equal(await variable('html', '--brand-fill'), '');
    await L('#hexValue').fill('#105E9D');
    assert.equal(await variable('html', '--brand-fill'), '#105E9D');
    await paint('restColor');
    await L('#hexValue').fill('#3488D8');
    assert.equal(await variable('.days .cell.off', '--bar'), '#3488D8');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-custom-accent'));
    assert.equal(await page.evaluate(() => cfg.restColor), '');
    assert.notEqual(await variable('.days .cell.off', '--bar'), '#3488D8');
    const after = await page.evaluate(() => {
      const d = dateOf(month + '-01');
      d.setMonth(d.getMonth() + 1);
      return iso(d).slice(0, 7);
    });
    const checkMonth = (m) => L('#calendarBody[data-month="' + m + '"]').waitFor();
    assert.equal(await L('.commands [data-a="nav:cycle"],.commands [data-a="leave:new"]').count(), 0);
    const settled = () => page.waitForFunction(() => !slide && !scrolling && !pendingWheel);
    const sidebar = await L('.hero').elementHandle();
    await L('.grid').hover();
    await page.mouse.wheel(0, 100);
    await checkMonth(after);
    await settled();
    assert.equal(await sidebar.evaluate((el) => el === document.querySelector('.hero')), true);
    assert.equal(await L('.month-viewport > .days').count(), 1);
    await page.mouse.wheel(0, -100);
    await checkMonth(original);
    await settled();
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
    await settled();
    await click('today');
    await checkMonth(original);
    await settled();
    await L('.today.locate').waitFor();
    assert.equal(await day().evaluate((el) => getComputedStyle(el).animationName), 'today-glow');
    await click('today');
    await L('.today.locate').waitFor();
    assert.deepEqual(
      await page.evaluate(() => {
        const current = getComputedStyle($('.today'));
        const veil = getComputedStyle($('.grid'), '::after');
        return [
          current.animationName,
          current.animationDuration,
          veil.animationName,
          veil.animationDuration,
          +current.zIndex > +veil.zIndex,
          veil.pointerEvents,
        ];
      }),
      ['today-glow', '2s', 'calendar-dim', '2s', true, 'none'],
    );
    await page.waitForTimeout(1000);
    assert.ok(await page.evaluate(() => Number(getComputedStyle($('.grid'), '::after').opacity) > 0.9));
    await L('.today.locate').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => getComputedStyle($('.grid'), '::after').content), 'none');
    assert.equal(await L('#quickInterval').isChecked(), false);
    assert.match(await L('.interval-link').innerText(), /30 мин/);
    await L('#quickInterval + span').click();
    await page.waitForFunction(() => cfg.interval.enabled && !busy);
    assert.equal(await page.evaluate(() => cfg.enabled), false);
    assert.equal(await state('alerts'), 'true');
    assert.equal(await state('startup'), 'false');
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
    await acceptTime('[data-interval=from]', '21:00');
    await acceptTime('[data-interval=to]', '07:30');
    await L('#intervalText').fill('Проверить <плиту>');
    await page.evaluate(() => window.syncInterval(false, 0));
    assert.equal(await L('#intervalEnabled').isChecked(), false);
    assert.equal(await L('#intervalText').inputValue(), 'Проверить <плиту>');
    assert.equal(await page.evaluate(() => draft.interval.from), '21:00');
    await page.evaluate((start) => window.syncInterval(true, start), started);
    assert.equal(await L('#intervalEnabled').isChecked(), true);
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
    // Pause partway to check direction, hit testing and clipping in the real UI.
    const transition = await page.evaluate(async () => {
      const changing = changeMonth(1);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const active = slide;
      if (!active) return false;
      const panel = $('.month-viewport');
      const moving = panel.querySelectorAll('.days');
      for (const grid of moving)
        for (const motion of grid.getAnimations()) {
          motion.pause();
          motion.currentTime = 85;
        }
      const top = panel.getBoundingClientRect().top;
      const okay =
        moving.length === 2 &&
        moving[1].inert &&
        !moving[0].inert &&
        moving[0].getBoundingClientRect().top > top &&
        moving[1].getBoundingClientRect().top < top &&
        getComputedStyle(panel).overflow === 'clip';
      active.finish();
      await changing;
      return okay && panel.children.length === 1;
    });
    assert.ok(transition, 'two grids must scroll together');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await click('today');
    await checkMonth(original);
    await L('.today.locate').waitFor();
    assert.equal(await day().evaluate((el) => getComputedStyle(el).animationName), 'none');
    assert.equal(await page.evaluate(() => slide === null), true);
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
        for (const el of document.querySelectorAll('.state-row, .tools .ib, .top nav')) {
          const r = el.getBoundingClientRect();
          if (
            r.width < 10 ||
            r.x < 0 ||
            r.right > innerWidth ||
            r.bottom > document.querySelector('header').getBoundingClientRect().bottom + 1
          )
            return 'header overflow';
        }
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
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 774, height: 515 });
    await click('personal:new');
    assert.ok(
      await L('dialog').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      'alarm dialog overflow',
    );
    // Test nested pickers at the minimum window size, including rollovers.
    await L('#personalTime').fill('23:59');
    await openPicker('#personalTime', 'time');
    const dial = L('.dial');
    // Follow the same two painted labels from 59 through 00. The selected
    // value is available for immediate confirmation while the rows move.
    const drum = await dial.last().evaluate(async (el) => {
      const row = el.querySelector('[data-step="0"]');
      const next = el.querySelector('[data-step="1"]');
      const before = row.getBoundingClientRect().top;
      const wheel = (dy) =>
        el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
      wheel(120);
      const samples = [];
      for (let i = 0; i < 80; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        samples.push(row.getBoundingClientRect().top);
        if (next.dataset.step === '0' && Math.abs(next.getBoundingClientRect().top - before) < 0.05) break;
      }
      return {
        intermediate: samples.some((y) => y < before - 0.1 && y > before - 31),
        visible: row.isConnected,
        previous: row.textContent,
        current: next.textContent,
        selected: next.dataset.step,
      };
    });
    assert.deepEqual(drum, {
      intermediate: true,
      visible: true,
      previous: '59',
      current: '00',
      selected: '0',
    });
    await cancelPicker();
    await L('#personalTime').fill('10:10');
    await openPicker('#personalTime', 'time');
    const speeds = await dial.last().evaluate((el) => {
      const wheel = (amount, mode = 0) =>
        el.dispatchEvent(
          new WheelEvent('wheel', { deltaY: amount, deltaMode: mode, cancelable: true, bubbles: true }),
        );
      const read = () => Number(el.getAttribute('aria-valuenow'));
      wheel(120);
      const one = read();
      wheel(120);
      wheel(120);
      const fast = read();
      wheel(-120);
      const reversed = read();
      wheel(15);
      wheel(15);
      wheel(15);
      const fine = read();
      wheel(-3, 1);
      return { one, fast, reversed, fine, lines: read() };
    });
    assert.equal(speeds.one, 11);
    assert.ok(speeds.fast > 13 && speeds.fast <= 16);
    assert.equal(speeds.reversed, 9);
    assert.equal(speeds.fine, 10);
    assert.equal(speeds.lines, 9);
    await L('[data-accept]').click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await L('#personalTime').inputValue(), '10:09');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPicker('#personalTime', 'time');
    assert.equal(
      await dial.first().evaluate((el) => {
        el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, cancelable: true }));
        return el.querySelector('[data-step="0"]').textContent;
      }),
      '11',
    );
    await cancelPicker();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await L('#personalTime').fill('23:59');
    await openPicker('#personalTime', 'time');
    await dial.last().hover();
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(
      () => document.querySelectorAll('.dial')[1].getAttribute('aria-valuenow') === '0',
    );
    assert.equal(await dial.first().getAttribute('aria-valuenow'), '23');
    await dial.first().press('ArrowDown');
    await L('[data-accept]').click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await L('#personalTime').inputValue(), '00:00');
    await openPicker('#personalTime', 'time');
    await dial.last().locator('[data-step="1"]').click();
    assert.equal(await dial.last().getAttribute('aria-valuenow'), '1');
    await cancelPicker();
    assert.equal(await L('#personalTime').inputValue(), '00:00');
    assert.equal(await L('#modal[open]').count(), 1);
    await L('#personalDate').fill('2027-12-31');
    await openPicker('#personalDate', 'date');
    const rolling = await picker.evaluate((el) => {
      const wheel = (deltaY) =>
        el.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
      wheel(120);
      const title = el.querySelector('.picker-title .mini-digit');
      const pair = [title.dataset.earlier, title.dataset.later];
      const faces = el.querySelectorAll('.mini-grid .mini-digit[data-earlier][data-later]').length;
      wheel(120);
      wheel(-120);
      return { pair, faces, rolling: el.classList.contains('rolling-date') };
    });
    assert.deepEqual(rolling, { pair: ['Декабрь 2027', 'Январь 2028'], faces: 42, rolling: true });
    await L('.date-picker:not(.rolling-date)').waitFor();
    assert.match(await L('.picker-title').innerText(), /Январь 2028/);
    await L('[data-back]').click();
    await L('.date-picker:not(.rolling-date)').waitFor();
    assert.match(await L('.picker-title').innerText(), /Декабрь 2027/);
    await L('.mini-grid').hover();
    await page.mouse.wheel(0, 120);
    await L('.mini-grid [data-value="2028-01-15"]').waitFor();
    await L('[data-forward]').click();
    await L('.mini-grid [data-value="2028-02-29"]').click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await L('#personalDate').inputValue(), '2028-02-29');
    await openPicker('#personalDate', 'date');
    await L('.picker-title').click();
    await L('.picker-title').click();
    await L('.mini-choices [data-value="2027"]').click();
    await L('.mini-choices [data-value="1"]').click();
    assert.equal(await L('.mini-grid [data-value="2027-02-28"][tabindex="0"]').count(), 1);
    await cancelPicker();
    assert.equal(await L('#personalDate').inputValue(), '2028-02-29');
    for (const [value, button] of [
      ['1900-01-01', 'back'],
      ['2199-12-31', 'forward'],
    ]) {
      await L('#personalDate').fill(value);
      await openPicker('#personalDate', 'date');
      assert.ok(await L('[data-' + button + ']').isDisabled());
      await cancelPicker();
    }
    await page.mouse.click(10, 10);
    await L('#modal').waitFor({ state: 'hidden' });
    await click('nav:beach');
    await click('leave:new');
    await L('#from').fill('2027-01-01');
    await L('#to').fill('2027-01-01');
    await openPicker('#from', 'date');
    await L('.mini-grid [data-value="2027-01-12"]').click();
    await picker.waitFor({ state: 'detached' });
    assert.equal(await L('#to').inputValue(), '2027-01-12');
    assert.equal(await L('#to + .picker-display').innerText(), '12.01.2027');
    await checkDismiss('#to', 'date');
    await click('cancel');
    await click('nav:calendar');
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
    await checkDismiss('#dutyStart', 'date');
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
    await acceptTime('#taskTime', '03:10');
    assert.match(await L('#taskHint').innerText(), /после полуночи/);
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
    assert.doesNotMatch(await L('#app').innerText(), /\+1\b/);
    await checkDismiss('#anchor', 'date');
    await click('shift:0');
    await L('#sname').fill('Склад <A>');
    await acceptTime('#start', '06:20');
    await acceptTime('#end', '15:05');
    assert.equal(await L('[data-preset][aria-pressed=true]').count(), 1);
    await L('#hexValue').fill('12ZZ99');
    await submit();
    assert.ok(await L('#hexValue').evaluate((el) => !el.validity.valid));
    await L('[data-preset="2"]').click();
    assert.equal(await L('#hexValue').inputValue(), '#3587D4');
    await L('#hue').fill('120');
    await L('#colorPlane').click({ position: { x: 120, y: 20 } });
    const custom = await L('#hexValue').inputValue();
    assert.match(custom, /^#[0-9A-F]{6}$/);
    await L('#colorPlane').press('ArrowDown');
    assert.notEqual(await L('#hexValue').inputValue(), custom);
    await L('#hexValue').fill('c7384a');
    assert.equal(await L('#dayPreview b').innerText(), 'Склад <A>');
    await submit();
    assert.equal(await L('.tile.shade-C7384A').count(), 1);
    await click('shift:new');
    await L('#sname').fill('Дежурство');
    await L('#start').fill('07:30');
    await L('#hexValue').fill('#D5FB12');
    for (const [width, height] of [
      [774, 515],
      [950, 650],
      [1360, 840],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await L('dialog').evaluate(
          (el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
        ),
        'color editor overflow ' + width,
      );
    }
    await submit();
    assert.equal(await L('[data-a=frame]').count(), 0);
    await click('appearance');
    for (const [width, height] of [
      [774, 515],
      [950, 650],
      [1360, 840],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await L('dialog').evaluate(
          (el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
        ),
        'appearance overflow ' + width,
      );
    }
    const selected = {
      accentColor: '#056A70',
      restColor: '#6188DD',
      vacationColor: '#E57105',
      todayColor: '#009671',
    };
    for (const [key, value] of Object.entries(selected)) {
      await paint(key);
      await L('#hexValue').fill(value);
    }
    assert.equal(await variable('#dayPreview', '--frame'), selected.todayColor);
    await submit();
    await L('dialog').waitFor({ state: 'hidden' });
    assert.deepEqual(
      await page.evaluate(() => [cfg.shifts.length, draft.shifts.length]),
      [2, 3],
      'saving colors committed the shift draft',
    );
    assert.equal(await page.evaluate(() => draft.todayColor), selected.todayColor);
    await click('appearance');
    await paint('todayColor');
    await L('#resetColor').click();
    assert.equal(await variable('#dayPreview', '--frame'), selected.accentColor);
    await click('cancel');
    assert.equal(await page.evaluate(() => draft.todayColor), selected.todayColor);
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
    await page.reload();
    await day().waitFor();
    assert.deepEqual(await page.evaluate(() => [cfg.shifts[0].color, cfg.shifts[2].color, cfg.todayColor]), [
      '#C7384A',
      '#D5FB12',
      '#009671',
    ]);
    assert.equal(await day().evaluate((el) => getComputedStyle(el).getPropertyValue('--frame')), '#009671');
    assert.equal(await variable('.days .cell.off', '--bar'), selected.restColor);
    assert.equal(await variable('html', '--brand-fill'), selected.accentColor);
    assert.equal(await variable('.legend .vac', '--bar'), selected.vacationColor);
    const ink = () => day().evaluate((el) => getComputedStyle(el).getPropertyValue('--c'));
    const darkInk = await ink();
    assert.ok(darkInk);
    await click('theme');
    await L('html[data-theme="light"]').waitFor();
    assert.notEqual(await ink(), darkInk);
    await click('theme');
    await L('html[data-theme="dark"]').waitFor();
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
    await click('nav:beach');
    await click('leave:new');
    await submit();
    await L('dialog').waitFor({ state: 'hidden' });
    await click('nav:calendar');
    await L('.today .vac').waitFor();
    assert.equal(await variable('.today.vac', '--bar'), selected.vacationColor);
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
    await acceptTime('[data-time="1:0"]', '03:40');
    await L('[data-offset="1:0"]').selectOption('1');
    await L('#alarmShift').selectOption('0');
    await L('[data-mins="0:open"]').fill('17');
    await L('#position').selectOption('tl');
    await L('#timeout').selectOption('60');
    assert.equal(await L('#autoStart').isChecked(), false);
    await L('#autoStart + span').click();
    assert.equal(await state('startup'), 'false', 'draft startup must not change the header');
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
    assert.equal(await state('startup'), 'true');
    assert.equal(await state('alerts'), 'true');
    await L('.state-pair').click();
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
      'Passed: picker hit areas, keyboard and icon activation, rolling dials and calendar digits, wheel acceleration, reversal, instant confirmation, tray synchronization, date and time pickers, midnight and leap day, appearance previews, saved colors, startup indicator, two-second spotlight, smooth wheel navigation, reduced motion, today highlight, full color palette, frame color, persistence across themes, repeat switch, repeat settings, Windows sound defaults, fixed navigation, theme, duty rotation, shift mapping, tasks, calendar, cycle editor, validation, leave overlap, shift completion, personal alarms, popup opacity, screen selection, countdown, startup settings, independent audio previews, task alignment, persistence and responsive layout.',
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
