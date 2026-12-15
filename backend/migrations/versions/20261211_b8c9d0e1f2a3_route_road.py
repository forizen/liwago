"""route road geometry, leg modes (sand/road) and track points

Revision ID: b8c9d0e1f2a3
Revises: e5f6a7b8c9d0
Create Date: 2026-12-11

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = 'b8c9d0e1f2a3'
down_revision = 'e5f6a7b8c9d0'
branch_labels = None
depends_on = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')


def upgrade() -> None:
    op.add_column('routes', sa.Column('road', JSON, nullable=True))
    op.add_column('route_stops', sa.Column('leg_mode', sa.String(length=5), nullable=True))
    op.add_column('route_stops', sa.Column('leg_via', JSON, nullable=True))
    op.create_check_constraint(op.f('route_stops_leg_mode_chk'), 'route_stops', "leg_mode IS NULL OR leg_mode IN ('road', 'sand')")


def downgrade() -> None:
    op.drop_constraint(op.f('route_stops_leg_mode_chk'), 'route_stops', type_='check')
    op.drop_column('route_stops', 'leg_via')
    op.drop_column('route_stops', 'leg_mode')
    op.drop_column('routes', 'road')
