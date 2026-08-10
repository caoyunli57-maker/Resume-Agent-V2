import json
import re
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, HTTPException

from agent.resume_matcher import ResumeMatcher
from api.profile_api import create_profile_router
from config.observability import boot_diagnostics, emit_boot_diagnostics, logger
from config.settings import settings
from llm.prompts import (
    build_batch_field_analysis_prompt,
    build_choice_decision_prompt,
    build_field_analysis_prompt,
)
from llm.qwen_client import QwenClient
from schemas.field_schema import AnalyzeFieldRequest, AnalyzeFieldResponse, FieldType
from schemas.fill_plan_schema import FieldCandidate, FillPlan
from schemas.choice_decision_schema import ChoiceDecision, ChoiceDecisionRequest


qwen_client = QwenClient(settings.qwen)
resume_matcher = ResumeMatcher()
BOOT_DIAGNOSTICS = boot_diagnostics(resume_matcher, settings.qwen.model_path)


@asynccontextmanager
async def lifespan(app: FastAPI):
    emit_boot_diagnostics(BOOT_DIAGNOSTICS)
    yield


app = FastAPI(title="Resume-Agent Server", version="0.1.0", lifespan=lifespan)
app.include_router(create_profile_router(resume_matcher.profile_loader))


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "version": "0.1",
        "model": "Qwen2.5-7B-Instruct",
    }


@app.post("/analyze-field", response_model=AnalyzeFieldResponse)
def analyze_field(request: AnalyzeFieldRequest) -> AnalyzeFieldResponse:
    return _analyze_field(request, request_id=None, endpoint="/analyze-field")


def _analyze_field(
    request: AnalyzeFieldRequest,
    request_id: str | None,
    endpoint: str,
) -> AnalyzeFieldResponse:
    prompt = build_field_analysis_prompt(
        element=request.element.model_dump(),
        context=request.context,
    )
    raw_answer = qwen_client.generate(prompt)
    payload = _parse_json_object(raw_answer, request_id=request_id, endpoint=endpoint)

    try:
        response = AnalyzeFieldResponse(**payload)
    except Exception as exc:
        logger.warning(
            "request_id=%s endpoint=%s event=qwen_schema_invalid error=%s",
            request_id,
            endpoint,
            type(exc).__name__,
        )
        response = _unknown_analysis_response("Qwen returned invalid schema.")

    logger.info(
        "request_id=%s endpoint=%s event=field_analyzed field_type=%s confidence=%.4f",
        request_id,
        endpoint,
        response.field_type.value,
        response.confidence,
    )
    return response


def _analyze_fields_batch(
    candidates: list[FieldCandidate],
    request_id: str,
    endpoint: str,
) -> list[AnalyzeFieldResponse | None]:
    candidate_ids = [candidate.elementId for candidate in candidates]
    if not all(candidate_ids) or len(candidate_ids) != len(set(candidate_ids)):
        raise ValueError("Batch requires unique non-empty elementId values.")

    items = []
    for candidate in candidates:
        request = AnalyzeFieldRequest(element=candidate, context=candidate.context)
        items.append(
            {
                "elementId": candidate.elementId,
                "element": request.element.model_dump(),
                "context": request.context,
            }
        )

    raw_answer = qwen_client.generate(build_batch_field_analysis_prompt(items))
    payload = _parse_json_array(raw_answer, request_id=request_id, endpoint=endpoint)

    responses_by_id: dict[str, AnalyzeFieldResponse] = {}
    expected_ids = set(candidate_ids)
    seen_ids: set[str] = set()
    for item in payload:
        if not isinstance(item, dict):
            raise ValueError("Batch result item must be an object.")
        element_id = item.get("elementId")
        if not isinstance(element_id, str) or element_id in seen_ids:
            raise ValueError("Batch result has missing or duplicate elementId.")
        if element_id not in expected_ids:
            raise ValueError("Batch result contains an unexpected elementId.")
        seen_ids.add(element_id)

        analysis_payload = {key: value for key, value in item.items() if key != "elementId"}
        allowed_field_types = {field_type.value for field_type in FieldType}
        field_type = str(analysis_payload.get("field_type", "unknown"))
        if field_type not in allowed_field_types:
            logger.warning(
                "request_id=%s endpoint=%s event=batch_field_type_downgraded_to_unknown",
                request_id,
                endpoint,
            )
            field_type = "unknown"
            analysis_payload["field_type"] = field_type
            analysis_payload["confidence"] = 0

        analysis_payload.setdefault("reason", "Batch analysis result.")
        analysis_payload.setdefault("requires_resume_data", field_type != "unknown")
        try:
            responses_by_id[element_id] = AnalyzeFieldResponse(**analysis_payload)
        except Exception:
            logger.warning(
                "request_id=%s endpoint=%s event=batch_item_schema_invalid fallback=single",
                request_id,
                endpoint,
            )

    responses = [responses_by_id.get(element_id) for element_id in candidate_ids]
    for response in responses:
        if response is None:
            continue
        logger.info(
            "request_id=%s endpoint=%s event=field_analyzed mode=batch field_type=%s confidence=%.4f",
            request_id,
            endpoint,
            response.field_type.value,
            response.confidence,
        )
    return responses


