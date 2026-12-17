import datetime
import importlib.util
import secrets
from pathlib import Path

import pytest
import numpy as np
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from alembic.migration import MigrationContext
from alembic.operations import Operations

import main
import models
import face_service
import rotate_biometric_key
from database import Base, get_db
from password_service import hash_password, verify_password


_PASSWORD_MIGRATION_PATH = (
    Path(__file__).parent
    / "migrations"
    / "versions"
    / "7e4c91b3a206_remove_shared_faculty_password.py"
)
_PASSWORD_MIGRATION_SPEC = importlib.util.spec_from_file_location(
    "remove_shared_faculty_password",
    _PASSWORD_MIGRATION_PATH,
)
assert _PASSWORD_MIGRATION_SPEC and _PASSWORD_MIGRATION_SPEC.loader
_PASSWORD_MIGRATION = importlib.util.module_from_spec(_PASSWORD_MIGRATION_SPEC)
_PASSWORD_MIGRATION_SPEC.loader.exec_module(_PASSWORD_MIGRATION)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    monkeypatch.setenv("BIOMETRIC_ENCRYPTION_KEY", Fernet.generate_key().decode("ascii"))
    monkeypatch.delenv("BIOMETRIC_ENCRYPTION_KEY_PREVIOUS", raising=False)
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    test_sessions = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    app = main.create_app()

    def override_get_db():
        db = test_sessions()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client, test_sessions, monkeypatch
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _seed_punch_fixture(db, now_dt: datetime.datetime):
    college = models.College(name="AttendEase Institute", code="ATTENDEASE-PV", is_active=True)
    db.add(college)
    db.flush()

    dept = models.Department(
        college_id=college.id,
        name="CSE",
        code="CSE",
        latitude=23.0225,
        longitude=72.5714,
        geofence_radius=100.0,
        min_gps_accuracy=50.0,
    )
    db.add(dept)
    db.flush()

    db.add(models.CollegeLocation(
        college_id=college.id,
        name="Main Campus",
        latitude=23.0225,
        longitude=72.5714,
        geofence_radius=100.0,
        min_gps_accuracy=50.0,
        is_active=True,
    ))
    db.add(models.AttendancePolicy(
        college_id=college.id,
        require_face_for_punch_in=True,
        require_face_for_punch_out=True,
        require_gps_for_punch_in=True,
        require_gps_for_punch_out=True,
        is_active=True,
    ))

    faculty = models.User(
        college_id=college.id,
        department_id=dept.id,
        employee_id="VF-9001",
        full_name="Dr. Krisha Patel",
        email="krisha.pv@attendease.edu",
        username="krisha.pv",
        password_hash=hash_password("Password@12345"),
        role=models.UserRole.FACULTY,
        face_enrolled=True,
        face_enrollment_status=models.BiometricStatus.APPROVED,
        is_active=True,
    )
    db.add(faculty)
    db.flush()

    lecture = models.WeeklyLecture(
        college_id=college.id,
        department_id=dept.id,
        user_id=faculty.id,
        subject="Cloud Architecture",
        course_name="B.Tech CSE",
        room="LH-101",
        day_of_week=now_dt.weekday(),
        start_time=datetime.time(9, 0),
        end_time=datetime.time(10, 0),
        is_active=True,
    )
    db.add(lecture)

    sess = models.UserSession(
        user_id=faculty.id,
        refresh_token_hash="pv-" + secrets.token_urlsafe(12),
        is_active=True,
        expires_at=main._utcnow() + datetime.timedelta(days=1),
        last_used=now_dt,
    )
    db.add(sess)
    db.commit()
    return faculty.id, lecture.id, main._make_access_token(faculty, sess.id)


def test_leave_module_routes_are_not_registered(client):
    test_client, _, _ = client
    route_paths = {route.path for route in test_client.app.routes}

    assert not any(
        path.startswith(("/leave", "/leaves", "/admin/leave"))
        for path in route_paths
    )


def test_biometric_encryption_requires_an_active_key(monkeypatch):
    monkeypatch.delenv("BIOMETRIC_ENCRYPTION_KEY", raising=False)
    monkeypatch.delenv("BIOMETRIC_ENCRYPTION_KEY_PREVIOUS", raising=False)

    with pytest.raises(face_service.FaceServiceUnavailable, match="must be configured"):
        face_service.encrypt_embedding(np.ones(128, dtype=np.float32))


def test_biometric_decryption_supports_previous_key_during_rotation(monkeypatch):
    previous_key = Fernet.generate_key()
    monkeypatch.setenv("BIOMETRIC_ENCRYPTION_KEY", Fernet.generate_key().decode("ascii"))
    monkeypatch.setenv("BIOMETRIC_ENCRYPTION_KEY_PREVIOUS", previous_key.decode("ascii"))
    embedding = np.linspace(0, 1, 128, dtype=np.float32)
    encrypted = Fernet(previous_key).encrypt(embedding.tobytes()).decode("ascii")

    np.testing.assert_array_equal(face_service.decrypt_embedding(encrypted), embedding)


def test_biometric_rotation_tool_reencrypts_templates(client, monkeypatch):
    _, test_sessions, _ = client
    old_key = Fernet.generate_key()
    active_key = Fernet.generate_key()
    monkeypatch.setenv("BIOMETRIC_ENCRYPTION_KEY", active_key.decode("ascii"))
    monkeypatch.setenv("BIOMETRIC_ENCRYPTION_KEY_PREVIOUS", old_key.decode("ascii"))
    embedding = np.linspace(0, 1, 128, dtype=np.float32)

    with test_sessions() as db:
        faculty_id, _, _ = _seed_punch_fixture(db, datetime.datetime(2026, 12, 14, 9, 5))
        template = models.BiometricTemplate(
            user_id=faculty_id,
            college_id=db.query(models.User).filter(models.User.id == faculty_id).one().college_id,
            face_embedding=Fernet(old_key).encrypt(embedding.tobytes()).decode("ascii"),
        )
        db.add(template)
        db.commit()
        template_id = template.id

    monkeypatch.setattr(rotate_biometric_key, "SessionLocal", test_sessions)
    assert rotate_biometric_key.rotate_templates() == 1

    with test_sessions() as db:
        template = db.query(models.BiometricTemplate).filter(models.BiometricTemplate.id == template_id).one()
        assert Fernet(active_key).decrypt(template.face_embedding.encode("ascii")) == embedding.tobytes()
        np.testing.assert_array_equal(face_service.decrypt_embedding(template.face_embedding), embedding)


