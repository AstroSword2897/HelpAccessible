from __future__ import annotations

from typing import Literal, Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class MlplatformConfig(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: Optional[str] = Field(default=None, alias="DATABASE_URL")
    db_host: str = Field(default="localhost", alias="DB_HOST")
    db_port: int = Field(default=5432, alias="DB_PORT")
    db_name: str = Field(default="auxel", alias="DB_NAME")
    db_user: str = Field(default="auxel_mlplatform", alias="DB_USER")
    db_password: str = Field(default="", alias="DB_PASSWORD")

    redis_url: str = Field(default="redis://localhost:6379/0", alias="REDIS_URL")
    redis_prefix: str = Field(default="auxel", alias="REDIS_PREFIX")

    stream_group: str = Field(
        default="mlplatform-events-v1", alias="MLPLATFORM_STREAM_GROUP"
    )
    consumer_name: str = Field(
        default="consumer-1", alias="MLPLATFORM_CONSUMER_NAME"
    )
    batch_size: int = Field(default=100, alias="MLPLATFORM_BATCH_SIZE")

    mlflow_tracking_uri: str = Field(
        default="http://127.0.0.1:5000", alias="MLFLOW_TRACKING_URI"
    )
    mlflow_registry_uri: str = Field(
        default="http://127.0.0.1:5000", alias="MLFLOW_REGISTRY_URI"
    )
    mlflow_artifact_root: str = Field(
        default="/tmp/mlflow_artifacts", alias="MLFLOW_ARTIFACT_ROOT"
    )
    mlflow_environment: Literal["development", "staging", "production"] = Field(
        default="development", alias="MLFLOW_ENVIRONMENT"
    )

    @property
    def stream_name(self) -> str:
        return f"{self.redis_prefix}:events"

    @property
    def async_database_url(self) -> str:
        if self.database_url:
            url = self.database_url
            if url.startswith("postgresql://"):
                return url.replace("postgresql://", "postgresql+asyncpg://", 1)
            return url
        password = self.db_password
        auth = self.db_user if not password else f"{self.db_user}:{password}"
        return (
            f"postgresql+asyncpg://{auth}@{self.db_host}:{self.db_port}/{self.db_name}"
        )


def load_config() -> MlplatformConfig:
    return MlplatformConfig()
