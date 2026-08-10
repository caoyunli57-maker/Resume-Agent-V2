from __future__ import annotations

import json
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4


APPLICATION_STATUSES = {"draft", "filling", "completed", "submitted"}


class ApplicationManager:
    """Persists application progress. It never submits an application."""

    def __init__(self, storage_path: str | Path | None = None):
        self.storage_path = (
            Path(storage_path)
            if storage_path
            else Path(__file__).resolve().parent / "application.json"
        )
        self.storage_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.storage_path.exists():
            self._write([])

    def create(self, company: str, position: str, url: str) -> dict[str, Any]:
        records = self._read()
        record = {
            "id": uuid4().hex,
            "company": company.strip(),
            "position": position.strip(),
            "url": url.strip(),
            "status": "draft",
            "created_time": datetime.now(timezone.utc).isoformat(),
            "completed_fields": [],
            "failed_fields": [],
        }
        records.append(record)
        self._write(records)
        return deepcopy(record)

    def get(self, application_id: str) -> dict[str, Any] | None:
        record = next((item for item in self._read() if item.get("id") == application_id), None)
        return deepcopy(record) if record else None

    def list(self) -> list[dict[str, Any]]:
        return deepcopy(self._read())

    def set_status(self, application_id: str, status: str) -> dict[str, Any]:
        if status not in APPLICATION_STATUSES:
            raise ValueError(f"Unsupported application status: {status}")
        return self._update(application_id, lambda record: record.update(status=status))

    def record_field(
        self,
        application_id: str,
        element_id: str,
        success: bool,
    ) -> dict[str, Any]:
        def mutate(record: dict[str, Any]) -> None:
            completed = record.setdefault("completed_fields", [])
            failed = record.setdefault("failed_fields", [])
            target, opposite = (completed, failed) if success else (failed, completed)
            if element_id not in target:
                target.append(element_id)
            if element_id in opposite:
                opposite.remove(element_id)
            if record["status"] == "draft":
                record["status"] = "filling"

        return self._update(application_id, mutate)

    def _update(self, application_id: str, mutate) -> dict[str, Any]:
        records = self._read()
        for record in records:
            if record.get("id") == application_id:
                mutate(record)
                self._write(records)
                return deepcopy(record)
        raise KeyError(f"Application not found: {application_id}")

    def _read(self) -> list[dict[str, Any]]:
        with self.storage_path.open("r", encoding="utf-8") as file:
            payload = json.load(file)
        if not isinstance(payload, list):
            raise ValueError("application.json must contain a JSON array")
        return payload

    def _write(self, records: list[dict[str, Any]]) -> None:
        temp_path = self.storage_path.with_suffix(".tmp")
        temp_path.write_text(
            json.dumps(records, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        temp_path.replace(self.storage_path)
