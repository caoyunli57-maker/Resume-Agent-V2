from typing import Any

from pydantic import BaseModel, Field

from schemas.field_schema import FormElement


class FieldCandidate(FormElement):
    elementId: str = ""
    field: str = ""
    context: str = ""
    locator: str = ""


class FillPlan(BaseModel):
    elementId: str
    field: str
    field_type: str
    instanceIndex: int | None = Field(default=None, ge=0)
    value: Any
    action: str = "fill"
    confidence: float = Field(ge=0.0, le=1.0)
