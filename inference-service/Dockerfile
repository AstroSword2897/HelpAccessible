FROM python:3.12-slim
WORKDIR /app
COPY mlplatform ./mlplatform
COPY inference-service ./inference-service
RUN pip install --no-cache-dir -e ./mlplatform -r inference-service/requirements.txt
WORKDIR /app/inference-service
EXPOSE 4003
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4003"]
