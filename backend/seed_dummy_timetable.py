"""Seed dummy subjects, academic entities, and a full-day (10:00-16:00) timetable for losts5666@gmail.com."""

from datetime import date, time
import os

if "ATTENDEASE_TESTING" in os.environ:
    del os.environ["ATTENDEASE_TESTING"]

import database
import models
from password_service import hash_password


TARGET_EMAIL = "losts5666@gmail.com"

SUBJECTS = [
    ("Data Structures & Algorithms", "CS-301", 3, 4, "Theory"),
    ("Database Management Systems", "CS-302", 3, 4, "Theory"),
    ("Computer Networks", "CS-303", 4, 4, "Theory"),
    ("Web Development Technologies", "CS-304", 4, 3, "Lab"),
    ("Machine Learning & AI", "CS-501", 5, 4, "Elective"),
    ("Cloud Computing & Distributed Systems", "CS-502", 5, 3, "Elective"),
]

CLASSROOMS = [
    ("CS-101", "Academic Block A", "1st Floor", 60, "Lecture Hall"),
    ("CS-102", "Academic Block A", "1st Floor", 60, "Lecture Hall"),
    ("CS-103", "Academic Block A", "2nd Floor", 60, "Lecture Hall"),
    ("LAB-201", "Computing Center", "2nd Floor", 40, "Computer Laboratory"),
    ("LAB-202", "Computing Center", "2nd Floor", 40, "Computer Laboratory"),
    ("SEM-301", "Main Block", "3rd Floor", 100, "Seminar Hall"),
]

DAILY_SLOTS = [
    (time(10, 0), time(11, 0)),
    (time(11, 0), time(12, 0)),
    (time(12, 0), time(13, 0)),
    (time(13, 0), time(14, 0)),
    (time(14, 0), time(15, 0)),
    (time(15, 0), time(16, 0)),
]

# Rotate subject/room indices across Monday (0) through Saturday (5)
DAY_ROTATIONS = {
    0: [0, 1, 2, 3, 4, 5],
    1: [1, 2, 3, 4, 5, 0],
    2: [2, 3, 4, 5, 0, 1],
    3: [3, 4, 5, 0, 1, 2],
    4: [4, 5, 0, 1, 2, 3],
    5: [5, 0, 1, 2, 3, 4],
}


