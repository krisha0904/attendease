"""Add per-department attendance geofences."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "be3c2a90f614"
down_revision: Union[str, None] = "d9f0a2b7c641"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("departments", sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column("departments", sa.Column("longitude", sa.Float(), nullable=True))
    op.add_column("departments", sa.Column("geofence_radius", sa.Float(), nullable=True))
    op.add_column("departments", sa.Column("min_gps_accuracy", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("departments", "min_gps_accuracy")
    op.drop_column("departments", "geofence_radius")
    op.drop_column("departments", "longitude")
    op.drop_column("departments", "latitude")
