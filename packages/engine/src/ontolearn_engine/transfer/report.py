"""``ontolearn-report-v1`` bounded projection and self-contained offline HTML.

The projection is collected from the real Store: project metadata title, the
learning ledger (with the strict independent-transfer rule), ontology/data
summaries from actual state, and persisted query/validation results with their
true staleness. The HTML renderer escapes every dynamic string as plain text
(zero raw HTML/script injection) and stays offline-readable with the existing
CSP - no external resources, no inline script.
"""

import base64
import hashlib
import html
import json
import re
from datetime import UTC, datetime

from ontolearn_engine.storage import canonical, digest
from ontolearn_engine.transfer.credential_scan import (
    host_path_marker,
    sanitize_text,
    scan_projection,
)

PROJECTION_VERSION = "ontolearn-report-v1"
MAX_LIST = 200
RESULT_SCAN_CAP = 400

HINT_KIND = {1: "concept", 2: "operation", 3: "partial", 4: "full"}
AGENT_ASSISTANCE = {"agent-full-assistance": "full"}
CHECK_STATUS = {
    "passed": "passed",
    "not-checked": "not-run",
    "needs-repair": "failed",
    "failed": "failed",
}


def _now_iso():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _hint(task, payload):
    """The strongest revealed hint level mapped onto the frozen enum."""
    level = payload.get("maxHintLevel", 0)
    if type(level) is not int or level <= 0:
        return "none"
    hints = task.get("hints") if isinstance(task, dict) else None
    kinds = [hint.get("kind") for hint in hints or []]
    kind = kinds[level - 1] if isinstance(kinds, list) and 0 < level <= len(kinds) else None
    if kind == "concept":
        return "concept"
    if kind == "operation":
        return "operation"
    if kind in ("partial-demonstration", "partial"):
        return "partial"
    return "full"


def _feedback_text(payload):
    feedback = payload.get("lastFeedback")
    if feedback is None:
        return ""
    if isinstance(feedback, str):
        return sanitize_text(feedback[:16384])
    try:
        return sanitize_text(canonical(feedback)[:16384])
    except (TypeError, ValueError):
        return ""


def learning_attempts(records, tasks):
    """Project the live ledger rows onto ReportLearningAttemptDTO.

    The independent transfer rule is recomputed here and is strictly stronger
    than any stored flag: a transfer task, actually completed, a persisted
    passed check with real evidence, zero hints and zero agent assistance.
    Full demonstrations, partial hints, agent assistance and UI-only
    completions can never count.
    """
    attempts = []
    for record in records:
        if record["withdrawn"]:
            continue
        payload = record["payload"]
        task = tasks.get(payload["taskId"]) or {}
        transfer_task = bool(task.get("transfer"))
        hint = _hint(task, payload)
        agent = AGENT_ASSISTANCE.get(payload.get("assistance"), "none")
        evidence = payload.get("evidenceIds") or []
        status = CHECK_STATUS.get(payload.get("checkStatus"), "error")
        evidence_ref = evidence[0] if isinstance(evidence, list) and evidence else None
        operation_completed = bool(payload.get("operationComplete"))
        independent = bool(
            transfer_task
            and operation_completed
            and status == "passed"
            and evidence_ref is not None
            and hint == "none"
            and agent == "none"
        )
        attempts.append(
            {
                "taskId": payload["taskId"],
                "attemptId": record["attempt"],
                "transferTask": transfer_task,
                "operationCompleted": operation_completed,
                "hint": hint,
                "agentAssistance": agent,
                "check": {
                    "status": status,
                    "evidenceRef": evidence_ref,
                    "summary": _feedback_text(payload),
                },
                "stageOutcomes": list(payload.get("completedGuidedStages") or [])[:MAX_LIST],
                "independentTransferSuccess": independent,
            }
        )
    return attempts[:500]


