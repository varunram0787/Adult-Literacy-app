import os
import uuid
import json
from datetime import datetime, timedelta
from database import SessionLocal, engine
import models
import auth
from migrate import run_migrations


def _demo_password(variable_name: str) -> str:
    value = os.environ.get(variable_name, "")
    byte_length = len(value.encode("utf-8"))
    if len(value) < 12 or byte_length > 72:
        raise RuntimeError(
            f"Set {variable_name} to a unique demo password of 12–72 UTF-8 bytes."
        )
    return value

def seed_database(replace_existing: bool = False):
    if os.environ.get("APP_ENV", "development").lower() == "production":
        raise RuntimeError("Demo seeding is disabled when APP_ENV=production")

    admin_password = _demo_password("DEMO_ADMIN_PASSWORD")
    volunteer_password = _demo_password("DEMO_VOLUNTEER_PASSWORD")
    learner_password = _demo_password("DEMO_LEARNER_PASSWORD")

    run_migrations(engine)
    db = SessionLocal()

    existing_models = (
        models.User,
        models.SyncCursorTracker,
        models.Learner,
        models.Batch,
        models.AttendanceEvent,
        models.Assessment,
        models.LearnerAssignment,
        models.LessonAttempt,
        models.AIConsentEvent,
        models.OutreachLog,
    )
    has_existing_data = any(
        db.query(model).limit(1).first() is not None
        for model in existing_models
    )
    if has_existing_data and not replace_existing:
        db.close()
        raise RuntimeError(
            "Refusing to replace existing database records. "
            "Set ALLOW_DESTRUCTIVE_SEED=true only for a disposable development database."
        )

    # Clear existing data to ensure clean seed state
    db.query(models.AttendanceEvent).delete()
    db.query(models.Assessment).delete()
    db.query(models.LearnerAssignment).delete()
    db.query(models.LessonAttempt).delete()
    db.query(models.AIConsentEvent).delete()
    db.query(models.OutreachLog).delete()
    db.query(models.Learner).delete()
    db.query(models.Batch).delete()
    db.query(models.User).delete()
    db.query(models.SyncCursorTracker).delete()
    db.commit()

    print("Cleared existing data. Seeding fresh demo data...")

    # Initialize sync cursor
    # SQLite autoincrements an INTEGER PRIMARY KEY when omitted, but
    # PostgreSQL does not; use the same stable singleton key as sync.py.
    tracker = models.SyncCursorTracker(id=1, current_cursor=100)
    db.add(tracker)

    # 1. Seed Users (Volunteer & Admin)
    volunteer = models.User(
        id=str(uuid.uuid4()),
        email="volunteer1@literacy.org",
        hashed_password=auth.hash_password(volunteer_password),
        full_name="Meera Patel",
        role="volunteer",
        assigned_village="Shivapura"
    )
    admin = models.User(
        id=str(uuid.uuid4()),
        email="admin@literacy.org",
        hashed_password=auth.hash_password(admin_password),
        full_name="Dr. Arvind Hegde",
        role="admin",
        assigned_village=None
    )
    db.add_all([volunteer, admin])
    db.commit()
    print("Seeded Volunteer (volunteer1@literacy.org) and Admin (admin@literacy.org).")

    # 2. Seed 3 Batches
    now_iso = datetime.utcnow().isoformat()
    batches_data = [
        ("batch-shivapura-1", "Shivapura Morning Batch", "Shivapura", "Mon - Fri 9:00 AM - 10:30 AM", [1, 2, 3, 4, 5], "09:00", "10:30"),
        ("batch-hulikal-2", "Hulikal Women Literacy Cohort", "Hulikal", "Mon - Sat 11:00 AM - 12:30 PM", [1, 2, 3, 4, 5, 6], "11:00", "12:30"),
        ("batch-rampur-3", "Rampur Evening Class", "Rampur", "Tue - Sat 5:30 PM - 7:00 PM", [2, 3, 4, 5, 6], "17:30", "19:00")
    ]
    batch_objs = []
    for b_id, name, vil, sched, days, start_time, end_time in batches_data:
        b = models.Batch(
            id=b_id,
            name=name,
            village=vil,
            volunteer_id=volunteer.id,
            schedule_description=sched,
            schedule_days=json.dumps(days),
            start_time=start_time,
            end_time=end_time,
            created_at=now_iso,
            updated_at=now_iso,
            device_id="seed-device",
            deleted=False,
            field_timestamps=json.dumps({"name": now_iso, "village": now_iso, "scheduleDescription": now_iso}),
            server_cursor=10
        )
        batch_objs.append(b)
        db.add(b)
    db.commit()
    print("Seeded 3 Batches across Shivapura, Hulikal, and Rampur.")

    # 3. Seed 40 Learners
    learners_raw = [
        # Batch 1: Shivapura (15 learners)
        ("Lakshmi Gowda", 34, "female", "Shivapura", "9876543201", "kn", 0, 2),
        ("Gangamma Naik", 45, "female", "Shivapura", "9876543202", "kn", 0, 0), # Will be at risk: 4 consecutive absences
        ("Basavaraj Patil", 52, "male", "Shivapura", "9876543203", "kn", 1, 3),
        ("Renuka Devi", 29, "female", "Shivapura", "9876543204", "kn", 0, 1),
        ("Manjunath K", 38, "male", "Shivapura", "9876543205", "kn", 0, 2),
        ("Kavita Bai", 41, "female", "Shivapura", "9876543206", "kn", 1, 2),
        ("Shobha Hiremath", 33, "female", "Shivapura", "9876543207", "kn", 0, 1),
        ("Eshwarappa G", 58, "male", "Shivapura", "9876543208", "kn", 0, 1),
        ("Netravati S", 26, "female", "Shivapura", "9876543209", "kn", 1, 3),
        ("Chandrashekar M", 49, "male", "Shivapura", "9876543210", "kn", 0, 2),
        ("Savitramma", 62, "female", "Shivapura", "9876543211", "kn", 0, 1),
        ("Deepa Pujari", 24, "female", "Shivapura", "9876543212", "kn", 1, 3),
        ("Mallappa B", 47, "male", "Shivapura", "9876543213", "kn", 0, 1),
        ("Bhavani G", 31, "female", "Shivapura", "9876543214", "kn", 0, 2),
        ("Nagaveni T", 39, "female", "Shivapura", "9876543215", "kn", 0, 2),

        # Batch 2: Hulikal (13 learners)
        ("Sunita Sharma", 32, "female", "Hulikal", "9876543216", "hi", 0, 2),
        ("Ramesh Yadav", 44, "male", "Hulikal", "9876543217", "hi", 0, 0), # Will be at risk: <50% in last 14 days
        ("Anita Kumari", 28, "female", "Hulikal", "9876543218", "hi", 1, 2),
        ("Dinesh Verma", 50, "male", "Hulikal", "9876543219", "hi", 0, 1),
        ("Sushila Devi", 37, "female", "Hulikal", "9876543220", "hi", 0, 2),
        ("Manoj Tiwari", 36, "male", "Hulikal", "9876543221", "hi", 1, 3),
        ("Geeta Rani", 43, "female", "Hulikal", "9876543222", "hi", 0, 1),
        ("Rajesh Pandey", 48, "male", "Hulikal", "9876543223", "hi", 0, 2),
        ("Usha Kiran", 35, "female", "Hulikal", "9876543224", "hi", 1, 2),
        ("Kailash Chand", 55, "male", "Hulikal", "9876543225", "hi", 0, 1),
        ("Pooja Soni", 23, "female", "Hulikal", "9876543226", "hi", 1, 3),
        ("Sanjay Kumar", 40, "male", "Hulikal", "9876543227", "hi", 0, 2),
        ("Rekha Devi", 39, "female", "Hulikal", "9876543228", "hi", 0, 1),

        # Batch 3: Rampur (12 learners)
        ("Parvati Bai", 36, "female", "Rampur", "9876543229", "kn", 0, 1), # Will be at risk: 0 attendance in last 7 days
        ("Venkatesh Rao", 42, "male", "Rampur", "9876543230", "kn", 1, 3),
        ("Shanta Bai", 51, "female", "Rampur", "9876543231", "kn", 0, 2),
        ("Anand Murthy", 33, "male", "Rampur", "9876543232", "kn", 0, 2),
        ("Padma Hegde", 29, "female", "Rampur", "9876543233", "kn", 1, 4),
        ("Girish Naik", 46, "male", "Rampur", "9876543234", "kn", 0, 2),
        ("Kamala Rao", 54, "female", "Rampur", "9876543235", "kn", 0, 1),
        ("Pradeep Kumar", 37, "male", "Rampur", "9876543236", "kn", 1, 2),
        ("Saroja Devi", 43, "female", "Rampur", "9876543237", "kn", 0, 2),
        ("Naveen Chandra", 30, "male", "Rampur", "9876543238", "kn", 1, 3),
        ("Lalitha Bai", 38, "female", "Rampur", "9876543239", "kn", 0, 2),
        ("Vijayalakshmi", 45, "female", "Rampur", "9876543240", "kn", 0, 1)
    ]

    learner_objs = []
    for idx, (name, age, gender, vil, phone, lang, base_lvl, cur_lvl) in enumerate(learners_raw):
        b_id = batches_data[0][0] if idx < 15 else (batches_data[1][0] if idx < 28 else batches_data[2][0])
        l_id = f"learner-{idx + 1}"
        l = models.Learner(
            id=l_id,
            name=name,
            age=age,
            gender=gender,
            village=vil,
            phone=phone,
            language=lang,
            baseline_level=base_lvl,
            current_level=cur_lvl,
            batch_id=b_id,
            created_at=now_iso,
            updated_at=now_iso,
            device_id="seed-device",
            deleted=False,
            field_timestamps=json.dumps({
                "name": now_iso,
                "currentLevel": now_iso,
                "phone": now_iso
            }),
            server_cursor=20
        )
        learner_objs.append(l)
        db.add(l)
    db.commit()
    print("Seeded 40 Learners across batches with literacy levels.")

    demo_learner = learner_objs[0]
    db.add(models.User(
        id=str(uuid.uuid4()),
        email="learner1@literacy.org",
        hashed_password=auth.hash_password(learner_password),
        full_name=demo_learner.name,
        role="learner",
        assigned_village=None,
        learner_id=demo_learner.id,
    ))
    db.commit()
    print("Created the synthetic learner demo account with an environment-provided password.")

    # 4. Generate 30 Days of Attendance Events
    # Dates: last 30 calendar days (excluding Sundays)
    today = datetime.utcnow().date()
    session_dates = []
    for d in range(30, 0, -1):
        dt = today - timedelta(days=d)
        if dt.weekday() != 6: # Exclude Sunday
            session_dates.append(dt.isoformat())

    print(f"Generating attendance events across {len(session_dates)} class session dates...")

    events_to_add = []
    gangamma = learner_objs[1]  # Gangamma Naik: absent last 4 sessions
    ramesh = learner_objs[16]   # Ramesh Yadav: absent 8 of last 10 sessions (<50%)
    parvati = learner_objs[28]  # Parvati Bai: 0 attendance in last 7 days (last 5 sessions)

    last_4_dates = session_dates[-4:]
    last_10_dates = session_dates[-10:]
    last_5_dates = session_dates[-5:]

    for date_str in session_dates:
        event_time = f"{date_str}T10:00:00Z"

        for learner in learner_objs:
            # Determine status based on designated risk patterns
            if learner.id == gangamma.id and date_str in last_4_dates:
                status = "absent"
            elif learner.id == ramesh.id and date_str in last_10_dates and date_str not in [last_10_dates[0], last_10_dates[4]]:
                status = "absent"
            elif learner.id == parvati.id and date_str in last_5_dates:
                status = "absent"
            else:
                # Normal attendance distribution ~88% present
                # Pseudo-random deterministic based on hash
                h = hash(learner.id + date_str) % 100
                status = "present" if h < 88 else "absent"

            ev = models.AttendanceEvent(
                id=str(uuid.uuid4()),
                learner_id=learner.id,
                batch_id=learner.batch_id,
                date=date_str,
                status=status,
                marked_by="Meera Patel",
                timestamp=event_time,
                created_at=event_time,
                updated_at=event_time,
                device_id="seed-device",
                deleted=False,
                server_cursor=30
            )
            events_to_add.append(ev)

    db.bulk_save_objects(events_to_add)
    db.commit()
    print(f"Seeded {len(events_to_add)} attendance events over 30 days.")

    # 5. Seed Historical Assessments
    assessment_objs = []
    for idx, learner in enumerate(learner_objs):
        # 1st Assessment (baseline 25 days ago)
        date_1 = (today - timedelta(days=25)).isoformat()
        a1 = models.Assessment(
            id=str(uuid.uuid4()),
            learner_id=learner.id,
            batch_id=learner.batch_id,
            assessed_by="Meera Patel",
            date=date_1,
            letter_score=4,
            word_score=3,
            sentence_score=2,
            writing_score=2,
            numeracy_score=3,
            total_score=14,
            computed_level=1,
            milestone_unlocked="Level 1 Recognition",
            notes="Initial assessment in village class",
            created_at=f"{date_1}T11:00:00Z",
            updated_at=f"{date_1}T11:00:00Z",
            device_id="seed-device",
            deleted=False,
            server_cursor=40
        )
        assessment_objs.append(a1)

        # 2nd Assessment (recent 5 days ago) for active learners
        if learner.current_level >= 2:
            date_2 = (today - timedelta(days=5)).isoformat()
            a2 = models.Assessment(
                id=str(uuid.uuid4()),
                learner_id=learner.id,
                batch_id=learner.batch_id,
                assessed_by="Meera Patel",
                date=date_2,
                letter_score=8,
                word_score=7,
                sentence_score=6,
                writing_score=6,
                numeracy_score=7,
                total_score=34,
                computed_level=learner.current_level,
                milestone_unlocked=f"Level {learner.current_level} Mastery",
                notes="Excellent progression in reading fluency",
                created_at=f"{date_2}T11:00:00Z",
                updated_at=f"{date_2}T11:00:00Z",
                device_id="seed-device",
                deleted=False,
                server_cursor=40
            )
            assessment_objs.append(a2)

    db.bulk_save_objects(assessment_objs)
    db.commit()
    print(f"Seeded {len(assessment_objs)} assessments with milestone achievements.")

    # 6. Seed Outreach Logs for At-Risk Learners
    outreach1 = models.OutreachLog(
        id=str(uuid.uuid4()),
        learner_id=gangamma.id,
        contact_method="call",
        reason="Absent 3+ consecutive sessions",
        notes="Spoke with daughter. Gangamma was assisting with harvest, will return next Monday.",
        outcome="pending",
        logged_by="Meera Patel",
        created_at=now_iso,
        updated_at=now_iso,
        device_id="seed-device",
        deleted=False,
        server_cursor=50
    )
    db.add(outreach1)
    db.commit()
    print("Seeded sample outreach log.")

    db.close()
    print("Seed complete! Demo dataset ready with 3 batches, 40 learners, 30 days of attendance, and at-risk learners.")

if __name__ == "__main__":
    allow_replacement = os.environ.get("ALLOW_DESTRUCTIVE_SEED", "").lower() == "true"
    seed_database(replace_existing=allow_replacement)
