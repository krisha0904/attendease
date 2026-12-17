# AttendEase

AttendEase is a college attendance web app for visiting faculty and staff. It uses a React/TypeScript website and a FastAPI/Python backend.

## What works in this college-project MVP

- Email-verified, college-ID-validated registration for existing colleges, plus email OTP sign-in.
- Face enrollment with local passive liveness checking and administrator approval.
- Daily check-in, break start/end, and check-out; punch-in and punch-out require approved face enrollment and live face verification.
- Separate lecture punch-in/out for recurring timetable entries and approved additional lectures, with live face verification.
- A focused user dashboard with four daily lecture summary cards, weekly teaching-hour totals, a next-lecture card, today's schedule and per-lecture punch controls, and important notification pop-ups.
- A personal monthly attendance tracker with workday totals, recorded late/early/half-day/overtime details, and a lecture-aware calendar that distinguishes attended, missed, upcoming, and unscheduled days.
- Admin-managed weekly timetables and faculty/staff additional-lecture requests with department-scoped approval.
- Each subject is assigned to one faculty member; that faculty can have separate Theory and Practical timetable sessions for the same subject.
- Department-specific GPS geofences for attendance punch verification.
- Visiting faculty and staff accounts, departments, and working shifts.
- A searchable college faculty directory with email and phone links.
- Notifications and downloadable Excel/PDF attendance reports.
- Role-based screens for faculty/staff, HODs, and the college administrator.

Workday attendance and per-lecture attendance are recorded separately. Dashboard hours compare elapsed scheduled lecture time against lecture punch records; future class time is not counted as missed. Lecture punch-in opens 10 minutes before its scheduled start and closes 10 minutes after the start (configurable in Institution Settings); punch-out closes 15 minutes after the scheduled end. Approved additional lectures can also be punched. GPS punch verification checks the configured geofence for the faculty member's assigned department, not the college's campus boundary. Email delivery requires SMTP configuration. Face liveness runs locally with the bundled MiniFASNet ONNX models; the model has not been independently validated for this application's cameras or deployment and this college project is not production-hardened.

## Prerequisites

- Python 3.12
- Node.js LTS and npm
- XAMPP with MySQL/MariaDB
- Windows PowerShell
- An SMTP account for verification emails

## Start the project (Windows PowerShell)

Open XAMPP Control Panel and start **MySQL**. Open `http://localhost/phpmyadmin`, select the **SQL** tab, and create the app database and account (replace the sample password with your own):

```sql
CREATE DATABASE IF NOT EXISTS attendease_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'attendease_app'@'localhost' IDENTIFIED BY 'YOUR_DB_PASSWORD';
CREATE USER IF NOT EXISTS 'attendease_app'@'127.0.0.1' IDENTIFIED BY 'YOUR_DB_PASSWORD';
ALTER USER 'attendease_app'@'localhost' IDENTIFIED BY 'YOUR_DB_PASSWORD';
ALTER USER 'attendease_app'@'127.0.0.1' IDENTIFIED BY 'YOUR_DB_PASSWORD';
GRANT ALL PRIVILEGES ON attendease_db.* TO 'attendease_app'@'localhost';
GRANT ALL PRIVILEGES ON attendease_db.* TO 'attendease_app'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Open two PowerShell windows. In both, start from the project folder containing `backend` and `frontend`.

### 1. Prepare and start the backend

```powershell
Set-Location .\backend
if (-not (Test-Path .\.venv-py312\Scripts\python.exe)) { py -3.12 -m venv .venv-py312 }
.\.venv-py312\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

In `backend\.env`, set `DATABASE_URL` to use the same password from the SQL query:

```text
DATABASE_URL=mysql+pymysql://attendease_app:YOUR_DB_PASSWORD@127.0.0.1:3306/attendease_db?charset=utf8mb4
```

Attendance uses the campus timezone (`Asia/Kolkata` by default). If your campus is elsewhere, set `ATTENDANCE_TIMEZONE` in `backend\.env` to its IANA timezone (for example, `America/New_York`) and restart the backend.

Also set `SECRET_KEY` to a unique random value of at least 32 characters. Generate one with:

```powershell
.\.venv-py312\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
```

For Gmail OTP delivery, set these values in `backend\.env`:

```text
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=your-sender@gmail.com
SMTP_PASSWORD=your-16-character-Google-App-Password
SMTP_FROM=your-sender@gmail.com
```

`SMTP_FROM` is the sender address recipients see in Gmail; if left blank, it uses `SMTP_USERNAME`. To create the SMTP password, enable 2-Step Verification on the sender's Google account, then generate an App Password in Google Account security settings. Use that app-specific password, not the normal Gmail password. Keep it private and only in `backend\.env`; never paste it into source code or chat. Login codes are sent to the registered address and should appear in that account's Gmail inbox on the phone (check Spam if they do not). Generate a unique `BIOMETRIC_ENCRYPTION_KEY` with the Fernet command in `backend\.env.example`; the API will not use a built-in fallback. Liveness inference uses bundled MiniFASNet models locally; no face images are sent to an external liveness service. An optional custom in-process provider can override it with `LIVENESS_PROVIDER`.