@app.post(
    "/generate-fill-plan",
    response_model=list[FillPlan],
    response_model_exclude_none=True,
)
def generate_fill_plan(candidates: list[FieldCandidate]) -> list[FillPlan]:
    started_at = time.perf_counter()
    request_id = _new_request_id()
    endpoint = "/generate-fill-plan"
    logger.info(
        "request_id=%s endpoint=%s event=request_start field_count=%s",
        request_id,
        endpoint,
        len(candidates),
    )

    if not candidates:
        return []

    try:
        analyses = _analyze_fields_batch(candidates, request_id, endpoint)
        missing_count = sum(analysis is None for analysis in analyses)
        if missing_count:
            logger.warning(
                "request_id=%s endpoint=%s event=batch_analysis_partial fallback=single missing_count=%s",
                request_id,
                endpoint,
                missing_count,
            )
            analyses = [
                analysis
                if analysis is not None
                else _analyze_field(
                    AnalyzeFieldRequest(
                        element=candidate,
                        context=candidate.context,
                    ),
                    request_id=request_id,
                    endpoint=endpoint,
                )
                for candidate, analysis in zip(candidates, analyses, strict=True)
            ]
        else:
            logger.info(
                "request_id=%s endpoint=%s event=batch_analysis_succeeded field_count=%s",
                request_id,
                endpoint,
                len(candidates),
            )
    except Exception as exc:
        logger.warning(
            "request_id=%s endpoint=%s event=batch_analysis_failed fallback=single error=%s detail=%s",
            request_id,
            endpoint,
            type(exc).__name__,
            str(exc),
        )
        analyses = [
            _analyze_field(
                AnalyzeFieldRequest(
                    element=candidate,
                    context=candidate.context,
                ),
                request_id=request_id,
                endpoint=endpoint,
            )
            for candidate in candidates
        ]

    fill_plans = []
    for candidate, analysis in zip(candidates, analyses, strict=True):
        if analysis is None:
            raise RuntimeError("Analysis fallback did not resolve a missing batch item.")
        instance_indices = _candidate_instance_indices(
            candidate,
            analysis.field_type.value,
        )
        for instance_index in instance_indices:
            match = resume_matcher.match(
                analysis.field_type.value,
                instance_index=instance_index or 0,
            )
            logger.info(
                "request_id=%s endpoint=%s event=matcher_result field_type=%s instance_index=%s confidence=%.4f matcher_source=%s",
                request_id,
                endpoint,
                match["field_type"],
                instance_index,
                match.get("confidence", 0),
                match.get("source", ""),
            )
            if match["field_type"] == "unknown" or match.get("value") is None:
                continue

            fill_plans.append(
                FillPlan(
                    elementId=candidate.elementId,
                    field=candidate.field
                    or candidate.label
                    or candidate.placeholder
                    or candidate.name
                    or candidate.id,
                    field_type=analysis.field_type.value,
                    instanceIndex=instance_index,
                    value=match["value"],
                    action="fill",
                    confidence=min(analysis.confidence, match.get("confidence", 0)),
                )
            )

    duration_ms = (time.perf_counter() - started_at) * 1000
    logger.info(
        "request_id=%s endpoint=%s event=request_end field_count=%s fill_plan_count=%s duration_ms=%.2f",
        request_id,
        endpoint,
        len(candidates),
        len(fill_plans),
        duration_ms,
    )
    return fill_plans


