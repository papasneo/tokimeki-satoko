// 一時スクリプト：デートスポットの intro から地の文を外す（バナーで場所は伝わるため）
const fs = require('fs');
let s = fs.readFileSync('index.html', 'utf8');
const a = s.indexOf('const SPOTS = {'), b = s.indexOf('const DECLINES');
let part = s.slice(a, b), n = 0;
part = part.replace(/    intro:\[\['N','[^']*'\],\[/g, () => { n++; return '    intro:[['; });
s = s.slice(0, a) + part + s.slice(b);
fs.writeFileSync('index.html', s);
console.log('replaced', n);
