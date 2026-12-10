# syntax=docker/dockerfile:1
# One image for every big data container: Spark master and worker, the batch and streaming drivers, Jupyter
# and the sensor simulator, so drivers and executors run the same Python and libraries.
# Build from the repository root (it needs ml/ and the seed): docker build -f bigdata/Dockerfile -t smart-bus-spark .
FROM python:3.12-slim-bookworm

RUN mkdir -p /usr/share/man/man1 \
 && apt-get update \
 && apt-get install -y --no-install-recommends openjdk-17-jre-headless procps tini curl \
 && rm -rf /var/lib/apt/lists/* \
 && ln -s "$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")" /opt/java
ENV JAVA_HOME=/opt/java

WORKDIR /opt/smartbus
COPY ml/requirements.txt ml/requirements.txt
COPY bigdata/requirements.txt bigdata/requirements.txt
RUN pip install --no-cache-dir -r ml/requirements.txt -r bigdata/requirements.txt

# Kafka source and sink of Structured Streaming: resolved once here and put on the classpath of every JVM,
# so the containers need no Maven access at run time.
RUN SPARK_HOME="$(python -c 'import os, pyspark; print(os.path.dirname(pyspark.__file__))')" \
 && SPARK_VERSION="$(python -c 'import pyspark; print(pyspark.__version__)')" \
 && python -c "from pyspark.sql import SparkSession; SparkSession.builder.master('local[1]').config('spark.jars.packages', 'org.apache.spark:spark-sql-kafka-0-10_2.13:${SPARK_VERSION}').config('spark.jars.ivy', '/tmp/ivy').getOrCreate().stop()" \
 && cp /tmp/ivy/jars/org.apache.spark_spark-sql-kafka-0-10_2.13-*.jar \
       /tmp/ivy/jars/org.apache.spark_spark-token-provider-kafka-0-10_2.13-*.jar \
       /tmp/ivy/jars/org.apache.kafka_kafka-clients-*.jar \
       /tmp/ivy/jars/org.apache.commons_commons-pool2-*.jar "$SPARK_HOME/jars/" \
 && rm -rf /tmp/ivy

ENV SPARK_HOME=/usr/local/lib/python3.12/site-packages/pyspark \
    PYSPARK_PYTHON=python3 \
    PYTHONPATH=/opt/smartbus/bigdata:/opt/smartbus/ml \
    PYTHONUNBUFFERED=1
ENV PATH="${SPARK_HOME}/bin:${PATH}"

COPY backend/src/main/resources/db/seed backend/src/main/resources/db/seed
COPY data/seed-mcpt/*.csv.gz data/seed-mcpt/
COPY data/seed-web/layers.txt data/seed-web/
COPY ml/config.yaml ml/config.yaml
COPY ml/smartbus_ml ml/smartbus_ml
COPY bigdata/config.yaml bigdata/sensor_profile.sample.json bigdata/
COPY bigdata/smartbus_bigdata bigdata/smartbus_bigdata

RUN useradd --system --uid 10001 --create-home --home-dir /home/smartbus smartbus \
 && mkdir -p /opt/smartbus/bigdata/out /opt/smartbus/bigdata/notebooks \
 && chown -R smartbus:smartbus /opt/smartbus

USER smartbus
WORKDIR /opt/smartbus/bigdata
ENTRYPOINT ["tini", "--"]
CMD ["python", "-m", "smartbus_bigdata", "--help"]
