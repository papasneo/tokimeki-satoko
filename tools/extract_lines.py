import re, json, sys
s = open('/home/hatch/workspace/tokimeki-satoko/index.html').read()
FACES = {'normal','smile','blush','surprise','pout','sad','drunk'}
lines = set()

def add(t):
    t = t.strip()
    if len(t) >= 2:
        lines.add(t)

# 1) [face, 'text'] ペア
for m in re.finditer(r"\[\s*'(\w+)'\s*,\s*'([^']{2,})'\s*\]", s):
    if m.group(1) in FACES: add(m.group(2))
for m in re.finditer(r'\[\s*"(\w+)"\s*,\s*"([^"]{2,})"\s*\]', s):
    if m.group(1) in FACES: add(m.group(2))
# 2) S('...') / S(`...`) / S(pick([...]))
for m in re.finditer(r"\bS\(\s*'([^']{2,})'", s): add(m.group(1))
for m in re.finditer(r"\bS\(\s*`([^`]{2,})`", s): add(m.group(1))
for m in re.finditer(r"\bS\(\s*pick\(\[([^\]]*)\]\)", s):
    for q in re.finditer(r"'([^']{2,})'", m.group(1)): add(q.group(1))
# 3) say('さとこ...', '...')
for m in re.finditer(r"say\('さとこ[^']*',\s*'([^']{2,})'", s): add(m.group(1))
for m in re.finditer(r"say\('さとこ[^']*',\s*`([^`]{2,})`", s): add(m.group(1))
# 4) MSGS の text:
mi = s.find('const MSGS')
if mi >= 0:
    seg = s[mi:mi+20000]
    end = seg.find('\n];')
    seg = seg[:end] if end>0 else seg
    for m in re.finditer(r"text:\s*'([^']{2,})'", seg): add(m.group(1))
    for m in re.finditer(r"text:\s*`([^`]{2,})`", seg): add(m.group(1))
# 5) SPOTS の invite / closeHigh
for m in re.finditer(r"invite:\s*'([^']{2,})'", s): add(m.group(1))
for m in re.finditer(r"closeHigh:\s*'([^']{2,})'", s): add(m.group(1))

def clean(t):
    t = t.replace('{nick}', '').replace('{name}', '')
    # ${...} はゲーム内変数で音声では読めないので置き換える（2026-12-09判明：
    # '${streak}' と '${sp.name}' が reading に残り、TTSが文字通り読んでしまう）
    t = t.replace('${streak}回連続', 'すごい連続記録')
    t = t.replace('${sp.name}', 'ここ')
    t = re.sub(r'\$\{[^}]*\}', '', t)
    t = re.sub(r'、{2,}', '、', t)
    t = t.lstrip('、・… ')
    t = re.sub(r'\s+', ' ', t).strip()
    return t

out = []
for t in sorted(lines):
    c = clean(t)
    if len(c) >= 2:
        out.append({'template': t, 'reading': c})
print(f"抽出: {len(out)} 件 / 総文字数(読み): {sum(len(o['reading']) for o in out)}")
json.dump(out, open('/home/hatch/workspace/tokimeki-satoko/tools/lines.json','w'), ensure_ascii=False, indent=1)