def test_passwordless_faculty_can_set_password_after_otp_login(client):
    test_client, test_sessions, _ = client
    now_dt = datetime.datetime(2026, 12, 14, 9, 5)
    new_password = "A-secure-first-password-123"

    with test_sessions() as db:
        faculty_id, _, token = _seed_punch_fixture(db, now_dt)
        faculty = db.query(models.User).filter(models.User.id == faculty_id).one()
        faculty.password_hash = None
        db.commit()

    response = test_client.post(
        "/auth/password/change",
        json={"current_password": "", "new_password": new_password},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200, response.text

    with test_sessions() as db:
        faculty = db.query(models.User).filter(models.User.id == faculty_id).one()
        assert verify_password(new_password, faculty.password_hash)


def test_plaintext_password_hashes_are_rejected():
    assert not verify_password("Plaintext-password-123", "Plaintext-password-123")


def test_cors_does_not_trust_unconfigured_vercel_subdomains(client):
    test_client, _, _ = client
    response = test_client.options(
        "/auth/me",
        headers={
            "Origin": "https://untrusted-project.vercel.app",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert "access-control-allow-origin" not in response.headers


def test_bulk_import_creates_passwordless_faculty_accounts(client):
    test_client, test_sessions, monkeypatch = client
    now_dt = datetime.datetime(2026, 12, 14, 9, 5)

    with test_sessions() as db:
        faculty_id, _, _ = _seed_punch_fixture(db, now_dt)
        faculty = db.query(models.User).filter(models.User.id == faculty_id).one()
        admin = models.User(
            college_id=faculty.college_id,
            department_id=faculty.department_id,
            employee_id="ADM-IMPORT",
            full_name="Import Admin",
            email="import_admin@attendease.edu",
            username="import_admin",
            password_hash=hash_password("Admin-secure-password-123"),
            role=models.UserRole.SUPER_ADMIN,
            is_active=True,
        )
        db.add(admin)
        db.flush()
        session = models.UserSession(
            user_id=admin.id,
            refresh_token_hash=secrets.token_urlsafe(48),
            is_active=True,
            expires_at=main._utcnow() + datetime.timedelta(days=1),
            last_used=now_dt,
        )
        db.add(session)
        db.commit()
        headers = {
            "Authorization": f"Bearer {main._make_access_token(admin, session.id)}"
        }

    response = test_client.post(
        "/admin/import/faculty",
        json={"rows": [{"full_name": "Imported Faculty", "email": "imported@attendease.edu"}]},
        headers=headers,
    )
    assert response.status_code == 200, response.text

    with test_sessions() as db:
        imported = db.query(models.User).filter(models.User.email == "imported@attendease.edu").one()
        assert imported.password_hash is None

    default_password_login = test_client.post(
        "/auth/login",
        json={"email": "imported@attendease.edu", "password": "Faculty@123"},
    )
    assert default_password_login.status_code == 401

    sent_codes = []
    monkeypatch.setattr(
        main,
        "_send_otp_email",
        lambda recipient, otp, validity_minutes=5: sent_codes.append(otp),
    )
    otp_request = test_client.post(
        "/auth/otp/request",
        json={"email": "imported@attendease.edu"},
    )
    assert otp_request.status_code == 202, otp_request.text
    assert len(sent_codes) == 1

    login = test_client.post(
        "/auth/otp/verify",
        json={"email": "imported@attendease.edu", "otp": sent_codes[0]},
    )
    assert login.status_code == 200, login.text
    access_token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {access_token}"}
    profile = test_client.get("/auth/me", headers=headers)
    assert profile.status_code == 200, profile.text

    set_password = test_client.post(
        "/auth/password/change",
        json={"current_password": "", "new_password": "Imported-faculty-password-123"},
        headers=headers,
    )
    assert set_password.status_code == 200, set_password.text
    password_login = test_client.post(
        "/auth/login",
        json={
            "email": "imported@attendease.edu",
            "password": "Imported-faculty-password-123",
        },
    )
    assert password_login.status_code == 200, password_login.text


def test_migration_clears_legacy_shared_password_and_preserves_other_hashes():
    engine = create_engine("sqlite://")
    legacy_hash = hash_password("Faculty@123")
    personal_password = "A-personal-password-123"

    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, password_hash VARCHAR(255))"))
        connection.execute(text("CREATE TABLE admin_users (user_id INTEGER PRIMARY KEY, password_hash VARCHAR(255))"))
        connection.execute(
            text("INSERT INTO users (id, password_hash) VALUES (1, :legacy), (2, :personal)"),
            {"legacy": legacy_hash, "personal": personal_password},
        )
        connection.execute(
            text("INSERT INTO admin_users (user_id, password_hash) VALUES (1, :plaintext)"),
            {"plaintext": "Legacy-admin-password-123"},
        )
        with Operations.context(MigrationContext.configure(connection)):
            _PASSWORD_MIGRATION.upgrade()

        rows = connection.execute(
            text("SELECT id, password_hash FROM users ORDER BY id")
        ).all()
        assert rows[0].password_hash is None
        assert verify_password(personal_password, rows[1].password_hash)
        admin_hash = connection.execute(
            text("SELECT password_hash FROM admin_users WHERE user_id = 1")
        ).scalar_one()
        assert verify_password("Legacy-admin-password-123", admin_hash)

    engine.dispose()


def test_two_step_face_and_location_verification_for_lecture_and_workday(client):
    test_client, test_sessions, monkeypatch = client
    now_holder = [datetime.datetime(2026, 12, 14, 9, 5)]
    monkeypatch.setattr(main, "_attendance_now", lambda: now_holder[0])
    monkeypatch.setattr(main, "_verify_face", lambda *args, **kwargs: (True, 0.91, 0.96, object()))

    with test_sessions() as db:
        _, lecture_id, token = _seed_punch_fixture(db, now_holder[0])

    headers = {"Authorization": f"Bearer {token}"}

    # 1. Policy reflects real GPS requirement
    pol_res = test_client.get("/attendance/policy", headers=headers)
    assert pol_res.status_code == 200
    pol = pol_res.json()
    assert pol["require_face_for_punch_in"] is True
    assert pol["require_gps_for_punch_in"] is True
    assert pol["campus_name"] == "Main Campus"

    # 2. Location-check: inside campus vs outside campus vs poor GPS accuracy
    in_range = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0226, "longitude": 72.5714, "accuracy": 10.0, "action": "punch_in"},
        headers=headers,
    )
    assert in_range.status_code == 200
    assert in_range.json()["location_verified"] is True
    assert in_range.json()["within_range"] is True

    out_range = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0300, "longitude": 72.5800, "accuracy": 10.0, "action": "punch_in"},
        headers=headers,
    )
    assert out_range.status_code == 200
    assert out_range.json()["location_verified"] is False
    assert out_range.json()["within_range"] is False
    assert "CSE" in out_range.json()["failure_reason"]

    # 3. Step 1: Challenge + verify-face-step -> issues face_proof_token
    ch_in = test_client.post("/biometrics/challenge", json={"action": "lecture_punch_in"}, headers=headers)
    assert ch_in.status_code == 200
    fake_img = "a" * 200
    face_step = test_client.post(
        "/biometrics/verify-face-step",
        json={
            "action": "lecture_punch_in",
            "challenge_token": ch_in.json()["challenge_token"],
            "frames": [fake_img] * 4,
            "face_image_base64": fake_img,
        },
        headers=headers,
    )
    assert face_step.status_code == 200
    proof_in = face_step.json()["face_proof_token"]
    assert proof_in

    # 4. Out-of-range lecture punch-in is rejected (403)
    bad_punch = test_client.post(
        "/lecture-attendance/punch_in",
        json={
            "source_type": "weekly",
            "schedule_id": lecture_id,
            "lecture_date": "2026-12-14",
            "face_proof_token": proof_in,
            "latitude": 23.0350,
            "longitude": 72.5850,
            "accuracy": 10.0,
            "idempotency_key": "lec-punch-in-bad-001",
        },
        headers=headers,
    )
    assert bad_punch.status_code == 403
    assert "Location verification failed" in bad_punch.json()["detail"]

    # 5. In-range lecture punch-in succeeds (200)
    ok_in = test_client.post(
        "/lecture-attendance/punch_in",
        json={
            "source_type": "weekly",
            "schedule_id": lecture_id,
            "lecture_date": "2026-12-14",
            "face_proof_token": proof_in,
            "latitude": 23.0226,
            "longitude": 72.5714,
            "accuracy": 10.0,
            "idempotency_key": "lec-punch-in-ok-001",
        },
        headers=headers,
    )
    assert ok_in.status_code == 200, ok_in.text
    assert ok_in.json()["status"] == "in_progress"
    assert ok_in.json()["punch_in_face_verified"] is True

    # 6. Lecture punch-out 55 minutes later with same 2-step verification
    now_holder[0] = datetime.datetime(2026, 12, 14, 10, 0)
    ch_out = test_client.post("/biometrics/challenge", json={"action": "lecture_punch_out"}, headers=headers)
    face_out = test_client.post(
        "/biometrics/verify-face-step",
        json={
            "action": "lecture_punch_out",
            "challenge_token": ch_out.json()["challenge_token"],
            "frames": [fake_img] * 4,
            "face_image_base64": fake_img,
        },
        headers=headers,
    )
    assert face_out.status_code == 200
    proof_out = face_out.json()["face_proof_token"]

    ok_out = test_client.post(
        "/lecture-attendance/punch_out",
        json={
            "source_type": "weekly",
            "schedule_id": lecture_id,
            "lecture_date": "2026-12-14",
            "face_proof_token": proof_out,
            "latitude": 23.0226,
            "longitude": 72.5714,
            "accuracy": 10.0,
            "idempotency_key": "lec-punch-out-ok-001",
        },
        headers=headers,
    )
    assert ok_out.status_code == 200, ok_out.text
    assert ok_out.json()["status"] == "completed"
    assert ok_out.json()["worked_minutes"] == 55
    assert ok_out.json()["subject"] == "Cloud Architecture"

    # 7. Workday /attendance/{action} also enforces real GPS verification now
    ch_wd = test_client.post("/biometrics/challenge", json={"action": "punch_in"}, headers=headers)
    wd_face = test_client.post(
        "/biometrics/verify-face-step",
        json={
            "action": "punch_in",
            "challenge_token": ch_wd.json()["challenge_token"],
            "frames": [fake_img] * 4,
            "face_image_base64": fake_img,
        },
        headers=headers,
    )
    wd_proof = wd_face.json()["face_proof_token"]

    wd_bad = test_client.post(
        "/attendance/punch_in",
        json={"face_proof_token": wd_proof, "idempotency_key": "wd-in-missing-gps-01"},
        headers=headers,
    )
    assert wd_bad.status_code == 403

    wd_ok = test_client.post(
        "/attendance/punch_in",
        json={
            "face_proof_token": wd_proof,
            "latitude": 23.0226,
            "longitude": 72.5714,
            "accuracy": 10.0,
            "idempotency_key": "wd-in-ok-gps-001",
        },
        headers=headers,
    )
    assert wd_ok.status_code == 200, wd_ok.text
    assert wd_ok.json()["punch_in_face_verified"] is True
    assert wd_ok.json()["punch_in_gps_verified"] is True


