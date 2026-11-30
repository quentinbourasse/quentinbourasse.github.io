from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from utils.geometry import clockwise_angle_degrees, distance

SEGMENTS_CLOCKWISE_FROM_20: tuple[int, ...] = (
    20,
    1,
    18,
    4,
    13,
    6,
    10,
    15,
    2,
    17,
    3,
    19,
    7,
    16,
    8,
    11,
    14,
    9,
    12,
    5,
)


class ScoreZone:
    MISS = "MISS"
    SINGLE = "SINGLE"
    DOUBLE = "DOUBLE"
    TRIPLE = "TRIPLE"
    BULL = "BULL"
    BULLSEYE = "BULLSEYE"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class DartboardRadii:
    bullseye_radius_ratio: float = 0.035
    bull_radius_ratio: float = 0.085
    triple_inner_radius_ratio: float = 0.53
    triple_outer_radius_ratio: float = 0.59
    double_inner_radius_ratio: float = 0.93
    double_outer_radius_ratio: float = 1.0

    def __post_init__(self) -> None:
        ordered = (
            self.bullseye_radius_ratio,
            self.bull_radius_ratio,
            self.triple_inner_radius_ratio,
            self.triple_outer_radius_ratio,
            self.double_inner_radius_ratio,
            self.double_outer_radius_ratio,
        )
        if any(value <= 0 for value in ordered):
            raise ValueError("All dartboard radii must be positive.")
        if list(ordered) != sorted(ordered):
            raise ValueError("Dartboard radii must be ordered from center to outside.")

    def to_dict(self) -> dict[str, float]:
        return {
            "bullseye_radius_ratio": self.bullseye_radius_ratio,
            "bull_radius_ratio": self.bull_radius_ratio,
            "triple_inner_radius_ratio": self.triple_inner_radius_ratio,
            "triple_outer_radius_ratio": self.triple_outer_radius_ratio,
            "double_inner_radius_ratio": self.double_inner_radius_ratio,
            "double_outer_radius_ratio": self.double_outer_radius_ratio,
        }


@dataclass(frozen=True)
class PolarPoint:
    radius_ratio: float
    angle_degrees: float


@dataclass(frozen=True)
class DartboardCalibration:
    camera_id: int = 0
    image_width: int = 1280
    image_height: int = 720
    center: tuple[float, float] = (640.0, 360.0)
    top_direction_point: tuple[float, float] = (640.0, 80.0)
    double_outer_radius_px: float = 300.0
    radii: DartboardRadii = field(default_factory=DartboardRadii)
    homography: list[list[float]] | None = None

    def __post_init__(self) -> None:
        if self.double_outer_radius_px <= 0:
            raise ValueError("double_outer_radius_px must be positive.")
        if self.center == self.top_direction_point:
            raise ValueError("top_direction_point must differ from center.")

    def point_to_polar(self, point: tuple[float, float]) -> PolarPoint:
        radius_ratio = distance(self.center, point) / self.double_outer_radius_px
        angle = clockwise_angle_degrees(self.center, self.top_direction_point, point)
        return PolarPoint(radius_ratio=radius_ratio, angle_degrees=angle)

    def segment_from_angle(self, angle_degrees: float) -> int:
        index = int(((angle_degrees + 9.0) % 360.0) // 18.0)
        return SEGMENTS_CLOCKWISE_FROM_20[index]

    def to_dict(self) -> dict[str, Any]:
        return {
            "camera_id": self.camera_id,
            "image_width": self.image_width,
            "image_height": self.image_height,
            "center": [self.center[0], self.center[1]],
            "top_direction_point": [
                self.top_direction_point[0],
                self.top_direction_point[1],
            ],
            "double_outer_radius_px": self.double_outer_radius_px,
            **self.radii.to_dict(),
            "homography": self.homography,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "DartboardCalibration":
        radii = DartboardRadii(
            bullseye_radius_ratio=float(data.get("bullseye_radius_ratio", 0.035)),
            bull_radius_ratio=float(data.get("bull_radius_ratio", 0.085)),
            triple_inner_radius_ratio=float(data.get("triple_inner_radius_ratio", 0.53)),
            triple_outer_radius_ratio=float(data.get("triple_outer_radius_ratio", 0.59)),
            double_inner_radius_ratio=float(data.get("double_inner_radius_ratio", 0.93)),
            double_outer_radius_ratio=float(data.get("double_outer_radius_ratio", 1.0)),
        )
        return cls(
            camera_id=int(data.get("camera_id", 0)),
            image_width=int(data.get("image_width", 1280)),
            image_height=int(data.get("image_height", 720)),
            center=tuple(data.get("center", (640.0, 360.0))),
            top_direction_point=tuple(data.get("top_direction_point", (640.0, 80.0))),
            double_outer_radius_px=float(data.get("double_outer_radius_px", 300.0)),
            radii=radii,
            homography=data.get("homography"),
        )
