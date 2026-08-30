"""ETL package — Auxel stream consumer and feature stubs."""

__all__ = ["MlplatformConfig", "load_config"]


def __getattr__(name: str):
    if name in ("MlplatformConfig", "load_config"):
        from mlplatform.etl.config import MlplatformConfig, load_config

        return MlplatformConfig if name == "MlplatformConfig" else load_config
    raise AttributeError(name)
