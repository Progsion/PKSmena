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
function previewWrite(config, audio, alarmAudio) {
  try {
    if (alarmAudio) localStorage.setItem('smena-1-alarmAudio', alarmAudio);
    if (audio) localStorage.setItem('smena-1-audio', audio);
    localStorage.setItem('smena-1-config', config);
  } catch (e) {
    if (e.name === 'QuotaExceededError') return false;
    cache.config = config;
    if (audio) cache.audio = audio;
    if (alarmAudio) cache.alarmAudio = alarmAudio;
  }
  return true;
}
let playing;
function previewNotice(title, detail, json, bytes, alarm) {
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
  const sound = alarm ? c.alarmSound : c.sound;
  const volume = (alarm ? c.alarmVolume : c.volume) / 100;
  const file = alarm ? c.alarmFile : c.file;
  if (sound === 'file' && volume > 0) {
    const mime = file.toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav';
    player = playing = new Audio(
      'data:' + mime + ';base64,' + (bytes || previewRead(alarm ? 'alarmAudio' : 'audio')),
    );
    player.volume = volume;
    player.play().catch(() => {});
  } else if ((sound === 'beep' || sound === 'tone') && volume > 0) {
    try {
      const ctx = new AudioContext();
      player = playing = {
        pause: () => {
          if (ctx.state !== 'closed') ctx.close().catch(() => {});
        },
      };
      for (const delta of alarm ? [0, 0.39] : [0]) {
        const o = ctx.createOscillator(),
          gain = ctx.createGain(),
          start = ctx.currentTime + delta;
        o.frequency.value = 740;
        o.connect(gain);
        gain.connect(ctx.destination);
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.4 * volume, start + 0.008);
        gain.gain.setValueAtTime(0.4 * volume, start + 0.23);
        gain.gain.linearRampToValueAtTime(0, start + 0.28);
        o.start(start);
        o.stop(start + 0.28);
        if (!alarm || delta) o.onended = player.pause;
      }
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