def collect(store, project, internal, host):
    """Bounded honest projection of real persisted state."""
    from ontolearn_engine.project import format3, learning_ledger

    checkpoint = store.project_checkpoint(internal)
    metadata = checkpoint["application"]["metadata"]
    state = store.state(internal)
    try:
        records = learning_ledger._records(format3.application_state(store, internal))
        tasks = host.learning.bare_service().tasks if host is not None else {}
    except Exception:
        records, tasks = [], {}
    counts = {}
    for definition in state["definitions"]:
        counts[definition["layer"]] = counts.get(definition["layer"], 0) + 1
    facts = state["facts"]
    manual = sum(1 for fact in facts if fact["owner"] is None)
    mapped = len(facts) - manual
    ontology_summary = [f"{layer}: {counts[layer]} 个定义" for layer in sorted(counts)] or [
        "本体定义为空"
    ]
    data_summary = [
        f"事实总数: {len(facts)}（手工 {manual}，映射 {mapped}）",
        f"映射规格: {len(state['mappingState'])} 个",
    ]
    query_results, validation_results = _semantic_results(store, internal)
    behavior_results, scenario_comparisons = _w4_results(store, project, internal)
    return {
        "projectionVersion": PROJECTION_VERSION,
        "projectId": project,
        # W4-02: host absolute paths in free-text titles never leave the engine.
        "title": sanitize_text((metadata.get("name") or "项目报告")[:16384]),
        "generatedAt": _now_iso(),
        "projectRevision": store.revision(internal),
        "goals": [],
        "competencyQuestions": _competency_questions(state),
        "learning": learning_attempts(records, tasks),
        "ontologySummary": ontology_summary[:MAX_LIST],
        "dataSummary": data_summary[:MAX_LIST],
        "queryResults": query_results[:MAX_LIST],
        "validationResults": validation_results[:MAX_LIST],
        "behaviorResults": behavior_results[:MAX_LIST],
        "scenarioComparisons": scenario_comparisons[:MAX_LIST],
        "assumptions": [],
        "unresolved": [],
    }


def _w4_results(store, project, internal):
    """Bounded real projection of persisted ``w4:behavior:*`` / ``w4:scenario:*`` runs.

    All reads go through the wire services' own public accessors over their
    append-only evidence rows; no second write path and no ad-hoc SQL here.
    Entries keep their true staleness against the live project revision and
    current input snapshot.
    """
    revision = store.revision(internal)
    snapshot_id = digest(store._snapshot_projection(internal))
    behavior_rows, scenario_rows = [], []
    from ontolearn_engine.behavior import service as behavior_service

    for run_id in behavior_service.indexed_runs(store, project)[:RESULT_SCAN_CAP]:
        record = behavior_service.load_run(store, project, run_id)
        if record is None or "binding" not in record:
            continue
        state = record.get("state")
        if state == "failed":
            status, note = "failed", "行为执行失败"
        elif state == "cancelled":
            status, note = "cancelled", "行为运行已取消"
        elif (
            record["binding"]["baseRevision"] == revision
            and record["binding"]["inputSnapshotId"] == snapshot_id
        ):
            # W4-12: reuse behavior.read's exact scope freshness so a run whose
            # isolated scope was taken over by a newer run is never presented
            # as current here; the frozen stale reason stays identical.
            if behavior_service._scope_replaced(
                store, record["projectId"], record["runId"], record["binding"]["scopeId"]
            ):
                status, note = "stale", "scope-replaced"
            else:
                status, note = "current", "当前结果"
        else:
            status, note = "stale", "输入已更新，结果过期"
        behavior_rows.append(
            {
                "resultId": record["runId"],
                "inputRevision": record["binding"]["baseRevision"],
                "semanticsVersion": record.get("versions", {}).get(
                    "semanticsVersion", "E.1-private-v2"
                ),
                "scope": "sample",
                "status": status,
                "statusNote": note,
                "summary": (
                    f"行为样本运行 {state}：{len(record.get('actions', []))} 个动作，"
                    f"{len(record.get('diff', {}).get('added', []))} 条新增差异"
                ),
            }
        )
    from ontolearn_engine.scenario import service as scenario_service

    for run_id in scenario_service.indexed_run_ids(store, project)[:RESULT_SCAN_CAP]:
        record = scenario_service.load_run(store, project, run_id)
        if record is None or record.get("status") != "succeeded":
            continue
        identity = record.get("identity", {})
        current = (
            identity.get("projectVersion") == revision
            and identity.get("inputSnapshotId") == snapshot_id
        )
        metrics = record["rounds"][-1]["round"]["metrics"] if record.get("rounds") else {}
        scenario_rows.append(
            {
                "resultId": record["runId"],
                "inputRevision": identity.get("projectVersion", 0),
                "semanticsVersion": identity.get("semantics", "scenario-e2-v1"),
                "scope": record.get("scenarioId", ""),
                "status": "current" if current else "stale",
                "statusNote": "当前结果" if current else "输入已更新，结果过期",
                "summary": (
                    f"场景运行完成 {record.get('lastCommittedRound', 0)}/"
                    f"{record.get('evidence', {}).get('maxRounds', 0)} 轮："
                    f"积压 {metrics.get('backlog', 0)}，"
                    f"已完成工单 {metrics.get('completed', 0)}，"
                    f"未关闭高危告警 {metrics.get('openHighAlerts', 0)}"
                ),
            }
        )
    return behavior_rows, scenario_rows


