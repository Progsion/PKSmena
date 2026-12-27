// Run from the project root after building the HTML preview.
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
      'Passed: calendar, cycle editor, validation, leave overlap, alarms, popup, persistence and responsive widths.',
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
