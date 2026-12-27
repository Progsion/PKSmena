window.browserPreview = true;
const cache = {};
function previewRead(key) {
  try {
    return localStorage.getItem('smena-1-' + key) || '';
  } catch {
    return cache[key] || '';
  }
}
function previewSeen(value) {
  cache.seen = value;
  try {
    localStorage.setItem('smena-1-seen', value);
  } catch {}
}
function previewWrite(config, audio) {
  try {
    if (audio) localStorage.setItem('smena-1-audio', audio);
    localStorage.setItem('smena-1-config', config);
  } catch (e) {
    if (e.name === 'QuotaExceededError') return false;
    cache.config = config;
    if (audio) cache.audio = audio;
  }
  return true;
}
let playing;
function previewNotice(title, detail, json, bytes) {
  const c = JSON.parse(json),
    box = document.createElement('button');
  box.className = 'browser-notice ' + c.position;
  box.style.opacity = 1 - c.transparency / 100;
  const heading = document.createElement('strong');
  heading.textContent = title;
  box.append(heading, document.createTextNode(detail));
  document.body.append(box);
  if (playing) playing.pause();
  let player;
  if (c.sound === 'file') {
    const mime = c.file.toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';
    player = playing = new Audio('data:' + mime + ';base64,' + (bytes || previewRead('audio')));
    player.play().catch(() => {});
  } else if (c.sound === 'beep') {
    try {
      const ctx = new AudioContext(),
        o = ctx.createOscillator(),
        gain = ctx.createGain();
      o.frequency.value = 740;
      o.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
      o.start();
      o.stop(ctx.currentTime + 0.35);
      o.onended = () => ctx.close();
    } catch {}
  }
  box.onclick = () => {
    box.remove();
    player?.pause();
  };
  if (c.timeout) setTimeout(() => box.click(), c.timeout * 1000);
}
(async () => {
  const go = new Go();
  const data = Uint8Array.from(atob('WASM_BASE64'), (c) => c.charCodeAt(0));
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  const { instance } = await WebAssembly.instantiate(
    await new Response(stream).arrayBuffer(),
    go.importObject,
  );
  await go.run(instance);
})().catch((err) => {
  document.querySelector('#app').textContent =
    'Откройте скачанный HTML в современном Edge или Chrome. ' + err;
});
