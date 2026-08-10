import pytest

from application.application_manager import ApplicationManager


def test_create_application_uses_draft_status(tmp_path):
    manager = ApplicationManager(tmp_path / "application.json")

    record = manager.create("Example Company", "AI Engineer", "https://example.com/job/1")

    assert record["status"] == "draft"
    assert record["completed_fields"] == []
    assert record["failed_fields"] == []
    assert record["created_time"]
    assert manager.get(record["id"])["position"] == "AI Engineer"


def test_record_field_persists_checkpoint_and_moves_between_lists(tmp_path):
    manager = ApplicationManager(tmp_path / "application.json")
    record = manager.create("Example", "Engineer", "https://example.com")

    manager.record_field(record["id"], "field-1", True)
    failed = manager.record_field(record["id"], "field-2", False)
    recovered = manager.record_field(record["id"], "field-2", True)

    assert failed["status"] == "filling"
    assert recovered["completed_fields"] == ["field-1", "field-2"]
    assert recovered["failed_fields"] == []


def test_status_supports_completed_and_manual_submitted_record(tmp_path):
    manager = ApplicationManager(tmp_path / "application.json")
    record = manager.create("Example", "Engineer", "https://example.com")

    assert manager.set_status(record["id"], "completed")["status"] == "completed"
    # submitted is only a persisted user state; manager performs no website action.
    assert manager.set_status(record["id"], "submitted")["status"] == "submitted"


def test_invalid_status_is_rejected(tmp_path):
    manager = ApplicationManager(tmp_path / "application.json")
    record = manager.create("Example", "Engineer", "https://example.com")

    with pytest.raises(ValueError):
        manager.set_status(record["id"], "auto_submitting")
