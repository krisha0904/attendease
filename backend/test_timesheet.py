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
        yield test_client, test_sessions
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def _seed_timesheet_fixture(db):
    college = models.College(name="Apex Institute of Technology", code="APEX-TS", is_active=True)
    db.add(college)
    db.flush()

    dept = models.Department(college_id=college.id, name="Computer Science & Engineering", code="CSE")
    db.add(dept)
    db.flush()

    shift = models.WorkingShift(
        college_id=college.id,
        name="Standard Shift",
        start_time=datetime.time(9, 0),
        end_time=datetime.time(17, 0),
        half_day_minutes=240,
        full_day_minutes=360,
        is_active=True,
    )
    db.add(shift)
    db.flush()

    admin = models.User(
        college_id=college.id,
        department_id=dept.id,
        employee_id="ADM-TS-01",
        full_name="Campus Admin",
        email="admin.ts@apex.edu",
        username="admin.ts",
        password_hash=hash_password("Password@12345"),
        role=models.UserRole.SUPER_ADMIN,
        is_active=True,
    )
    faculty = models.User(
        college_id=college.id,
        department_id=dept.id,
        shift_id=shift.id,
        employee_id="VF-1042",
        full_name="Dr. Rajesh Sharma",
        email="rajesh.ts@apex.edu",
        username="rajesh.ts",
        designation="Visiting Professor",
        password_hash=hash_password("Password@12345"),
        role=models.UserRole.FACULTY,
        is_active=True,
    )
    db.add_all([admin, faculty])
    db.flush()

    course = models.Course(
        college_id=college.id,
        department_id=dept.id,
        name="B.Tech CSE",
        code="BTECH-CSE",
        is_active=True,
    )
    db.add(course)
    db.flush()

    subj = models.Subject(
        college_id=college.id,
        department_id=dept.id,
        course_id=course.id,
        name="Data Structures & Algorithms",
        code="CS-301",
        subject_type="Core",
        is_active=True,
    )
    db.add(subj)
    db.flush()

    # Monday (0) and Tuesday (1) weekly lectures
    lec_mon = models.WeeklyLecture(
        college_id=college.id,
        department_id=dept.id,
        user_id=faculty.id,
        subject=subj.name,
        subject_id=subj.id,
        course_name=course.name,
        course_id=course.id,
        room="LH-101",
        day_of_week=0,
        start_time=datetime.time(9, 30),
        end_time=datetime.time(11, 30),
        lecture_type="Theory",
        is_active=True,
    )
    lec_tue = models.WeeklyLecture(
        college_id=college.id,
        department_id=dept.id,
        user_id=faculty.id,
        subject="Operating Systems",
        course_name=course.name,
        course_id=course.id,
        room="LAB-201",
        day_of_week=1,
        start_time=datetime.time(10, 0),
        end_time=datetime.time(12, 0),
        lecture_type="Practical",
        is_active=True,
    )
    db.add_all([lec_mon, lec_tue])
    db.flush()

    # Pick a past Monday in November 2026: 2026-11-02 (Mon), 2026-11-03 (Tue), 2026-11-04 (Wed - Leave), 2026-11-25 (Holiday)
    mon_date = datetime.date(2026, 11, 2)
    tue_date = datetime.date(2026, 11, 3)
    wed_date = datetime.date(2026, 11, 4)
    hol_date = datetime.date(2026, 11, 25)

    # Completed 2.0h lecture on Mon + 8.0h campus attendance -> 2.0h lecture + 6.0h prep duty = 8.0h daily total
    db.add(models.LectureAttendanceRecord(
        college_id=college.id,
        user_id=faculty.id,
        weekly_lecture_id=lec_mon.id,
        lecture_date=mon_date,
        punch_in_time=datetime.datetime.combine(mon_date, datetime.time(9, 30)),
        punch_out_time=datetime.datetime.combine(mon_date, datetime.time(11, 30)),
        punch_in_face_verified=True,
        punch_out_face_verified=True,
    ))
    db.add(models.AttendanceRecord(
        college_id=college.id,
        user_id=faculty.id,
        date=mon_date,
        status=models.AttendanceStatus.PRESENT,
        punch_in_time=datetime.datetime.combine(mon_date, datetime.time(9, 0)),
        punch_out_time=datetime.datetime.combine(mon_date, datetime.time(17, 0)),
        total_working_minutes=480,
        net_working_minutes=480,
    ))

    # Partial 2.0h lecture on Tue (no extra campus attendance)
    db.add(models.LectureAttendanceRecord(
        college_id=college.id,
        user_id=faculty.id,
        weekly_lecture_id=lec_tue.id,
        lecture_date=tue_date,
        punch_in_time=datetime.datetime.combine(tue_date, datetime.time(10, 0)),
        punch_out_time=datetime.datetime.combine(tue_date, datetime.time(12, 0)),
        punch_in_face_verified=True,
        punch_out_face_verified=True,
    ))

    # Leave on Wed
    db.add(models.AttendanceRecord(
        college_id=college.id,
        user_id=faculty.id,
        date=wed_date,
        status=models.AttendanceStatus.ON_LEAVE,
        override_reason="Approved Casual Leave",
    ))

    # Holiday on Nov 25
    db.add(models.Holiday(
        college_id=college.id,
        name="Founder's Day",
        date=hol_date,
        description="Annual college holiday",
        is_optional=False,
    ))

    now = main._utcnow()
    admin_sess = models.UserSession(
        user_id=admin.id,
        refresh_token_hash="adm-" + secrets.token_urlsafe(12),
        is_active=True,
        expires_at=now + datetime.timedelta(days=1),
        last_used=now,
    )
    fac_sess = models.UserSession(
        user_id=faculty.id,
        refresh_token_hash="fac-" + secrets.token_urlsafe(12),
        is_active=True,
        expires_at=now + datetime.timedelta(days=1),
        last_used=now,
    )
    db.add_all([admin_sess, fac_sess])
    db.commit()

    return (
        faculty.id,
        main._make_access_token(faculty, fac_sess.id),
        main._make_access_token(admin, admin_sess.id),
    )