def _competency_questions(state):
    questions = []
    for record in state["definitions"]:
        if record["layer"] != "query":
            continue
        try:
            payload = json.loads(record["payload"])
        except ValueError:
            continue
        if isinstance(payload, dict) and isinstance(payload.get("descriptor"), dict):
            question = payload["descriptor"].get("capabilityQuestion")
            if isinstance(question, str) and question:
                questions.append(question)
    return questions


def _result_status(job_state, stale, is_current):
    if job_state == "failed":
        return "failed", "执行失败"
    if job_state == "cancelled":
        return "cancelled", "已取消"
    if stale:
        return "stale", "输入已更新，结果过期"
    if is_current:
        return "current", "当前结果"
    return "historical", "历史结果"


def _report_entries(store, internal):
    # W4-13: cap before joining. Even missing jobs consume a slot. Read
    # jr.job as before so malformed SQLite TEXT still raises on decoding.
    rows = store._db.execute(
        """
        SELECT w.seq, w.id, jr.job, jr.projection, j.dto
        FROM (
            SELECT rowid AS seq, id FROM results WHERE project=? ORDER BY rowid LIMIT ?
        ) w
        LEFT JOIN job_results jr ON jr.id=w.id
        LEFT JOIN jobs j ON j.id=jr.job
        ORDER BY w.seq
        """,
        (internal, RESULT_SCAN_CAP),
    )
    entries = {}
    for row in rows:
        if row["dto"] is None:
            continue
        try:
            dto = json.loads(row["dto"])
            projection = json.loads(row["projection"])
        except (ValueError, TypeError):
            continue
        capability = dto.get("capability")
        if capability not in ("query.execute", "validation.execute"):
            continue
        entry = {
            "resultId": row["id"],
            "inputRevision": projection.get("inputProjectRevision", 0),
            "semanticsVersion": str(
                (dto.get("implementation") or {}).get("executionSemanticsVersion", "changeset-v1")
            ),
            "scope": str(dto.get("input", {}).get("scope", "asserted")),
        }
        summary = str(projection.get("summary", ""))[:16384]
        entries[row["seq"]] = capability, dto.get("state"), entry, summary
    return entries


def _semantic_results(store, internal):
    """Read the result window and qualifying statuses in one snapshot."""
    query_rows, validation_rows = [], []
    with store._read():
        entries = _report_entries(store, internal)
        if not entries:
            return query_rows, validation_rows
        # Bind at most RESULT_SCAN_CAP integer rowids. Only read stale for
        # reportable jobs. Multiple current pointers must not duplicate a row.
        statuses = store._db.execute(
            """
            WITH selected AS (
                SELECT rowid AS seq, id FROM results
                WHERE rowid IN (SELECT value FROM json_each(?))
            )
            SELECT r.seq, s.stale,
                   r.id IN (
                       SELECT c.result FROM job_current c JOIN selected x ON x.id=c.result
                   ) AS is_current
            FROM selected r LEFT JOIN result_state s ON s.result=r.id
            ORDER BY r.seq
            """,
            (json.dumps(list(entries)),),
        )
        for row in statuses:
            capability, state, entry, summary = entries[row["seq"]]
            entry["status"], entry["statusNote"] = _result_status(
                state, row["stale"], row["is_current"]
            )
            entry["summary"] = summary
            if capability == "query.execute":
                query_rows.append(entry)
            else:
                validation_rows.append(entry)
    return query_rows, validation_rows


