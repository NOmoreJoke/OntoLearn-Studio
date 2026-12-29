"""S1 storage spike, deliberately not a mapping/behavior execution service.

One SQLite transaction owns all mutable truth. Graphs are disposable read models.
Callers supply already validated domain plans; this layer validates storage shape,
ownership, base revision and references, not the full Appendix C semantics.
"""

import hashlib
import json
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from ontolearn_engine.invalidation import CODES, RULES, can_publish_current, family, reasons
from ontolearn_engine.rdf_snapshot import Graph, URIRef, iri, term

FORMAT_VERSION = 2
LAYERS = {"ontology", "mapping", "constraint", "rule", "behavior", "scenario", "query", "model"}
Hook = Callable[[str], None]


def canonical(value: object) -> str:
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    )


def digest(value: object) -> str:
    return hashlib.sha256(canonical(value).encode()).hexdigest()


# Identity gates only disable the local optimization. Parsing always uses the
# current bindings; no captured implementation is ever called as a fallback.
_MEMO_TERM = term
_MEMO_TERM_CODE = term.__code__
_MEMO_IRI = iri
_MEMO_GRAPH = Graph
_MEMO_URI = URIRef
_MEMO_GRAPH_PARSE = Graph.__dict__["parse"]
_MEMO_URI_N3 = URIRef.__dict__["n3"]
_MEMO_JSON_LOADS = json.loads


def _plain_snapshot_data(state):
    """Eligibility, not validation: bounded builtin iteration, no parse or callbacks.

    Unknown containers, cycles/depth or inspection capacity simply retain the
    original path. Iterators retain at most64 container aliases, not a copy or
    an unbounded visited graph. Raw definition payloads remain opaque strings.
    """
    stack = [(iter((state,)), False)]
    steps = 0
    while stack:
        iterator, pairs = stack[-1]
        try:
            value = next(iterator)
        except StopIteration:
            stack.pop()
            continue
        steps += 1
        if steps > 8192:
            return False
        if pairs:
            key, value = value
            if type(key) is not str:
                return False
        kind = type(value)
        if kind is str or kind is int or kind is float or kind is bool or kind is type(None):
            continue
        if len(stack) >= 64:
            return False
        if kind is dict:
            stack.append((iter(dict.items(value)), True))
        elif kind is list:
            stack.append((iter(value), False))
        else:
            return False
    return True


def _original_snapshot_definition(cls):
    # Read raw class namespaces, not a user descriptor/metaclass hook. An
    # override must retain its original one-argument dispatch for the whole call.
    if type(cls) is not type:
        return False
    for base in type.__getattribute__(cls, "__mro__"):
        namespace = type.__getattribute__(base, "__dict__")
        if "_definition" in namespace:
            descriptor = namespace["_definition"]
            return (
                descriptor is _MEMO_DEFINITION
                and descriptor.__func__.__code__ is _MEMO_DEFINITION_CODE
            )
    return False


def _original_snapshot_terms():
    return (
        term is _MEMO_TERM
        and term.__code__ is _MEMO_TERM_CODE
        and iri is _MEMO_IRI
        and Graph is _MEMO_GRAPH
        and URIRef is _MEMO_URI
        and term.__globals__.get("iri") is _MEMO_IRI
        and term.__globals__.get("Graph") is Graph
        and term.__globals__.get("URIRef") is URIRef
        and Graph.__dict__.get("parse") is _MEMO_GRAPH_PARSE
        and URIRef.__dict__.get("n3") is _MEMO_URI_N3
        and json.loads is _MEMO_JSON_LOADS
    )


class _SnapshotIRIObjects:
    """At most16 successful original string aliases, for exactly one validation."""

    __slots__ = ("aliases", "enabled")

    def __init__(self):
        self.aliases = set()
        self.enabled = True

    def disable(self):
        self.aliases.clear()
        self.enabled = False

    def noncanonical(self, value):
        if self.enabled:
            if (
                type(value) is not str
                or not value.startswith("<")
                or not value.endswith(">")
                or not _original_snapshot_terms()
            ):
                # A Literal converter or unknown parser branch may have side
                # effects. Never carry an earlier success across that branch.
                self.disable()
            elif value in self.aliases:
                return False
        if not self.enabled:
            return term(value).n3() != value
        parsed = term(value)
        rendered = parsed.n3()
        noncanonical = rendered != value
        if self.enabled:
            if type(parsed) is URIRef and type(rendered) is str and noncanonical is False:
                if len(self.aliases) < 16:
                    self.aliases.add(value)
            else:
                self.disable()
        # Preserve even an unusual comparison's original truthiness/exception.
        return noncanonical


class UnsupportedProjectFormat(ValueError):
    """Only raised by actual database-version checks, never configuration parsing."""


def _close_resources(resources):
    """Attempt each owned close once; callers retain the primary failure."""
    failures = []
    for name, resource in resources:
        if resource is not None:
            try:
                resource.close()
            except BaseException as error:
                failures.append((name, error))
    return failures


class Conflict(ValueError):
    """A plan must be previewed again or its ownership conflict resolved."""

    def __init__(self, message: str, *, category: str = "unknown", params: dict | None = None):
        super().__init__(message)  # Internal diagnostics only; never parse or send this text.
        self.category = category
        self.params = params or {}
        self.code = {
            "identity": "IDENTITY_CONFLICT",
            "revision": "REVISION_CONFLICT",
            "state": "INVALID_STATE",
            "rounds": "RESOURCE_LIMIT",
            "dependency": "INVALID_REQUEST",
            "input": "INVALID_REQUEST",
        }.get(category, "INTERNAL_ERROR")


class ManualOwnershipConflict(Conflict):
    """The actual first blocking row, never reconstructed from diagnostic text."""

    def __init__(self, message, reason, existing, incoming):
        super().__init__(message, category="ownership")

        def locator(row):
            return {
                "id": row["id"],
                "owner": row["owner"],
                "sourceRow": row["source_row"],
                "slot": {"subject": row["subject"], "predicate": row["predicate"]},
            }

        self.witness = {
            "kind": "manual-ownership-conflict",
            "reason": reason,
            "existing": locator(existing),
            "incoming": locator({**incoming, "owner": None, "source_row": None}),
        }


class SingleDeclarationConflict(Conflict):
    """An introduced declaration and the actual first two blocking records."""

    def __init__(self, definition, predicate, subject, rows):
        super().__init__(
            "Single-valued declaration conflicts with existing facts", category="ownership"
        )
        self.witness = {
            "kind": "single-declaration-conflict",
            "reason": "singleDeclaration",
            "declaration": {"layer": "ontology", "id": definition, "predicate": predicate},
            "slot": {"subject": subject, "predicate": predicate},
            "existing": [
                {"id": row["id"], "owner": row["owner"], "sourceRow": row["source_row"]}
                for row in rows
            ],
        }


