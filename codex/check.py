#!/usr/bin/env python3
"""Codex の Stop hook: スキル一覧の説明文が上限で切られていたら、画面に警告を出す。

前提（Codex 0.163.0 で確かめた）:
- 会話の記録（transcript_path の JSONL）の developer メッセージに「## Skills」の節があり、
  「### Skill roots」に `rN` = 絶対パス、一覧に「- 名前: 説明 (file: rN/…/SKILL.md)」が並ぶ
- 上限を超えると、説明文は末尾の印なしに十数文字で切られる。画面には何も出ない
- さらに超えると「Exceeded skills context budget. All skill descriptions were removed」などの文が入る
切られたかは、一覧の説明文を SKILL.md の description と比べて決める。形が変わると何も出さなくなる。
"""
import glob, json, os, re, sqlite3, subprocess, sys, tempfile

MARKS = ('Exceeded skills context budget', 'omitted from the model-visible skills list because the skills context budget')

def skills_section(path):
    last = None
    if path is None:
        return None
    with open(path, encoding='utf-8', errors='ignore') as f:
        for line in f:
            if '### Available skills' not in line:
                continue
            try:
                d = json.loads(line)
            except ValueError:
                continue
            p = d.get('payload') or {}
            # 一覧は developer メッセージにだけ入る。利用者やアシスタントが同じ節を貼った文は読まない
            if p.get('role') != 'developer':
                continue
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
        if not l.startswith('description:'):
            continue
        v = l[len('description:'):].strip()
        if v == '' or re.fullmatch(r'[|>][+-]?\d*', v):
            # 複数行の値は、字下げした行が続く間だけ。字下げの無い行（次のキー）で止める
            block = []
            for x in lines[i + 1:]:
                if x.strip() and not x.startswith((' ', '\t')):
                    break
                block.append(x.strip())
            return ' '.join(x for x in block if x)
        if v[:1] == '"' and v.endswith('"') and len(v) > 1:
            try:
                return json.loads(v)
            except ValueError:
                return v[1:-1]
        if v[:1] == "'" and v.endswith("'") and len(v) > 1:
            return v[1:-1].replace("''", "'")
        # 引用符の無い値は、「 #」から後ろが YAML のコメント
        return re.sub(r'\s+#.*$', '', v)
    return None

def lists_descriptions(section):
    # 一覧の前の説明に「name, description, and a short path」とあれば、説明文を載せる形（0.163.0 の CLI）。
    # Codex Desktop 0.177.4 は「a name and a short path」で、上限とは関係なく説明文を載せない。その形の空の説明文は切られたとみなさない
    intro = section.split('### Available skills', 1)[0]
    return 'description' in intro

def find_cut(section):
    if not lists_descriptions(section):
        return []
    roots = dict(re.findall(r'^- `(r\d+)` = `([^`]+)`', section, re.M))
    cut = []
    # 説明文は空のこともある（「- 名前: (file: …)」）。空も「切られた」の一種として比べる
    for name, desc, short in re.findall(r'^- (.+?):(?: (.*))? \(file: (r\d+/[^)]+)\)$', section, re.M):
        alias, _, rest = short.partition('/')
        if alias not in roots:
            continue
        full = frontmatter_description(os.path.join(roots[alias], rest))
        if full is None:
            continue
        norm = lambda s: re.sub(r'\s+', ' ', s).strip()
        desc = desc or ''
        if len(norm(desc)) < len(norm(full)) and norm(full).startswith(norm(desc)):
            cut.append(name)
    return cut

def logged_cut(thread_id):
    """Codex のログ（~/.codex/logs_*.sqlite）から、この会話で説明文を切った記録を探す。

    前提（Codex 0.163.0 の CLI と、Desktop の app-server で確かめた）: 上限に合わせて説明文を切ると、logs テーブルに
    thread_id 付きで「truncated skill metadata to fit skills context budget … truncated_skill_descriptions=N」が残る。
    Desktop は会話の記録にスキル一覧を入れないことがあるので、こちらで見る。切った数を返し、記録が無ければ 0。
    """
    if not thread_id:
        return 0
    home = os.environ.get('CODEX_HOME') or os.path.expanduser('~/.codex')
    for db in sorted(glob.glob(os.path.join(home, 'logs_*.sqlite')), reverse=True):
        try:
            con = sqlite3.connect(f'file:{db}?mode=ro', uri=True, timeout=1)
            row = con.execute(
                "select feedback_log_body from logs where thread_id = ? and feedback_log_body like ? "
                "order by ts desc, ts_nanos desc limit 1",
                (thread_id, '%truncated skill metadata to fit skills context budget%'),
            ).fetchone()
            con.close()
        except sqlite3.Error:
            continue
        if row and row[0]:
            n = re.search(r'truncated_skill_descriptions=(\d+)', row[0])
            o = re.search(r'omitted_skills=(\d+)', row[0])
            return (int(n.group(1)) if n else 0) + (int(o.group(1)) if o else 0)
    return 0

def lang_code():
    # Codex には言語の設定が無いので、LC_ALL と LC_MESSAGES を先に見て、無ければ macOS の言語の設定を見る。
    # macOS のシェルは LANG=en_US でも、画面の言語は日本語のことがある（この Mac がそうだった）
    for k in ('LC_ALL', 'LC_MESSAGES'):
        v = os.environ.get(k) or ''
        if v and not re.match(r'^(C|POSIX)([._@]|$)', v):
            return v
    if sys.platform == 'darwin':
        try:
            out = subprocess.run(['defaults', 'read', '-g', 'AppleLanguages'], capture_output=True, text=True, timeout=2).stdout
            m = re.search(r'"?([a-z]{2})', out)
            if m:
                return m.group(1)
        except (OSError, subprocess.SubprocessError):
            pass
    return os.environ.get('LANG') or ''

def main():
    try:
        e = json.load(sys.stdin)
    except ValueError:
        return
    path, sid = e.get('transcript_path'), str(e.get('session_id') or '')
    if not path or not os.path.exists(path):
        path = None
    marker = os.path.join(tempfile.gettempdir(), 'codex-skill-budget-warned-' + re.sub(r'[^\w-]', '', sid))
    if sid and os.path.exists(marker):
        return
    section = skills_section(path)
    cut = find_cut(section) if section else []
    logged = logged_cut(sid)
    if not cut and not logged and not (section and any(m in section for m in MARKS)):
        return
    names = ', '.join(cut[:8]) + (f' +{len(cut) - 8}' if len(cut) > 8 else '')

    if lang_code().startswith('ja'):
        msg = ('🚨 (ﾟДﾟ;) スキル一覧が上限を超えて、説明文が省かれています。'
               'あまり使わないスキルやプラグインを外してください。')
    else:
        msg = ('🚨 (ﾟДﾟ;) The skill listing is over budget, so skill descriptions are being cut. '
               'Remove skills or plugins you rarely use.')
    if not names and logged:
        # 会話の記録にスキル一覧が無いとき（Desktop）は、名前がわからないので数だけ出す
        names = f'{logged} 件' if lang_code().startswith('ja') else f'{logged} skills'
    if names:
        msg += f'\n✂ {names}'
    print(json.dumps({'systemMessage': msg}, ensure_ascii=False))
    # 同じ会話で 2 回出さないための印。書けなくても警告は出す
    if sid:
        try:
            open(marker, 'w').close()
        except OSError:
            pass

if __name__ == '__main__':
    main()
