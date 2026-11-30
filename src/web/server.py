from __future__ import annotations

import argparse
import hmac
import json
import mimetypes
import socket
import sys
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from typing import Any
from urllib.parse import parse_qs, urlparse

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from camera.camera_service import CameraConfig, CameraService
from config import AppConfig
from web.app_state import (
    WebDartsState,
    WebStateError,
    calibration_payload_from_json,
    new_game_payload_from_json,
    point_from_payload,
)

STATIC_DIR = Path(__file__).resolve().parent / "static"
CAMERA_STATIC_DIR = STATIC_DIR.with_name("camera_static")


def _cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:
        raise RuntimeError(
            "OpenCV is required for the web video stream. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return cv2


def _np() -> Any:
    try:
        import numpy as np
    except ImportError as exc:
        raise RuntimeError(
            "NumPy is required for the web video stream. Install dependencies with "
            "`pip install -r requirements.txt`."
        ) from exc
    return np


class CameraRuntime:
    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.camera: CameraService | None = None
        self.lock = Lock()

    def read(self) -> Any:
        with self.lock:
            if self.camera is None or not self.camera.is_opened:
                self.camera = CameraService(
                    CameraConfig(
                        index=self.config.camera_index,
                        width=self.config.camera_width,
                        height=self.config.camera_height,
                        fps=self.config.camera_fps,
                    )
                )
                self.camera.open()
            return self.camera.read()

    def release(self) -> None:
        with self.lock:
            if self.camera is not None:
                self.camera.release()
                self.camera = None


class DartsWebServer(ThreadingHTTPServer):
    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[BaseHTTPRequestHandler],
        state: WebDartsState,
        camera_runtime: CameraRuntime,
    ) -> None:
        super().__init__(server_address, handler_class)
        self.state = state
        self.camera_runtime = camera_runtime


