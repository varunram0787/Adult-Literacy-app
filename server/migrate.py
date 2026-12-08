import hashlib
import importlib.util
import re
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from sqlalchemy import Engine, inspect, text
from sqlalchemy.engine import Connection

from database import engine


MIGRATIONS_DIR = Path(__file__).parent / "migrations"
MIGRATION_TABLE = "schema_migrations"
MIGRATION_PATTERN = re.compile(r"^(\d{4})_([a-z0-9_]+)\.(py|sql)$")
class MigrationError(RuntimeError):
    pass


def _migration_files(migrations_dir: Path) -> list[tuple[int, str, Path]]:
    files = []
    seen_versions: set[int] = set()
    for path in migrations_dir.iterdir():
        match = MIGRATION_PATTERN.fullmatch(path.name)
        if not match:
            continue
        version = int(match.group(1))
        if version in seen_versions:
            raise MigrationError(f"Duplicate migration version {version:04d}")
        seen_versions.add(version)
        files.append((version, path.name, path))
    return sorted(files)


def _checksum(path: Path) -> str:
    # Git commonly stores LF while Windows checkouts use CRLF. Hash the
    # canonical LF representation so migration checksums are portable.
    normalized = path.read_bytes().replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    return hashlib.sha256(normalized).hexdigest()


def _accepted_checksums(path: Path) -> set[str]:
    raw = path.read_bytes()
    normalized = raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    crlf = normalized.replace(b"\n", b"\r\n")
    # Older versions stored hashes of raw bytes. Accept both legacy newline
    # forms for unchanged migration content, while writing normalized hashes
    # going forward. The CRLF form must be derivable on Linux deployments too.
    return {
        hashlib.sha256(raw).hexdigest(),
        hashlib.sha256(normalized).hexdigest(),
        hashlib.sha256(crlf).hexdigest(),
    }


@contextmanager
def _migration_transaction(database_engine: Engine) -> Iterator[Connection]:
    with database_engine.connect() as connection:
        if database_engine.dialect.name == "sqlite":
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            try:
                yield connection
                connection.commit()
            except Exception:
                connection.rollback()
                raise
        else:
            with connection.begin():
                yield connection


def _ensure_migration_table(database_engine: Engine) -> None:
    with _migration_transaction(database_engine) as connection:
        connection.exec_driver_sql(
            f"""
            CREATE TABLE IF NOT EXISTS {MIGRATION_TABLE} (
                version INTEGER PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                checksum VARCHAR(64) NOT NULL,
                applied_at VARCHAR(40) NOT NULL
            )
            """
        )


def _applied_migrations(connection: Connection) -> dict[int, tuple[str, str]]:
    rows = connection.execute(
        text(
            f"SELECT version, name, checksum FROM {MIGRATION_TABLE} "
            "ORDER BY version"
        )
    )
    return {int(row.version): (row.name, row.checksum) for row in rows}


def _apply_migration(connection: Connection, path: Path) -> None:
    if path.suffix == ".sql":
        statements = [
            statement.strip()
            for statement in path.read_text(encoding="utf-8").split(";")
            if statement.strip()
        ]
        for statement in statements:
            # The baseline SQL was authored for SQLite, which accepts DATETIME
            # as a type name. PostgreSQL uses TIMESTAMP instead. Keep the
            # migration file/checksum stable for existing SQLite databases,
            # while translating this portable type alias at execution time.
            if connection.dialect.name == "postgresql":
                statement = re.sub(
                    r"\bDATETIME\b", "TIMESTAMP", statement, flags=re.IGNORECASE
                )
            connection.exec_driver_sql(statement)
        return

    spec = importlib.util.spec_from_file_location(
        f"adult_literacy_migration_{path.stem}", path
    )
    if spec is None or spec.loader is None:
        raise MigrationError(f"Could not load migration file {path.name}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    upgrade = getattr(module, "upgrade", None)
    if not callable(upgrade):
        raise MigrationError(f"Migration {path.name} has no upgrade(connection)")
    upgrade(connection)


def run_migrations(
    database_engine: Engine = engine,
    migrations_dir: Path = MIGRATIONS_DIR,
) -> list[str]:
    migrations = _migration_files(migrations_dir)
    if not migrations:
        raise MigrationError(f"No migrations found in {migrations_dir}")

    try:
        _ensure_migration_table(database_engine)
    except Exception as error:
        raise MigrationError("Could not initialize the migration ledger") from error
    applied_names: list[str] = []
    for version, name, path in migrations:
        checksum = _checksum(path)
        try:
            with _migration_transaction(database_engine) as connection:
                applied = _applied_migrations(connection)
                existing = applied.get(version)
                if existing:
                    if existing[0] != name or existing[1] not in _accepted_checksums(path):
                        raise MigrationError(
                            f"Applied migration {version:04d} differs from "
                            "the version-controlled file"
                        )
                    continue
                if applied and version <= max(applied):
                    raise MigrationError(
                        f"Migration history is missing version {version:04d}"
                    )

                _apply_migration(connection, path)
                connection.execute(
                    text(
                        f"INSERT INTO {MIGRATION_TABLE} "
                        "(version, name, checksum, applied_at) "
                        "VALUES (:version, :name, :checksum, :applied_at)"
                    ),
                    {
                        "version": version,
                        "name": name,
                        "checksum": checksum,
                        "applied_at": datetime.now(timezone.utc).isoformat(),
                    },
                )
            applied_names.append(name)
        except MigrationError:
            raise
        except Exception as error:
            raise MigrationError(
                f"Migration {name} failed; its transaction was rolled back"
            ) from error

    return applied_names


def assert_migrations_current(
    database_engine: Engine = engine,
    migrations_dir: Path = MIGRATIONS_DIR,
) -> None:
    if not inspect(database_engine).has_table(MIGRATION_TABLE):
        raise MigrationError(
            "Database migrations have not been initialized. "
            "Run `python migrate.py` before starting the API."
        )

    migrations = _migration_files(migrations_dir)
    with database_engine.connect() as connection:
        applied = _applied_migrations(connection)
    expected = {version for version, _, _ in migrations}
    for version, name, path in migrations:
        record = applied.get(version)
        if record is None:
            raise MigrationError(
                f"Database is missing migration {version:04d} ({name}); "
                "run `python migrate.py` before starting the API."
            )
        if record[0] != name or record[1] not in _accepted_checksums(path):
            raise MigrationError(
                f"Migration {version:04d} ({name}) does not match the "
                "applied migration ledger"
            )
    unexpected = set(applied) - expected
    if unexpected:
        versions = ", ".join(f"{version:04d}" for version in sorted(unexpected))
        raise MigrationError(f"Database has unknown applied migrations: {versions}")


def main() -> None:
    try:
        applied = run_migrations()
        assert_migrations_current()
    except MigrationError as error:
        raise SystemExit(str(error)) from error
    if applied:
        print("Applied migrations: " + ", ".join(applied))
    else:
        print("Database schema is already current.")


if __name__ == "__main__":
    main()
