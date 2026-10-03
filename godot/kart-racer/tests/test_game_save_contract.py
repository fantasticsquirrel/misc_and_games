"""Resume must be wired into the real player flow, not only a spare codec."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class GameSaveContract(unittest.TestCase):
    def test_player_flow_wires_pause_save_and_cold_resume(self):
        game = (ROOT / "game.gd").read_text()
        self.assertIn('const SAVE := preload("res://race_save.gd")', game)
        self.assertIn('func _save_current_run()', game)
        self.assertIn('func resume_saved_race()', game)
        self.assertIn('SAVE.write_state(', game)
        self.assertIn('SAVE.read_state(', game)
        self.assertIn('NOTIFICATION_APPLICATION_PAUSED', game)
        self.assertIn('phase = "paused"', game)


if __name__ == "__main__":
    unittest.main()
