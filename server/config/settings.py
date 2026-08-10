import os
from dataclasses import dataclass

from llm.qwen_client import QwenConfig


@dataclass(frozen=True)
class Settings:
    qwen: QwenConfig


settings = Settings(
    qwen=QwenConfig(
        model_path=os.getenv(
            "QWEN_MODEL_PATH",
            "/opt/models/Qwen2.5-7B-Instruct",
        ),
        max_new_tokens=int(os.getenv("QWEN_MAX_NEW_TOKENS", "512")),
        temperature=float(os.getenv("QWEN_TEMPERATURE", "0.0")),
        top_p=float(os.getenv("QWEN_TOP_P", "0.8")),
    )
)
