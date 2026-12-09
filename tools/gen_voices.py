import json, os, subprocess, sys, time
BASE = '/home/hatch/workspace/tokimeki-satoko'
OUT = os.path.join(BASE, 'audio/voice')
os.makedirs(OUT, exist_ok=True)
lines = json.load(open(os.path.join(BASE, 'tools/lines.json')))
STYLE = '明るく優しく、少しおっちょこちょいな若い女性の声で、抑揚をしっかりつけて、セリフとして自然に読んでください'
manifest = {}
done = skip = fail = 0
failed_items = []
for i, item in enumerate(lines, 1):
    name = f'v{i:04d}.mp3'
    path = os.path.join(OUT, name)
    manifest[item['template']] = f'audio/voice/{name}'
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        skip += 1
        continue
    pcm = f'/tmp/voice_{i:04d}.pcm'
    ok = False
    last_err = ''
    for attempt in range(1, 6):
        r = subprocess.run(['python3', os.path.expanduser('~/workspace/custom-connectors/custom.google-gemini/bin/gemini_tts.py'),
                            'Sulafat', STYLE, item['reading'], pcm],
                           capture_output=True, text=True, timeout=180)
        if r.returncode == 0:
            ok = True
            break
        last_err = (r.stdout + r.stderr)[-300:]
        if '429' in last_err or 'Too Many Requests' in last_err:
            print(f'RATE-LIMIT {i} (試行{attempt}/5): 60秒待って再試行', flush=True)
            time.sleep(60)
            continue
        print(f'FAIL {i} (試行{attempt}/5): {last_err}', flush=True)
        time.sleep(10)
    if not ok:
        print(f'FAIL {i}: 最終失敗、後で再試行対象にする: {last_err}', flush=True)
        failed_items.append(i)
        fail += 1
        continue
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1',
                    '-i', pcm, '-codec:a', 'libmp3lame', '-b:a', '48k', path], check=True)
    os.remove(pcm)
    done += 1
    if done % 25 == 0:
        print(f'進捗: 生成{done} スキップ{skip} 失敗{fail} / 全{len(lines)}', flush=True)
    time.sleep(3)
json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), ensure_ascii=False, indent=0)
print(f'完了: 生成{done} スキップ{skip} 失敗{fail} / 全{len(lines)}', flush=True)
if failed_items:
    print(f'未生成（再試行要）: {failed_items}', flush=True)
