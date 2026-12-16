"""Use a ten-minute symmetric lecture punch-in grace period by default."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c8420f3a7d91"
down_revision: Union[str, None] = "be3c2a90f614"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "attendance_policies" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("attendance_policies")}
    if "lecture_punch_in_window_minutes" in columns:
        bind.execute(
            sa.text(
                "UPDATE attendance_policies "
                "SET lecture_punch_in_window_minutes = 10 "
                "WHERE lecture_punch_in_window_minutes = 15"
            )
        )


def downgrade() -> None:
    pass
