import sqlite3
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

import models
from db_admin import (
    DatabaseOperationError,
    _assert_application_database,
    create_backup,
    restore_backup,
)
from migrate import (
    MIGRATION_TABLE,
    MigrationError,
    assert_migrations_current,
    run_migrations,
)


def _engine(path: Path):
    return create_engine(
        f"sqlite:///{path.as_posix()}",
        connect_args={"timeout": 30},
        pool_pre_ping=True,
    )


def _insert_user(database_engine, user_id: str, email: str) -> None:
    with Session(database_engine) as session:
        session.add(
            models.User(
                id=user_id,
                email=email,
                hashed_password="test-hash",
                full_name="Test Volunteer",
                role="volunteer",
                assigned_village="Test Village",
            )
        )
        session.commit()


def _insert_learner(database_engine, learner_id: str, batch_id: str) -> None:
    with Session(database_engine) as session:
        session.add(
            models.Batch(
                id=batch_id,
                name="Test Batch",
                village="Test Village",
                volunteer_id="test-volunteer",
                schedule_description="",
                created_at="2026-01-01T00:00:00Z",
                updated_at="2026-01-01T00:00:00Z",
                device_id="test-device",
                deleted=False,
                field_timestamps="{}",
                server_cursor=0,
            )
        )
        session.add(
            models.Learner(
                id=learner_id,
                name="Test Learner",
                age=35,
                gender="female",
                village="Test Village",
                phone=None,
                language="en",
                baseline_level=0,
                current_level=0,
                batch_id=batch_id,
                created_at="2026-01-01T00:00:00Z",
                updated_at="2026-01-01T00:00:00Z",
                device_id="test-device",
                deleted=False,
                field_timestamps="{}",
                server_cursor=0,
            )
        )
        session.commit()


def test_fresh_database_initializes_and_tracks_migrations(tmp_path):
    database_engine = _engine(tmp_path / "fresh.db")
    try:
        assert run_migrations(database_engine) == [
            "0000_initial_schema.sql",
            "0001_lesson_attempts.sql",
            "0002_ai_consent_events.sql",
        ]
        assert_migrations_current(database_engine)
        assert inspect(database_engine).has_table("learners")
        assert inspect(database_engine).has_table("lesson_attempts")
        assert inspect(database_engine).has_table("ai_consent_events")

        with database_engine.connect() as connection:
            versions = connection.execute(
                text(f"SELECT version FROM {MIGRATION_TABLE} ORDER BY version")
            ).scalars().all()
        assert versions == [0, 1, 2]
        assert run_migrations(database_engine) == []
        assert_migrations_current(database_engine)
    finally:
        database_engine.dispose()


def test_existing_schema_migrates_without_changing_existing_records(tmp_path):
    database_engine = _engine(tmp_path / "legacy.db")
    try:
        Base = models.Base
        baseline_tables = [
            table
            for table in Base.metadata.sorted_tables
            if table.name not in {"lesson_attempts", "ai_consent_events"}
        ]
        Base.metadata.create_all(
            bind=database_engine,
            tables=baseline_tables,
        )
        _insert_user(database_engine, "existing-user", "existing@example.test")
        _insert_learner(database_engine, "existing-learner", "existing-batch")

        applied = run_migrations(database_engine)
        assert applied == [
            "0000_initial_schema.sql",
            "0001_lesson_attempts.sql",
            "0002_ai_consent_events.sql",
        ]
        assert_migrations_current(database_engine)
        with Session(database_engine) as session:
            user = session.get(models.User, "existing-user")
            assert user is not None
            assert user.email == "existing@example.test"
            learner = session.get(models.Learner, "existing-learner")
            assert learner is not None
            assert learner.name == "Test Learner"
        assert inspect(database_engine).has_table("lesson_attempts")
        assert inspect(database_engine).has_table("ai_consent_events")
    finally:
        database_engine.dispose()


def test_migration_failure_rolls_back_ddl_and_does_not_record_failed_version(
    tmp_path,
):
    migrations_dir = tmp_path / "migrations"
    migrations_dir.mkdir()
    (migrations_dir / "0000_initial.sql").write_text(
        "CREATE TABLE preserved (id INTEGER PRIMARY KEY);",
        encoding="utf-8",
    )
    (migrations_dir / "0001_failure.sql").write_text(
        "CREATE TABLE rolled_back (id INTEGER PRIMARY KEY);"
        "THIS IS NOT VALID SQL;",
        encoding="utf-8",
    )
    database_engine = _engine(tmp_path / "failure.db")
    try:
        with pytest.raises(MigrationError, match="transaction was rolled back"):
            run_migrations(database_engine, migrations_dir)
        assert inspect(database_engine).has_table("preserved")
        assert not inspect(database_engine).has_table("rolled_back")
        with database_engine.connect() as connection:
            versions = connection.execute(
                text(f"SELECT version FROM {MIGRATION_TABLE}")
            ).scalars().all()
        assert versions == [0]
    finally:
        database_engine.dispose()


