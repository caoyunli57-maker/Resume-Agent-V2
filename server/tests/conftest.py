import os
from pathlib import Path


# Tests must never discover or depend on a developer's real profile. The
# repository contains only explicitly fictional example knowledge.
EXAMPLE_KNOWLEDGE = Path(__file__).resolve().parents[1] / "knowledge" / "examples"
os.environ["RESUME_AGENT_KNOWLEDGE_DIR"] = str(EXAMPLE_KNOWLEDGE)

