FROM python:3.12-slim
WORKDIR /app
# mlplatform is used from source, not installed: `pip install -e ./mlplatform` fails because its
# pyproject is a flat layout with several top-level packages. The modules inference imports
# (etl.child_hash, training.*) are standard-library only, so PYTHONPATH=/app is enough — the same
# convention as mlplatform/Dockerfile.
COPY inference-service/requirements.txt ./inference-service/requirements.txt
RUN pip install --no-cache-dir -r inference-service/requirements.txt
COPY mlplatform ./mlplatform
COPY inference-service ./inference-service
ENV PYTHONPATH=/app
# Bind all interfaces inside the container; the service then refuses to start without
# INFERENCE_SERVICE_TOKEN (service_auth.py). Compose publishes the port on host loopback only.
ENV LISTEN_HOST=0.0.0.0
WORKDIR /app/inference-service
EXPOSE 4003
# Run unprivileged; the service writes nothing to disk.
USER nobody
CMD ["python", "main.py"]