def render_html(report):
    """Strict plain-text HTML escaping for every dynamic string; offline CSP."""
    esc = html.escape

    def lines(values):
        return "".join(f"<li>{esc(str(value))}</li>" for value in (values or []))

    def attempt_rows(attempts):
        rows = []
        for attempt in attempts:
            check = attempt["check"]
            rows.append(
                "<tr>"
                f"<td>{esc(attempt['taskId'])}</td>"
                f"<td>{esc(attempt['attemptId'])}</td>"
                f"<td>{'是' if attempt['transferTask'] else '否'}</td>"
                f"<td>{'是' if attempt['operationCompleted'] else '否'}</td>"
                f"<td>{esc(attempt['hint'])}</td>"
                f"<td>{esc(attempt['agentAssistance'])}</td>"
                f"<td>{esc(check['status'])}</td>"
                f"<td>{esc(check['evidenceRef'] or '')}</td>"
                f"<td>{'是' if attempt['independentTransferSuccess'] else '否'}</td>"
                "</tr>"
            )
        return "".join(rows)

    def attempts_table(attempts):
        if not attempts:
            return "<p>暂无学习尝试记录。</p>"
        return (
            "<table><thead><tr><th>任务</th><th>尝试</th><th>迁移任务</th><th>已完成操作</th>"
            "<th>提示</th><th>Agent 协助</th><th>检查</th><th>证据</th><th>独立迁移成功</th>"
            f"</tr></thead><tbody>{attempt_rows(attempts)}</tbody></table>"
        )

    def result_rows(results):
        return "".join(
            "<tr>"
            f"<td>{esc(item['resultId'])}</td>"
            f"<td>{item['inputRevision']}</td>"
            f"<td>{esc(item['semanticsVersion'])}</td>"
            f"<td>{esc(item['scope'])}</td>"
            f"<td>{esc(item['status'])}</td>"
            f"<td>{esc(item['statusNote'])}</td>"
            f"<td>{esc(item['summary'])}</td>"
            "</tr>"
            for item in results
        )

    def results_table(caption, results):
        if not results:
            return f"<p>{esc(caption)}：暂无。</p>"
        return (
            f"<h3>{esc(caption)}</h3>"
            "<table><thead><tr><th>结果</th><th>输入版本</th><th>语义版本</th><th>范围</th>"
            f"<th>状态</th><th>说明</th><th>摘要</th></tr></thead>"
            f"<tbody>{result_rows(results)}</tbody></table>"
        )

    learning = report["learning"]
    independent = sum(1 for attempt in learning if attempt["independentTransferSuccess"])
    goals = f"<ul>{lines(report['goals'])}</ul>" if report["goals"] else "<p>暂无。</p>"
    questions = (
        f"<ul>{lines(report['competencyQuestions'])}</ul>"
        if report["competencyQuestions"]
        else "<p>暂无。</p>"
    )
    assumptions = (
        f"<ul>{lines(report['assumptions'])}</ul>" if report["assumptions"] else "<p>暂无。</p>"
    )
    unresolved = (
        f"<ul>{lines(report['unresolved'])}</ul>" if report["unresolved"] else "<p>暂无。</p>"
    )
    style = (
        "body{font-family:system-ui,sans-serif;max-width:60em;margin:2em auto;"
        "padding:0 1em;color:#1a1a1a}h1{font-size:1.5em}h2{border-bottom:1px solid #ddd;"
        "padding-bottom:.2em;margin-top:1.6em}table{border-collapse:collapse;width:100%;"
        "margin:.6em 0;font-size:.9em}th,td{border:1px solid #ddd;padding:.35em .5em;"
        "text-align:left;word-break:break-all}th{background:#f6f6f6}code{font-size:.9em}"
        ".meta{color:#666;font-size:.9em}"
    )
    style_digest = base64.b64encode(hashlib.sha256(style.encode("ascii")).digest()).decode("ascii")
    return (
        '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>{esc(report['title'])}</title>"
        '<meta http-equiv="Content-Security-Policy" content="'
        f"default-src 'none'; style-src 'sha256-{style_digest}'; "
        "base-uri 'none'; form-action 'none'"
        '">'
        f"<style>{style}</style></head><body>"
        f"<h1>{esc(report['title'])}</h1>"
        f'<p class="meta">项目 {esc(report["projectId"])} · 版本 {report["projectRevision"]} · '
        f"生成于 {esc(report['generatedAt'])} · 独立迁移成功 {independent} 项</p>"
        f"<h2>目标</h2>{goals}"
        f"<h2>能力问题</h2>{questions}"
        "<h2>学习</h2>"
        + attempts_table(learning)
        + "<h2>本体</h2><ul>"
        + lines(report["ontologySummary"])
        + "</ul><h2>数据</h2><ul>"
        + lines(report["dataSummary"])
        + "</ul>"
        + results_table("查询结果", report["queryResults"])
        + results_table("验证结果", report["validationResults"])
        + results_table("行为结果", report["behaviorResults"])
        + results_table("场景对比", report["scenarioComparisons"])
        + f"<h2>假设</h2>{assumptions}"
        + f"<h2>待解决</h2>{unresolved}"
        + "</body></html>"
    )