class Store:
    def __init__(
        self,
        path: str | Path,
        migration_hook: Hook = lambda _: None,
        *,
        target_format: int = FORMAT_VERSION,
        backup_path: str | Path | None = None,
        file_identity: str | None = None,
        require_existing_format: bool = False,
    ):
        # Format3 is a private, explicit entry until Job/canonical integration is ready.
        # The old constant/default remain 2; default readers reject actual format3.
        if type(target_format) is not int or target_format not in {2, 3}:
            raise ValueError("Unsupported target project format")
        self.path = Path(path)
        self._file_identity = file_identity
        self._require_existing_format = require_existing_format
        if type(require_existing_format) is not bool or (
            require_existing_format and file_identity is None
        ):
            raise ValueError("Existing library requires trusted identity")
        if file_identity is not None:
            if target_format != 3:
                raise ValueError("Library identity requires Store3")
            from ontolearn_engine.project.file_identity import verify

            verify(self.path, file_identity, require_existing=require_existing_format)
        self._target_format = target_format
        self._format3_lease = None
        existed = self.path.exists() and self.path.stat().st_size > 0
        try:
            if target_format == 3:
                from ontolearn_engine.project.format3 import acquire_lease

                self._format3_lease = acquire_lease(self.path)
                existed = self.path.exists() and self.path.stat().st_size > 0
            if file_identity is not None:
                from ontolearn_engine.project.file_identity import connect_verified

                self._db = connect_verified(
                    self.path, file_identity, require_existing=require_existing_format
                )
            else:
                self._db = sqlite3.connect(self.path, isolation_level=None, timeout=5)
            self._db.row_factory = sqlite3.Row
            self._db.execute("PRAGMA foreign_keys=ON")
            self._db.execute("PRAGMA synchronous=FULL")
            if require_existing_format and self.actual_format == 0:
                from ontolearn_engine.project.format3 import Format3Fault

                raise Format3Fault("structure")
            self._migrate(migration_hook, backup_path=backup_path, existed=existed)
            invalid_kind = self._db.execute(
                "SELECT 1 FROM results WHERE typeof(kind) != 'text' OR trim(kind) = '' "
                "UNION ALL SELECT 1 FROM current_results "
                "WHERE typeof(kind) != 'text' OR trim(kind) = '' LIMIT 1"
            ).fetchone()
            if invalid_kind:
                raise ValueError("Invalid legacy result kind; explicit repair required")
        except BaseException:
            self._cleanup_failures = _close_resources(
                [("database", getattr(self, "_db", None)), ("format3Lease", self._format3_lease)]
            )
            raise

    @property
    def actual_format(self) -> int:
        return self._db.execute("PRAGMA user_version").fetchone()[0]

    def close(self) -> None:
        self._cleanup_failures = _close_resources(
            [("database", self._db), ("format3Lease", self._format3_lease)]
        )
        if self._cleanup_failures:
            raise self._cleanup_failures[0][1]

    @contextmanager
    def _transaction(self, hook: Hook = lambda _: None) -> Iterator[None]:
        # Application services compose S1 writes with job/evidence writes on this
        # same connection. A nested operation may roll back its own savepoint,
        # but only the outermost application transaction publishes a commit.
        if self._db.in_transaction:
            savepoint = "s_" + uuid4().hex
            self._db.execute(f"SAVEPOINT {savepoint}")
            try:
                yield
                self._db.execute(f"RELEASE {savepoint}")
            except BaseException:
                self._db.execute(f"ROLLBACK TO {savepoint}")
                self._db.execute(f"RELEASE {savepoint}")
                raise
            return
        if self._file_identity is not None:
            from ontolearn_engine.project.file_identity import verify_connection

            verify_connection(self._db)
        hook("before")
        self._db.execute("BEGIN IMMEDIATE")
        try:
            yield
            hook("before_commit")
            self._db.execute("COMMIT")
        except BaseException:
            if self._db.in_transaction:
                self._db.execute("ROLLBACK")
            raise
        # If delivery/cancellation fails here, the persistent marker is authoritative.
        hook("after_commit")

    def _migrate(self, hook: Hook, *, backup_path=None, existed=False) -> None:
        version = self.actual_format
        target = self._target_format
        if version > target:
            raise UnsupportedProjectFormat("Unsupported future project format")
        if version == target:
            if target == 3:
                from ontolearn_engine.project.format3 import validate
                from ontolearn_engine.project.management_schema import migrate

                migrate(self, backup_path, hook)
                with self._read():
                    validate(self)
            return  # Reopen is read-only; explicit3 still owns the OS writer lease.
        backup_hash = source_hash = None
        if target == 3 and (
            existed
            or version > 0
            or self._db.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone() is not None
        ):
            from ontolearn_engine.project.format3 import migration_backup

            backup_hash, source_hash = migration_backup(self, backup_path, hook)
        # Re-read under the lock: another opener may have migrated while we waited.
        with self._transaction(hook):
            version = self._db.execute("PRAGMA user_version").fetchone()[0]
            if version > target:
                raise UnsupportedProjectFormat("Unsupported future project format")
            if version == target:
                if target == 3:
                    from ontolearn_engine.project.format3 import validate

                    validate(self)
                return
            if source_hash is not None:
                from ontolearn_engine.project.format3 import Format3Fault, logical_hash

                if logical_hash(self._db) != source_hash:
                    raise Format3Fault("sourceChanged")
            if version not in {0, 1, 2}:
                raise ValueError("Unsupported project format")
            if version == 0:
                for index, statement in enumerate(SCHEMA):
                    self._db.execute(statement)
                    if target == 3:
                        hook(f"format3_v1_ddl:{index}")
                self._db.execute("PRAGMA user_version=1")
                hook("v1_created")
            if version < 2:
                self._db.execute(
                    "CREATE TABLE mapping_state(project TEXT REFERENCES projects(id),owner TEXT,"
                    "generated_version INTEGER,PRIMARY KEY(project,owner))"
                )
                if target == 3:
                    hook("format3_v2_ddl:mapping_state")
                hook("mapping_state_created")
                self._db.execute(
                    "INSERT INTO mapping_state SELECT DISTINCT project,owner,-1 "
                    "FROM facts WHERE owner IS NOT NULL"
                )
                hook("mapping_state_backfilled")
                self._db.execute(
                    "CREATE TABLE commit_evidence(project TEXT,operation TEXT,"
                    "before_snapshot TEXT REFERENCES snapshots(id),"
                    "after_snapshot TEXT REFERENCES snapshots(id),PRIMARY KEY(project,operation),"
                    "FOREIGN KEY(project,operation) REFERENCES commits(project,operation))"
                )
                if target == 3:
                    hook("format3_v2_ddl:commit_evidence")
                hook("commit_evidence_created")
                for action in ("UPDATE", "DELETE"):
                    self._db.execute(
                        f"CREATE TRIGGER immutable_commit_evidence_{action} BEFORE {action} "
                        "ON commit_evidence BEGIN SELECT RAISE(ABORT,'immutable evidence'); END"
                    )
                    if target == 3:
                        hook(f"format3_v2_ddl:immutable_commit_evidence_{action}")
                hook("immutable_triggers_created")
                self._db.execute("CREATE TABLE migration_log(version INTEGER PRIMARY KEY)")
                if target == 3:
                    hook("format3_v2_ddl:migration_log")
                self._db.execute("INSERT INTO migration_log VALUES(2)")
                if target == 3:
                    hook("format3_v2_backfill:migration_log")
                self._db.execute(
                    "CREATE TABLE current_results_v2(project TEXT REFERENCES projects(id),"
                    "kind TEXT,"
                    "implementation TEXT,result TEXT REFERENCES results(id),"
                    "PRIMARY KEY(project,kind,implementation))"
                )
                if target == 3:
                    hook("format3_v2_ddl:current_results_v2")
                self._db.execute(
                    "INSERT INTO current_results_v2 "
                    "SELECT c.project,c.kind,r.implementation,c.result "
                    "FROM current_results c JOIN results r ON r.id=c.result"
                )
                hook("current_results_copied")
                self._db.execute("DROP TABLE current_results")
                if target == 3:
                    hook("format3_v2_ddl:drop_current_results")
                self._db.execute("ALTER TABLE current_results_v2 RENAME TO current_results")
                if target == 3:
                    hook("format3_v2_ddl:rename_current_results")
                hook("current_results_replaced")
                hook("migration_mid")
                self._db.execute("PRAGMA user_version=2")
                hook("format_version_updated")
            if target == 3:
                from ontolearn_engine.project.format3 import install

                install(self, version, backup_hash, hook)

    def create_project(self, project: str) -> None:
        if not isinstance(project, str) or not project:
            raise ValueError("Nonempty project identity required")
        with self._transaction():
            self._db.execute("INSERT INTO projects VALUES(?,0)", (project,))
            if self._target_format == 3:
                from ontolearn_engine.project.format3 import seed_project

                seed_project(self, project)

    def project_checkpoint(self, project: str, identity: str | None = None) -> dict:
        """Private complete Store3 checkpoint; not a public DTO/capability."""
        if self._target_format != 3:
            raise ValueError("Explicit Store3 required")
        from ontolearn_engine.project.format3 import load_checkpoint

        with self._read():
            self.revision(project)
            if identity is None:
                identity = self._db.execute(
                    "SELECT checkpoint FROM app_projects WHERE project=?", (project,)
                ).fetchone()[0]
            return load_checkpoint(self, project, identity)

    def project_receipt(self, project: str, operation: str) -> dict:
        """Domain receipt or honest legacy absence; no Job/global claim authority."""
        if self._target_format != 3:
            raise ValueError("Explicit Store3 required")
        from ontolearn_engine.project.format3 import receipt_for

        with self._read():
            self.revision(project)
            row = self._db.execute(
                "SELECT kind FROM app_operations WHERE project=? AND operation=?",
                (project, operation),
            ).fetchone()
            if row is None:
                raise KeyError("Missing project operation")
            if row[0] == "legacy-domain":
                return {
                    "status": "legacy-not-recorded",
                    "project": project,
                    "operationId": operation,
                }
            return receipt_for(self, project, operation)

    def project_operations(
        self,
        project: str,
        *,
        after_sequence: int = 0,
        through_sequence: int | None = None,
        limit: int = 100,
    ) -> dict:
        """Private fixed-upper-bound mixed ledger; public cursors remain owner-controlled."""
        if self._target_format != 3:
            raise ValueError("Explicit Store3 required")
        from ontolearn_engine.project.format3 import _history, _integer

        with self._read():
            receipts, _, current = _history(self, project)
            through = current["operationSequence"] if through_sequence is None else through_sequence
            if (
                not _integer(after_sequence)
                or not _integer(through)
                or not after_sequence <= through <= current["operationSequence"]
                or type(limit) is not int
                or not 1 <= limit <= 100
            ):
                raise ValueError("Invalid operation sequence page")
            rows = self._db.execute(
                "SELECT * FROM app_operations WHERE project=? AND sequence>? AND sequence<=? "
                "ORDER BY sequence LIMIT ?",
                (project, after_sequence, through, limit + 1),
            ).fetchall()
            items = [
                {
                    "sequence": row["sequence"],
                    "operationId": row["operation"],
                    "operationKind": row["kind"],
                    "planHash": row["plan_hash"],
                    "domainRevision": row["domain_revision"],
                    "receipt": receipts.get(row["operation"], {"status": "legacy-not-recorded"}),
                }
                for row in rows[:limit]
            ]
            return {
                "project": project,
                "throughSequence": through,
                "items": items,
                "nextSequence": items[-1]["sequence"] if len(rows) > limit else None,
            }

    def revision(self, project: str) -> int:
        row = self._db.execute("SELECT revision FROM projects WHERE id=?", (project,)).fetchone()
        if row is None:
            raise KeyError(project)
        return row[0]

    def vector(self, project: str) -> dict[str, int]:
        self.revision(project)
        vector = dict(
            self._db.execute("SELECT key,version FROM versions WHERE project=?", (project,))
        )
        # Counters survive compensation, but absent resources must not appear
        # as current members merely because they existed later in history.
        members = {
            f"{row[0]}:{row[1]}"
            for row in self._db.execute(
                "SELECT layer,id FROM definitions WHERE project=?", (project,)
            )
        }
        members.update(
            f"mapping:{row[0]}"
            for row in self._db.execute(
                "SELECT owner FROM mapping_state WHERE project=? UNION "
                "SELECT owner FROM facts WHERE project=? AND owner IS NOT NULL",
                (project, project),
            )
        )
        for key in tuple(vector):
            if key.partition(":")[0] in LAYERS and key not in members:
                vector.pop(key)
        # Version counters are an append-forward ledger. A withdrawn definition
        # is absent from current membership, while its previous counter remains
        # available for a later re-addition. Legacy format-2 readers need no
        # opening-time writer lock just to inspect this optional projection.
        if self._has_retirements():
            for row in self._db.execute(
                "SELECT layer,id FROM definition_retirements WHERE project=?", (project,)
            ):
                vector.pop(f"{row['layer']}:{row['id']}", None)
        return vector

    def _has_retirements(self) -> bool:
        return (
            self._db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='definition_retirements'"
            ).fetchone()
            is not None
        )

    @contextmanager
    def _read(self) -> Iterator[None]:
        if self._db.in_transaction:
            yield
        else:
            if self._file_identity is not None:
                from ontolearn_engine.project.file_identity import verify_connection

                verify_connection(self._db)
            self._db.execute("BEGIN")
            try:
                yield
            finally:
                self._db.execute("ROLLBACK")

    def state(self, project: str) -> dict:
        with self._read():
            return self._state(project)

    def _state(self, project: str) -> dict:
        self.revision(project)
        return {
            "mappingState": self._mapping_states(project),
            "definitions": [
                dict(r)
                for r in self._db.execute(
                    "SELECT layer,id,payload FROM definitions WHERE project=? ORDER BY layer,id",
                    (project,),
                )
            ],
            "facts": [
                dict(r)
                for r in self._db.execute(
                    "SELECT id,subject,predicate,object,owner,source_row,managed_value "
                    "FROM facts WHERE project=? ORDER BY id",
                    (project,),
                )
            ],
        }

    @staticmethod
    def _fact(fact: dict) -> None:
        if set(fact) != {"id", "subject", "predicate", "object"} or any(
            not isinstance(v, str) or not v for v in fact.values()
        ):
            raise ValueError("Fact requires nonempty id/subject/predicate/object strings")
        iri(fact["subject"])
        iri(fact["predicate"])
        if term(fact["object"]).n3() != fact["object"]:
            raise ValueError("Canonical RDF object required; derive ID from term(value).n3()")
        # A stable storage key cannot be rebound to an unrelated statement slot.
        if fact["id"] != digest([fact["subject"], fact["predicate"], fact["object"]]):
            raise ValueError("Fact identity must be content derived")

    def commit(
        self,
        project: str,
        base: int | None,
        operation: str,
        job: str | None,
        *,
        definitions: list[dict] | None = None,
        remove_definitions: list[dict] | None = None,
        manual: list[dict] | None = None,
        edits: dict[str, str] | None = None,
        remove: list[str] | None = None,
        mapping: dict | None = None,
        preview_identity: str | None = None,
        preview_control: dict | None = None,
        compensate: dict | None = None,
        application: dict | None = None,
        creation: dict | None = None,
        example_creation: dict | None = None,
        management: dict | None = None,
        hook: Hook = lambda _: None,
    ) -> dict:
        """Atomic ChangeSet or whole managed-range replacement.

        mapping = {id, rows:[{row, facts:[...]}]}; a prepared storage plan,
        NOT a CSV parser or complete mapping executor. No silent takeover exists.
        """
        if management is not None:
            from ontolearn_engine.project.management import commit as commit_management

            if any(
                value is not None
                for value in (
                    definitions,
                    remove_definitions,
                    manual,
                    edits,
                    remove,
                    mapping,
                    preview_identity,
                    preview_control,
                    compensate,
                    application,
                    creation,
                    example_creation,
                )
            ):
                raise ValueError("Management cannot mix mutation branches")
            return commit_management(self, project, base, operation, job, management, hook)
        if self._target_format == 3 and project is not None:
            from ontolearn_engine.project.management import active

            active(self, project)
        if example_creation is not None:
            from ontolearn_engine.project.project_lifecycle import commit_example

            if any(
                value is not None
                for value in (
                    definitions,
                    remove_definitions,
                    manual,
                    edits,
                    remove,
                    mapping,
                    preview_identity,
                    preview_control,
                    compensate,
                    application,
                    creation,
                )
            ):
                raise ValueError("Example creation cannot mix with another mutation branch")
            return commit_example(self, project, base, operation, job, example_creation, hook)
        if creation is not None:
            from ontolearn_engine.project.project_lifecycle import commit as commit_creation

            if any(
                value is not None
                for value in (
                    definitions,
                    remove_definitions,
                    manual,
                    edits,
                    remove,
                    mapping,
                    preview_identity,
                    preview_control,
                    compensate,
                    application,
                )
            ):
                raise ValueError("Creation cannot mix with an existing mutation branch")
            return commit_creation(self, project, base, operation, job, creation, hook)
        if application is not None:
            from ontolearn_engine.project.applications import commit as commit_application

            if any(
                value is not None
                for value in (
                    definitions,
                    remove_definitions,
                    manual,
                    edits,
                    remove,
                    mapping,
                    preview_identity,
                    preview_control,
                    compensate,
                )
            ):
                raise ValueError("Application plan contains its complete domain branch")
            return commit_application(self, project, base, operation, job, application, hook)
        if type(base) is not int or base < 0:
            raise ValueError("Nonnegative integer projectRevision required")
        application_marker = self._target_format == 3 and job is None
        if (
            not isinstance(operation, str)
            or not operation
            or not application_marker
            and (not isinstance(job, str) or not job)
        ):
            raise ValueError("String operationId and jobId required")
        plan = {
            "base": base,
            "definitions": definitions,
            "manual": manual,
            "edits": edits,
            "remove": remove,
            "mapping": mapping,
        }
        # Keep every pre-I04 S1 marker's canonical plan/hash unchanged when the
        # new operation is omitted or None. Explicit [] is an audited no-op plan.
        if remove_definitions is not None:
            if not isinstance(remove_definitions, list):
                raise ValueError("Definition removals must be a list")
            seen_removals = set()
            for removal in remove_definitions:
                if (
                    not isinstance(removal, dict)
                    or set(removal) != {"layer", "id"}
                    or not isinstance(removal["layer"], str)
                    or removal["layer"] not in LAYERS
                    or not isinstance(removal["id"], str)
                    or not removal["id"]
                    or (removal["layer"], removal["id"]) in seen_removals
                ):
                    raise ValueError("Definition removal requires unique layer/id identities")
                seen_removals.add((removal["layer"], removal["id"]))
            if any(
                isinstance(d, dict) and (d.get("layer"), d.get("id")) in seen_removals
                for d in definitions or []
            ):
                raise ValueError("Cannot add and withdraw the same definition in one plan")
            plan["remove_definitions"] = remove_definitions
        if compensate is not None:
            from ontolearn_engine.project.compensation import validate_selector

            validate_selector(compensate)
            if any(
                value is not None
                for value in (definitions, remove_definitions, manual, edits, remove, mapping)
            ):
                raise ValueError("Compensation cannot mix with ordinary edits")
            plan["compensate"] = compensate
        if preview_identity is not None:
            if (
                not isinstance(preview_identity, str)
                or len(preview_identity) != 64
                or any(c not in "0123456789abcdef" for c in preview_identity)
            ):
                raise ValueError("Canonical preview digest required")
            plan["preview_identity"] = preview_identity
        if preview_control is not None:
            if (
                not isinstance(preview_control, dict)
                or set(preview_control) != {"before", "after"}
                or preview_identity is None
            ):
                raise ValueError("Preview control evidence required")
            for records in preview_control.values():
                if not isinstance(records, list):
                    raise ValueError("Preview control records required")
                for record in records:
                    if (
                        not isinstance(record, list)
                        or len(record) != 2
                        or not isinstance(record[0], str)
                        or record[0] not in LAYERS
                        or not isinstance(record[1], str)
                        or not record[1]
                    ):
                        raise ValueError("Preview control identity required")
                if records != sorted(records) or len({tuple(r) for r in records}) != len(records):
                    raise ValueError("Canonical preview control records required")
            plan["preview_control"] = preview_control
        fingerprint = digest(plan)
        if application_marker:
            from ontolearn_engine.project.applications import allow_domain_marker

            allow_domain_marker(self, project, operation, fingerprint)
        with self._transaction(hook):
            previous = self.marker(project, operation)
            if previous:
                if previous["fingerprint"] != fingerprint or previous["job"] != job:
                    raise Conflict(
                        "operationId reused with different plan/job", category="identity"
                    )
                return previous
            if self.revision(project) != base:
                raise Conflict(
                    "Old projectRevision; re-preview required",
                    category="revision",
                    params={"expected": base, "actual": self.revision(project)},
                )
            if self._target_format == 3:
                from ontolearn_engine.project.format3 import MAX_VERSION

                if base >= MAX_VERSION:
                    raise Conflict("Project revision limit", category="state")
            if preview_control is not None and preview_control["before"] != self.retirement_control(
                project
            ):
                raise Conflict("Preview control input changed", category="state")
            before_state = self.state(project)
            before_snapshot = self._snapshot(
                {
                    "project": project,
                    "projectRevision": base,
                    "dependencyVector": self.vector(project),
                    "state": before_state,
                }
            )
            changed: set[str] = set()
            rebound: dict[str, bool | None] = {}
            membership_changed: set[str] = set()
            if compensate is not None:
                from ontolearn_engine.project.compensation import resolve

                desired = resolve(self, project, compensate, before_state)
                changed, rebound, membership_changed = self._apply_compensation(
                    project, before_state, desired, hook
                )
            original_singles = self._single_predicates(project) if definitions else set()
            introduced_singles = {}
            for definition in definitions or []:
                if not isinstance(definition, dict) or set(definition) != {"layer", "id", "value"}:
                    raise ValueError("Definition requires layer/id/value")
                layer, identity = definition["layer"], definition["id"]
                if (
                    not isinstance(layer, str)
                    or layer not in LAYERS
                    or not isinstance(identity, str)
                    or not identity
                ):
                    raise ValueError("Invalid definition layer/identity")
                self._definition(definition["value"])
                if layer == "ontology" and isinstance(definition["value"], dict):
                    for predicate in definition["value"].get("singleValuedPredicates", []):
                        if predicate not in original_singles:
                            introduced_singles.setdefault(predicate, []).append(identity)
                payload = canonical(definition["value"])
                old = self._db.execute(
                    "SELECT payload FROM definitions WHERE project=? AND layer=? AND id=?",
                    (project, layer, identity),
                ).fetchone()
                if old is None or old[0] != payload:
                    self._db.execute(
                        "INSERT OR REPLACE INTO definitions VALUES(?,?,?,?)",
                        (project, layer, identity, payload),
                    )
                    changed.add(f"{layer}:{identity}")
                    if self._has_retirements():
                        self._db.execute(
                            "DELETE FROM definition_retirements "
                            "WHERE project=? AND layer=? AND id=?",
                            (project, layer, identity),
                        )
            if remove_definitions is not None:
                # This format-2 extension is transactional and demand-created
                # for existing stores, preserving read-only current-format open.
                self._db.execute(RETIREMENTS_SCHEMA)
                for removal in remove_definitions:
                    layer, identity = removal["layer"], removal["id"]
                    previous_definition = self._db.execute(
                        "SELECT 1 FROM definitions WHERE project=? AND layer=? AND id=?",
                        (project, layer, identity),
                    ).fetchone()
                    if previous_definition is None:
                        continue  # Explicit no-op remains in immutable plan/marker.
                    self._db.execute(
                        "DELETE FROM definitions WHERE project=? AND layer=? AND id=?",
                        (project, layer, identity),
                    )
                    self._db.execute(
                        "INSERT INTO definition_retirements VALUES(?,?,?)",
                        (project, layer, identity),
                    )
                    changed.add(f"{layer}:{identity}")
            for identity in remove or []:
                old = self._db.execute(
                    "SELECT * FROM facts WHERE project=? AND id=?", (project, identity)
                ).fetchone()
                if old:
                    if old["object"] is None:
                        continue  # Repeated deletion of a managed tombstone is a no-op.
                    if old["owner"]:
                        self._db.execute(
                            "UPDATE facts SET object=NULL WHERE project=? AND id=?",
                            (project, identity),
                        )
                    else:
                        self._db.execute(
                            "DELETE FROM facts WHERE project=? AND id=?", (project, identity)
                        )
                    changed.add("facts:asserted")
                    if old["owner"]:
                        changed.add(f"mapping:{old['owner']}")
            for identity, value in (edits or {}).items():
                if not isinstance(value, str) or not value:
                    raise ValueError("Edit requires a nonempty value")
                if term(value).n3() != value:
                    raise ValueError("Canonical RDF object required")
                old = self._db.execute(
                    "SELECT * FROM facts WHERE project=? AND id=?", (project, identity)
                ).fetchone()
                if old is None:
                    raise Conflict("Edited fact no longer exists", category="state")
                self._check_slot(
                    project,
                    old["subject"],
                    old["predicate"],
                    value,
                    {identity},
                    manual_incoming=dict(old) if old["owner"] is None else None,
                )
                if value != old["object"]:
                    self._db.execute(
                        "UPDATE facts SET object=? WHERE project=? AND id=?",
                        (value, project, identity),
                    )
                    changed.add("facts:asserted")
                    if old["owner"]:
                        changed.add(f"mapping:{old['owner']}")
            for fact in manual or []:
                self._fact(fact)
                existing = self._db.execute(
                    "SELECT * FROM facts WHERE project=? AND id=?", (project, fact["id"])
                ).fetchone()
                if existing:
                    if existing["owner"] or existing["object"] != fact["object"]:
                        raise ManualOwnershipConflict(
                            "Explicit fact edit required; cannot take ownership: "
                            f"slot={existing['subject']} {existing['predicate']}, "
                            f"other={existing['owner'] or 'manual'}, row={existing['source_row']}, "
                            f"id={existing['id']}",
                            "reservedIdentity",
                            existing,
                            fact,
                        )
                    continue
                self._check_slot(
                    project,
                    fact["subject"],
                    fact["predicate"],
                    fact["object"],
                    set(),
                    manual_incoming=fact,
                )
                self._db.execute(
                    "INSERT INTO facts VALUES(?,?,?,?,?,NULL,NULL,NULL)",
                    (project, fact["id"], fact["subject"], fact["predicate"], fact["object"]),
                )
                changed.add("facts:asserted")
            hook("mid_data")
            if mapping is not None:
                if (
                    isinstance(mapping, dict)
                    and isinstance(mapping.get("id"), str)
                    and self._has_retirements()
                    and self._db.execute(
                        "SELECT 1 FROM definition_retirements "
                        "WHERE project=? AND layer='mapping' AND id=?",
                        (project, mapping["id"]),
                    ).fetchone()
                ):
                    raise Conflict(
                        "Withdrawn mapping requires explicit definition restoration",
                        category="dependency",
                        params={"field": "dependency"},
                    )
                if self._replace_mapping(project, mapping):
                    changed.update({"facts:asserted", f"mapping:{mapping['id']}"})
            self._validate_references(project)
            self._validate_single_slots(project, introduced_singles)
            after_state = self.state(project)
            from ontolearn_engine.project.entity_metadata import (
                validate_change,
                validate_compensation,
            )

            # The original selector was authenticated by compensation.resolve
            # above. No public validation bypass or second writer is introduced.
            if compensate is None:
                validate_change(before_state, after_state)
            else:
                validate_compensation(before_state, after_state)
            if after_state["facts"] == before_state["facts"]:
                changed.discard("facts:asserted")
            before_definitions = {
                (d["layer"], d["id"]): d["payload"] for d in before_state["definitions"]
            }
            after_definitions = {
                (d["layer"], d["id"]): d["payload"] for d in after_state["definitions"]
            }
            for key in tuple(changed):
                category, identity_key = key.split(":", 1)
                if category == "facts" or key in membership_changed:
                    continue
                if before_definitions.get((category, identity_key)) != after_definitions.get(
                    (category, identity_key)
                ):
                    continue
                if category == "mapping":
                    if identity_key in rebound:
                        continue
                    before_owned = [f for f in before_state["facts"] if f["owner"] == identity_key]
                    after_owned = [f for f in after_state["facts"] if f["owner"] == identity_key]
                    if before_owned != after_owned:
                        continue
                changed.discard(key)
            hook("mid_ownership")
            for key in sorted(changed):
                family(key)
                self._db.execute(
                    "INSERT INTO versions VALUES(?,?,1) ON CONFLICT(project,key) "
                    "DO UPDATE SET version=version+1",
                    (project, key),
                )
            for owner, was_current in rebound.items():
                version = self.vector(project).get(f"mapping:{owner}", 0)
                self._db.execute(
                    "UPDATE mapping_state SET generated_version=? WHERE project=? AND owner=?",
                    (version if was_current else -1, project, owner),
                )
            if compensate is not None:
                hook("mid_generation")
            if mapping is not None:
                counter = self._db.execute(
                    "SELECT version FROM versions WHERE project=? AND key=?",
                    (project, f"mapping:{mapping['id']}"),
                ).fetchone()
                version = counter[0] if counter is not None else 0
                self._db.execute(
                    "INSERT OR REPLACE INTO mapping_state VALUES(?,?,?)",
                    (project, mapping["id"], version),
                )
            self._invalidate(project)
            hook("mid_invalidation")
            if preview_control is not None and preview_control["after"] != self.retirement_control(
                project
            ):
                raise Conflict("Preview control output changed", category="state")
            new_revision = base + 1
            self._db.execute("UPDATE projects SET revision=? WHERE id=?", (new_revision, project))
            self._db.execute(
                "INSERT INTO commits VALUES(?,?,?,?,?,?)",
                (project, operation, job, new_revision, fingerprint, canonical(plan)),
            )
            after_snapshot = self._snapshot(
                {
                    "project": project,
                    "projectRevision": new_revision,
                    "dependencyVector": self.vector(project),
                    "state": self.state(project),
                }
            )
            self._db.execute(
                "INSERT INTO commit_evidence VALUES(?,?,?,?)",
                (project, operation, before_snapshot, after_snapshot),
            )
            hook("mid_marker")
            if self._target_format == 3 and not application_marker:
                from ontolearn_engine.project.format3 import record_domain_commit

                record_domain_commit(self, project, self.marker(project, operation), hook)
        return self.marker(project, operation)

    def retirement_control(self, project: str) -> list[list[str]]:
        """Internal read projection, also captured in a preview-bound immutable plan."""
        self.revision(project)
        if not self._has_retirements():
            return []
        return [
            list(row)
            for row in self._db.execute(
                "SELECT layer,id FROM definition_retirements WHERE project=? ORDER BY layer,id",
                (project,),
            )
        ]

    def _apply_compensation(
        self, project: str, before: dict, desired: dict, hook: Hook
    ) -> tuple[set, dict, set]:
        """Store.commit's internal write phase; never a separate application writer."""
        self._snapshot_state(desired)
        old_defs = {(d["layer"], d["id"]): d["payload"] for d in before["definitions"]}
        new_defs = {(d["layer"], d["id"]): d["payload"] for d in desired["definitions"]}
        changed = {
            f"{layer}:{identity}"
            for layer, identity in old_defs.keys() | new_defs.keys()
            if old_defs.get((layer, identity)) != new_defs.get((layer, identity))
        }
        if before["facts"] != desired["facts"]:
            changed.add("facts:asserted")
        self._db.execute(RETIREMENTS_SCHEMA)
        current_retired = {
            (row[0], row[1])
            for row in self._db.execute(
                "SELECT layer,id FROM definition_retirements WHERE project=?", (project,)
            )
        }
        target_retired = set(desired["retirements"])
        membership_changed = {
            f"{layer}:{identity}" for layer, identity in current_retired ^ target_retired
        }
        changed.update(membership_changed)
        self._db.execute("DELETE FROM definition_retirements WHERE project=?", (project,))
        self._db.executemany(
            "INSERT INTO definition_retirements VALUES(?,?,?)",
            [(project, layer, identity) for layer, identity in sorted(target_retired)],
        )
        old_mappings, new_mappings = before["mappingState"], desired["mappingState"]
        owners = set(old_mappings) | set(new_mappings)
        owners.update(f["owner"] for f in before["facts"] + desired["facts"] if f["owner"])
        rebound = {}
        for owner in owners:
            old_rows = [f for f in before["facts"] if f["owner"] == owner]
            new_rows = [f for f in desired["facts"] if f["owner"] == owner]
            left, right = old_mappings.get(owner), new_mappings.get(owner)
            status_changed = (left is None) != (right is None) or (
                left is not None
                and right is not None
                and bool(left["stale"]) != bool(right["stale"])
            )
            if old_rows != new_rows or status_changed or f"mapping:{owner}" in changed:
                changed.add(f"mapping:{owner}")
                rebound[owner] = None if right is None else not bool(right["stale"])
            elif right is not None and left != right:
                # Same data/freshness, different historical counter: rebind to
                # today's ledger without inventing a domain content change.
                rebound[owner] = not bool(right["stale"])
        self._db.execute("DELETE FROM definitions WHERE project=?", (project,))
        self._db.executemany(
            "INSERT INTO definitions VALUES(?,?,?,?)",
            [(project, d["layer"], d["id"], d["payload"]) for d in desired["definitions"]],
        )
        self._db.execute("DELETE FROM facts WHERE project=?", (project,))
        hook("mid_restore")
        self._db.executemany(
            "INSERT INTO facts VALUES(?,?,?,?,?,?,?,?)",
            [
                (
                    project,
                    f["id"],
                    f["subject"],
                    f["predicate"],
                    f["object"],
                    f["owner"],
                    f["source_row"],
                    f["managed_value"],
                )
                for f in desired["facts"]
            ],
        )
        self._db.execute("DELETE FROM mapping_state WHERE project=?", (project,))
        self._db.executemany(
            "INSERT INTO mapping_state VALUES(?,?,?)",
            [
                (project, owner, status["generatedVersion"])
                for owner, status in new_mappings.items()
            ],
        )
        single_predicates = self._single_predicates(project)
        for fact in desired["facts"]:
            if fact["object"] is not None:
                self._check_slot(
                    project,
                    fact["subject"],
                    fact["predicate"],
                    fact["object"],
                    {fact["id"]},
                    single_predicates,
                )
        return changed, rebound, membership_changed

    def operation_list(
        self,
        project: str,
        *,
        after_revision: int = 0,
        through_revision: int | None = None,
        limit: int = 100,
    ) -> dict:
        """Internal stable pagination over immutable commits, not a public wire DTO."""
        if (
            type(after_revision) is not int
            or after_revision < 0
            or type(limit) is not int
            or not 1 <= limit <= 200
        ):
            raise ValueError("Invalid operation page")
        with self._read():
            current = self.revision(project)
            upper = current if through_revision is None else through_revision
            if type(upper) is not int or not after_revision <= upper <= current:
                raise ValueError("Invalid operation revision bounds")
            rows = self._db.execute(
                "SELECT operation FROM commits WHERE project=? AND revision>? "
                "AND revision<=? ORDER BY revision LIMIT ?",
                (project, after_revision, upper, limit + 1),
            ).fetchall()
            page = [self.marker(project, row[0]) for row in rows[:limit]]
            return {
                "throughRevision": upper,
                "operations": page,
                "nextAfterRevision": page[-1]["revision"] if len(rows) > limit else None,
            }

    @staticmethod
    def _mapping_status(owner: str, generated: int, current: dict[str, int]) -> dict:
        return {
            "generatedVersion": generated,
            "stale": reasons({f"mapping:{owner}": generated}, current),
        }

    def _mapping_states(self, project: str) -> dict:
        # All owners in this state read share one snapshot. An empty project needs no vector.
        states = {}
        current = None
        for owner, generated in self._db.execute(
            "SELECT owner,CASE WHEN owner IS NOT NULL THEN generated_version END "
            "FROM mapping_state WHERE project=? ORDER BY owner",
            (project,),
        ):
            if owner is None:  # Preserve the old owner=? miss for malformed NULL keys.
                states[owner] = None
                continue
            if current is None:
                current = self.vector(project)
            states[owner] = self._mapping_status(owner, generated, current)
        return states

    def mapping_status(self, project: str, owner: str) -> dict | None:
        row = self._db.execute(
            "SELECT generated_version FROM mapping_state WHERE project=? AND owner=?",
            (project, owner),
        ).fetchone()
        if row is None:
            return None
        return self._mapping_status(owner, row[0], self.vector(project))

    @staticmethod
    def _definition(value: object) -> None:
        Store._definition_objects(value, None)

    @staticmethod
    def _definition_objects(value: object, objects) -> None:
        if not isinstance(value, dict):
            return  # Other definition payloads remain opaque canonical JSON in this spike.
        if "references" in value and not isinstance(value["references"], list):
            raise ValueError("Definition references must be a list")
        if "triples" in value:
            if not isinstance(value["triples"], list):
                raise ValueError("Definition triples must be a list")
            for triple in value["triples"]:
                if not isinstance(triple, dict) or set(triple) != {
                    "subject",
                    "predicate",
                    "object",
                }:
                    raise ValueError("Malformed definition triple")
                iri(triple["subject"])
                iri(triple["predicate"])
                obj = triple["object"]
                if not isinstance(obj, str) or (
                    objects.noncanonical(obj) if objects is not None else term(obj).n3() != obj
                ):
                    raise ValueError("Canonical RDF object required in definition")
        if "singleValuedPredicates" in value:
            predicates = value["singleValuedPredicates"]
            if not isinstance(predicates, list):
                raise ValueError("singleValuedPredicates must be a list")
            for predicate in predicates:
                iri(predicate)

    def _single_predicates(self, project: str) -> set[str]:
        predicates = set()
        for row in self._db.execute(
            "SELECT payload FROM definitions WHERE project=? AND layer='ontology'", (project,)
        ):
            value = json.loads(row[0])
            if isinstance(value, dict):
                predicates.update(value.get("singleValuedPredicates", []))
        return predicates

    def _validate_single_slots(self, project: str, declarations=None) -> None:
        for predicate in self._single_predicates(project):
            group = self._db.execute(
                "SELECT subject FROM facts WHERE project=? AND predicate=? AND object IS NOT NULL "
                "GROUP BY subject HAVING COUNT(*)>1 LIMIT 1",
                (project, predicate),
            ).fetchone()
            if group:
                if declarations and predicate in declarations:
                    # A same-plan removal/overwrite cannot remain the issuer.
                    for identity in declarations[predicate]:
                        definition = self._db.execute(
                            "SELECT payload FROM definitions WHERE project=? "
                            "AND layer='ontology' AND id=?",
                            (project, identity),
                        ).fetchone()
                        payload = json.loads(definition[0]) if definition is not None else None
                        if isinstance(payload, dict) and predicate in payload.get(
                            "singleValuedPredicates", []
                        ):
                            rows = self._db.execute(
                                "SELECT id,owner,source_row FROM facts "
                                "WHERE project=? AND predicate=? "
                                "AND subject=? AND object IS NOT NULL LIMIT 2",
                                (project, predicate, group[0]),
                            ).fetchall()
                            raise SingleDeclarationConflict(identity, predicate, group[0], rows)
                raise Conflict(
                    "Single-valued declaration conflicts with existing facts", category="ownership"
                )

    def _validate_references(self, project: str) -> None:
        for row in self._db.execute("SELECT payload FROM definitions WHERE project=?", (project,)):
            value = json.loads(row[0])
            self._definition(value)
            if not isinstance(value, dict):
                continue
            for reference in value.get("references", []):
                if not isinstance(reference, dict) or set(reference) != {"layer", "id"}:
                    raise ValueError("Malformed definition reference")
                if not self._db.execute(
                    "SELECT 1 FROM definitions WHERE project=? AND layer=? AND id=?",
                    (project, reference["layer"], reference["id"]),
                ).fetchone():
                    raise Conflict(
                        "Unresolved definition reference",
                        category="dependency",
                        params={"field": "dependency"},
                    )

    def _check_slot(
        self,
        project: str,
        subject: str,
        predicate: str,
        value: str,
        excluded: set[str],
        single_predicates: set[str] | None = None,
        *,
        manual_incoming=None,
    ) -> None:
        single = predicate in (
            self._single_predicates(project) if single_predicates is None else single_predicates
        )
        reserved_id = digest([subject, predicate, value])
        for row in self._db.execute(
            "SELECT * FROM facts WHERE project=? AND subject=? AND predicate=?",
            (project, subject, predicate),
        ):
            if row["id"] not in excluded and (
                row["id"] == reserved_id
                or (row["object"] is not None and (single or row["object"] == value))
            ):
                message = (
                    f"Ownership conflict: slot={subject} {predicate}, "
                    f"other={row['owner'] or 'manual'}, row={row['source_row']}, id={row['id']}"
                )
                if manual_incoming is not None:
                    reason = (
                        "reservedIdentity"
                        if row["id"] == reserved_id
                        else ("sameStatement" if row["object"] == value else "singleSlot")
                    )
                    raise ManualOwnershipConflict(message, reason, row, manual_incoming)
                raise Conflict(message, category="ownership")

    def _replace_mapping(self, project: str, mapping: dict) -> bool:
        if (
            not isinstance(mapping, dict)
            or set(mapping) != {"id", "rows"}
            or not isinstance(mapping["id"], str)
            or not mapping["id"]
            or not isinstance(mapping["rows"], list)
        ):
            raise ValueError("Invalid mapping plan")
        owner = mapping["id"]
        old = self._db.execute("SELECT * FROM facts WHERE project=? AND owner=?", (project, owner))
        for fact in old:
            if fact["object"] != fact["managed_value"]:
                raise Conflict(
                    f"Manual drift: mapping={owner}, row={fact['source_row']}, "
                    f"slot={fact['subject']} {fact['predicate']}",
                    category="ownership",
                )
        own_ids = {
            r[0]
            for r in self._db.execute(
                "SELECT id FROM facts WHERE project=? AND owner=?", (project, owner)
            )
        }
        single_predicates = self._single_predicates(project)
        staged_slots = set()
        staged = []
        rows = set()
        identities = set()
        for row in mapping["rows"]:
            if (
                not isinstance(row, dict)
                or set(row) != {"row", "facts"}
                or not isinstance(row["row"], str)
                or not row["row"]
                or row["row"] in rows
                or not isinstance(row["facts"], list)
            ):
                raise ValueError("Empty/duplicate source row")
            rows.add(row["row"])
            for fact in row["facts"]:
                self._fact(fact)
                if fact["id"] in identities:
                    raise Conflict(
                        "Multiple source rows support same fact",
                        category="input",
                        params={"field": "identity"},
                    )
                identities.add(fact["id"])
                self._check_slot(
                    project,
                    fact["subject"],
                    fact["predicate"],
                    fact["object"],
                    own_ids,
                    single_predicates,
                )
                slot = (fact["subject"], fact["predicate"])
                if fact["predicate"] in single_predicates and slot in staged_slots:
                    raise Conflict(
                        "Single-valued mapping slot has multiple values",
                        category="input",
                        params={"field": "params"},
                    )
                staged_slots.add(slot)
                staged.append(
                    (
                        project,
                        fact["id"],
                        fact["subject"],
                        fact["predicate"],
                        fact["object"],
                        owner,
                        row["row"],
                        fact["object"],
                    )
                )
        existing = [
            tuple(r)
            for r in self._db.execute(
                "SELECT project,id,subject,predicate,object,owner,source_row,managed_value "
                "FROM facts WHERE project=? AND owner=?",
                (project, owner),
            )
        ]
        if sorted(existing) == sorted(staged):
            return False
        self._db.execute("DELETE FROM facts WHERE project=? AND owner=?", (project, owner))
        self._db.executemany("INSERT INTO facts VALUES(?,?,?,?,?,?,?,?)", staged)
        return True

    def marker(self, project: str, operation: str) -> dict | None:
        row = self._db.execute(
            "SELECT c.*,e.before_snapshot,e.after_snapshot FROM commits c "
            "LEFT JOIN commit_evidence e ON e.project=c.project AND e.operation=c.operation "
            "WHERE c.project=? AND c.operation=?",
            (project, operation),
        ).fetchone()
        return dict(row) if row else None

    def _snapshot_projection(self, project: str) -> dict:
        """A coherent canonical value, not a promise that a row was persisted.

        Reads never acquire write authority or populate snapshots. A normal
        writer must compare this content identity again in its own transaction
        before materializing an absent current input.
        """
        with self._read():
            payload = {
                "project": project,
                "projectRevision": self.revision(project),
                "dependencyVector": self.vector(project),
                "state": self.state(project),
            }
            return self._validate_project_snapshot(payload, project)

    @contextmanager
    def _snapshot_writer(self, hook: Hook = lambda _: None) -> Iterator[object]:
        """Internal normal-write scope; never issued to a read ticket.

        Existing writer entry points own the transaction and retain their normal
        authorization/CAS checks. The identity token prevents a plain _read or
        caller-created SQLite transaction from being treated as this write scope.
        """
        with self._transaction(hook):
            previous = getattr(self, "_snapshot_write_scope", None)
            scope = object()
            self._snapshot_write_scope = scope
            try:
                yield scope
            finally:
                self._snapshot_write_scope = previous

    def _materialize_snapshot(self, identity: str, project: str, *, _write_scope) -> dict:
        """Consume stored history, or atomically CAS an exact current projection.

        There is no historical/current fallback in load_snapshot. An absent
        identity can be materialized only by an existing normal writer and only
        when every canonical current byte still derives that supplied identity.
        """
        if (
            _write_scope is None
            or _write_scope is not getattr(self, "_snapshot_write_scope", None)
            or not self._db.in_transaction
        ):
            raise Conflict("Snapshot write scope required", category="state")
        row = self._db.execute("SELECT 1 FROM snapshots WHERE id=?", (identity,)).fetchone()
        if row is None:
            payload = self._snapshot_projection(project)
            if digest(payload) != identity:
                raise Conflict("Current snapshot identity changed", category="identity")
            self._snapshot(payload)
        # Persisted rows (including historical inputs) always take the original
        # strict hash/shape/project path. Corrupt rows are never repaired here.
        return self._project_snapshot(identity, project)

    def snapshot(self, project: str) -> str:
        with self._transaction():
            payload = {
                "project": project,
                "projectRevision": self.revision(project),
                "dependencyVector": self.vector(project),
                "state": self.state(project),
            }
            return self._snapshot(payload)

    def _snapshot(self, payload: dict) -> str:
        identity = digest(payload)
        self._db.execute(
            "INSERT OR IGNORE INTO snapshots VALUES(?,?)", (identity, canonical(payload))
        )
        return identity

    def load_snapshot(self, identity: str) -> dict:
        row = self._db.execute("SELECT payload FROM snapshots WHERE id=?", (identity,)).fetchone()
        if row is None:
            raise KeyError("Missing replay input snapshot")
        payload = json.loads(row[0])
        if digest(payload) != identity:
            raise ValueError("Snapshot integrity failure")
        return payload

    def _project_snapshot(self, identity: str, project: str) -> dict:
        """Validate storage shape; round evidence is not a formal project input."""
        snap = self.load_snapshot(identity)
        return self._validate_project_snapshot(snap, project)

    def _validate_project_snapshot(self, snap: dict, project: str) -> dict:
        """The same strict validation for projected and persisted project values."""
        if not isinstance(snap, dict) or not isinstance(snap.get("project"), str):
            raise ValueError("Project state snapshot required")
        if snap["project"] != project:
            raise Conflict("Cross-project snapshot", category="identity")
        revision = snap.get("projectRevision")
        vector = snap.get("dependencyVector")
        state = snap.get("state")
        if (
            type(revision) is not int
            or revision < 0
            or not isinstance(vector, dict)
            or not isinstance(state, dict)
            or not isinstance(state.get("definitions"), list)
            or not isinstance(state.get("facts"), list)
            or not isinstance(state.get("mappingState"), dict)
        ):
            raise ValueError("Project state snapshot required")
        for key, version in vector.items():
            family(key)
            if type(version) is not int or version < 0:
                raise ValueError("Invalid snapshot dependency version")
        self._snapshot_state(state)
        return snap

    @classmethod
    def _snapshot_state(cls, state: dict) -> None:
        """Check persisted record shapes, not future business execution semantics."""
        objects = (
            _SnapshotIRIObjects()
            if _plain_snapshot_data(state)
            and _original_snapshot_definition(cls)
            and _original_snapshot_terms()
            else None
        )
        identities = set()
        definitions = []
        for record in state["definitions"]:
            if (
                not isinstance(record, dict)
                or set(record) != {"layer", "id", "payload"}
                or not isinstance(record["layer"], str)
                or record["layer"] not in LAYERS
                or not isinstance(record["id"], str)
                or not record["id"]
                or not isinstance(record["payload"], str)
            ):
                raise ValueError("Incomplete snapshot definition record")
            key = (record["layer"], record["id"])
            if key in identities:
                raise ValueError("Duplicate snapshot definition")
            identities.add(key)
            value = json.loads(record["payload"])
            canonical(value)
            if objects is not None and _original_snapshot_definition(cls):
                Store._definition_objects(value, objects)
            else:
                if objects is not None:
                    objects.disable()
                    objects = None
                cls._definition(value)
            definitions.append(value)
        for value in definitions:
            for reference in value.get("references", []) if isinstance(value, dict) else []:
                if (
                    not isinstance(reference, dict)
                    or set(reference) != {"layer", "id"}
                    or not isinstance(reference["layer"], str)
                    or not isinstance(reference["id"], str)
                    or (reference["layer"], reference["id"]) not in identities
                ):
                    raise ValueError("Incomplete snapshot definition reference")
        identities = set()
        for record in state["facts"]:
            if (
                not isinstance(record, dict)
                or set(record)
                != {"id", "subject", "predicate", "object", "owner", "source_row", "managed_value"}
                or not isinstance(record["id"], str)
                or not record["id"]
                or record["id"] in identities
            ):
                raise ValueError("Incomplete snapshot fact record")
            identities.add(record["id"])
            iri(record["subject"])
            iri(record["predicate"])
            owner = record["owner"]
            if owner is None:
                if any(record[k] is not None for k in ("source_row", "managed_value")):
                    raise ValueError("Invalid snapshot manual ownership")
                values = [record["object"]]
            else:
                if not all(
                    isinstance(record[k], str) and record[k] for k in ("owner", "source_row")
                ):
                    raise ValueError("Incomplete snapshot mapping ownership")
                values = [record["managed_value"]]
                if record["object"] is not None:
                    values.append(record["object"])
            for value in values:
                if not isinstance(value, str) or (
                    objects.noncanonical(value)
                    if objects is not None
                    else term(value).n3() != value
                ):
                    raise ValueError("Invalid snapshot RDF object")
            # ID stays bound to the original statement across edits and tombstones.
        for owner, status in state["mappingState"].items():
            if (
                not isinstance(owner, str)
                or not owner
                or not isinstance(status, dict)
                or set(status) != {"generatedVersion", "stale"}
                or type(status["generatedVersion"]) is not int
                or status["generatedVersion"] < -1
                or not isinstance(status["stale"], list)
            ):
                raise ValueError("Incomplete snapshot mapping state")
            for reason in status["stale"]:
                if (
                    not isinstance(reason, dict)
                    or set(reason) != {"code", "dependency", "before", "after"}
                    or reason["code"] != CODES["mapping"]
                    or reason["dependency"] != f"mapping:{owner}"
                    or type(reason["before"]) is not int
                    or reason["before"] < -1
                    or type(reason["after"]) is not int
                    or reason["after"] < 0
                ):
                    raise ValueError("Invalid snapshot mapping stale reason")

    @staticmethod
    def _result_identity(kind: str, implementation: dict[str, str]) -> None:
        if not isinstance(kind, str) or not kind.strip():
            raise ValueError("Nonempty result kind required")
        required = set(RULES["implementationCompatibility"]["identityKeys"])
        if (
            not isinstance(implementation, dict)
            or set(implementation) != required
            or not all(isinstance(value, str) and value for value in implementation.values())
        ):
            raise ValueError("Complete execution provenance required")

    def publish(
        self,
        project: str,
        snapshot: str,
        dependencies: list[str],
        kind: str,
        payload: object,
        implementation: dict[str, str],
    ) -> str:
        """Append result evidence, publish current only after in-transaction revalidation."""
        self._result_identity(kind, implementation)
        with self._snapshot_writer() as snapshot_writer:
            snap = self._materialize_snapshot(snapshot, project, _write_scope=snapshot_writer)
            if not isinstance(dependencies, list) or not dependencies:
                raise ValueError("At least one registered dependency required")
            for key in dependencies:
                category = family(key)
                if key == "facts:asserted":
                    continue  # Explicit canonical scope exists even for an empty project.
                _, identity_key = key.split(":", 1)
                registered = any(
                    d["layer"] == category and d["id"] == identity_key
                    for d in snap["state"]["definitions"]
                )
                registered_mapping = (
                    category == "mapping" and identity_key in snap["state"]["mappingState"]
                )
                if (
                    not registered
                    and not registered_mapping
                    and key not in snap["dependencyVector"]
                ):
                    raise ValueError(f"Unresolved snapshot dependency: {key}")
            vector = {key: snap["dependencyVector"].get(key, 0) for key in dependencies}
            stale = reasons(vector, self.vector(project))
            identity = str(uuid4())
            cache_key = digest(
                {
                    "project": project,
                    "kind": kind,
                    "snapshot": snapshot,
                    "dependencies": vector,
                    "implementation": implementation,
                }
            )
            self._db.execute(
                "INSERT INTO results VALUES(?,?,?,?,?,?,?,?)",
                (
                    identity,
                    project,
                    snapshot,
                    kind,
                    canonical(vector),
                    canonical(implementation),
                    cache_key,
                    canonical(payload),
                ),
            )
            self._db.execute("INSERT INTO result_state VALUES(?,?)", (identity, canonical(stale)))
            if can_publish_current(snap["projectRevision"], self.revision(project), stale):
                self._db.execute(
                    "INSERT OR REPLACE INTO current_results VALUES(?,?,?,?)",
                    (project, kind, canonical(implementation), identity),
                )
            return identity

    def _invalidate(self, project: str) -> None:
        now = self.vector(project)
        for row in self._db.execute(
            "SELECT id,dependencies FROM results WHERE project=?", (project,)
        ):
            stale = reasons(json.loads(row["dependencies"]), now)
            self._db.execute(
                "UPDATE result_state SET stale=? WHERE result=?", (canonical(stale), row["id"])
            )
            if stale:
                self._db.execute("DELETE FROM current_results WHERE result=?", (row["id"],))

    def result(self, identity: str) -> dict:
        with self._read():
            return self._result(identity)

    def _result(self, identity: str) -> dict:
        row = self._db.execute(
            "SELECT r.*,s.stale FROM results r JOIN result_state s ON s.result=r.id WHERE r.id=?",
            (identity,),
        ).fetchone()
        if row is None:
            raise KeyError(identity)
        result = dict(row)
        for key in ("payload", "dependencies", "implementation", "stale"):
            result[key] = json.loads(result[key]) if result[key] is not None else None
        is_current = self._db.execute(
            "SELECT 1 FROM current_results WHERE result=?", (identity,)
        ).fetchone()
        result["state"] = (
            "stale" if result["stale"] else ("current" if is_current else "historical")
        )
        return result

    def current(self, project: str, kind: str, implementation: dict[str, str]) -> dict | None:
        self._result_identity(kind, implementation)
        with self._read():
            return self._current(project, kind, implementation)

    def _current(self, project: str, kind: str, implementation: dict[str, str]) -> dict | None:
        row = self._db.execute(
            "SELECT result FROM current_results WHERE project=? AND kind=? AND implementation=?",
            (project, kind, canonical(implementation)),
        ).fetchone()
        if not row:
            return None
        result = self.result(row[0])
        # No implicit compatibility across engine, semantics or lock upgrades.
        if (
            result["implementation"] != implementation
            or result["stale"]
            or result["payload"] is None
        ):
            return None
        return result

    def pin_result(self, identity: str, report: str) -> None:
        with self._transaction():
            result = self.result(identity)
            if result["payload"] is None:
                raise ValueError("Cannot save report with evicted payload")
            self._db.execute("INSERT INTO result_pins VALUES(?,?)", (identity, report))

    def collect_cache(self) -> list[str]:
        """Only unpinned result payloads; identities/definitions/snapshots remain."""
        with self._transaction():
            ids = [
                r[0]
                for r in self._db.execute(
                    "SELECT id FROM results WHERE id NOT IN (SELECT result FROM result_pins) "
                    "AND id NOT IN (SELECT result FROM current_results) AND payload IS NOT NULL"
                )
            ]
            for identity in ids:
                self._db.execute("UPDATE results SET payload=NULL WHERE id=?", (identity,))
            return ids

    def start_run(self, project: str, snapshot: str, config: dict, implementation: dict) -> str:
        if not isinstance(config, dict) or not isinstance(implementation, dict):
            raise ValueError("Run config and implementation must be objects")
        with self._snapshot_writer() as snapshot_writer:
            self._materialize_snapshot(snapshot, project, _write_scope=snapshot_writer)
            identity = str(uuid4())
            self._db.execute(
                "INSERT INTO runs VALUES(?,?,?,?,?)",
                (identity, project, snapshot, canonical(config), canonical(implementation)),
            )
            return identity

    def commit_round(
        self,
        run: str,
        number: int,
        state: dict,
        operation: str,
        job: str,
        hook: Hook = lambda _: None,
    ) -> str:
        """Persist a prepared complete round, not an E.2 executor."""
        if not isinstance(operation, str) or not operation or not isinstance(job, str) or not job:
            raise ValueError("operationId and jobId required")
        if type(number) is not int or not 1 <= number <= 1000:
            raise ValueError("Integer round number must be 1..1000")
        if not isinstance(state, dict):
            raise ValueError("Prepared round state must be an object")
        with self._transaction(hook):
            record = self._run(run)
            round_payload = {
                "project": record["project"],
                "run": run,
                "round": number,
                "state": state,
            }
            previous = self._db.execute(
                "SELECT * FROM rounds WHERE operation=?", (operation,)
            ).fetchone()
            if previous:
                if (
                    previous["run"] != run
                    or previous["number"] != number
                    or previous["job"] != job
                    or previous["snapshot"] != digest(round_payload)
                ):
                    raise Conflict(
                        "Round operationId reused with different content/run/job",
                        category="identity",
                    )
                return previous["snapshot"]
            if self._db.execute("SELECT 1 FROM run_terminal WHERE run=?", (run,)).fetchone():
                raise Conflict("Terminal run is immutable", category="state")
            last = self.progress(run)
            if number != (last["lastCommittedRound"] if last else 0) + 1:
                raise Conflict("Nonsequential round", category="state")
            config = json.loads(record["config"])
            if not isinstance(config, dict):
                raise ValueError("Run config must be an object")
            maximum = config.get("maxRounds")
            if (
                not isinstance(maximum, int)
                or isinstance(maximum, bool)
                or not 1 <= maximum <= 1000
            ):
                raise ValueError("maxRounds must be 1..1000")
            if number > maximum:
                raise Conflict("Round limit", category="rounds", params={"resource": "rounds"})
            identity = self._snapshot(round_payload)
            hook("mid_data")
            self._db.execute(
                "INSERT INTO rounds VALUES(?,?,?,?,?)", (run, number, identity, operation, job)
            )
            hook("mid_marker")
            return identity

    def _run(self, identity: str) -> sqlite3.Row:
        row = self._db.execute("SELECT * FROM runs WHERE id=?", (identity,)).fetchone()
        if row is None:
            raise KeyError(identity)
        return row

    def progress(self, run: str) -> dict | None:
        self._run(run)
        row = self._db.execute(
            "SELECT number,snapshot FROM rounds WHERE run=? ORDER BY number DESC LIMIT 1", (run,)
        ).fetchone()
        return {"runId": run, "lastCommittedRound": row[0], "snapshotRef": row[1]} if row else None

    def finish_run(self, run: str, status: str, evidence: dict) -> None:
        if status not in {"succeeded", "cancelled", "failed"}:
            raise ValueError("Invalid terminal status")
        with self._transaction():
            self._run(run)
            self._db.execute(
                "INSERT INTO run_terminal VALUES(?,?,?)", (run, status, canonical(evidence))
            )

    def history(self, run: str) -> dict:
        with self._read():
            return self._history(run)

    def _history(self, run: str) -> dict:
        record = dict(self._run(run))
        record["rounds"] = [
            dict(r)
            for r in self._db.execute("SELECT * FROM rounds WHERE run=? ORDER BY number", (run,))
        ]
        terminal = self._db.execute(
            "SELECT status,evidence FROM run_terminal WHERE run=?", (run,)
        ).fetchone()
        record["terminal"] = dict(terminal) if terminal else None
        record["committedProgress"] = self.progress(run)
        try:
            self._project_snapshot(record["snapshot"], record["project"])
            for r in record["rounds"]:
                saved = self.load_snapshot(r["snapshot"])
                if (
                    not isinstance(saved, dict)
                    or saved.get("project") != record["project"]
                    or saved.get("run") != run
                    or type(saved.get("round")) is not int
                    or saved.get("round") != r["number"]
                    or not isinstance(saved.get("state"), dict)
                ):
                    raise ValueError("Incomplete round evidence")
            config = json.loads(record["config"])
            impl = json.loads(record["implementation"])
            if not isinstance(config, dict) or not isinstance(impl, dict):
                raise ValueError("Incomplete run configuration or provenance")
            record["replayable"] = (
                isinstance(config.get("parameters"), dict)
                and isinstance(config.get("events"), list)
                and all(
                    isinstance(config.get(key), dict)
                    for key in ("ruleVersions", "behaviorVersions")
                )
                and isinstance(config.get("maxRounds"), int)
                and not isinstance(config.get("maxRounds"), bool)
                and 1 <= config["maxRounds"] <= 1000
                and all(
                    isinstance(impl.get(key), str) and impl[key]
                    for key in ("executionSemanticsVersion", "engineVersion", "dependencyLockHash")
                )
            )
        except (KeyError, ValueError, Conflict):
            record["replayable"] = False
        return record

    def backup(self, destination: str | Path) -> None:
        if Path(destination).exists():
            raise ValueError("Backup target must be new")
        target = sqlite3.connect(destination)
        try:
            self._db.backup(target)
        finally:
            target.close()


