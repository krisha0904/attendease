import hmac
import re
from getpass import getpass
import sys
from uuid import uuid4

import models
from database import SessionLocal
from password_service import hash_password


def read_password(prompt: str) -> str:
    if sys.platform != "win32":
        return getpass(prompt)

    import msvcrt

    sys.stdout.write(prompt)
    sys.stdout.flush()
    characters = []
    while True:
        character = msvcrt.getwch()
        if character in ("\r", "\n"):
            sys.stdout.write("\n")
            sys.stdout.flush()
            return "".join(characters)
        if character == "\003":
            raise KeyboardInterrupt
        if character in ("\x00", "\xe0"):
            msvcrt.getwch()
            continue
        if character == "\b":
            if characters:
                characters.pop()
                sys.stdout.write("\b \b")
                sys.stdout.flush()
            continue
        if ord(character) >= 32:
            characters.append(character)
            sys.stdout.write("*")
            sys.stdout.flush()


def main() -> None:
    college_code = input("College ID/code: ").strip().upper()
    admin_name = input("Admin name: ").strip()
    admin_username = input("Administrator username (unique across colleges): ").strip().lower()
    password = read_password("Admin password (input masked with *; minimum 12 characters): ")
    password_confirmation = read_password("Confirm admin password (input masked with *): ")

    if not all((college_code, admin_name, admin_username, password)):
        raise ValueError("All values are required.")
    if not re.fullmatch(r"[a-z0-9._-]{3,150}", admin_username):
        raise ValueError("Username must contain 3-150 letters, numbers, dots, underscores, or hyphens.")
    if len(password) < 12:
        raise ValueError("Password must contain at least 12 characters.")
    if len(password) > 128:
        raise ValueError("Password must not exceed 128 characters.")
    if not hmac.compare_digest(password, password_confirmation):
        raise ValueError("Passwords do not match.")

    with SessionLocal() as db:
        college = db.query(models.College).filter(models.College.code == college_code).first()
        if college is None:
            raise ValueError(f"No college found with ID/code {college_code}.")
        if db.query(models.User.id).filter(models.User.username == admin_username).first():
            raise ValueError("That administrator username is already in use.")
        if db.query(models.AdminUser.id).filter(models.AdminUser.username == admin_username).first():
            raise ValueError("That administrator username is already in use.")

        password_hash = hash_password(password)
        internal_id = uuid4().hex
        admin = models.User(
            college_id=college.id,
            employee_id=f"ADM-{internal_id[:12].upper()}",
            full_name=admin_name,
            email=f"admin-{internal_id}@admin.invalid",
            username=admin_username,
            password_hash=password_hash,
            role=models.UserRole.SUPER_ADMIN,
            is_active=True,
        )
        db.add(admin)
        db.flush()
        db.add(
            models.AdminUser(
                college_id=college.id,
                user_id=admin.id,
                username=admin_username,
                password_hash=password_hash,
                full_name=admin_name,
                is_active=True,
            )
        )
        db.commit()
        print(f"Created the administrator for {college.name} ({college.code}).")
        print(f"Admin username: {admin_username}")


if __name__ == "__main__":
    main()