def test_desktop_accuracy_bounds_and_faculty_dashboard_lecture_lifecycle(client):
    test_client, test_sessions, monkeypatch = client
    now_holder = [datetime.datetime(2026, 12, 14, 9, 5)]
    monkeypatch.setattr(main, "_attendance_now", lambda: now_holder[0])
    monkeypatch.setattr(main, "_verify_face", lambda *args, **kwargs: (True, 0.91, 0.96, object()))

    with test_sessions() as db:
        faculty_id, lecture_id, token = _seed_punch_fixture(db, now_holder[0])
        # Seed a date-specific WeeklyLecture from another Monday (must NOT leak into Dec 14 dashboard)
        faculty = db.query(models.User).filter(models.User.id == faculty_id).first()
        other_monday_lecture = models.WeeklyLecture(
            college_id=faculty.college_id,
            department_id=faculty.department_id,
            user_id=faculty.id,
            subject="Other Monday Seminar",
            course_name="B.Tech CSE",
            room="LH-202",
            day_of_week=now_holder[0].weekday(),
            lecture_date=datetime.date(2026, 12, 7),
            start_time=datetime.time(9, 0),
            end_time=datetime.time(10, 0),
            is_active=True,
        )
        db.add(other_monday_lecture)
        db.commit()

    headers = {"Authorization": f"Bearer {token}"}

    # 1. Desktop/Wi-Fi geolocation accuracies (> 5000m or 0m) must NOT throw 422
    high_acc = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0226, "longitude": 72.5714, "accuracy": 12000.0, "action": "punch_in"},
        headers=headers,
    )
    assert high_acc.status_code == 200, high_acc.text
    assert high_acc.json()["location_verified"] is False
    assert high_acc.json()["accuracy_ok"] is False
    assert "exceeds maximum allowed" in (high_acc.json()["failure_reason"] or "")

    zero_acc = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0225, "longitude": 72.5714, "accuracy": 0.0, "action": "punch_in"},
        headers=headers,
    )
    assert zero_acc.status_code == 200, zero_acc.text
    assert zero_acc.json()["location_verified"] is True

    # 2. /faculty/dashboard excludes Dec 7 lecture, includes lecture_date and full punch window
    dash_before = test_client.get("/faculty/dashboard", headers=headers)
    assert dash_before.status_code == 200, dash_before.text
    lecs = dash_before.json()["today_lectures"]
    assert len(lecs) == 1
    lec = lecs[0]
    assert lec["schedule_id"] == lecture_id
    assert lec["lecture_date"] == "2026-12-14"
    assert lec["can_punch_in"] is True
    assert lec["can_punch_out"] is False
    assert lec["punch_out_window_closed"] is False
    assert "9:10 AM" in lec["allowed_punch_in_window"]

    # 3. Punch in at 09:05 -> missing accuracy in lecture punch-in is rejected (not silently faked as 10m)
    ch_in = test_client.post("/biometrics/challenge", json={"action": "lecture_punch_in"}, headers=headers)
    fake_img = "a" * 200
    face_step = test_client.post(
        "/biometrics/verify-face-step",
        json={
            "action": "lecture_punch_in",
            "challenge_token": ch_in.json()["challenge_token"],
            "frames": [fake_img] * 4,
            "face_image_base64": fake_img,
        },
        headers=headers,
    )
    proof_in = face_step.json()["face_proof_token"]

    missing_acc = test_client.post(
        "/lecture-attendance/punch_in",
        json={
            "source_type": "weekly",
            "schedule_id": lecture_id,
            "lecture_date": "2026-12-14",
            "face_proof_token": proof_in,
            "latitude": 23.0225,
            "longitude": 72.5714,
            "idempotency_key": "lec-missing-acc-001",
        },
        headers=headers,
    )
    assert missing_acc.status_code == 403

    ok_in = test_client.post(
        "/lecture-attendance/punch_in",
        json={
            "source_type": "weekly",
            "schedule_id": lecture_id,
            "lecture_date": "2026-12-14",
            "face_proof_token": proof_in,
            "latitude": 23.0225,
            "longitude": 72.5714,
            "accuracy": 12.0,
            "idempotency_key": "lec-ok-acc-000001",
        },
        headers=headers,
    )
    assert ok_in.status_code == 200

    # 4. During lecture -> dashboard shows in_progress + can_punch_out
    now_holder[0] = datetime.datetime(2026, 12, 14, 9, 45)
    dash_mid = test_client.get("/faculty/dashboard", headers=headers)
    assert dash_mid.status_code == 200
    lec_mid = dash_mid.json()["today_lectures"][0]
    assert lec_mid["status"] == "in_progress"
    assert lec_mid["can_punch_in"] is False
    assert lec_mid["can_punch_out"] is True
    assert lec_mid["punch_out_window_closed"] is False

    # 5. After punch-out grace window expires (10:20 > 10:15) -> punch_out_window_closed is True
    now_holder[0] = datetime.datetime(2026, 12, 14, 10, 20)
    dash_late = test_client.get("/faculty/dashboard", headers=headers)
    assert dash_late.status_code == 200
    lec_late = dash_late.json()["today_lectures"][0]
    assert lec_late["status"] == "in_progress"
    assert lec_late["can_punch_out"] is False
    assert lec_late["punch_out_window_closed"] is True