_MD_NEWLINE_RE = re.compile(r"\r\n|\r|\n")
_MD_ESCAPE_RE = re.compile(r"([\\|<>`\[\]])")


def md_escape_inline(value):
    """Escape inline Markdown / GFM table / HTML-like delimiters while collapsing newlines."""
    normalized = _MD_NEWLINE_RE.sub(" ", "" if value is None else str(value))
    return _MD_ESCAPE_RE.sub(r"\\\1", normalized)


def render_markdown(report):
    """Render deterministic same-source Markdown from ``ontolearn-report-v1``."""

    def bullet_section(heading, values):
        body = "\n".join(f"- {md_escape_inline(item)}" for item in values) if values else "暂无。"
        return f"## {heading}\n\n{body}"

    def learning_section(attempts):
        if not attempts:
            return "## 学习\n\n暂无学习尝试记录。"
        rows = [
            "| "
            + " | ".join(
                [
                    md_escape_inline(a["taskId"]),
                    md_escape_inline(a["attemptId"]),
                    "是" if a["transferTask"] else "否",
                    "是" if a["operationCompleted"] else "否",
                    md_escape_inline(a["hint"]),
                    md_escape_inline(a["agentAssistance"]),
                    md_escape_inline(a["check"]["status"]),
                    md_escape_inline(a["check"]["evidenceRef"] or ""),
                    "是" if a["independentTransferSuccess"] else "否",
                ]
            )
            + " |"
            for a in attempts
        ]
        header = (
            "| 任务 | 尝试 | 迁移任务 | 已完成操作 | 提示 | Agent 协助 | "
            "检查 | 证据 | 独立迁移成功 |"
        )
        return "\n".join(
            [
                "## 学习",
                "",
                header,
                "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
                *rows,
            ]
        )

    def result_section(heading, results):
        if not results:
            return f"## {heading}\n\n暂无。"
        rows = [
            f"| {md_escape_inline(r['resultId'])} | {r['inputRevision']} | "
            f"{md_escape_inline(r['semanticsVersion'])} | {md_escape_inline(r['scope'])} | "
            f"{md_escape_inline(r['status'])} | {md_escape_inline(r['statusNote'])} | "
            f"{md_escape_inline(r['summary'])} |"
            for r in results
        ]
        return "\n".join(
            [
                f"## {heading}",
                "",
                "| 结果 | 输入版本 | 语义版本 | 范围 | 状态 | 说明 | 摘要 |",
                "| --- | --- | --- | --- | --- | --- | --- |",
                *rows,
            ]
        )

    learning = report.get("learning") or []
    independent = sum(1 for attempt in learning if attempt.get("independentTransferSuccess"))
    blocks = [
        f"# {md_escape_inline(report['title'])}",
        (
            f"> 项目 {md_escape_inline(report['projectId'])} · 版本 {report['projectRevision']} · "
            f"生成于 {md_escape_inline(report['generatedAt'])} · 独立迁移成功 {independent} 项"
        ),
        bullet_section("目标", report.get("goals")),
        bullet_section("能力问题", report.get("competencyQuestions")),
        learning_section(learning),
        bullet_section("本体", report.get("ontologySummary")),
        bullet_section("数据", report.get("dataSummary")),
        result_section("查询结果", report.get("queryResults") or []),
        result_section("验证结果", report.get("validationResults") or []),
        result_section("行为结果", report.get("behaviorResults") or []),
        result_section("场景对比", report.get("scenarioComparisons") or []),
        bullet_section("假设", report.get("assumptions")),
        bullet_section("待解决", report.get("unresolved")),
    ]
    return "\n\n".join(blocks) + "\n"


def export_markdown_report(store, project, internal, host=None):
    """Collect, credential-scan, host-path-check, render, and rescan Markdown."""
    report = collect(store, project, internal, host)
    credential_scan = scan_projection(report)
    if host_path_marker(canonical(report)):
        raise ValueError("HOST_PATH_MARKER_DETECTED")
    markdown = render_markdown(report)
    markdown_scan = scan_projection({"markdown": markdown})
    if host_path_marker(markdown):
        raise ValueError("HOST_PATH_MARKER_DETECTED")
    status = "redacted" if ("redacted" in (credential_scan, markdown_scan)) else "clear"
    return {
        "report": report,
        "credentialScan": {"version": 1, "status": status},
        "markdown": markdown,
    }
