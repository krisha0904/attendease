"""Remove shared faculty credentials and hash any legacy plaintext passwords."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from password_service import hash_password, verify_password


revision: str = "7e4c91b3a206"
down_revision: Union[str, None] = "c8420f3a7d91"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    connection = op.get_bind()
    rows = connection.execute(
        sa.text("SELECT id, password_hash FROM users WHERE password_hash IS NOT NULL")
    ).mappings().all()
    for row in rows:
        stored_hash = row["password_hash"]
        if (
            stored_hash == "Faculty@123"
            or verify_password("Faculty@123", stored_hash)
        ):
            connection.execute(
                sa.text("UPDATE users SET password_hash = NULL WHERE id = :user_id"),
                {"user_id": row["id"]},
            )
        elif not stored_hash.startswith("pbkdf2_sha256$"):
            connection.execute(
                sa.text("UPDATE users SET password_hash = :password_hash WHERE id = :user_id"),
                {"user_id": row["id"], "password_hash": hash_password(stored_hash)},
            )

    admin_rows = connection.execute(
        sa.text("SELECT user_id, password_hash FROM admin_users WHERE password_hash IS NOT NULL")
    ).mappings().all()
    for row in admin_rows:
        stored_hash = row["password_hash"]
        if not stored_hash.startswith("pbkdf2_sha256$"):
            connection.execute(
                sa.text("UPDATE admin_users SET password_hash = :password_hash WHERE user_id = :user_id"),
                {"user_id": row["user_id"], "password_hash": hash_password(stored_hash)},
            )


def downgrade() -> None:
    pass
