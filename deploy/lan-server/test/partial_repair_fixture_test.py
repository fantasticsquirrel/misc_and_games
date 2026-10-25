"""Exact disposable-container adapter templates; no privileged fixture execution."""
import hashlib
import importlib.util
from pathlib import Path
import unittest
from netlink_unit_test import render

PATH = Path(__file__).with_name('partial-repair.integration.py')
spec = importlib.util.spec_from_file_location('partial_repair_fixture', PATH)
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class PartialRepairFixtureTests(unittest.TestCase):
    def test_only_exact_historical_netlink_and_devices_templates_are_admitted(self):
        legacy = render('render_legacy_application_unit').encode()
        previous = render('render_netlink_application_unit').encode()
        current = render('render_application_unit').encode()
        variants = fixture.application_unit_templates(legacy)
        self.assertEqual(set(variants), {hashlib.sha256(value).hexdigest() for value in (legacy, previous, current)})
        self.assertEqual(variants[hashlib.sha256(current).hexdigest()],
                         {'runtimeDirectory': '/run/little-game-hub-app', 'runtimeDirectoryMode': '0700'})
        self.assertIsNone(variants[hashlib.sha256(legacy).hexdigest()]['runtimeDirectory'])
        self.assertNotIn(hashlib.sha256(current + b'# arbitrary edit\n').hexdigest(), variants)

    def test_nonhistorical_initial_template_is_refused(self):
        for source in (render('render_application_unit').encode(), b'not a unit',
                       render('render_legacy_application_unit').encode() + b'RuntimeDirectory=other\n'):
            with self.assertRaises(fixture.ProofError):
                fixture.application_unit_templates(source)


if __name__ == '__main__':
    unittest.main()