def test_admin_dashboard_joins_with_super_admin_and_hod(client):
    test_client, test_sessions, _ = client
    now_dt = datetime.datetime(2026, 12, 14, 9, 5)
    with test_sessions() as db:
        _, _, _ = _seed_punch_fixture(db, now_dt)
        college = db.query(models.College).first()
        dept = db.query(models.Department).first()
        for idx, role in enumerate((models.UserRole.SUPER_ADMIN, models.UserRole.HOD), start=1):
            u = models.User(
                college_id=college.id,
                department_id=dept.id,
                employee_id=f"ADM-{idx}",
                full_name=f"Admin {role.value}",
                email=f"{role.value}@attendease.edu",
                username=f"adm_{role.value}",
                password_hash=hash_password("Password@12345"),
                role=role,
                is_active=True,
            )
            db.add(u)
            db.flush()
            sess = models.UserSession(
                user_id=u.id,
                refresh_token_hash=f"adm-{secrets.token_urlsafe(8)}",
                is_active=True,
                expires_at=main._utcnow() + datetime.timedelta(days=1),
                last_used=now_dt,
            )
            db.add(sess)
            db.commit()
            token = main._make_access_token(u, sess.id)
            res = test_client.get("/admin/dashboard", headers={"Authorization": f"Bearer {token}"})
            assert res.status_code == 200, res.text
            assert "department_attendance" in res.json()["visualisations"]


