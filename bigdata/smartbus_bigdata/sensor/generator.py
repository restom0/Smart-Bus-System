"""Synthetic GPS sensors: buses driven along the real route shapes with the behaviour measured in the dataset.

Each bus keeps its Kaggle vehicle id and route (so the stream can map it), drives at a speed drawn from the
route's progress-speed distribution for the current hour (a Gaussian AR(1) process mapped through the measured
quantiles, so consecutive speeds are correlated and stops and jams appear), reports at the measured interval,
waits at the terminal for a measured layover and turns back. Messages use the feed's protobuf JSON: zero speed
and heading, false flags and fields the unit does not have are left out.

With the arrival block of the profile, a message reaches the server after the measured delay (a Gaussian AR(1)
process per unit mapped through the delay quantiles, so a unit stays slow or fast for a while) and a share of
messages is sent a second time, the copy following after the measured resend gap. The stream then sees what the
real feed shows: a third of the fixes of a bus arrive after a newer one, and some arrive twice.
"""

from __future__ import annotations

import heapq
import math
from dataclasses import dataclass

import numpy as np

from smartbus_bigdata.sensor.profile import DEFAULT_LAYOVER_Q
from smartbus_ml.features import local_clock
from smartbus_ml.gps import WAYPOINT
from smartbus_ml.transit import Network

GPS_NOISE_M = 5.0
SPEED_MEMORY_S = 60.0       # correlation time of the speed process
DELAY_MEMORY_S = 60.0       # correlation time of a unit's delay
MAX_DELAY_S = 3600.0        # longer delays in the feed are backlogs flushed hours later; not simulated
METRES_PER_DEGREE = 111_320.0


@dataclass
class Bus:
    vehicle: str
    route_id: int
    direction: int
    dist_along: float
    latent: float            # N(0, 1) state of the speed process
    speed_kmh: float
    has_speed_sensor: bool
    clock: float             # time of the last position update
    next_report: float
    layover_until: float = 0.0
    delay_latent: float = 0.0  # N(0, 1) state of the delay process


