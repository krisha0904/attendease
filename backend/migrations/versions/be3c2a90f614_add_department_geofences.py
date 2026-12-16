"""Add per-department attendance geofences."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "be3c2a90f614"
down_revision: Union[str, None] = "d9f0a2b7c641"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_columns = {column["name"] for column in sa.inspect(bind).get_columns("departments")}
    columns = (
        ("latitude", sa.Float()),
        ("longitude", sa.Float()),
        ("geofence_radius", sa.Float()),
        ("min_gps_accuracy", sa.Float()),
    )
    for name, column_type in columns:
        if name not in existing_columns:
            op.add_column("departments", sa.Column(name, column_type, nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    existing_columns = {column["name"] for column in sa.inspect(bind).get_columns("departments")}
    for name in ("min_gps_accuracy", "geofence_radius", "longitude", "latitude"):
        if name in existing_columns:
            op.drop_column("departments", name)