def test_location_check_uses_assigned_department_geofence_only(client):
    test_client, test_sessions, _ = client
    with test_sessions() as db:
        _, _, token = _seed_punch_fixture(db, datetime.datetime(2026, 12, 14, 9, 5))
        college = db.query(models.College).first()
        department = db.query(models.Department).first()
        admin = models.User(
            college_id=college.id,
            department_id=department.id,
            employee_id="ADM-GEOFENCE",
            full_name="Geofence Admin",
            email="geofence_admin@attendease.edu",
            username="geofence_admin",
            password_hash=hash_password("Password@12345"),
            role=models.UserRole.SUPER_ADMIN,
            is_active=True,
        )
        db.add(admin)
        db.flush()
        admin_session = models.UserSession(
            user_id=admin.id,
            refresh_token_hash=f"geo-{secrets.token_urlsafe(8)}",
            is_active=True,
            expires_at=main._utcnow() + datetime.timedelta(days=1),
            last_used=main._utcnow(),
        )
        db.add(admin_session)
        db.commit()
        department_id = department.id
        admin_token = main._make_access_token(admin, admin_session.id)

    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    update = test_client.put(
        f"/admin/academic/departments/{department_id}",
        json={
            "latitude": 23.0325,
            "longitude": 72.5814,
            "geofence_radius": 100,
            "min_gps_accuracy": 50,
        },
        headers=admin_headers,
    )
    assert update.status_code == 200, update.text

    partial_update = test_client.put(
        f"/admin/academic/departments/{department_id}",
        json={"latitude": 23.0325},
        headers=admin_headers,
    )
    assert partial_update.status_code == 422

    headers = {"Authorization": f"Bearer {token}"}
    campus_location = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0225, "longitude": 72.5714, "accuracy": 10, "action": "punch_in"},
        headers=headers,
    )
    assert campus_location.status_code == 200
    assert campus_location.json()["location_verified"] is False
    assert campus_location.json()["location_name"] == "CSE"

    department_location = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0325, "longitude": 72.5814, "accuracy": 10, "action": "punch_in"},
        headers=headers,
    )
    assert department_location.status_code == 200
    assert department_location.json()["location_verified"] is True
    assert department_location.json()["within_range"] is True


def test_lecture_punch_in_grace_window_is_ten_minutes_around_start(client):
    test_client, test_sessions, monkeypatch = client
    now_holder = [datetime.datetime(2026, 12, 14, 11, 20)]
    monkeypatch.setattr(main, "_attendance_now", lambda: now_holder[0])

    with test_sessions() as db:
        _, lecture_id, token = _seed_punch_fixture(db, now_holder[0])
        lecture = db.query(models.WeeklyLecture).filter(models.WeeklyLecture.id == lecture_id).first()
        lecture.start_time = datetime.time(11, 30)
        lecture.end_time = datetime.time(12, 30)
        db.commit()

    headers = {"Authorization": f"Bearer {token}"}

    def get_lecture():
        response = test_client.get("/faculty/dashboard", headers=headers)
        assert response.status_code == 200, response.text
        return response.json()["today_lectures"][0]

    assert get_lecture()["can_punch_in"] is True
    assert get_lecture()["allowed_punch_in_window"] == "11:20 AM – 11:40 AM"

    now_holder[0] = datetime.datetime(2026, 12, 14, 11, 19, 59)
    assert get_lecture()["can_punch_in"] is False

    now_holder[0] = datetime.datetime(2026, 12, 14, 11, 40)
    assert get_lecture()["can_punch_in"] is True

    now_holder[0] = datetime.datetime(2026, 12, 14, 11, 40, 1)
    expired = get_lecture()
    assert expired["can_punch_in"] is False
    assert expired["status"] == "missed"

    now_holder[0] = datetime.datetime(2026, 12, 14, 12, 0)
    late_punch = test_client.post(
        "/lecture-attendance/punch_in",
        json={
            "source_type": "weekly",
            "schedule_id": lecture_id,
            "lecture_date": "2026-12-14",
            "idempotency_key": "late-punch-in-000001",
        },
        headers=headers,
    )
    assert late_punch.status_code == 409
    assert "10 minutes after the scheduled start" in late_punch.json()["detail"]


