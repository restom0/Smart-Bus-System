"""SparkSession for the cluster (or local[*]) and small helpers to write files into the data lake."""

from __future__ import annotations

import json
import socket
from pathlib import Path

from smartbus_bigdata.config import Settings


def session(settings: Settings, app: str, cores: int | None = None):
    from pyspark.sql import SparkSession

    spark_cfg = settings["spark"]
    master = spark_cfg["master"]
    builder = (SparkSession.builder.appName(app).master(master)
               .config("spark.sql.session.timeZone", "UTC")
               .config("spark.sql.shuffle.partitions", str(spark_cfg["shuffle_partitions"]))
               .config("spark.sql.sources.partitionOverwriteMode", "dynamic")
               .config("spark.sql.execution.arrow.pyspark.enabled", "true")
               .config("spark.sql.adaptive.enabled", "true")
               .config("spark.driver.memory", str(spark_cfg["driver_memory"])))
    if not master.startswith("local"):
        # client mode inside a container: executors connect back to the driver by IP address
        builder = (builder.config("spark.driver.host", socket.gethostbyname(socket.gethostname()))
                   .config("spark.driver.bindAddress", "0.0.0.0")
                   .config("spark.executor.memory", str(spark_cfg["executor_memory"])))
        if cores:
            builder = builder.config("spark.cores.max", str(cores))
    spark = builder.getOrCreate()
    spark.sparkContext.setLogLevel("WARN")
    return spark


def _filesystem(spark, path: str):
    jvm = spark.sparkContext._jvm
    target = jvm.org.apache.hadoop.fs.Path(path)
    return target.getFileSystem(spark.sparkContext._jsc.hadoopConfiguration()), target


def put_text(spark, path: str, text: str) -> None:
    filesystem, target = _filesystem(spark, path)
    stream = filesystem.create(target, True)
    try:
        stream.write(bytearray(text.encode("utf-8")))
    finally:
        stream.close()


def copy_to_lake(spark, local: Path, path: str) -> None:
    filesystem, target = _filesystem(spark, path)
    source = spark.sparkContext._jvm.org.apache.hadoop.fs.Path(Path(local).resolve().as_uri())
    filesystem.copyFromLocalFile(False, True, source, target)


def write_report(spark, settings: Settings, name: str, report: dict) -> Path:
    """reports/<name>.json in out_dir and in the lake."""
    from smartbus_bigdata.schema import REPORTS

    text = json.dumps(report, ensure_ascii=False, indent=2, default=str)
    local = settings.out_dir / "reports" / f"{name}.json"
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_text(text, encoding="utf-8")
    put_text(spark, settings.lake(REPORTS, f"{name}.json"), text)
    return local
