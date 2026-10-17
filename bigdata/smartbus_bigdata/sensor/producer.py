"""Publishes sensor messages to Kafka (bus.gps.raw, key = vehicle id) at wall-clock pace."""

from __future__ import annotations

import json
import sys
import time
from typing import Protocol


class Source(Protocol):
    def due(self, now: float) -> list[dict]: ...


class KafkaSink:
    def __init__(self, bootstrap: str):
        from confluent_kafka import Producer

        self.producer = Producer({"bootstrap.servers": bootstrap, "linger.ms": 50, "compression.type": "lz4",
                                  "enable.idempotence": True})

    def send(self, topic: str, key: str, value: str) -> None:
        while True:
            try:
                self.producer.produce(topic, key=key.encode(), value=value.encode())
                return
            except BufferError:  # local queue full: let librdkafka deliver, then retry
                self.producer.poll(0.5)

    def poll(self) -> None:
        self.producer.poll(0)

    def flush(self) -> None:
        self.producer.flush(10)


class PrintSink:
    """--dry-run: one JSON message per line on stdout."""

    def send(self, topic: str, key: str, value: str) -> None:
        sys.stdout.write(value + "\n")

    def poll(self) -> None:
        pass

    def flush(self) -> None:
        sys.stdout.flush()


def run(source: Source, sink, topic: str, tick_s: float = 1.0, duration_s: float | None = None,
        clock=time.time, sleep=time.sleep, log=print) -> int:
    started = clock()
    sent = 0
    report_at = started + 30
    while duration_s is None or clock() - started < duration_s:
        now = clock()
        for message in source.due(now):
            point = message["msgBusWayPoint"]
            sink.send(topic, point["vehicle"], json.dumps(message, separators=(",", ":")))
            sent += 1
        sink.poll()
        if now >= report_at:
            log(f"sensor: {sent} messages sent to {topic}")
            report_at += 30
        sleep(tick_s)
    sink.flush()
    return sent
