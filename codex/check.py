#!/usr/bin/env python3
"""説明が消えたときと、短縮されて100文字未満になったときだけ知らせる。"""
import glob, json, os, re, sqlite3, subprocess, sys, tempfile

MIN_DESCRIPTION_CHARS = 100
OMITTED_MARK = 'omitted from the model-visible skills list because the skills context budget'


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

def find_cut(section):
    """短縮された説明文だけを、スキル名と残った文字数の組で返す。"""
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
        full = ' '.join(full.split())
        desc = ' '.join((desc or '').split())
        # 元から「…」で終わる文もあるので、全文と比べてから省略記号を外す。
        if desc == full:
            continue
        if not full.startswith(desc):
            desc = re.sub(r'(?:\.\.\.|…)$', '', desc).rstrip()
        if len(desc) < len(full) and full.startswith(desc):
            cut.append((name, len(desc)))
    return cut

def logged_omissions(thread_id):
    # ログの短縮件数だけでは残った文字数が分からないので、一覧から消えた件数だけ使う。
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
            o = re.search(r'omitted_skills=(\d+)', row[0])
            return int(o.group(1)) if o else 0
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

def warning(section, omitted):
    cut = find_cut(section)
    missing = [name for name, size in cut if size == 0]
    short = [name for name, size in cut if 0 < size < MIN_DESCRIPTION_CHARS]
    all_removed = 'All skill descriptions were removed' in section
    if not (missing or short or omitted or all_removed or OMITTED_MARK in section):
        return ''
    ja = lang_code().startswith('ja')
    lines = []

    def names(items):
        return ', '.join(items[:8]) + (f' +{len(items) - 8}' if len(items) > 8 else '')

    if missing:
        lines.append(('🚨 説明文がありません。' if ja else '🚨 Missing descriptions: ') + names(missing))
    elif all_removed:
        lines.append('🚨 すべてのスキルの説明文が省かれました。' if ja else '🚨 All skill descriptions were removed.')
    if omitted:
        lines.append(f'🚨 一覧からスキルが{omitted}件省かれました。' if ja else f'🚨 {omitted} skills omitted.')
    elif OMITTED_MARK in section:
        lines.append('🚨 一覧から省かれたスキルがあります。' if ja else '🚨 Some skills were omitted.')
    if short:
        lines.append(('⚠️ 説明文が100文字未満に短縮されました。' if ja else '⚠️ Descriptions shortened to under 100 characters: ') + names(short))
    return '\n'.join(lines)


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
    msg = warning(section or '', logged_omissions(sid))
    if not msg:
        return
    print(json.dumps({'systemMessage': msg}, ensure_ascii=False))
    # 同じ会話で 2 回出さないための印。書けなくても警告は出す
    if sid:
        try:
            open(marker, 'w').close()
        except OSError:
            pass

if __name__ == '__main__':
    main()
