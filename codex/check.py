#!/usr/bin/env python3
"""Codex の Stop hook: スキル一覧の説明文が上限で切られていたら、画面に警告を出す。

前提（Codex 0.163.0 で確かめた）:
- 会話の記録（transcript_path の JSONL）の developer メッセージに「## Skills」の節があり、
  「### Skill roots」に `rN` = 絶対パス、一覧に「- 名前: 説明 (file: rN/…/SKILL.md)」が並ぶ
- 上限を超えると、説明文は末尾の印なしに十数文字で切られる。画面には何も出ない
- さらに超えると「Exceeded skills context budget. All skill descriptions were removed」などの文が入る
切られたかは、一覧の説明文を SKILL.md の description と比べて決める。形が変わると何も出さなくなる。
"""
import json, os, re, sys, tempfile

MARKS = ('Exceeded skills context budget', 'omitted from the model-visible skills list because the skills context budget')

def skills_section(path):
    last = None
    with open(path, encoding='utf-8', errors='ignore') as f:
        for line in f:
            if '### Available skills' not in line:
                continue
            try:
                d = json.loads(line)
            except ValueError:
                continue
            p = d.get('payload') or {}
            for c in p.get('content') or []:
                t = c.get('text') or ''
                if '### Available skills' in t:
                    last = t
    return last

def frontmatter_description(path):
    try:
        with open(path, encoding='utf-8', errors='ignore') as f:
            text = f.read(20000)
    except OSError:
        return None
    m = re.match(r'---\s*\n(.*?)\n---', text, re.S)
    if not m:
        return None
    lines = m.group(1).split('\n')
    for i, l in enumerate(lines):
        if l.startswith('description:'):
            v = l[len('description:'):].strip()
            if v in ('|', '>', '|-', '>-', ''):
                v = ' '.join(x.strip() for x in lines[i + 1:] if x.startswith((' ', '\t')))
            return v.strip().strip('"\'')
    return None

def find_cut(section):
    roots = dict(re.findall(r'^- `(r\d+)` = `([^`]+)`', section, re.M))
    cut = []
    for name, desc, short in re.findall(r'^- (.+?): (.*) \(file: (r\d+/[^)]+)\)$', section, re.M):
        alias, _, rest = short.partition('/')
        full = frontmatter_description(os.path.join(roots.get(alias, ''), rest))
        if full is None:
            continue
        norm = lambda s: re.sub(r'\s+', ' ', s).strip()
        if len(norm(desc)) < len(norm(full)) and norm(full).startswith(norm(desc)):
            cut.append(name)
    return cut

def main():
    try:
        e = json.load(sys.stdin)
    except ValueError:
        return
    path, sid = e.get('transcript_path'), str(e.get('session_id') or '')
    if not path or not os.path.exists(path):
        return
    marker = os.path.join(tempfile.gettempdir(), 'codex-skill-budget-warned-' + re.sub(r'[^\w-]', '', sid))
    if sid and os.path.exists(marker):
        return
    section = skills_section(path)
    if section is None:
        return
    cut = find_cut(section)
    if not cut and not any(m in section for m in MARKS):
        return
    names = ', '.join(cut[:8]) + (f' +{len(cut) - 8}' if len(cut) > 8 else '')
    lang = os.environ.get('LC_ALL') or os.environ.get('LC_MESSAGES') or os.environ.get('LANG') or ''
    if lang.startswith('ja'):
        msg = ('🚨 (ﾟДﾟ;) スキル一覧が上限を超えて、説明文が省かれています。'
               'あまり使わないスキルやプラグインを外してください。')
    else:
        msg = ('🚨 (ﾟДﾟ;) The skill listing is over budget, so skill descriptions are being cut. '
               'Remove skills or plugins you rarely use.')
    if names:
        msg += f'\n✂ {names}'
    if sid:
        open(marker, 'w').close()
    print(json.dumps({'systemMessage': msg}, ensure_ascii=False))

if __name__ == '__main__':
    main()
