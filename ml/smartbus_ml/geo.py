"""Geometry helpers. Projection must match vn.hcmut.smartbus.common.geo.Shape in the backend."""

from __future__ import annotations

import math

import numpy as np

EARTH_RADIUS_M = 6_371_008.8


def haversine_m(lat1, lng1, lat2, lng2):
    """Vectorised great-circle distance in metres."""
    lat1, lng1, lat2, lng2 = map(np.radians, (lat1, lng1, lat2, lng2))
    h = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lng2 - lng1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(np.minimum(1.0, np.sqrt(h)))


def decode_polyline(encoded: str, precision: int = 5) -> list[tuple[float, float]]:
    points, index, lat, lng = [], 0, 0, 0
    factor = 10 ** precision
    while index < len(encoded):
        for is_lng in (False, True):
            shift = result = 0
            while True:
                b = ord(encoded[index]) - 63
                index += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20 or index >= len(encoded):
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if is_lng:
                lng += delta
            else:
                lat += delta
        points.append((lat / factor, lng / factor))
    return points


class Shape:
    """Polyline of one route direction with cumulative distance at every vertex."""

    def __init__(self, points: list[tuple[float, float]]):
        if not points:
            raise ValueError("shape needs at least one point")
        self.lat = np.array([p[0] for p in points], dtype=float)
        self.lng = np.array([p[1] for p in points], dtype=float)
        seg = haversine_m(self.lat[:-1], self.lng[:-1], self.lat[1:], self.lng[1:]) if len(points) > 1 else np.array([])
        self.cumulative = np.concatenate([[0.0], np.cumsum(seg)])

    @property
    def length_m(self) -> float:
        return float(self.cumulative[-1])

    def project(self, lat: np.ndarray, lng: np.ndarray, chunk: int = 256) -> tuple[np.ndarray, np.ndarray]:
        """Distance along the shape and perpendicular offset (m) of each fix; closest segment wins."""
        lat = np.atleast_1d(np.asarray(lat, dtype=float))
        lng = np.atleast_1d(np.asarray(lng, dtype=float))
        if len(self.lat) == 1:
            return np.zeros_like(lat), haversine_m(lat, lng, self.lat[0], self.lng[0])
        along = np.empty(len(lat))
        offset = np.empty(len(lat))
        for start in range(0, len(lat), chunk):
            end = start + chunk
            along[start:end], offset[start:end] = self._project_chunk(lat[start:end], lng[start:end])
        return along, offset

    def project_within(self, lat: float, lng: float, from_m: float, to_m: float) -> tuple[float, float]:
        """One fix projected only on the part of the line between from_m and to_m, so a bus is not snapped back
        to an earlier pass over the same street; the whole line when nothing lies there (Shape.projectWithin)."""
        point_lat, point_lng = np.array([lat], dtype=float), np.array([lng], dtype=float)
        if len(self.lat) > 1:
            segments = np.nonzero((self.cumulative[1:] >= from_m) & (self.cumulative[:-1] <= to_m))[0]
            if len(segments):
                along, offset = self._project_chunk(point_lat, point_lng, segments)
                return float(along[0]), float(offset[0])
        along, offset = self.project(point_lat, point_lng)
        return float(along[0]), float(offset[0])

    def _project_chunk(self, lat: np.ndarray, lng: np.ndarray,
                       segments: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
        if segments is None:
            a_lat, a_lng, b_lat, b_lng = self.lat[:-1], self.lng[:-1], self.lat[1:], self.lng[1:]
            start, end = self.cumulative[:-1], self.cumulative[1:]
        else:
            a_lat, a_lng = self.lat[segments], self.lng[segments]
            b_lat, b_lng = self.lat[segments + 1], self.lng[segments + 1]
            start, end = self.cumulative[segments], self.cumulative[segments + 1]
        cos_lat = np.cos(np.radians(lat))[:, None]
        ax = a_lng[None, :] * cos_lat
        ay = a_lat[None, :]
        dx = b_lng[None, :] * cos_lat - ax
        dy = (b_lat - a_lat)[None, :]
        px = lng[:, None] * cos_lat - ax
        py = lat[:, None] - ay
        length_sq = dx * dx + dy * dy
        with np.errstate(invalid="ignore", divide="ignore"):
            t = np.where(length_sq == 0, 0.0, np.clip((px * dx + py * dy) / length_sq, 0, 1))
        q_lat = ay + t * dy
        q_lng = (ax + t * dx) / cos_lat
        offset = haversine_m(lat[:, None], lng[:, None], q_lat, q_lng)
        best = np.argmin(offset, axis=1)
        rows = np.arange(len(lat))
        along = start[best] + t[rows, best] * (end - start)[best]
        return along, offset[rows, best]

    def point_at(self, distance_m: float) -> tuple[float, float]:
        d = min(max(distance_m, 0.0), self.length_m)
        i = int(np.searchsorted(self.cumulative, d, side="left"))
        if i == 0:
            return float(self.lat[0]), float(self.lng[0])
        seg = self.cumulative[i] - self.cumulative[i - 1]
        t = 0.0 if seg == 0 else (d - self.cumulative[i - 1]) / seg
        return (float(self.lat[i - 1] + t * (self.lat[i] - self.lat[i - 1])),
                float(self.lng[i - 1] + t * (self.lng[i] - self.lng[i - 1])))

    def bearing_at(self, distance_m: float) -> float:
        a = self.point_at(distance_m)
        b = self.point_at(distance_m + 10)
        return math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])) % 360
