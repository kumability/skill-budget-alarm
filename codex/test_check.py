"""python3 -I codex/test_check.py で流す。判定の関数を、Codex 0.163.0 の記録をまねた節で確かめる"""
import importlib.util, json, os, tempfile, unittest

spec = importlib.util.spec_from_file_location('check', os.path.join(os.path.dirname(__file__), 'check.py'))
check = importlib.util.module_from_spec(spec); spec.loader.exec_module(check)

FULL = 'Use this when the user asks about the weather in a city and wants a forecast for the coming week.'

class FindCut(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        for n in ('a', 'b'):
            os.makedirs(os.path.join(self.root, n))
            with open(os.path.join(self.root, n, 'SKILL.md'), 'w') as f:
                f.write(f'---\nname: {n}\ndescription: {FULL}\n---\nbody\n')

    def section(self, a, b):
        return (f'## Skills\nEach entry includes a name, description, and a short path.\n### Skill roots\n- `r0` = `{self.root}`\n### Available skills\n'
                f'- a: {a} (file: r0/a/SKILL.md)\n- b: {b} (file: r0/b/SKILL.md)\n')

    def test_full_descriptions_are_not_cut(self):
        self.assertEqual(check.find_cut(self.section(FULL, FULL)), [])

    def test_shortened_descriptions_are_cut(self):
        self.assertEqual(check.find_cut(self.section(FULL[:12], FULL)), ['a'])

    def test_unknown_root_is_skipped(self):
        self.assertEqual(check.find_cut(self.section(FULL[:12], FULL).replace('r0/a', 'r9/a')), [])

    def test_block_scalar_description(self):
        with open(os.path.join(self.root, 'b', 'SKILL.md'), 'w') as f:
            f.write(f'---\nname: b\ndescription: >\n  {FULL}\n---\n')
        self.assertEqual(check.find_cut(self.section(FULL, FULL[:20])), ['b'])

    def write_b(self, front):
        with open(os.path.join(self.root, 'b', 'SKILL.md'), 'w') as f:
            f.write(f'---\nname: b\n{front}\n---\n')

    def test_block_stops_at_next_key(self):
        self.write_b(f'description: >\n  {FULL}\nmetadata:\n  short-description: extra')
        self.assertEqual(check.find_cut(self.section(FULL, FULL)), [])

    def test_comment_is_not_part_of_value(self):
        self.write_b(f'description: {FULL} # note')
        self.assertEqual(check.find_cut(self.section(FULL, FULL)), [])

    def test_quoted_value(self):
        self.write_b(f'description: "{FULL}"')
        self.assertEqual(check.find_cut(self.section(FULL, FULL)), [])

    def test_empty_description_is_cut(self):
        text = self.section(FULL, FULL).replace(f'- a: {FULL} (file:', '- a: (file:')
        self.assertEqual(check.find_cut(text), ['a'])

    def test_names_only_listing_is_cut(self):
        # Desktop で上限を大きく超えると、説明文がすべて外されて名前だけになる
        text = self.section(FULL, FULL).replace('a name, description, and a short path', 'a name and a short path')
        text = text.replace(f'- a: {FULL} (file:', '- a: (file:').replace(f'- b: {FULL} (file:', '- b: (file:')
        self.assertEqual(check.find_cut(text), ['a', 'b'])


class SkillsSection(unittest.TestCase):
    def test_reads_developer_message_only(self):
        path = os.path.join(tempfile.mkdtemp(), 'rollout.jsonl')
        dev = {'type': 'response_item', 'payload': {'type': 'message', 'role': 'developer', 'content': [{'text': '### Available skills\n- dev'}]}}
        user = {'type': 'response_item', 'payload': {'type': 'message', 'role': 'user', 'content': [{'text': '### Available skills\n- pasted'}]}}
        with open(path, 'w') as f:
            f.write(json.dumps(dev) + '\n' + json.dumps(user) + '\n')
        self.assertIn('- dev', check.skills_section(path))


class LoggedCut(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp()
        os.environ['CODEX_HOME'] = self.home
        import sqlite3
        con = sqlite3.connect(os.path.join(self.home, 'logs_2.sqlite'))
        con.execute('create table logs (ts integer, ts_nanos integer, thread_id text, feedback_log_body text)')
        con.execute("insert into logs values (1, 0, 't1', 'x: truncated skill metadata to fit skills context budget budget_limit=5440 total_skills=161 included_skills=161 omitted_skills=0 truncated_description_chars_per_skill=282 truncated_skill_descriptions=161')")
        con.execute("insert into logs values (1, 0, 't2', 'something else')")
        con.commit(); con.close()

    def tearDown(self):
        os.environ.pop('CODEX_HOME', None)

    def test_reads_count_for_thread(self):
        self.assertEqual(check.logged_cut('t1'), 161)

    def test_no_record_is_zero(self):
        self.assertEqual(check.logged_cut('t2'), 0)
        self.assertEqual(check.logged_cut(''), 0)

    def test_missing_db_is_zero(self):
        os.environ['CODEX_HOME'] = tempfile.mkdtemp()
        self.assertEqual(check.logged_cut('t1'), 0)


if __name__ == '__main__':
    unittest.main()
