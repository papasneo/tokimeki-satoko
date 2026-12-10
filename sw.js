const CACHE = 'tokimeki-satoko-v13';
const CORE = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// 更新チェック用 version.json：キャッシュを使わず常にネットワークから取得（失敗時のみ過去のキャッシュ、新たには保存しない）
function versionFetch(req) {
  return fetch(req, {cache: 'no-store'}).catch(() => caches.match(req, {ignoreSearch: true}).then(hit => hit || Response.error()));
}
// ボイス mp3：キャッシュ優先・再検証なし（事前ダウンロードでキャッシュに載る。版が上がればキャッシュごと入れ替わる）。
// <audio> は Range 付きで取りに来ることがあるので、キャッシュ済みなら 206 を組み立てて返す（iOS Safari 対策）。
function rangeResponse(res, range) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return res;
  return res.arrayBuffer().then(buf => {
    const size = buf.byteLength;
    let start, end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */' + size}});
    return new Response(buf.slice(start, end + 1), {status: 206, statusText: 'Partial Content', headers: {
      'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes'}});
  });
}
function voiceFetch(req) {
  const range = req.headers.get('range');
  return caches.match(req, {ignoreSearch: true, ignoreVary: true}).then(hit => {
    if (hit) return range ? rangeResponse(hit, range) : hit;
    if (range) return fetch(req);   // 未キャッシュの部分取得はそのまま通す（206 はキャッシュに保存できない）
    return fetch(req).then(res => {
      if (res && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); }
      return res;
    });
  });
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const path = new URL(e.request.url).pathname;
  if (/\/version\.json$/.test(path)) { e.respondWith(versionFetch(e.request)); return; }
  if (/\/audio\/voice\/[^/]+\.mp3$/.test(path)) { e.respondWith(voiceFetch(e.request)); return; }
  e.respondWith(
    caches.match(e.request, {ignoreSearch: true}).then(hit => {
      const net = fetch(e.request).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
