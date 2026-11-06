import argparse
import os
import sqlite3
import sys
import tempfile
import uuid
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url

from database import DATABASE_URL
from migrate import MigrationError, assert_migrations_current, run_migrations


class DatabaseOperationError(RuntimeError):
    pass


def sqlite_database_path(database_url: str = DATABASE_URL) -> Path:
    try:
        url = make_url(database_url)
    except Exception as error:
        raise DatabaseOperationError("DATABASE_URL is not a valid database URL") from error
    if url.get_backend_name() != "sqlite":
        raise DatabaseOperationError(
            "This backup/restore tool supports SQLite only; use the database "
            "vendor's native backup tooling for other database engines."
        )
    if not url.database or url.database == ":memory:":
        raise DatabaseOperationError(
            "Backup/restore requires a file-backed SQLite database."
        )
    return Path(url.database).expanduser().resolve()


def _sqlite_uri(path: Path, mode: str) -> str:
    return f"{path.as_uri()}?mode={mode}"


def _connect_readonly(path: Path) -> sqlite3.Connection:
    return sqlite3.connect(_sqlite_uri(path, "ro"), uri=True, timeout=30)


def _integrity_and_counts(path: Path) -> dict[str, int]:
    try:
        with closing(_connect_readonly(path)) as connection:
            result = connection.execute("PRAGMA integrity_check").fetchone()
            if not result or result[0] != "ok":
                raise DatabaseOperationError(
                    f"SQLite integrity check failed for {path.name}"
                )
            tables = connection.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
            ).fetchall()
            counts = {
                row[0]: int(
                    connection.execute(
                        f'SELECT COUNT(*) FROM "{row[0]}"'
                    ).fetchone()[0]
                )
                for row in tables
            }
    except DatabaseOperationError:
        raise
    except sqlite3.Error as error:
        raise DatabaseOperationError(
            f"Could not validate SQLite database {path.name}"
        ) from error
    return counts


def _assert_application_database(path: Path) -> dict[str, int]:
    counts = _integrity_and_counts(path)
    required = {"users", "learners", "batches"}
    if not required.issubset(counts):
        raise DatabaseOperationError(
            "File is not a recognized Adult Literacy application database."
        )
    return counts


def _timestamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _unique_destination(directory: Path, prefix: str) -> Path:
    return directory / f"{prefix}-{_timestamp()}-{uuid.uuid4().hex[:8]}.sqlite3"


def create_backup(
    source: Path,
    backup_directory: Path,
    *,
    prefix: str = "literacy",
) -> Path:
    source = source.expanduser().resolve()
    if not source.is_file():
        raise DatabaseOperationError("Source SQLite database does not exist.")
    if source.stat().st_size == 0:
        raise DatabaseOperationError("Source SQLite database is empty.")
    _assert_application_database(source)

    backup_directory = backup_directory.expanduser().resolve()
    try:
        backup_directory.mkdir(parents=True, exist_ok=True)
    except OSError as error:
        raise DatabaseOperationError(
            "Could not create the configured backup directory."
        ) from error

    final_path = _unique_destination(backup_directory, prefix)
    temporary_fd = -1
    temporary_name = None
    try:
        temporary_fd, temporary_name = tempfile.mkstemp(
            prefix=".literacy-backup-",
            suffix=".tmp",
            dir=backup_directory,
        )
        os.close(temporary_fd)
        temporary_fd = -1
        temporary_path = Path(temporary_name)
        with closing(_connect_readonly(source)) as source_connection:
            with closing(sqlite3.connect(temporary_path, timeout=30)) as backup_connection:
                source_connection.backup(backup_connection)
                backup_connection.commit()
        _assert_application_database(temporary_path)
        try:
            os.link(temporary_path, final_path)
        except FileExistsError as error:
            raise DatabaseOperationError(
                "A backup with the generated filename already exists; retry."
            ) from error
        temporary_path.unlink()
        return final_path
    except DatabaseOperationError:
        raise
    except (OSError, sqlite3.Error) as error:
        raise DatabaseOperationError(
            "Backup creation failed; no incomplete backup was published."
        ) from error
    finally:
        if temporary_fd >= 0:
            os.close(temporary_fd)
        if temporary_name:
            Path(temporary_name).unlink(missing_ok=True)


