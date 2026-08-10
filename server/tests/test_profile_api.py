import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent.profile_loader import ProfileLoader
from api.profile_api import create_profile_router


SCHEMA_PATH = Path(__file__).resolve().parents[1] / "knowledge" / "profile_schema.json"


def write_json(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def make_client(tmp_path) -> tuple[TestClient, ProfileLoader, Path]:
    resume_path = tmp_path / "resume.json"
    profile_dir = tmp_path / "profile"
    profile_dir.mkdir()
    write_json(resume_path, {"basic": {"name": "Legacy"}})
    write_json(
        profile_dir / "basic.json",
        {
            "name": "Profile Name",
            "phone": "",
            "email": "",
            "github": "",
            "blog": "",
            "location": "",
        },
    )
    write_json(profile_dir / "projects.json", {"projects": []})
    loader = ProfileLoader(resume_path=resume_path, profile_dir=profile_dir)
    app = FastAPI()
    app.include_router(create_profile_router(loader, schema_path=SCHEMA_PATH))
    return TestClient(app), loader, profile_dir


def valid_project_payload(name: str = "Project A") -> dict:
    return {
        "projects": [
            {
                "id": "project_a",
                "name": name,
                "role": "Developer",
                "tech_stack": ["Python"],
                "description": "Description",
                "keywords": ["automation"],
            }
        ]
    }


def test_get_profile_section_and_schema(tmp_path):
    client, _loader, _profile_dir = make_client(tmp_path)

    assert client.get("/profile/basic").json()["name"] == "Profile Name"
    schema_response = client.get("/profile/schema")
    assert schema_response.status_code == 200
    assert "projects" in schema_response.json()["sectionSchemas"]


def test_put_profile_is_atomic_and_hot_reloads(tmp_path):
    client, loader, profile_dir = make_client(tmp_path)

    response = client.put("/profile/projects", json=valid_project_payload("Updated"))

    assert response.status_code == 200
    assert response.json()["reloaded"] is True
    assert loader.get("project.name") == "Updated"
    assert json.loads((profile_dir / "projects.json").read_text(encoding="utf-8"))[
        "projects"
    ][0]["name"] == "Updated"


def test_put_rejects_invalid_data_without_overwriting(tmp_path):
    client, _loader, profile_dir = make_client(tmp_path)
    before = (profile_dir / "projects.json").read_text(encoding="utf-8")

    response = client.put("/profile/projects", json={"projects": [{"name": 123}]})

    assert response.status_code == 422
    assert (profile_dir / "projects.json").read_text(encoding="utf-8") == before


def test_put_creates_backup(tmp_path):
    client, _loader, profile_dir = make_client(tmp_path)

    response = client.put("/profile/projects", json=valid_project_payload())

    assert response.status_code == 200
    backups = list((profile_dir / ".backups").glob("projects-*.json"))
    assert len(backups) == 1
    assert json.loads(backups[0].read_text(encoding="utf-8")) == {"projects": []}


def test_validate_reports_schema_errors_and_unknown_section(tmp_path):
    client, _loader, _profile_dir = make_client(tmp_path)

    valid = client.post(
        "/profile/validate",
        json={"section": "projects", "data": valid_project_payload()},
    )
    invalid = client.post(
        "/profile/validate",
        json={"section": "skills", "data": {"skills": "Python"}},
    )
    unknown = client.get("/profile/not-a-section")

    assert valid.json() == {"valid": True, "errors": []}
    assert invalid.json()["valid"] is False
    assert "expected array" in invalid.json()["errors"][0]
    assert unknown.status_code == 404
