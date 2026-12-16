"""python3 -I codex/test_check.py で流す。判定の関数を、Codex 0.163.0 の記録をまねた節で確かめる"""
import importlib.util, os, tempfile, unittest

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
        return (f'## Skills\n### Skill roots\n- `r0` = `{self.root}`\n### Available skills\n'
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

if __name__ == '__main__':
    unittest.main()
