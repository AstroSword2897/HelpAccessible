from mlplatform.etl.config import MlplatformConfig, load_config

# Re-export config fields used by MLflow helpers.


class MLflowConfig:
    """Thin adapter over MlplatformConfig for MLflow URI settings."""

    def __init__(self, cfg: MlplatformConfig | None = None):
        self._cfg = cfg or load_config()

    @property
    def tracking_uri(self) -> str:
        return self._cfg.mlflow_tracking_uri

    @property
    def registry_uri(self) -> str:
        return self._cfg.mlflow_registry_uri

    @property
    def artifact_root(self) -> str:
        return self._cfg.mlflow_artifact_root

    @property
    def environment(self) -> str:
        return self._cfg.mlflow_environment

    @property
    def default_experiment_prefix(self) -> str:
        return "mlplatform"


def get_mlflow_config() -> MLflowConfig:
    return MLflowConfig()