If upgrading from a version that used the built-in biometric key, back up the database first. Set a new random `BIOMETRIC_ENCRYPTION_KEY` and temporarily keep the old value in `BIOMETRIC_ENCRYPTION_KEY_PREVIOUS`. Deploy both values, then run `rotate_biometric_key.py --dry-run` followed by `rotate_biometric_key.py` against the intended database. Remove the previous key only after the rotation succeeds and verification works. Do not lose the previous key before rotation; without it, existing templates cannot be decrypted.

For deployments, set `CORS_ORIGINS` to the exact frontend origin(s), comma-separated. The API no longer trusts every Vercel subdomain by default. Only configure `CORS_ORIGIN_REGEX` when a narrowly scoped pattern is required. Docker builds exclude `.env` files and local databases; inject secrets into the container through the deployment platform instead.

The bundled anti-spoof models are from [Silent-Face-Anti-Spoofing ONNX](https://github.com/QingHeYang/Silent-Face-Anti-Spoofing-onnx), based on [MiniVision Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing), and are distributed under Apache-2.0. The license is in `backend\assets\face_models\MINIFASNET-APACHE-2.0-LICENSE.txt`. Validate performance with your camera, lighting, and users before relying on biometric decisions.

Create the database tables:

```powershell
.\.venv-py312\Scripts\python.exe -m alembic upgrade head
```

Provision an administrator from the backend terminal. The bootstrap command
reuses the college when you enter its existing code; it only creates a college
when the code is new. The backend `.env` `DATABASE_URL` determines which
database is updated, so with the Aiven URL configured this provisions the
account directly in Aiven even when the frontend is deployed on Vercel:

```powershell
.\.venv-py312\Scripts\python.exe .\bootstrap_admin.py
```

Enter the existing College ID/code, admin name, username, and password when
prompted. Password characters are intentionally hidden while typing; press
Enter after typing each password prompt. The command generates internal email
and employee-ID values because the linked user record requires them. Run this
only from a trusted machine with the intended database configured; do not put
database credentials or administrator passwords in source code or chat.

Admin portal credentials are stored in the separate `admin_users` table and linked to the corresponding `users` account for role and college/department permissions. Admin usernames are unique across colleges. The bootstrap command creates the first Super Admin in both tables. Existing Super Admin and HOD accounts are linked or provisioned in `admin_users` during `alembic upgrade head`; existing admin credentials are preserved. Admins sign in at `/admin/login` without email OTP. When a Super Admin creates an admin account in **People & setup**, its username and initial password are stored in `admin_users`.

Faculty added through bulk import use email OTP sign-in and do not receive a shared password. The next Alembic migration clears existing imported accounts that use the old shared password and hashes any legacy plaintext passwords. Affected faculty can sign in with OTP and set a personal password from **My Profile > Change Account Password**; leave the current-password field blank for this first setup.

Start the API:

```powershell
.\.venv-py312\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

The API is available at `http://127.0.0.1:8000`; interactive API documentation is at `http://127.0.0.1:8000/docs`.

### 2. Start the website

In the second PowerShell window:

```powershell
Set-Location .\frontend
if (-not (Test-Path .\node_modules)) { & 'C:\Program Files\nodejs\npm.cmd' ci }
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
& 'C:\Program Files\nodejs\npm.cmd' run dev
```

Open the local address printed by Vite (usually `http://localhost:5173`). Staff and faculty use `/user/login` (or `/`), where new users can register. Administrators use the separate `/admin/login` portal and sign in with credentials from `admin_users`; they cannot register from the public user portal. Colleges and their unique IDs must be provisioned by an administrator before users can register; the registration page only lists active colleges. The user selects a college, enters the College ID supplied by its administrator, and receives an email OTP. The permanent user account is created only after the OTP is verified. Sign in with the registered email; the sign-in code is sent to that email, expires in 2–5 minutes based on the college's policy (five minutes by default), and can be resent once per minute. Complete face enrollment and wait for an administrator to approve it before using punch-in or punch-out.

Share the college code only with people who should join the college. Use **People & setup** to create departments and working shifts, and **Courses & Subjects** in the admin portal to add and manage college-specific courses and subjects. Use **Timetable** to assign recurring lectures, and **Approvals** to review face enrollments. Use **Additional lectures** to review extra-class requests. Faculty and staff see their schedule and requests in the user portal. Payments are not included in the user dashboard.

To configure punch verification, open **Departments**, select a department, and choose **Edit Department**. Set its latitude, longitude, allowed radius, and maximum GPS accuracy; repeat for each department. Assign faculty to the correct department. GPS-required punches are blocked until the user's department is assigned and its complete geofence is configured. Apply the schema update with `python -m alembic upgrade head` before deploying this version.

## Validation

From `backend`:

```powershell
.\.venv-py312\Scripts\python.exe -m alembic check
```

From `frontend`:

```powershell
& 'C:\Program Files\nodejs\npm.cmd' run build
& 'C:\Program Files\nodejs\npm.cmd' run lint
```

## Notes

Without a MySQL `DATABASE_URL`, the backend falls back to `backend\attendease_dev.db` (SQLite). Keep that file if you rely on the SQLite fallback, along with `.env` files, the virtual environment, and `frontend\node_modules` when cleaning project files. Do not use this MVP for production attendance enforcement without appropriate security, privacy, accessibility, email verification, backup, and operational reviews.
