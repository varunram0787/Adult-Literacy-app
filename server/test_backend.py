import pytest
from fastapi.testclient import TestClient
from main import app
from database import SessionLocal
import models
import auth

client = TestClient(app)

def test_health():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"

def test_login_valid_and_invalid():
    # Valid login
    res = client.post("/api/auth/login", json={
        "username": "volunteer1@literacy.org",
        "password": "Password123!"
    })
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert data["user"]["email"] == "volunteer1@literacy.org"
    assert data["user"]["role"] == "volunteer"

    # Invalid password
    res_bad = client.post("/api/auth/login", json={
        "username": "volunteer1@literacy.org",
        "password": "WrongPassword!"
    })
    assert res_bad.status_code == 401

def test_sync_push_and_pull():
    # 1. Login to get token
    login_res = client.post("/api/auth/login", json={
        "username": "volunteer1@literacy.org",
        "password": "Password123!"
    })
    token = login_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Push a new learner created offline
    learner_id = "test-learner-push-1"
    now_iso = "2026-10-18T10:00:00Z"

    push_payload = {
        "deviceId": "dev-test-1",
        "clientTimestamp": now_iso,
        "items": [
            {
                "id": "outbox-op-1",
                "entityType": "learner",
                "entityId": learner_id,
                "operation": "create",
                "payload": {
                    "id": learner_id,
                    "name": "Devi Gowda",
                    "age": 35,
                    "gender": "female",
                    "village": "Shivapura",
                    "phone": "9898989898",
                    "language": "kn",
                    "baselineLevel": 0,
                    "currentLevel": 1,
                    "batchId": "batch-shivapura-1",
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "deviceId": "dev-test-1",
                    "deleted": False,
                    "fieldTimestamps": {
                        "name": now_iso,
                        "age": now_iso,
                        "currentLevel": now_iso
                    }
                }
            },
            {
                "id": "outbox-op-2",
                "entityType": "attendanceEvent",
                "entityId": "att-test-event-1",
                "operation": "create",
                "payload": {
                    "id": "att-test-event-1",
                    "learnerId": learner_id,
                    "batchId": "batch-shivapura-1",
                    "date": "2026-10-18",
                    "status": "present",
                    "markedBy": "Meera Patel",
                    "timestamp": now_iso,
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "deviceId": "dev-test-1",
                    "deleted": False
                }
            }
        ]
    }

    push_res = client.post("/api/sync/push", json=push_payload, headers=headers)
    assert push_res.status_code == 200
    push_data = push_res.json()
    assert "outbox-op-1" in push_data["processedItemIds"]
    assert "outbox-op-2" in push_data["processedItemIds"]
    assert push_data["serverCursor"] > 0

    # 3. Pull changes and verify the pushed learner is returned
    pull_res = client.get(f"/api/sync/pull?since={push_data['serverCursor'] - 1}", headers=headers)
    assert pull_res.status_code == 200
    pull_data = pull_res.json()
    pushed_learners = [l for l in pull_data["changes"]["learners"] if l["id"] == learner_id]
    assert len(pushed_learners) == 1
    assert pushed_learners[0]["name"] == "Devi Gowda"

def test_admin_analytics_and_insights():
    # Login as admin
    login_res = client.post("/api/auth/login", json={
        "username": "admin@literacy.org",
        "password": "AdminPass123!"
    })
    token = login_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Analytics
    res_analytics = client.get("/api/admin/analytics", headers=headers)
    assert res_analytics.status_code == 200
    data = res_analytics.json()
    assert data["totalLearners"] >= 40
    assert data["overallAttendanceRate"] > 0
    assert len(data["levelFunnel"]) == 5

    # CSV exports
    res_csv = client.get("/api/admin/export/learners.csv", headers=headers)
    assert res_csv.status_code == 200
    assert "text/csv" in res_csv.headers["content-type"]
    assert "Full Name" in res_csv.text

    # AI cohort risk insights
    res_insights = client.get("/api/insights/cohort-risk", headers=headers)
    assert res_insights.status_code == 200
    ins_data = res_insights.json()
    assert "cohortDropoutProbability" in ins_data
    assert len(ins_data["riskFactors"]) > 0

    # AI assessment extension stub
    stub_req = {
        "learnerId": "learner-1",
        "skill": "letter_recognition",
        "promptSymbol": "ಅ",
        "audioBase64": "mock-audio-data"
    }
    res_stub = client.post("/api/assessments/ai", json=stub_req)
    assert res_stub.status_code == 200
    assert res_stub.json()["status"] == "stub_accepted"
