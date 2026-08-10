from agent.resume_matcher import ResumeMatcher


def test_job_context_no_longer_changes_project_selection():
    matcher = ResumeMatcher()

    default = matcher.match("project.name")
    ai = matcher.match("project.name", job_context="AI算法工程师")
    research = matcher.match("project.name", job_context="科研算法工程师")

    assert ai["value"] == default["value"]
    assert research["value"] == default["value"]
    assert default["source"].startswith("profile/projects.json")


def test_job_context_no_longer_generates_self_evaluation():
    matcher = ResumeMatcher()

    default = matcher.match("self_evaluation")
    contextual = matcher.match("self_evaluation", "Python后端开发工程师")

    assert contextual == default
    assert contextual["source"] == "profile/basic.json:basic.self_evaluation"


def test_phase12_components_are_not_in_matcher_main_flow():
    matcher = ResumeMatcher()

    assert not hasattr(matcher, "job_analyzer")
    assert not hasattr(matcher, "project_selector")
    assert not hasattr(matcher, "self_evaluation_generator")
