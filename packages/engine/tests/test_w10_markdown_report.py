"""W10-2 same-source Markdown report property, security, and Store integration tests."""

import random
import re
from types import SimpleNamespace

import pytest
from ontolearn_engine.transfer import report as transfer_report
from ontolearn_engine.transfer.credential_scan import CredentialLeak
from test_w4_a2_harness import open_blank, runtime, uid

ADVERSARIAL_FRAGMENTS = [
    "plain text",
    "设备|故障|明细",
    "换行\n第二行\r\n第三行",
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(2)">',
    "[恶意链接](javascript:alert(1))",
    "`inline_code` \\ backslash",
    "中文与 Unicode · Ω ≈ 100%",
]


def _random_projection(rng: random.Random) -> dict:
    def pick_text():
        parts = [rng.choice(ADVERSARIAL_FRAGMENTS) for _ in range(rng.randint(1, 3))]
        return " ".join(parts)

    def make_result(idx: int):
        return {
            "resultId": f"res-{idx}|{rng.randint(1, 9)}",
            "inputRevision": rng.randint(0, 5),
            "semanticsVersion": f"sem-{rng.randint(1, 3)}",
            "scope": pick_text(),
            "status": rng.choice(["current", "stale", "historical", "failed", "cancelled"]),
            "statusNote": pick_text(),
            "summary": pick_text(),
        }

    learning = []
    for idx in range(rng.randint(0, 4)):
        learning.append(
            {
                "taskId": f"task-{idx}|[a]",
                "attemptId": f"att-{idx}\nline",
                "transferTask": rng.choice([True, False]),
                "operationCompleted": rng.choice([True, False]),
                "hint": rng.choice(["none", "concept", "operation", "partial", "full"]),
                "agentAssistance": rng.choice(["none", "partial", "full"]),
                "check": {
                    "status": rng.choice(["not-run", "passed", "failed", "error"]),
                    "evidenceRef": f"ev-{idx}|x" if rng.choice([True, False]) else None,
                    "summary": pick_text(),
                },
                "stageOutcomes": [pick_text() for _ in range(rng.randint(0, 2))],
                "independentTransferSuccess": rng.choice([True, False]),
            }
        )

    return {
        "projectionVersion": "ontolearn-report-v1",
        "projectId": f"proj-{rng.randint(1, 99)}",
        "title": pick_text(),
        "generatedAt": "2026-12-03T12:00:00Z",
        "projectRevision": rng.randint(0, 12),
        "goals": [pick_text() for _ in range(rng.randint(0, 3))],
        "competencyQuestions": [pick_text() for _ in range(rng.randint(0, 3))],
        "learning": learning,
        "ontologySummary": [pick_text() for _ in range(rng.randint(0, 3))],
        "dataSummary": [pick_text() for _ in range(rng.randint(0, 3))],
        "queryResults": [make_result(i) for i in range(rng.randint(0, 3))],
        "validationResults": [make_result(i) for i in range(rng.randint(0, 3))],
        "behaviorResults": [make_result(i) for i in range(rng.randint(0, 3))],
        "scenarioComparisons": [make_result(i) for i in range(rng.randint(0, 3))],
        "assumptions": [pick_text() for _ in range(rng.randint(0, 2))],
        "unresolved": [pick_text() for _ in range(rng.randint(0, 2))],
    }


def _unescaped_pipes(line: str) -> int:
    return line.count("|") - line.count("\\|")


def test_render_markdown_randomized_properties():
    rng = random.Random(20261203)
    expected_headings = [
        "## 目标",
        "## 能力问题",
        "## 学习",
        "## 本体",
        "## 数据",
        "## 查询结果",
        "## 验证结果",
        "## 行为结果",
        "## 场景对比",
        "## 假设",
        "## 待解决",
    ]
    for _ in range(50):
        proj = _random_projection(rng)
        md = transfer_report.render_markdown(proj)
        assert md.endswith("\n") and not md.endswith("\n\n")
        assert "<script>" not in md
        assert re.search(r"(?<!\\)<", md) is None
        assert re.search(r"(?<!\\)\[", md) is None
        assert "[恶意链接]" not in md

        positions = [md.index(heading) for heading in expected_headings]
        assert positions == sorted(positions)

        lines = md.splitlines()
        in_table_cols = None
        for line in lines:
            if line.startswith("| 任务 | 尝试 |"):
                in_table_cols = 9
            elif line.startswith("| 结果 | 输入版本 |"):
                in_table_cols = 7
            elif line.startswith("| ---"):
                continue
            elif line.startswith("| "):
                assert in_table_cols is not None
                assert _unescaped_pipes(line) == in_table_cols + 1
            else:
                in_table_cols = None


def test_export_markdown_report_redacts_secrets_and_host_paths(tmp_path):
    with runtime(tmp_path) as (actor, store):
        project = open_blank(actor, name=f"设备运维 [REDACTED] {tmp_path}/secret-dir")
        internal = store._project(project)
        host = SimpleNamespace(
            engineSessionId="session-w10",
            hostClientId="host-w10",
            dataDir=str(tmp_path),
        )

        # collect() + sanitize_text() strips host paths in the title and
        # scan_projection() reports "redacted" for [REDACTED].
        exported = transfer_report.export_markdown_report(store, project, internal, host)
        assert exported["credentialScan"]["version"] == 1
        assert exported["credentialScan"]["status"] == "redacted"
        assert r"\[REDACTED\]" in exported["markdown"]
        assert r"\<local-path\>" in exported["markdown"]
        assert str(tmp_path) not in exported["markdown"]
        assert exported["markdown"] == transfer_report.render_markdown(exported["report"])

        # Unredacted raw secret shape in a committed definition must fail closed.
        cur_rev = store.revision(internal)
        store.commit(
            internal,
            cur_rev,
            uid(),
            uid(),
            definitions=[
                {
                    "layer": "query",
                    "id": "q-leak",
                    "value": {
                        "id": "q-leak",
                        "title": "Q",
                        "sparql": "ASK { ?s ?p ?o }",
                        "descriptor": {
                            "capabilityQuestion": "问题包含 AKIAIOSFODNN7EXAMPLE 未脱敏密钥"
                        },
                    },
                }
            ],
        )
        with pytest.raises(CredentialLeak):
            transfer_report.export_markdown_report(store, project, internal, host)