def restore_backup(
    backup: Path,
    target: Path,
    backup_directory: Path,
    *,
    replace_existing: bool = False,
) -> tuple[Path, Path | None]:
    backup = backup.expanduser().resolve()
    target = target.expanduser().resolve()
    if not backup.is_file():
        raise DatabaseOperationError("Backup file does not exist.")
    if backup == target:
        raise DatabaseOperationError("Backup source and database target are identical.")
    original_counts = _assert_application_database(backup)

    target_exists = target.exists()
    if target_exists and not replace_existing:
        raise DatabaseOperationError(
            "Target database already exists. Pass --replace only after reviewing "
            "the backup and stopping the API."
        )
    sidecars = [
        Path(str(target) + suffix)
        for suffix in ("-wal", "-shm")
        if Path(str(target) + suffix).exists()
    ]
    if sidecars:
        raise DatabaseOperationError(
            "SQLite sidecar files exist. Stop the API and close all database "
            "connections before restoring."
        )

    try:
        target.parent.mkdir(parents=True, exist_ok=True)
    except OSError as error:
        raise DatabaseOperationError("Could not access the database directory.") from error

    fd, staging_name = tempfile.mkstemp(
        prefix=f".{target.name}.restore-",
        suffix=".tmp",
        dir=target.parent,
    )
    os.close(fd)
    staging_path = Path(staging_name)
    rollback_backup: Path | None = None
    staging_engine = None
    staging_ready = False
    try:
        with closing(_connect_readonly(backup)) as source_connection:
            with closing(sqlite3.connect(staging_path, timeout=30)) as staging_connection:
                source_connection.backup(staging_connection)
                staging_connection.commit()

        staging_engine = create_engine(
            f"sqlite:///{staging_path.as_posix()}",
            connect_args={"timeout": 30},
            pool_pre_ping=True,
        )
        run_migrations(staging_engine)
        assert_migrations_current(staging_engine)
        restored_counts = _assert_application_database(staging_path)
        for table_name, original_count in original_counts.items():
            if table_name == "schema_migrations":
                continue
            if restored_counts.get(table_name) != original_count:
                raise DatabaseOperationError(
                    f"Restore verification failed for table {table_name}; "
                    "the existing database was not replaced."
                )
        staging_ready = True
    except (DatabaseOperationError, MigrationError):
        raise
    except Exception as error:
        raise DatabaseOperationError(
            "Restore staging failed validation; the existing database was not replaced."
        ) from error
    finally:
        if staging_engine is not None:
            staging_engine.dispose()
        if not staging_ready:
            staging_path.unlink(missing_ok=True)

    replaced = False
    try:
        if target_exists:
            rollback_backup = create_backup(
                target,
                backup_directory,
                prefix="pre-restore",
            )
        os.replace(staging_path, target)
        replaced = True
        _assert_application_database(target)
        verification_engine = create_engine(
            f"sqlite:///{target.as_posix()}",
            connect_args={"timeout": 30},
            pool_pre_ping=True,
        )
        try:
            assert_migrations_current(verification_engine)
        finally:
            verification_engine.dispose()
    except Exception as error:
        if replaced and rollback_backup is not None:
            rollback_path = Path(str(target) + ".failed-restore")
            try:
                with closing(_connect_readonly(rollback_backup)) as source_connection:
                    with closing(sqlite3.connect(rollback_path, timeout=30)) as rollback_connection:
                        source_connection.backup(rollback_connection)
                        rollback_connection.commit()
                os.replace(rollback_path, target)
            except Exception:
                raise DatabaseOperationError(
                    "Restore verification failed and automatic rollback also failed. "
                    f"The pre-restore safety backup is {rollback_backup.name}."
                ) from error
            finally:
                rollback_path.unlink(missing_ok=True)
        elif replaced:
            target.unlink(missing_ok=True)
        raise DatabaseOperationError(
            "Restore failed verification; the prior database was preserved or restored."
        ) from error
    finally:
        staging_path.unlink(missing_ok=True)

    return target, rollback_backup


def _backup_directory() -> Path:
    configured = os.environ.get("DB_BACKUP_DIR")
    if configured:
        return Path(configured).expanduser().resolve()
    return sqlite_database_path().parent / "backups"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SQLite database backup and restore")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("backup", help="create a consistent SQLite backup")
    restore_parser = commands.add_parser("restore", help="restore a verified backup")
    restore_parser.add_argument("--from", dest="backup", required=True, type=Path)
    restore_parser.add_argument(
        "--replace",
        action="store_true",
        help="allow replacing an existing database after creating a safety backup",
    )
    args = parser.parse_args(argv)

    try:
        database_path = sqlite_database_path()
        backup_directory = _backup_directory()
        if args.command == "backup":
            result = create_backup(database_path, backup_directory)
            print(f"Backup created and verified: {result}")
        else:
            result, rollback_backup = restore_backup(
                args.backup,
                database_path,
                backup_directory,
                replace_existing=args.replace,
            )
            print(f"Database restored and verified: {result}")
            if rollback_backup:
                print(f"Pre-restore safety backup: {rollback_backup}")
        return 0
    except (DatabaseOperationError, MigrationError) as error:
        print(f"Database operation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