def test_auto_sync_preserves_alembic_version_table():
    engine = create_engine("sqlite://")
    try:
        with engine.begin() as connection:
            connection.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)"))
            connection.execute(text("INSERT INTO alembic_version (version_num) VALUES ('c62d8a4f0e71')"))

        main._auto_sync_missing_columns(engine)

        with engine.connect() as connection:
            assert inspect(connection).has_table("alembic_version")
            assert connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == "c62d8a4f0e71"
    finally:
        engine.dispose()


def test_gps_indoor_accuracy_within_radius_and_qualification_honorarium_rates(client):
    test_client, test_sessions, monkeypatch = client
    now_dt = datetime.datetime(2026, 12, 14, 9, 5)
    monkeypatch.setattr(main, "_attendance_now", lambda: now_dt)

    # 1. Pure unit checks for qualification/experience lecture honorarium rules
    assert main._qualification_based_rate("B.Tech Computer Science", 0) == 500.0
    assert main._qualification_based_rate("Bachelor's Degree", 4.0) == 500.0
    assert main._qualification_based_rate("M.Tech Software Engineering", 2.0) == 800.0
    assert main._qualification_based_rate("Master's in Data Science", 0) == 800.0
    assert main._qualification_based_rate("Ph.D.", 0) == 1000.0
    assert main._qualification_based_rate("PhD Physics", None) == 1000.0
    assert main._qualification_based_rate("Ph.D. Computer Science", 5.0) == 1500.0

    with test_sessions() as db:
        _, _, token = _seed_punch_fixture(db, now_dt)
        college = db.query(models.College).first()
        dept = db.query(models.Department).first()
        dept.min_gps_accuracy = 300.0

        # Seed admin & four faculty profiles matching each honorarium tier
        admin = models.User(
            college_id=college.id,
            department_id=dept.id,
            employee_id="ADM-RATE",
            full_name="Rate Admin",
            email="rate_admin@attendease.edu",
            username="rate_admin",
            password_hash=hash_password("Password@12345"),
            role=models.UserRole.SUPER_ADMIN,
            is_active=True,
        )
        db.add(admin)
        db.flush()
        admin_sess = models.UserSession(
            user_id=admin.id,
            refresh_token_hash=f"adm-r-{secrets.token_urlsafe(8)}",
            is_active=True,
            expires_at=main._utcnow() + datetime.timedelta(days=1),
            last_used=now_dt,
        )
        db.add(admin_sess)

        tier_specs = [
            ("VF-B", "B.Tech", 0.0, 500.0),
            ("VF-M", "M.Tech", 3.0, 800.0),
            ("VF-P0", "Ph.D.", 0.0, 1000.0),
            ("VF-PE", "Ph.D. AI", 6.0, 1500.0),
        ]
        for emp, qual, exp, _ in tier_specs:
            db.add(models.User(
                college_id=college.id,
                department_id=dept.id,
                employee_id=emp,
                full_name=f"Fac {emp}",
                email=f"{emp.lower()}@attendease.edu",
                username=emp.lower(),
                password_hash=hash_password("Password@12345"),
                role=models.UserRole.FACULTY,
                qualification=qual,
                experience_years=exp,
                is_active=True,
            ))
        db.commit()
        admin_token = main._make_access_token(admin, admin_sess.id)

    # 2. Indoor GPS accuracy (e.g. 85m) when faculty is ~33m inside a 100m geofence MUST pass
    headers = {"Authorization": f"Bearer {token}"}
    indoor_res = test_client.post(
        "/attendance/location-check",
        json={"latitude": 23.0228, "longitude": 72.5714, "accuracy": 85.0, "action": "punch_in"},
        headers=headers,
    )
    assert indoor_res.status_code == 200, indoor_res.text
    body = indoor_res.json()
    assert body["within_range"] is True
    assert body["accuracy_ok"] is True
    assert body["location_verified"] is True

    # 3. Verify honorarium report returns exact tier rates for all faculty
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    rep = test_client.get("/admin/reports/honorarium", headers=admin_headers)
    assert rep.status_code == 200, rep.text
    by_emp = {item["employee_id"]: item["rate_per_lecture"] for item in rep.json()["items"]}
    assert by_emp["VF-B"] == 500.0
    assert by_emp["VF-M"] == 800.0
    assert by_emp["VF-P0"] == 1000.0
    assert by_emp["VF-PE"] == 1500.0


