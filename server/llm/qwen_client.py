from dataclasses import dataclass
from threading import Lock

from config.observability import logger


@dataclass(frozen=True)
class QwenConfig:
    model_path: str
    max_new_tokens: int = 512
    temperature: float = 0.0
    top_p: float = 0.8
    system_prompt: str = "You are a precise assistant that returns valid JSON only."


class QwenClient:
    def __init__(self, config: QwenConfig):
        self.config = config
        self._tokenizer = None
        self._model = None
        self._lock = Lock()

    def generate(self, prompt: str) -> str:
        import torch

        self._ensure_loaded()
        messages = [
            {"role": "system", "content": self.config.system_prompt},
            {"role": "user", "content": prompt},
        ]
        text = self._tokenizer.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = self._tokenizer([text], return_tensors="pt").to(self._model.device)

        with torch.inference_mode():
            generated_ids = self._model.generate(
                **inputs,
                max_new_tokens=self.config.max_new_tokens,
                do_sample=self.config.temperature > 0,
                temperature=self.config.temperature,
                top_p=self.config.top_p,
                eos_token_id=self._tokenizer.eos_token_id,
                pad_token_id=self._tokenizer.eos_token_id,
            )

        output_ids = generated_ids[0][inputs.input_ids.shape[-1] :]
        reply = self._tokenizer.decode(output_ids, skip_special_tokens=True).strip()
        logger.info("event=qwen_generate_completed raw_reply_length=%s", len(reply))
        return reply

    def _ensure_loaded(self) -> None:
        if self._model is not None and self._tokenizer is not None:
            return

        with self._lock:
            if self._model is not None and self._tokenizer is not None:
                return
            import torch
            from transformers import AutoModelForCausalLM, AutoTokenizer

            self._tokenizer = AutoTokenizer.from_pretrained(
                self.config.model_path,
                trust_remote_code=True,
            )
            self._model = AutoModelForCausalLM.from_pretrained(
                self.config.model_path,
                torch_dtype=torch.bfloat16,
                device_map="auto",
                trust_remote_code=True,
            )
            self._model.eval()
            logger.info("event=qwen_model_loaded model_path=%s", self.config.model_path)
