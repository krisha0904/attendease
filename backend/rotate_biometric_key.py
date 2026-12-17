import argparse
import os

import face_service
import models
from database import SessionLocal


def rotate_templates(dry_run: bool = False) -> int:
    active_key = os.getenv("BIOMETRIC_ENCRYPTION_KEY", "").strip()
    previous_key = os.getenv("BIOMETRIC_ENCRYPTION_KEY_PREVIOUS", "").strip()
    if not active_key or not previous_key:
        raise RuntimeError(
            "Set both BIOMETRIC_ENCRYPTION_KEY and BIOMETRIC_ENCRYPTION_KEY_PREVIOUS before rotating templates."
        )
    if active_key == previous_key:
        raise RuntimeError("The active and previous biometric keys must be different.")

    db = SessionLocal()
    try:
        templates = (
            db.query(models.BiometricTemplate)
            .filter(models.BiometricTemplate.face_embedding.isnot(None))
            .all()
        )
        for template in templates:
            embedding = face_service.decrypt_embedding(template.face_embedding)
            if not dry_run:
                template.face_embedding = face_service.encrypt_embedding(embedding)
        if dry_run:
            db.rollback()
        else:
            db.commit()
        return len(templates)
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Re-encrypt biometric templates with the active key.")
    parser.add_argument("--dry-run", action="store_true", help="Validate templates without writing changes.")
    args = parser.parse_args()
    count = rotate_templates(dry_run=args.dry_run)
    action = "Validated" if args.dry_run else "Re-encrypted"
    print(f"{action} {count} biometric template(s).")


if __name__ == "__main__":
    main()
