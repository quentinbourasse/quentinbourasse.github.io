from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from config import AppConfig


class ConfigTest(unittest.TestCase):
    def test_web_config_from_env(self) -> None:
        env = {
            "WEB_HOST": "0.0.0.0",
            "WEB_PORT": "9000",
            "WEB_AUTH_TOKEN": "secret-token",
            "WEB_MAX_JSON_BYTES": "12345",
        }
        with patch.dict(os.environ, env, clear=False):
            config = AppConfig.from_env()

        self.assertEqual(config.web_host, "0.0.0.0")
        self.assertEqual(config.web_port, 9000)
        self.assertEqual(config.web_auth_token, "secret-token")
        self.assertEqual(config.web_max_json_bytes, 12345)


if __name__ == "__main__":
    unittest.main()