_MEMO_DEFINITION = Store.__dict__["_definition"]
_MEMO_DEFINITION_CODE = _MEMO_DEFINITION.__func__.__code__


RETIREMENTS_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS definition_retirements("
    "project TEXT REFERENCES projects(id),layer TEXT,id TEXT,PRIMARY KEY(project,layer,id))"
)

SCHEMA = [
    "CREATE TABLE projects(id TEXT PRIMARY KEY,revision INTEGER NOT NULL)",
    "CREATE TABLE versions(project TEXT REFERENCES projects(id),key TEXT,version INTEGER NOT NULL,"
    "PRIMARY KEY(project,key))",
    "CREATE TABLE definitions(project TEXT REFERENCES projects(id),layer TEXT,id TEXT,payload TEXT,"
    "PRIMARY KEY(project,layer,id))",
    RETIREMENTS_SCHEMA,
    "CREATE TABLE facts(project TEXT REFERENCES projects(id),id TEXT,subject TEXT,predicate TEXT,"
    "object TEXT,owner TEXT,source_row TEXT,managed_value TEXT,PRIMARY KEY(project,id))",
    "CREATE TABLE commits(project TEXT REFERENCES projects(id),operation TEXT,job TEXT,"
    "revision INTEGER,"
    "fingerprint TEXT,plan TEXT,PRIMARY KEY(project,operation))",
    "CREATE TABLE snapshots(id TEXT PRIMARY KEY,payload TEXT NOT NULL)",
    "CREATE TABLE results(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),"
    "snapshot TEXT REFERENCES snapshots(id),kind TEXT,dependencies TEXT,implementation TEXT,"
    "cache_key TEXT,payload TEXT)",
    "CREATE TABLE result_state(result TEXT PRIMARY KEY REFERENCES results(id),stale TEXT)",
    "CREATE TABLE current_results(project TEXT REFERENCES projects(id),kind TEXT,"
    "result TEXT REFERENCES results(id),PRIMARY KEY(project,kind))",
    "CREATE TABLE result_pins(result TEXT REFERENCES results(id),report TEXT,"
    "PRIMARY KEY(result,report))",
    "CREATE TABLE runs(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),"
    "snapshot TEXT REFERENCES snapshots(id),config TEXT,implementation TEXT)",
    "CREATE TABLE rounds(run TEXT REFERENCES runs(id),number INTEGER,snapshot TEXT REFERENCES "
    "snapshots(id),operation TEXT UNIQUE,job TEXT,PRIMARY KEY(run,number))",
    "CREATE TABLE run_terminal(run TEXT PRIMARY KEY REFERENCES runs(id),status TEXT,evidence TEXT)",
]
# SQL-level defenses protect immutable evidence even if a later adapter accidentally updates it.
for _table in ("snapshots", "commits", "runs", "rounds", "run_terminal"):
    for _action in ("UPDATE", "DELETE"):
        SCHEMA.append(
            f"CREATE TRIGGER immutable_{_table}_{_action} BEFORE {_action} ON {_table} "
            "BEGIN SELECT RAISE(ABORT,'immutable evidence'); END"
        )