def test_admin_approvals_and_user_bank_pan_profile(client):
    test_client, test_sessions, monkeypatch = client
    now_dt = datetime.datetime(2026, 12, 14, 9, 5)
    monkeypatch.setattr(main, "_attendance_now", lambda: now_dt)
    monkeypatch.setattr(main.liveness_service, "verify_sequence", lambda *args, **kwargs: (True, 0.95))
    monkeypatch.setattr(main.face_service, "embedding_from_base64", lambda *args, **kwargs: [0.1] * 128)
    monkeypatch.setattr(main.face_service, "encrypt_embedding", lambda emb: "encrypted-emb")

    with test_sessions() as db:
        fac_id, lec_id, fac_token = _seed_punch_fixture(db, now_dt)
        fac = db.query(models.User).filter(models.User.id == fac_id).first()
        fac.face_enrolled = False
        fac.face_enrollment_status = models.BiometricStatus.NOT_ENROLLED
        fac.qualification = "Ph.D. CSE"
        fac.experience_years = 6.0

        admin = models.User(
            college_id=fac.college_id,
            department_id=fac.department_id,
            employee_id="ADM-APPR",
            full_name="Approval Admin",
            email="approval_admin@attendease.edu",
            username="approval_admin",
            password_hash=hash_password("Password@12345"),
            role=models.UserRole.COLLEGE_ADMIN,
            is_active=True,
        )
        db.add(admin)
        db.flush()
        admin_sess = models.UserSession(
            user_id=admin.id,
            refresh_token_hash=f"adm-ap-{secrets.token_urlsafe(8)}",
            is_active=True,
            expires_at=main._utcnow() + datetime.timedelta(days=1),
            last_used=now_dt,
        )
        db.add(admin_sess)
        db.commit()
        admin_token = main._make_access_token(admin, admin_sess.id)

    fac_headers = {"Authorization": f"Bearer {fac_token}"}
    adm_headers = {"Authorization": f"Bearer {admin_token}"}

    # 1. Biometric enrollment submits as pending_approval -> admin approves -> user becomes approved
    ch = test_client.post("/biometrics/challenge", json={"action": "enrollment"}, headers=fac_headers).json()
    enroll_res = test_client.post(
        "/biometrics/enroll",
        json={
            "consent": True,
            "challenge_token": ch["challenge_token"],
            "frames": ["a" * 200] * 4,
            "face_image_base64": "a" * 200,
        },
        headers=fac_headers,
    )
    assert enroll_res.status_code == 202, enroll_res.text
    assert enroll_res.json()["status"] == "pending_approval"

    appr_bio = test_client.post(f"/admin/biometrics/enrollments/{fac_id}/approve", headers=adm_headers)
    assert appr_bio.status_code == 200, appr_bio.text
    assert appr_bio.json()["status"] == "approved"

    # 2. Additional lecture request -> admin approves
    addl_res = test_client.post(
        "/additional-lectures",
        json={
            "lecture_date": "2026-12-16",
            "subject": "Distributed Systems Lab",
            "start_time": "14:00",
            "end_time": "15:00",
            "room": "Lab-2",
            "reason": "Extra practical session",
        },
        headers=fac_headers,
    )
    assert addl_res.status_code == 201, addl_res.text
    addl_id = addl_res.json()["id"]
    appr_addl = test_client.post(
        f"/admin/additional-lectures/{addl_id}/review",
        json={"approved": True, "remarks": "Approved extra class"},
        headers=adm_headers,
    )
    assert appr_addl.status_code == 200, appr_addl.text
    assert appr_addl.json()["status"] == "approved"

    # 3. Attendance correction request -> admin approves
    corr_res = test_client.post(
        "/attendance-corrections",
        json={
            "target_date": "2026-12-14",
            "request_type": "lecture_missing_punch",
            "weekly_lecture_id": lec_id,
            "requested_punch_in": "09:00",
            "requested_punch_out": "10:00",
            "reason": "Forgot punch out",
        },
        headers=fac_headers,
    )
    assert corr_res.status_code in (200, 201), corr_res.text
    corr_id = corr_res.json()["id"]
    appr_corr = test_client.post(
        f"/admin/attendance-corrections/{corr_id}/review",
        json={"action": "approve", "admin_remarks": "Verified with lab register"},
        headers=adm_headers,
    )
    assert appr_corr.status_code == 200, appr_corr.text
    assert appr_corr.json()["correction"]["status"] == "approved"

    # 4. User Bank & PAN validation and saving without overwriting admin qualification
    bad_pan = test_client.put("/user/profile", json={"pan_number": "1234"}, headers=fac_headers)
    assert bad_pan.status_code == 400
    bad_ifsc = test_client.put("/user/profile", json={"bank_ifsc": "BAD"}, headers=fac_headers)
    assert bad_ifsc.status_code == 400

    good_bank = test_client.put(
        "/user/profile",
        json={
            "pan_number": "abcde1234f",
            "bank_name": "HDFC Bank",
            "bank_account_no": "50100234567890",
            "bank_ifsc": "hdfc0001234",
            "bank_branch": "Navrangpura",
            "upi_id": "krisha@okhdfcbank",
        },
        headers=fac_headers,
    )
    assert good_bank.status_code == 200, good_bank.text
    p = good_bank.json()
    assert p["pan_number"] == "ABCDE1234F"
    assert p["bank_ifsc"] == "HDFC0001234"
    assert p["bank_account_no"] == "50100234567890"
    assert p["qualification"] == "Ph.D. CSE"
    assert p["experience_years"] == 6.0

    # 5. Profile full_name update works cleanly while preserving other fields
    upd_name = test_client.put(
        "/user/profile",
        json={"full_name": "Dr. Krisha Patel Updated", "phone": "+91 9876500001", "gender": "Female"},
        headers=fac_headers,
    )
    assert upd_name.status_code == 200, upd_name.text
    assert upd_name.json()["full_name"] == "Dr. Krisha Patel Updated"
    assert upd_name.json()["qualification"] == "Ph.D. CSE"

    # 6. Timetable rules: 1 specific subject per visiting faculty & max 2 lectures per day
    second_same_day = test_client.post(
        "/admin/timetable",
        json={
            "user_id": fac_id,
            "subject": "Cloud Architecture",
            "day_of_week": now_dt.weekday(),
            "start_time": "13:00",
            "end_time": "14:00",
            "room": "LH-102",
        },
        headers=adm_headers,
    )
    assert second_same_day.status_code == 201, second_same_day.text

    diff_subject = test_client.post(
        "/admin/timetable",
        json={
            "user_id": fac_id,
            "subject": "Computer Networks",
            "day_of_week": (now_dt.weekday() + 1) % 6,
            "start_time": "10:00",
            "end_time": "11:00",
            "room": "LH-103",
        },
        headers=adm_headers,
    )
    assert diff_subject.status_code == 409
    assert "only one specific subject" in diff_subject.json()["detail"].lower()

    third_same_day = test_client.post(
        "/admin/timetable",
        json={
            "user_id": fac_id,
            "subject": "Cloud Architecture",
            "day_of_week": now_dt.weekday(),
            "start_time": "15:00",
            "end_time": "16:00",
            "room": "LH-104",
        },
        headers=adm_headers,
    )
    assert third_same_day.status_code == 409
    assert "maximum 2 lectures per day" in third_same_day.json()["detail"].lower()