def test_faculty_and_admin_timesheet_endpoints(client):
    test_client, test_sessions = client
    with test_sessions() as db:
        faculty_id, fac_token, admin_token = _seed_timesheet_fixture(db)

    fac_headers = {"Authorization": f"Bearer {fac_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # 1. Month view for November 2026
    res = test_client.get(
        "/timesheet/mine",
        params={"view_mode": "month", "month": 11, "year": 2026},
        headers=fac_headers,
    )
    assert res.status_code == 200
    data = res.json()

    assert data["employee"]["full_name"] == "Dr. Rajesh Sharma"
    assert data["employee"]["initials"] == "RS"
    assert data["employee"]["employee_id"] == "VF-1042"
    assert data["employee"]["company"] == "Apex Institute of Technology"
    assert data["period"]["period_label"] == "November 2026"

    summary = data["summary"]
    assert summary["total_work_hours"] == 10.0  # 8.0 on Mon + 2.0 on Tue
    assert summary["logged_days"] == 2
    assert summary["leave_days"] == 1.0
    assert summary["holiday_days"] == 1
    assert summary["leave_holiday_hours"] == 16.0  # (1 + 1) * 8.0h shift
    assert summary["total_accounted_hours"] == 26.0

    days_by_date = {d["date"]: d for d in data["days"]}
    assert days_by_date["2026-11-02"]["daily_total"] == 8.0
    assert days_by_date["2026-11-02"]["daily_status"] == "full"
    assert len(days_by_date["2026-11-02"]["entries"]) == 2
    assert days_by_date["2026-11-02"]["entries"][0]["task_no"] == "CS-301"

    assert days_by_date["2026-11-03"]["daily_total"] == 2.0
    assert days_by_date["2026-11-03"]["daily_status"] == "partial"

    assert days_by_date["2026-11-04"]["day_type"] == "leave"
    assert days_by_date["2026-11-04"]["daily_total"] == 0.0

    assert days_by_date["2026-11-25"]["day_type"] == "holiday"
    assert days_by_date["2026-11-25"]["entries"][0]["row_type"] == "holiday"

    # 2. Weekly view
    week_res = test_client.get(
        "/timesheet/mine",
        params={"view_mode": "weekly", "target_date": "2026-11-03"},
        headers=fac_headers,
    )
    assert week_res.status_code == 200
    assert week_res.json()["period"]["start_date"] == "2026-11-02"
    assert week_res.json()["period"]["end_date"] == "2026-11-08"

    # 3. Daily view
    day_res = test_client.get(
        "/timesheet/mine",
        params={"view_mode": "daily", "target_date": "2026-11-02"},
        headers=fac_headers,
    )
    assert day_res.status_code == 200
    assert len(day_res.json()["days"]) == 1
    assert day_res.json()["days"][0]["daily_total"] == 8.0

    # 4. CSV, Excel (.xlsx), and PDF (.pdf) exports
    import io
    import zipfile

    csv_res = test_client.get(
        "/timesheet/mine/export",
        params={"format": "csv", "view_mode": "month", "month": 11, "year": 2026},
        headers=fac_headers,
    )
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "TOTAL LOGGED WORK HOURS" in csv_res.text
    assert "CS-301" in csv_res.text

    xlsx_res = test_client.get(
        "/timesheet/mine/export",
        params={"format": "xlsx", "view_mode": "month", "month": 11, "year": 2026},
        headers=fac_headers,
    )
    assert xlsx_res.status_code == 200
    assert "spreadsheetml.sheet" in xlsx_res.headers["content-type"]
    with zipfile.ZipFile(io.BytesIO(xlsx_res.content)) as zf:
        assert "xl/worksheets/sheet1.xml" in zf.namelist()
        sheet_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
        assert "CS-301" in sheet_xml
        assert "TOTAL LOGGED WORK HOURS" in sheet_xml

    pdf_res = test_client.get(
        "/timesheet/mine/export",
        params={"format": "pdf", "view_mode": "month", "month": 11, "year": 2026},
        headers=fac_headers,
    )
    assert pdf_res.status_code == 200
    assert "application/pdf" in pdf_res.headers["content-type"]
    assert pdf_res.content.startswith(b"%PDF-1.4")
    assert pdf_res.content.rstrip().endswith(b"%%EOF")

    # 5. Admin view & export for specific faculty
    adm_res = test_client.get(
        "/admin/timesheet",
        params={"faculty_id": faculty_id, "view_mode": "month", "month": 11, "year": 2026},
        headers=admin_headers,
    )
    assert adm_res.status_code == 200
    adm_data = adm_res.json()
    assert adm_data["employee"]["id"] == faculty_id
    assert len(adm_data["faculty_options"]) >= 1

    adm_pdf = test_client.get(
        "/admin/timesheet/export",
        params={"format": "pdf", "faculty_id": faculty_id, "view_mode": "month", "month": 11, "year": 2026},
        headers=admin_headers,
    )
    assert adm_pdf.status_code == 200
    assert adm_pdf.content.startswith(b"%PDF-1.4")

    # 6. Admin all-faculties summary + exports
    sum_res = test_client.get(
        "/admin/timesheet/summary",
        params={"view_mode": "month", "month": 11, "year": 2026},
        headers=admin_headers,
    )
    assert sum_res.status_code == 200
    sum_data = sum_res.json()
    assert sum_data["summary"]["faculty_count"] == 1
    assert sum_data["summary"]["total_work_hours"] == 10.0
    assert sum_data["items"][0]["faculty_id"] == faculty_id
    assert sum_data["items"][0]["tasks_logged"] == 3
    assert sum_data["items"][0]["last_log_date"] == "03 Nov"

    sum_xlsx = test_client.get(
        "/admin/timesheet/summary/export",
        params={"format": "xlsx", "view_mode": "month", "month": 11, "year": 2026},
        headers=admin_headers,
    )
    assert sum_xlsx.status_code == 200
    assert "spreadsheetml.sheet" in sum_xlsx.headers["content-type"]
    with zipfile.ZipFile(io.BytesIO(sum_xlsx.content)) as zf:
        assert "xl/worksheets/sheet1.xml" in zf.namelist()
        assert "VF-1042" in zf.read("xl/worksheets/sheet1.xml").decode("utf-8")

    sum_pdf = test_client.get(
        "/admin/timesheet/summary/export",
        params={"format": "pdf", "view_mode": "month", "month": 11, "year": 2026},
        headers=admin_headers,
    )
    assert sum_pdf.status_code == 200
    assert sum_pdf.content.startswith(b"%PDF-1.4")
    assert sum_pdf.content.rstrip().endswith(b"%%EOF")

    # Non-admin cannot access /admin/timesheet or /admin/timesheet/summary
    forbidden_res = test_client.get("/admin/timesheet", headers=fac_headers)
    assert forbidden_res.status_code == 403
    assert test_client.get("/admin/timesheet/summary", headers=fac_headers).status_code == 403
