from typing import Literal

from pydantic import BaseModel, Field


class ChoiceOption(BaseModel):
    optionId: str = Field(min_length=1)
    text: str = Field(min_length=1, max_length=500)
    value: str | None = Field(default=None, max_length=500)
    hasChildren: bool = False


class ChoiceDecisionRequest(BaseModel):
    elementId: str = Field(min_length=1)
    field: str = ""
    field_type: str = Field(min_length=1)
    instanceIndex: int | None = Field(default=None, ge=0)
    interactionKind: Literal["option_list", "option_path"] = "option_list"
    options: list[ChoiceOption] = Field(min_length=1, max_length=200)


class ChoiceDecision(BaseModel):
    elementId: str
    action: Literal["select_option", "skip"]
    optionId: str | None = None
    confidence: float = Field(ge=0.0, le=1.0)
    reason: str = ""
