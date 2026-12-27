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
    // Track coordinates and focus through short/long titles, year transitions
    // and calendar grids that change the vertical scrollbar.
    for (const width of [1360, 1024, 840, 420]) {
      await page.setViewportSize({ width, height: 820 });
      const result = await page.evaluate(async () => {
        const controls = ['.month', '[data-a="move:-1"]', '[data-a="move:1"]', '[data-a="today"]'];
        const positions = () =>
          controls.map((sel) => {
            const { x, y, width, height } = document.querySelector(sel).getBoundingClientRect();
            return [x, y, width, height];
          });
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
        }
        return 'ok';
      });
      assert.equal(result, 'ok', 'width ' + width + ': ' + result);
      await click('today');
      await day().waitFor();
    }
    await page.setViewportSize({ width: 1360, height: 840 });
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
    await click('cancel');
    await page.reload();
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
    await click('addAlarm:1');
    await L('[data-time="1:0"]').fill('03:40');
    await L('[data-offset="1:0"]').selectOption('1');
    await L('[data-mins="0:open"]').fill('17');
    await L('#position').selectOption('tl');
    await L('#timeout').selectOption('60');
    await L('#sound').selectOption('file');
    await L('#soundFile').setInputFiles({
      name: 'пример.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('RIFF1234WAVEdata'),
    });
    await L('label.file').filter({ hasText: 'пример.wav' }).waitFor();
    await L('#sound').selectOption('mute');
    await click('test');
    await L('.browser-notice.tl').first().click();
    await click('save');
    await saved();
    await page.reload();
    await L('.today .load').waitFor();
    assert.match(await day().innerText(), /Склад/);
    await click('nav:bell');
    assert.equal(await L('#enabled').isChecked(), true);
    assert.equal(await L('[data-time="1:0"]').inputValue(), '03:40');
    assert.equal(await L('[data-offset="1:0"]').inputValue(), '1');
    assert.equal(await L('[data-mins="0:open"]').inputValue(), '17');
    assert.equal(await L('#sound').inputValue(), 'mute');
    assert.equal(await L('#position').inputValue(), 'tl');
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
    assert.deepEqual(errors, []);
    console.log(
      'Passed: fixed navigation, theme, duty rotation, shift mapping, tasks, calendar, cycle editor, validation, leave overlap, alarms, popup, persistence and responsive widths.',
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
