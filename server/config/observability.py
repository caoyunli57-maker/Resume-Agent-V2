import logging
import sys
from pathlib import Path
from typing import Any


PROJECT_PATH = Path(__file__).resolve().parents[1]
LOG_PATH = PROJECT_PATH / "logs" / "server.log"


def configure_logging() -> logging.Logger:
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("resume_agent")
    logger.setLevel(logging.INFO)
    logger.propagate = False

    if not logger.handlers:
        formatter = logging.Formatter(
            fmt="%(asctime)s %(levelname)s %(name)s %(message)s",
            datefmt="%Y-%m-%dT%H:%M:%S%z",
        )
        file_handler = logging.FileHandler(LOG_PATH, encoding="utf-8")
        file_handler.setFormatter(formatter)
        logger.addHandler(file_handler)

        stream_handler = logging.StreamHandler()
        stream_handler.setFormatter(formatter)
        logger.addHandler(stream_handler)

    return logger


logger = configure_logging()


def boot_diagnostics(resume_matcher: Any, model_path: str) -> dict[str, str]:
    return {
        "knowledge_loaded": str(bool(resume_matcher.resume)).lower(),
        "model_configured": str(bool(model_path)).lower(),
        "python_version": sys.version.split()[0],
    }


def emit_boot_diagnostics(diagnostics: dict[str, str]) -> None:
    print("[Resume-Agent Boot]", flush=True)
    logger.info("[Resume-Agent Boot]")
    for key, value in diagnostics.items():
        print(f"{key}: {value}", flush=True)
        logger.info("boot %s=%s", key, value)