@app.post("/decide-choice-options", response_model=list[ChoiceDecision])
def decide_choice_options(requests: list[ChoiceDecisionRequest]) -> list[ChoiceDecision]:
    """Decision phase: select only from options observed in the browser.

    Browser locators and page HTML never reach this endpoint. The desired value
    is resolved on the server from the local personal knowledge base.
    """
    request_id = _new_request_id()
    endpoint = "/decide-choice-options"
    if not requests:
        return []

    ready_items: list[dict] = []
    early: dict[str, ChoiceDecision] = {}
    allowed_types = {field_type.value for field_type in FieldType}
    for request in requests:
        if request.field_type not in allowed_types:
            early[request.elementId] = ChoiceDecision(
                elementId=request.elementId,
                action="skip",
                confidence=0,
                reason="unknown_field_type",
            )
            continue
        match = resume_matcher.match(
            request.field_type,
            instance_index=request.instanceIndex or 0,
        )
        desired_value = match.get("value")
        if match.get("field_type") == "unknown" or desired_value in (None, "", []):
            early[request.elementId] = ChoiceDecision(
                elementId=request.elementId,
                action="skip",
                confidence=0,
                reason="profile_value_unavailable",
            )
            continue
        # A phone selector may first ask for a number region and only expose
        # “手机” on the next level. Infer the region from the local phone
        # number; this is data-based and independent of a specific website.
        if str(request.field_type).endswith("phone_type"):
            phone_match = resume_matcher.match("basic.phone")
            digits = re.sub(r"\D", "", str(phone_match.get("value") or ""))
            is_mainland_mobile = len(digits) == 11 and digits.startswith("1") and digits.isdigit()
            is_mainland_e164 = digits.startswith("86") and len(digits) == 13 and digits[2:].startswith("1")
            if is_mainland_mobile or is_mainland_e164:
                mainland = next(
                    (option for option in request.options if "中国大陆" in option.text),
                    None,
                )
                if mainland is not None:
                    early[request.elementId] = ChoiceDecision(
                        elementId=request.elementId,
                        action="select_option",
                        optionId=mainland.optionId,
                        confidence=1,
                        reason="profile_phone_region",
                    )
                    continue
                early[request.elementId] = ChoiceDecision(
                    elementId=request.elementId,
                    action="skip",
                    confidence=0,
                    reason="phone_region_branch_unavailable",
                )
                continue
        ready_items.append(
            {
                "elementId": request.elementId,
                "field": request.field,
                "field_type": request.field_type,
                "interactionKind": request.interactionKind,
                "desired_value": desired_value,
                "options": [option.model_dump() for option in request.options],
            }
        )

    decisions: dict[str, ChoiceDecision] = dict(early)
    if ready_items:
        try:
            payload = _parse_json_array(
                qwen_client.generate(build_choice_decision_prompt(ready_items)),
                request_id=request_id,
                endpoint=endpoint,
            )
            expected_ids = {item["elementId"] for item in ready_items}
            allowed_options = {
                item["elementId"]: {option["optionId"] for option in item["options"]}
                for item in ready_items
            }
            for raw in payload:
                if not isinstance(raw, dict) or raw.get("elementId") not in expected_ids:
                    continue
                try:
                    decision = ChoiceDecision(**raw)
                except Exception:
                    continue
                if decision.action == "select_option" and decision.optionId not in allowed_options[decision.elementId]:
                    decision = ChoiceDecision(
                        elementId=decision.elementId,
                        action="skip",
                        confidence=0,
                        reason="model_returned_unobserved_option",
                    )
                decisions[decision.elementId] = decision
        except Exception as exc:
            logger.warning(
                "request_id=%s endpoint=%s event=choice_decision_failed error=%s",
                request_id,
                endpoint,
                type(exc).__name__,
            )

    result: list[ChoiceDecision] = []
    for request in requests:
        result.append(decisions.get(request.elementId, ChoiceDecision(
            elementId=request.elementId,
            action="skip",
            confidence=0,
            reason="decision_unavailable",
        )))
    logger.info(
        "request_id=%s endpoint=%s event=choice_decision_completed field_count=%s selected_count=%s",
        request_id,
        endpoint,
        len(requests),
        sum(item.action == "select_option" for item in result),
    )
    return result


