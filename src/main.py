from __future__ import annotations

from config import AppConfig
from ui.app import DartsMvpApp


def main() -> None:
    config = AppConfig.from_env()
    app = DartsMvpApp(config)
    app.run()


if __name__ == "__main__":
    main()