class Fleet:
    def __init__(self, network: Network, profile: dict, vehicles_by_route: dict[int, list[str]], start: float,
                 rng: np.random.Generator, scale: float = 1.0, routes: list[int] | None = None):
        self.network = network
        self.profile = profile
        self.rng = rng
        self.levels = np.asarray(profile["quantiles"], dtype=float)
        self.arrival = profile.get("arrival")
        self.pending: list[tuple[float, int, dict]] = []  # (arrival time, send order, message)
        self.sent = 0
        self.buses: list[Bus] = []
        hour = int(local_clock(int(start))[0])
        used: set[str] = set()
        for key, info in sorted(profile["routes"].items(), key=lambda item: int(item[0])):
            route_id = int(key)
            shapes = [s for s in network.route_directions(route_id) if s.shape.length_m > 0]
            if (routes and route_id not in routes) or not shapes:
                continue
            roster = [plate for plate, assigned in network.vehicles.values() if assigned == route_id]
            candidates = info.get("vehicles") or vehicles_by_route.get(route_id) or roster
            ids = [v for v in dict.fromkeys(candidates) if v not in used]
            count = min(len(ids), max(1, round(self._hour(info, hour)["buses"] * scale)))
            for vehicle in rng.choice(ids, size=count, replace=False) if count else []:
                used.add(str(vehicle))
                shape = shapes[int(rng.integers(len(shapes)))]
                latent = float(rng.normal())
                self.buses.append(Bus(
                    vehicle=str(vehicle), route_id=route_id, direction=shape.direction,
                    dist_along=float(rng.uniform(0, shape.shape.length_m)), latent=latent,
                    speed_kmh=self._speed(info, hour, latent),
                    has_speed_sensor=bool(rng.random() < info.get("p_speed_sensor", 0.9)),
                    clock=start, next_report=start + float(rng.uniform(0, self._interval(info))),
                    delay_latent=float(rng.normal())))

    @staticmethod
    def _hour(info: dict, hour: int) -> dict:
        """The route's statistics for that hour, or for the nearest hour that has any."""
        hours = info["hours"]
        if str(hour) in hours:
            return hours[str(hour)]
        nearest = min(hours, key=lambda h: min(abs(int(h) - hour), 24 - abs(int(h) - hour)))
        return hours[nearest]

    def _draw(self, quantiles: list[float]) -> float:
        return float(np.interp(self.rng.random(), self.levels, quantiles))

    def _interval(self, info: dict) -> float:
        return max(1.0, self._draw(info["interval_q"]))

    def _speed(self, info: dict, hour: int, latent: float) -> float:
        uniform = 0.5 * (1.0 + math.erf(latent / math.sqrt(2.0)))
        return float(np.interp(uniform, self.levels, self._hour(info, hour)["speed_q"]))

    def due(self, now: float) -> list[dict]:
        """Messages that reached the server by now, in arrival order (time order without an arrival profile)."""
        for bus in self.buses:
            info = self.profile["routes"][str(bus.route_id)]
            while bus.next_report <= now:
                at = bus.next_report
                previous = bus.clock
                self._move(bus, info, at)
                self._send(self._message(bus, info, at), at + self._delay(bus, at - previous))
                bus.next_report = at + self._interval(info)
        messages = []
        while self.pending and self.pending[0][0] <= now:
            messages.append(heapq.heappop(self.pending)[2])
        return messages

    def _send(self, message: dict, arrival: float) -> None:
        heapq.heappush(self.pending, (arrival, self.sent, message))
        self.sent += 1
        if self.arrival and self.rng.random() < self.arrival.get("p_duplicate", 0.0):
            copy = {**message, "msgBusWayPoint": dict(message["msgBusWayPoint"])}
            gap = float(np.interp(self.rng.random(), self.arrival["delay_levels"], self.arrival["resend_gap_q"]))
            heapq.heappush(self.pending, (arrival + min(gap, MAX_DELAY_S), self.sent, copy))
            self.sent += 1

    def _delay(self, bus: Bus, elapsed: float) -> float:
        """Seconds between the fix and its arrival; 0 without an arrival profile."""
        if not self.arrival:
            return 0.0
        rho = math.exp(-max(0.0, elapsed) / DELAY_MEMORY_S)
        bus.delay_latent = rho * bus.delay_latent + math.sqrt(1.0 - rho * rho) * float(self.rng.normal())
        uniform = 0.5 * (1.0 + math.erf(bus.delay_latent / math.sqrt(2.0)))
        delay = float(np.interp(uniform, self.arrival["delay_levels"], self.arrival["delay_q"]))
        return min(delay, MAX_DELAY_S)

    def _move(self, bus: Bus, info: dict, at: float) -> None:
        elapsed = max(0.0, at - bus.clock)
        bus.clock = at
        if bus.layover_until:
            if at < bus.layover_until:
                return
            others = [s.direction for s in self.network.route_directions(bus.route_id) if s.direction != bus.direction]
            bus.direction = others[0] if others else bus.direction
            bus.dist_along, bus.layover_until = 0.0, 0.0
            return
        length = self.network.directions[(bus.route_id, bus.direction)].shape.length_m
        bus.dist_along += bus.speed_kmh / 3.6 * elapsed
        if bus.dist_along >= length:
            bus.dist_along, bus.speed_kmh = length, 0.0
            bus.layover_until = at + self._draw(info.get("layover_q") or DEFAULT_LAYOVER_Q)
            return
        rho = math.exp(-elapsed / SPEED_MEMORY_S)
        bus.latent = rho * bus.latent + math.sqrt(1.0 - rho * rho) * float(self.rng.normal())
        bus.speed_kmh = self._speed(info, int(local_clock(int(at))[0]), bus.latent)

    def _message(self, bus: Bus, info: dict, at: float) -> dict:
        shape = self.network.directions[(bus.route_id, bus.direction)].shape
        lat, lng = shape.point_at(bus.dist_along)
        lat += float(self.rng.normal(0, GPS_NOISE_M)) / METRES_PER_DEGREE
        lng += float(self.rng.normal(0, GPS_NOISE_M)) / (METRES_PER_DEGREE * math.cos(math.radians(lat)))
        fix: dict = {"vehicle": bus.vehicle, "datetime": int(at), "x": round(lng, 6), "y": round(lat, 6)}
        speed = round(bus.speed_kmh)
        if speed and bus.has_speed_sensor:
            fix["speed"] = float(speed)
        heading = round(shape.bearing_at(bus.dist_along)) % 360
        if heading and self.rng.random() < info.get("p_heading", 0.1):
            fix["heading"] = float(heading)
        if self.rng.random() < info.get("p_ignition", 0.9):
            fix["ignition"] = True
        if self.rng.random() < info.get("p_aircon", 0.85):
            fix["aircon"] = True
        return {"msgType": WAYPOINT, "source": "SIMULATED", "msgBusWayPoint": fix}
