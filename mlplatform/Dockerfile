# syntax=docker/dockerfile:1
# Build from repository root:
#   docker build -f mlplatform/Dockerfile -t auxel-mlplatform .
FROM python:3.11-slim AS base
WORKDIR /app
RUN useradd --create-home --uid 10001 mlplatform
COPY mlplatform/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY mlplatform /app/mlplatform
ENV PYTHONPATH=/app
USER mlplatform
# Consumer is manual/dev — image exists for future ops, not default compose.
CMD ["python", "-m", "mlplatform.etl.event_consumer"]
