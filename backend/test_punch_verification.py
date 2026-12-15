import datetime
import secrets
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
import models
from database import Base, get_db
from password_service import hash_password


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
    monkeypatch.setenv("BIOMETRIC_ENCRYPTION_KEY", "uY_R1W1qQ43u-Xh4r-yNf4r1mZ0lVfA_R9FvV_D7m-k=")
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
    college = models.College(name="Apex Institute", code="APEX-PV", is_active=True)
    db.add(college)
    db.flush()

    dept = models.Department(college_id=college.id, name="CSE", code="CSE")
    db.add(dept)
    db.flush()

    db.add(models.CollegeLocation(
        college_id=college.id,
        name="Apex Main Campus",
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
        email="krisha.pv@apex.edu",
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
    assert pol["campus_name"] == "Apex Main Campus"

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
    assert "Apex Main Campus" in out_range.json()["failure_reason"]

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
    assert "10:00 AM" in lec["allowed_punch_in_window"]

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
                email=f"{role.value}@apex.edu",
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
        loc = db.query(models.CollegeLocation).first()
        loc.min_gps_accuracy = 300.0
        college = db.query(models.College).first()
        dept = db.query(models.Department).first()

        # Seed admin & four faculty profiles matching each honorarium tier
        admin = models.User(
            college_id=college.id,
            department_id=dept.id,
            employee_id="ADM-RATE",
            full_name="Rate Admin",
            email="rate_admin@apex.edu",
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
                email=f"{emp.lower()}@apex.edu",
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
