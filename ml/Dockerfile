# Reproducible training environment (FR-10): same libraries on every machine.
#   docker build -t smart-bus-ml ml
#   docker run --rm -v "$PWD/ml/data:/app/data" -v "$PWD/ml/out:/app/out" \
#     -v "$PWD/backend/src/main/resources/db/seed:/seed:ro" smart-bus-ml train
FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY smartbus_ml ./smartbus_ml
COPY config.yaml .
RUN sed -i 's#^seed_dir:.*#seed_dir: /seed#' config.yaml

ENTRYPOINT ["python", "-m", "smartbus_ml", "--config", "config.yaml"]
CMD ["train"]