def _candidate_instance_indices(
    candidate: FieldCandidate,
    field_type: str,
) -> list[int | None]:
    instance_count = resume_matcher.instance_count(field_type)
    if instance_count is None:
        return [None]
    if instance_count <= 0:
        return []

    index_match = re.search(r"(?:^|;)instanceIndex:(\d+)(?:;|$)", candidate.context)
    total_match = re.search(r"(?:^|;)groupTotal:(\d+)(?:;|$)", candidate.context)
    group_index = int(index_match.group(1)) if index_match else 0
    group_total = int(total_match.group(1)) if total_match else 1

    if group_total > 1:
        return [group_index] if group_index < instance_count else []
    return list(range(instance_count))


def _parse_json_object(text: str, request_id: str | None = None, endpoint: str = "") -> dict:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            logger.warning(
                "request_id=%s endpoint=%s event=qwen_json_parse_failed reason=no_json_object",
                request_id,
                endpoint,
            )
            return _unknown_analysis_payload("Qwen did not return a JSON object.")
        try:
            return json.loads(match.group(0))
        except json.JSONDecodeError:
            logger.warning(
                "request_id=%s endpoint=%s event=qwen_json_parse_failed reason=invalid_json_object",
                request_id,
                endpoint,
            )
            return _unknown_analysis_payload("Failed to parse Qwen JSON output.")


def _parse_json_array(
    text: str,
    request_id: str | None = None,
    endpoint: str = "",
) -> list:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)

    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\[.*\]", text, flags=re.DOTALL)
        if not match:
            logger.warning(
                "request_id=%s endpoint=%s event=qwen_batch_json_parse_failed reason=no_json_array",
                request_id,
                endpoint,
            )
            raise ValueError("Qwen did not return a JSON array.")
        try:
            payload = json.loads(match.group(0))
        except json.JSONDecodeError as exc:
            logger.warning(
                "request_id=%s endpoint=%s event=qwen_batch_json_parse_failed reason=invalid_json_array",
                request_id,
                endpoint,
            )
            raise ValueError("Failed to parse Qwen JSON array output.") from exc

    if not isinstance(payload, list):
        raise ValueError("Qwen batch output must be a JSON array.")
    return payload


def _unknown_analysis_payload(reason: str) -> dict:
    return {
        "field_type": "unknown",
        "confidence": 0,
        "reason": reason,
        "requires_resume_data": False,
    }


def _unknown_analysis_response(reason: str) -> AnalyzeFieldResponse:
    return AnalyzeFieldResponse(**_unknown_analysis_payload(reason))


def _new_request_id() -> str:
    date_part = datetime.now().strftime("%Y%m%d")
    return f"req_{date_part}_{uuid.uuid4().hex[:8]}"