def seed_for_engine(engine_label: str, session_factory) -> None:
    db = session_factory()
    try:
        target_user = (
            db.query(models.User)
            .filter(models.User.email == TARGET_EMAIL)
            .first()
        )
        if target_user is None:
            raise RuntimeError(f"User with email {TARGET_EMAIL} not found.")

        college_id = target_user.college_id

        # 1. Department
        dept = (
            db.query(models.Department)
            .filter(models.Department.college_id == college_id, models.Department.code == "CS")
            .first()
        )
        if not dept:
            dept = (
                db.query(models.Department)
                .filter(models.Department.college_id == college_id)
                .first()
            )
        if not dept:
            dept = models.Department(
                college_id=college_id,
                name="Computer Science",
                code="CS",
                description="Department of Computer Science",
                is_active=True,
            )
            db.add(dept)
            db.flush()

        # 2. Academic Year
        ay = (
            db.query(models.AcademicYear)
            .filter(models.AcademicYear.college_id == college_id, models.AcademicYear.is_current.is_(True))
            .first()
        )
        if not ay:
            ay = models.AcademicYear(
                college_id=college_id,
                name="Academic Year 2026-2027",
                start_date=date(2026, 7, 1),
                end_date=date(2027, 6, 30),
                is_current=True,
            )
            db.add(ay)
            db.flush()

        # 3. Working Shift (10:00 - 16:00)
        shift = (
            db.query(models.WorkingShift)
            .filter(models.WorkingShift.college_id == college_id, models.WorkingShift.name == "Full Day Shift (10 AM - 4 PM)")
            .first()
        )
        if not shift:
            shift = models.WorkingShift(
                college_id=college_id,
                name="Full Day Shift (10 AM - 4 PM)",
                start_time=time(10, 0),
                end_time=time(16, 0),
                grace_period_minutes=15,
                half_day_minutes=180,
                full_day_minutes=360,
                max_break_minutes=45,
                is_active=True,
            )
            db.add(shift)
            db.flush()

        # 4. Course
        course = (
            db.query(models.Course)
            .filter(models.Course.college_id == college_id, models.Course.code == "BTECH-CS")
            .first()
        )
        if not course:
            course = (
                db.query(models.Course)
                .filter(models.Course.college_id == college_id)
                .first()
            )
        if not course:
            course = models.Course(
                college_id=college_id,
                department_id=dept.id,
                name="B.Tech Computer Science",
                code="BTECH-CS",
                duration_years=4,
                total_semesters=8,
                description="Undergraduate Computer Science Program",
                is_active=True,
            )
            db.add(course)
            db.flush()

        # 5. Classrooms
        classroom_list: list[models.Classroom] = []
        for room_num, bld, flr, cap, r_type in CLASSROOMS:
            room = (
                db.query(models.Classroom)
                .filter(models.Classroom.college_id == college_id, models.Classroom.room_number == room_num)
                .first()
            )
            if not room:
                room = models.Classroom(
                    college_id=college_id,
                    room_number=room_num,
                    building=bld,
                    floor=flr,
                    capacity=cap,
                    room_type=r_type,
                    is_active=True,
                )
                db.add(room)
                db.flush()
            classroom_list.append(room)

        # 6. Subjects
        subject_list: list[models.Subject] = []
        for s_name, s_code, sem, cred, s_type in SUBJECTS:
            subj = (
                db.query(models.Subject)
                .filter(models.Subject.college_id == college_id, models.Subject.code == s_code)
                .first()
            )
            if not subj:
                subj = models.Subject(
                    college_id=college_id,
                    department_id=dept.id,
                    course_id=course.id,
                    semester=sem,
                    name=s_name,
                    code=s_code,
                    credits=cred,
                    subject_type=s_type,
                    is_active=True,
                )
                db.add(subj)
                db.flush()
            subject_list.append(subj)

        # 7. Ensure target_user is FACULTY (so /user/login, /faculty/dashboard, and /lecture-attendance/* work),
        # while preserving any AdminUser login by moving it to a separate SUPER_ADMIN user.
        linked_admin = (
            db.query(models.AdminUser)
            .filter(models.AdminUser.user_id == target_user.id)
            .first()
        )
        if linked_admin is not None:
            sep_admin = (
                db.query(models.User)
                .filter(
                    models.User.college_id == college_id,
                    models.User.role == models.UserRole.SUPER_ADMIN,
                    models.User.id != target_user.id,
                )
                .first()
            )
            if not sep_admin:
                sep_admin = models.User(
                    college_id=college_id,
                    employee_id="ADM-001",
                    full_name=linked_admin.full_name or "College Administrator",
                    email="admin@cs.edu",
                    username=linked_admin.username,
                    password_hash=linked_admin.password_hash or hash_password("Admin@123456"),
                    role=models.UserRole.SUPER_ADMIN,
                    is_active=True,
                    email_verified=True,
                    account_status="active",
                )
                db.add(sep_admin)
                db.flush()
            linked_admin.user_id = sep_admin.id
            db.flush()

        target_user.role = models.UserRole.FACULTY
        target_user.department_id = target_user.department_id or dept.id
        target_user.shift_id = shift.id
        target_user.designation = target_user.designation or "Visiting Faculty"
        target_user.is_active = True
        target_user.email_verified = True
        target_user.account_status = "active"
        db.flush()

        # Assign all 6 subjects to target_user
        for subj in subject_list:
            existing_assign = (
                db.query(models.FacultySubjectAssignment)
                .filter(
                    models.FacultySubjectAssignment.college_id == college_id,
                    models.FacultySubjectAssignment.faculty_id == target_user.id,
                    models.FacultySubjectAssignment.subject_id == subj.id,
                )
                .first()
            )
            if not existing_assign:
                db.add(
                    models.FacultySubjectAssignment(
                        college_id=college_id,
                        faculty_id=target_user.id,
                        subject_id=subj.id,
                        academic_year_id=ay.id,
                    )
                )

        # Ensure default FacultyPaymentRate exists
        rate = (
            db.query(models.FacultyPaymentRate)
            .filter(models.FacultyPaymentRate.college_id == college_id)
            .first()
        )
        if not rate:
            db.add(
                models.FacultyPaymentRate(
                    college_id=college_id,
                    rate_per_lecture=1500.0,
                    rate_per_hour=1000.0,
                    effective_from=date(2026, 7, 1),
                )
            )

        # 8. Replace un-punched weekly_lectures for target_user with a clean full-day 10:00-16:00 schedule (Mon-Sat)
        existing_lectures = (
            db.query(models.WeeklyLecture)
            .filter(
                models.WeeklyLecture.college_id == college_id,
                models.WeeklyLecture.user_id == target_user.id,
            )
            .all()
        )
        for lec in existing_lectures:
            has_att = (
                db.query(models.LectureAttendanceRecord.id)
                .filter(models.LectureAttendanceRecord.weekly_lecture_id == lec.id)
                .first()
            )
            if has_att:
                lec.is_active = False
            else:
                db.delete(lec)
        db.flush()

        created_count = 0
        for day_idx, rotation in DAY_ROTATIONS.items():
            for slot_idx, (st, et) in enumerate(DAILY_SLOTS):
                subj = subject_list[rotation[slot_idx]]
                room = classroom_list[rotation[slot_idx]]
                lec_type = "Lab" if subj.subject_type == "Lab" else "Theory"
                db.add(
                    models.WeeklyLecture(
                        college_id=college_id,
                        department_id=dept.id,
                        user_id=target_user.id,
                        subject=subj.name,
                        subject_id=subj.id,
                        course_name=course.name,
                        course_id=course.id,
                        academic_year_id=ay.id,
                        classroom_id=room.id,
                        semester=subj.semester,
                        lecture_type=lec_type,
                        day_of_week=day_idx,
                        start_time=st,
                        end_time=et,
                        room=room.room_number,
                        is_active=True,
                        status="scheduled",
                    )
                )
                created_count += 1

        # Add immediate late-night verification lectures so punch-in/out can be tested right now
        extra_verify_slots = [
            (date(2026, 12, 14), 0, time(23, 30), time(23, 59), subject_list[0], classroom_list[0]),
            (date(2026, 12, 15), 1, time(0, 0), time(1, 0), subject_list[1], classroom_list[1]),
        ]
        for ld, dow, st, et, subj, room in extra_verify_slots:
            db.add(
                models.WeeklyLecture(
                    college_id=college_id,
                    department_id=dept.id,
                    user_id=target_user.id,
                    subject=subj.name,
                    subject_id=subj.id,
                    course_name=course.name,
                    course_id=course.id,
                    academic_year_id=ay.id,
                    classroom_id=room.id,
                    semester=subj.semester,
                    lecture_type="Theory",
                    lecture_date=ld,
                    day_of_week=dow,
                    start_time=st,
                    end_time=et,
                    room=room.room_number,
                    is_active=True,
                    status="scheduled",
                )
            )
            created_count += 1

        db.commit()
        print(
            f"[{engine_label}] Seeded {len(subject_list)} subjects, {len(classroom_list)} classrooms, "
            f"and {created_count} full-day (10:00-16:00) lectures (Mon-Sat) for {target_user.email} (id={target_user.id}, role={target_user.role.value})."
        )
    finally:
        db.close()


if __name__ == "__main__":
    seed_for_engine(str(database.engine.url), database.SessionLocal)
