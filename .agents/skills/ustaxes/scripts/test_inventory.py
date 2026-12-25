"""Exercise the local backup inventory CLI with synthetic data only."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class InventoryTest(unittest.TestCase):
    def run_inventory(self, contents, year="2025"):
        with tempfile.TemporaryDirectory() as directory:
            backup = Path(directory) / "private-filename.json"
            backup.write_bytes(contents)
            result = subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).with_name("inventory.py")),
                    str(backup),
                    "--year",
                    year,
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(backup.read_bytes(), contents)
            self.assertNotIn("private", result.stdout + result.stderr)
            return result

    def test_requested_year_and_shared_assets(self):
        data = {
            "activeYear": "Y2024",
            "Y2024": {"taxPayer": {}, "w2s": [], "f1099s": []},
            "Y2025": {
                "taxPayer": {"primaryPerson": {"ssid": "private-id"}},
                "w2s": [{"income": 98765}, {}],
                "f1099s": [
                    {"type": "INT", "payer": "private-payer"},
                    {"type": "private-unknown"},
                ],
            },
            "assets": [{"name": "private-asset"}],
        }
        result = self.run_inventory(json.dumps(data).encode())
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout),
            {
                "requested_year": "2025",
                "active_year_in_backup": "2024",
                "primary_record_present": True,
                "filing_status_present": False,
                "selected_record_counts": {
                    "W-2": 2,
                    "1099 total": 2,
                    "1099-INT": 1,
                    "1099 unrecognized type": 1,
                },
                "shared_asset_count_all_years": 1,
            },
        )

    def test_missing_year_does_not_fall_back(self):
        result = self.run_inventory(
            b'{"activeYear":"Y2024","Y2024":{"taxPayer":{},"w2s":[],"f1099s":[]},"assets":[]}'
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        self.assertIn("year absent", result.stderr)

    def test_bad_backups_do_not_echo_input(self):
        for contents in (
            b'{"private":',
            b'{"activeYear":"private-id"}',
            b'{"activeYear":"Y2025","Y2025":{"taxPayer":{},"w2s":["private"]}}',
        ):
            with self.subTest(contents=contents):
                result = self.run_inventory(contents)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, "")
                self.assertNotIn("Traceback", result.stderr)


if __name__ == "__main__":
    unittest.main()