def test_one_faculty_can_teach_both_subject_components(client):
    test_client, test_sessions, _ = client
    now_dt = datetime.datetime(2026, 12, 14, 9, 5)

    with test_sessions() as db:
        faculty_id, seeded_lecture_id, _ = _seed_punch_fixture(db, now_dt)
        db.query(models.WeeklyLecture).filter(
            models.WeeklyLecture.id == seeded_lecture_id
        ).delete()
        college = db.query(models.College).first()
        department = db.query(models.Department).first()

        other_faculty = models.User(
            college_id=college.id,
            department_id=department.id,
            employee_id="VF-9002",
            full_name="Dr. Tanisha Shah",
            email="tanisha.pv@attendease.edu",
            username="tanisha.pv",
            password_hash=hash_password("Password@12345"),
            role=models.UserRole.FACULTY,
            is_active=True,
        )
        third_faculty = models.User(
            college_id=college.id,
            department_id=department.id,
            employee_id="VF-9003",
            full_name="Dr. Legacy Faculty",
            email="legacy.pv@attendease.edu",
            username="legacy.pv",
            password_hash=hash_password("Password@12345"),
            role=models.UserRole.FACULTY,
            is_active=True,
        )
        subject = models.Subject(
            college_id=college.id,
            department_id=department.id,
            name="Computer Vision",
            code="CV-101",
            subject_type="Theory",
            is_active=True,
        )
        legacy_subject = models.Subject(
            college_id=college.id,
            department_id=department.id,
            name="Legacy Shared Subject",
            code="LEG-101",
            subject_type="Theory",
            is_active=True,
        )
        admin = models.User(
            college_id=college.id,
            department_id=department.id,
            employee_id="ADM-SUBJECT",
            full_name="Subject Admin",
            email="subject_admin@attendease.edu",
            username="subject_admin",
            password_hash=hash_password("Password@12345"),
            role=models.UserRole.SUPER_ADMIN,
            is_active=True,
        )
        db.add_all([other_faculty, third_faculty, subject, legacy_subject, admin])
        db.flush()
        db.add_all([
            models.FacultySubjectAssignment(
                college_id=college.id,
                faculty_id=faculty_id,
                subject_id=legacy_subject.id,
            ),
            models.FacultySubjectAssignment(
                college_id=college.id,
                faculty_id=other_faculty.id,
                subject_id=legacy_subject.id,
            ),
        ])
        admin_session = models.UserSession(
            user_id=admin.id,
            refresh_token_hash=f"adm-sub-{secrets.token_urlsafe(8)}",
            is_active=True,
            expires_at=main._utcnow() + datetime.timedelta(days=1),
            last_used=now_dt,
        )
        db.add(admin_session)
        db.commit()
        subject_id = subject.id
        other_faculty_id = other_faculty.id
        third_faculty_id = third_faculty.id
        legacy_subject_id = legacy_subject.id
        admin_headers = {
            "Authorization": f"Bearer {main._make_access_token(admin, admin_session.id)}"
        }

    assigned = test_client.post(
        f"/admin/academic/subjects/{subject_id}/assign-faculty",
        json={"faculty_ids": [faculty_id]},
        headers=admin_headers,
    )
    assert assigned.status_code == 200, assigned.text

    theory = test_client.post(
        "/admin/timetable",
        json={
            "user_id": faculty_id,
            "subject_id": subject_id,
            "day_of_week": 0,
            "start_time": "09:00",
            "end_time": "10:00",
            "lecture_type": "Theory",
            "room": "CV-101",
        },
        headers=admin_headers,
    )
    assert theory.status_code == 201, theory.text
    assert theory.json()["lecture_type"] == "Theory"

    practical = test_client.post(
        "/admin/timetable",
        json={
            "user_id": faculty_id,
            "subject_id": subject_id,
            "day_of_week": 0,
            "start_time": "10:00",
            "end_time": "11:00",
            "lecture_type": "Lab",
            "room": "CV-Lab",
        },
        headers=admin_headers,
    )
    assert practical.status_code == 201, practical.text
    assert practical.json()["lecture_type"] == "Lab"

    other_assignment = test_client.post(
        f"/admin/academic/subjects/{subject_id}/assign-faculty",
        json={"faculty_ids": [other_faculty_id]},
        headers=admin_headers,
    )
    assert other_assignment.status_code == 409
    assert "one faculty member" in other_assignment.json()["detail"].lower()

    other_schedule = test_client.post(
        "/admin/timetable",
        json={
            "user_id": other_faculty_id,
            "subject_id": subject_id,
            "day_of_week": 1,
            "start_time": "09:00",
            "end_time": "10:00",
            "lecture_type": "Theory",
            "room": "CV-102",
        },
        headers=admin_headers,
    )
    assert other_schedule.status_code == 409
    assert "already assigned to another faculty" in other_schedule.json()["detail"].lower()

    other_update = test_client.put(
        f"/admin/timetable/{theory.json()['id']}",
        json={"user_id": other_faculty_id},
        headers=admin_headers,
    )
    assert other_update.status_code == 409

    legacy_assignment = test_client.post(
        f"/admin/academic/subjects/{legacy_subject_id}/assign-faculty",
        json={"faculty_ids": [third_faculty_id]},
        headers=admin_headers,
    )
    assert legacy_assignment.status_code == 409
    with test_sessions() as db:
        legacy_faculty_ids = {
            assignment.faculty_id
            for assignment in db.query(models.FacultySubjectAssignment).filter(
                models.FacultySubjectAssignment.subject_id == legacy_subject_id
            ).all()
        }
    assert legacy_faculty_ids == {faculty_id, other_faculty_id}