class DartsRequestHandler(BaseHTTPRequestHandler):
    server: DartsWebServer
    server_version = "DartsMVP/0.1"

    def log_message(self, format: str, *args: object) -> None:
        sys.stdout.write("%s - %s\n" % (self.address_string(), format % args))

    def log_request(self, code: int | str = "-", size: int | str = "-") -> None:
        method = getattr(self, "command", None) or "-"
        path = getattr(self, "path", "").split("?", 1)[0]
        self.log_message("%r %s %s", f"{method} {path}", code, size)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/":
            self._serve_static("index.html")
        elif parsed.path == "/camera":
            self.send_response(HTTPStatus.PERMANENT_REDIRECT)
            location = "/camera/"
            if parsed.query:
                location += f"?{parsed.query}"
            self.send_header("Location", location)
            self._send_security_headers()
            self.end_headers()
        elif parsed.path.startswith("/camera/"):
            self._serve_static(parsed.path.removeprefix("/camera/") or "index.html", CAMERA_STATIC_DIR)
        elif parsed.path == "/video_feed":
            if not self._is_authorized(parsed):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "Unauthorized."})
                return
            self._serve_video_feed()
        elif parsed.path == "/api/state":
            if not self._is_authorized(parsed):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "Unauthorized."})
                return
            self._send_json(HTTPStatus.OK, self.server.state.status())
        else:
            self._serve_static(parsed.path.removeprefix("/"))

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        try:
            if not self._is_authorized(parsed):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "Unauthorized."})
                return
            payload = self._read_json()
            if parsed.path == "/api/calibration":
                result = self.server.state.set_calibration_from_payload(
                    calibration_payload_from_json(payload)
                )
            elif parsed.path == "/api/game/new":
                result = self.server.state.new_game(new_game_payload_from_json(payload))
            elif parsed.path == "/api/reference":
                self._refresh_latest_frame()
                result = self.server.state.set_reference_frame()
            elif parsed.path == "/api/detect":
                self._refresh_latest_frame()
                result = self.server.state.detect_latest()
            elif parsed.path == "/api/manual-score":
                result = self.server.state.manual_score(point_from_payload(payload))
            elif parsed.path == "/api/reset":
                result = self.server.state.reset()
            elif parsed.path == "/api/debug":
                self._refresh_latest_frame()
                result = self.server.state.save_debug()
            else:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Unknown endpoint."})
                return
            self._send_json(HTTPStatus.OK, result)
        except WebStateError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
        except Exception as exc:
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

    def _read_json(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise WebStateError("Invalid content length.") from exc
        if length < 0:
            raise WebStateError("Invalid content length.")
        if length == 0:
            return {}
        if length > self.server.state.config.web_max_json_bytes:
            raise WebStateError("JSON request body is too large.")
        raw_body = self.rfile.read(length)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (ValueError, RecursionError) as exc:
            raise WebStateError("Invalid JSON body.") from exc
        if not isinstance(payload, dict):
            raise WebStateError("Expected a JSON object.")
        return payload

    def _is_authorized(self, parsed: Any) -> bool:
        expected = self.server.state.config.web_auth_token
        if not expected:
            return True

        query_token = parse_qs(parsed.query).get("token", [""])[0]
        header_token = self.headers.get("X-Darts-Token", "")
        provided = header_token or query_token
        return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))

    def _refresh_latest_frame(self) -> None:
        frame = self.server.camera_runtime.read()
        self.server.state.set_latest_frame(frame)

    def _serve_static(self, relative_path: str, directory: Path = STATIC_DIR) -> None:
        target = (directory / relative_path).resolve()
        if not target.is_relative_to(directory.resolve()) or not target.is_file():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "File not found."})
            return

        content_type = "text/javascript" if target.suffix == ".js" else mimetypes.guess_type(target.name)[0]
        content_type = content_type or "application/octet-stream"
        if content_type.startswith("text/") or target.suffix == ".js":
            content_type = f"{content_type}; charset=utf-8"
        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-cache")
        self._send_security_headers()
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _serve_video_feed(self) -> None:
        cv2 = _cv2()
        self.send_response(HTTPStatus.OK)
        self.send_header("Age", "0")
        self.send_header("Cache-Control", "no-cache, private")
        self.send_header("Pragma", "no-cache")
        self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        self._send_security_headers()
        self.end_headers()

        frame_delay = 1.0 / max(1, self.server.state.config.camera_fps)
        while True:
            try:
                try:
                    frame = self.server.camera_runtime.read()
                    self.server.state.set_latest_frame(frame)
                    preview = self.server.state.draw_overlay(frame)
                except Exception as exc:
                    preview = self._placeholder_frame(str(exc))

                ok, encoded = cv2.imencode(
                    ".jpg",
                    preview,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 80],
                )
                if not ok:
                    continue
                self.wfile.write(b"--frame\r\n")
                self.wfile.write(b"Content-Type: image/jpeg\r\n\r\n")
                self.wfile.write(encoded.tobytes())
                self.wfile.write(b"\r\n")
                time.sleep(frame_delay)
            except (BrokenPipeError, ConnectionResetError):
                break

    def _placeholder_frame(self, message: str) -> Any:
        cv2 = _cv2()
        np = _np()
        frame = np.zeros((720, 1280, 3), dtype=np.uint8)
        cv2.putText(
            frame,
            "Camera indisponible",
            (60, 330),
            cv2.FONT_HERSHEY_SIMPLEX,
            1.2,
            (255, 255, 255),
            2,
            cv2.LINE_AA,
        )
        cv2.putText(
            frame,
            message[:90],
            (60, 380),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.75,
            (180, 210, 255),
            2,
            cv2.LINE_AA,
        )
        return frame

    def _send_json(self, status: HTTPStatus, payload: dict[str, Any]) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self._send_security_headers()
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; script-src 'self'; "
            "style-src 'self'; connect-src 'self'",
        )


def _guess_lan_ip() -> str | None:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("8.8.8.8", 80))
            return probe.getsockname()[0]
    except OSError:
        return None


def main() -> None:
    config = AppConfig.from_env()
    parser = argparse.ArgumentParser(description="Run Darts Master with the local camera companion.")
    parser.add_argument("--host", default=config.web_host)
    parser.add_argument("--port", type=int, default=config.web_port)
    args = parser.parse_args()

    state = WebDartsState(config)
    state.load_calibration_if_available()
    server = DartsWebServer(
        (args.host, args.port),
        DartsRequestHandler,
        state,
        CameraRuntime(config),
    )

    print(f"Darts Master: http://127.0.0.1:{args.port}/")
    print(f"Camera companion: http://127.0.0.1:{args.port}/camera/")
    lan_ip = _guess_lan_ip()
    if args.host == "0.0.0.0" and lan_ip:
        print(f"Phone URL on the same Wi-Fi: http://{lan_ip}:{args.port}")
    print("Press Ctrl+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.camera_runtime.release()
        server.server_close()


if __name__ == "__main__":
    main()