def test_backup_is_integral_and_preserves_data(tmp_path):
    database_path = tmp_path / "active.db"
    database_engine = _engine(database_path)
    try:
        run_migrations(database_engine)
        _insert_user(database_engine, "backup-user", "backup@example.test")
        _insert_learner(database_engine, "backup-learner", "backup-batch")

        active_connection = database_engine.connect()
        try:
            backup_path = create_backup(database_path, tmp_path / "backups")
        finally:
            active_connection.close()
        assert backup_path.exists()
        assert backup_path.suffix == ".sqlite3"
        counts = _assert_application_database(backup_path)
        assert counts["users"] == 1
        assert counts["learners"] == 1
        with sqlite3.connect(backup_path) as connection:
            assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    finally:
        database_engine.dispose()


def test_restore_requires_explicit_replace_and_preserves_source_data(tmp_path):
    source_path = tmp_path / "source.db"
    source_engine = _engine(source_path)
    run_migrations(source_engine)
    _insert_user(source_engine, "restored-user", "restored@example.test")
    _insert_learner(source_engine, "restored-learner", "restored-batch")
    source_engine.dispose()

    backup_path = create_backup(source_path, tmp_path / "backups")
    target_path = tmp_path / "target.db"
    target_engine = _engine(target_path)
    run_migrations(target_engine)
    _insert_user(target_engine, "old-user", "old@example.test")
    _insert_learner(target_engine, "old-learner", "old-batch")
    target_engine.dispose()

    with pytest.raises(DatabaseOperationError, match="already exists"):
        restore_backup(
            backup_path,
            target_path,
            tmp_path / "backups",
        )
    assert _assert_application_database(target_path)["users"] == 1

    restored_path, rollback_backup = restore_backup(
        backup_path,
        target_path,
        tmp_path / "backups",
        replace_existing=True,
    )
    assert restored_path == target_path.resolve()
    assert rollback_backup is not None and rollback_backup.exists()
    with sqlite3.connect(rollback_backup) as connection:
        old_emails = connection.execute("SELECT email FROM users").fetchall()
    assert old_emails == [("old@example.test",)]
    restored_engine = _engine(target_path)
    try:
        assert_migrations_current(restored_engine)
    finally:
        restored_engine.dispose()
    with sqlite3.connect(target_path) as connection:
        emails = connection.execute("SELECT email FROM users").fetchall()
        learner_names = connection.execute("SELECT name FROM learners").fetchall()
    assert emails == [("restored@example.test",)]
    assert learner_names == [("Test Learner",)]
    assert _assert_application_database(target_path)["users"] == 1


def test_invalid_backup_and_backup_creation_failure_are_reported(tmp_path):
    corrupt_path = tmp_path / "corrupt.sqlite3"
    corrupt_path.write_bytes(b"not an sqlite database")
    target_path = tmp_path / "target.db"
    engine = _engine(target_path)
    run_migrations(engine)
    engine.dispose()

    with pytest.raises(DatabaseOperationError, match="Could not validate"):
        restore_backup(
            corrupt_path,
            target_path,
            tmp_path / "backups",
        )

    with pytest.raises(DatabaseOperationError, match="does not exist"):
        create_backup(tmp_path / "missing.db", tmp_path / "backups")

    non_directory = tmp_path / "not-a-directory"
    non_directory.write_text("occupied", encoding="utf-8")
    with pytest.raises(DatabaseOperationError, match="Could not create"):
        create_backup(target_path, non_directory / "backups")


def test_restore_staging_failure_leaves_existing_database_untouched(
    tmp_path, monkeypatch
):
    import db_admin

    source_path = tmp_path / "source.db"
    source_engine = _engine(source_path)
    run_migrations(source_engine)
    _insert_user(source_engine, "source-user", "source@example.test")
    source_engine.dispose()
    backup_path = create_backup(source_path, tmp_path / "backups")

    target_path = tmp_path / "target.db"
    target_engine = _engine(target_path)
    run_migrations(target_engine)
    _insert_user(target_engine, "target-user", "target@example.test")
    _insert_learner(target_engine, "target-learner", "target-batch")
    target_engine.dispose()

    def fail_migration(*_args, **_kwargs):
        raise MigrationError("simulated migration failure")

    monkeypatch.setattr(db_admin, "run_migrations", fail_migration)
    with pytest.raises(MigrationError, match="simulated migration failure"):
        restore_backup(
            backup_path,
            target_path,
            tmp_path / "backups",
            replace_existing=True,
        )

    assert not list(tmp_path.glob(".target.db.restore-*.tmp"))
    with sqlite3.connect(target_path) as connection:
        emails = connection.execute("SELECT email FROM users").fetchall()
        learner_names = connection.execute("SELECT name FROM learners").fetchall()
    assert emails == [("target@example.test",)]
    assert learner_names == [("Test Learner",)]
