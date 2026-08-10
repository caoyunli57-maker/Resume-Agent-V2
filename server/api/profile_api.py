import json
import os
import shutil
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from agent.profile_loader import ProfileLoader


class ProfileValidationRequest(BaseModel):
    section: str
    data: dict[str, Any]


class ProfileStore:
    """Validated, atomic storage for the local single-user profile."""

    def __init__(self, loader: ProfileLoader, schema_path: str | Path):
        self.loader = loader
        self.schema_path = Path(schema_path)
        self._write_lock = threading.Lock()

    def schema(self) -> dict[str, Any]:
        return self._read_object(self.schema_path)

    def read(self, section: str) -> dict[str, Any]:
        return self._read_object(self._section_path(section))

    def validate(self, section: str, data: dict[str, Any]) -> list[str]:
        schema = self.schema()
        section_schemas = schema.get("sectionSchemas", {})
        section_schema = section_schemas.get(section)
        if not isinstance(section_schema, dict):
            raise KeyError(section)
        errors: list[str] = []
        self._validate_value(data, section_schema, schema, section, errors)
        return errors

    def write(self, section: str, data: dict[str, Any]) -> bool:
        target = self._section_path(section)
        errors = self.validate(section, data)
        if errors:
            raise ValueError(errors)

        backup_created = False
        temp_path: Path | None = None
        with self._write_lock:
            try:
                if target.exists():
                    backup_dir = self.loader.profile_dir / ".backups"
                    backup_dir.mkdir(parents=True, exist_ok=True)
                    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
                    backup = backup_dir / f"{section}-{timestamp}-{uuid.uuid4().hex[:8]}.json"
                    shutil.copy2(target, backup)
                    backup_created = True

                target.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(
                    mode="w",
                    encoding="utf-8",
                    dir=target.parent,
                    prefix=f".{section}-",
                    suffix=".tmp",
                    delete=False,
                ) as temp_file:
                    json.dump(data, temp_file, ensure_ascii=False, indent=2)
                    temp_file.write("\n")
                    temp_file.flush()
                    os.fsync(temp_file.fileno())
                    temp_path = Path(temp_file.name)
                os.replace(temp_path, target)
                temp_path = None
                self.loader.reload()
            finally:
                if temp_path is not None:
                    temp_path.unlink(missing_ok=True)
        return backup_created

    def _section_path(self, section: str) -> Path:
        filename = self.loader.SECTION_FILES.get(section)
        if filename is None:
            raise KeyError(section)
        return self.loader.profile_dir / filename

    @staticmethod
    def _read_object(path: Path) -> dict[str, Any]:
        try:
            with path.open("r", encoding="utf-8") as source:
                payload = json.load(source)
        except (OSError, json.JSONDecodeError) as exc:
            raise RuntimeError(f"Unable to read profile resource: {path.name}") from exc
        if not isinstance(payload, dict):
            raise RuntimeError(f"Profile resource must be an object: {path.name}")
        return payload

    @classmethod
    def _validate_value(
        cls,
        value: Any,
        rule: dict[str, Any],
        root_schema: dict[str, Any],
        path: str,
        errors: list[str],
    ) -> None:
        reference = rule.get("$ref")
        if isinstance(reference, str) and reference.startswith("#/$defs/"):
            definition = root_schema.get("$defs", {}).get(reference.rsplit("/", 1)[-1])
            if isinstance(definition, dict):
                cls._validate_value(value, definition, root_schema, path, errors)
                return
            errors.append(f"{path}: unresolved schema reference")
            return

        expected = rule.get("type")
        type_matches = {
            "object": isinstance(value, dict),
            "array": isinstance(value, list),
            "string": isinstance(value, str),
            "integer": isinstance(value, int) and not isinstance(value, bool),
            "number": isinstance(value, (int, float)) and not isinstance(value, bool),
            "boolean": isinstance(value, bool),
        }
        if isinstance(expected, str) and not type_matches.get(expected, True):
            errors.append(f"{path}: expected {expected}")
            return

        if expected == "object" and isinstance(value, dict):
            for required_key in rule.get("required", []):
                if required_key not in value:
                    errors.append(f"{path}.{required_key}: required")
            properties = rule.get("properties", {})
            if isinstance(properties, dict):
                for key, child_rule in properties.items():
                    if key in value and isinstance(child_rule, dict):
                        cls._validate_value(
                            value[key], child_rule, root_schema, f"{path}.{key}", errors
                        )
        elif expected == "array" and isinstance(value, list):
            item_rule = rule.get("items")
            if isinstance(item_rule, dict):
                for index, item in enumerate(value):
                    cls._validate_value(
                        item, item_rule, root_schema, f"{path}[{index}]", errors
                    )


def create_profile_router(
    profile_loader: ProfileLoader,
    schema_path: str | Path | None = None,
    ui_dir: str | Path | None = None,
) -> APIRouter:
    root = Path(__file__).resolve().parents[1]
    store = ProfileStore(
        profile_loader,
        schema_path or root / "knowledge" / "profile_schema.json",
    )
    profile_ui_dir = Path(ui_dir) if ui_dir else root / "profile-manager" / "dist"
    router = APIRouter(prefix="/profile", tags=["profile"])

    @router.get("", include_in_schema=False)
    @router.get("/", include_in_schema=False)
    def profile_manager():
        index = profile_ui_dir / "index.html"
        if index.is_file():
            return FileResponse(index)
        return HTMLResponse(
            "<h1>Resume-Agent Profile</h1><p>Profile Manager UI has not been built.</p>",
            status_code=503,
        )

    @router.get("/assets/{asset_path:path}", include_in_schema=False)
    def profile_asset(asset_path: str) -> FileResponse:
        assets_root = (profile_ui_dir / "assets").resolve()
        asset = (assets_root / asset_path).resolve()
        if assets_root not in asset.parents or not asset.is_file():
            raise HTTPException(status_code=404, detail="Profile asset not found")
        return FileResponse(asset)

    @router.get("/schema")
    def get_schema() -> dict[str, Any]:
        return store.schema()

    @router.post("/validate")
    def validate_profile(request: ProfileValidationRequest) -> dict[str, Any]:
        try:
            errors = store.validate(request.section, request.data)
        except KeyError:
            raise HTTPException(status_code=404, detail="Unknown profile section") from None
        return {"valid": not errors, "errors": errors}

    @router.get("/{section}")
    def get_section(section: str) -> dict[str, Any]:
        try:
            return store.read(section)
        except KeyError:
            raise HTTPException(status_code=404, detail="Unknown profile section") from None

    @router.put("/{section}")
    def update_section(section: str, data: dict[str, Any]) -> dict[str, Any]:
        try:
            backup_created = store.write(section, data)
        except KeyError:
            raise HTTPException(status_code=404, detail="Unknown profile section") from None
        except ValueError as exc:
            errors = exc.args[0] if exc.args and isinstance(exc.args[0], list) else []
            raise HTTPException(
                status_code=422,
                detail={"message": "Profile validation failed", "errors": errors},
            ) from None
        return {
            "saved": True,
            "section": section,
            "backupCreated": backup_created,
            "reloaded": True,
        }

    return router
