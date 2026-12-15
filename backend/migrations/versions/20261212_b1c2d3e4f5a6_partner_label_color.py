"""цвет подписи партнёра на карте (businesses.label_color) и ссылка на 3D-модель места (places.model_url)

Revision ID: b1c2d3e4f5a6
Revises: c9d0e1f2a3b4
Create Date: 2026-12-12 14:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

revision = 'b1c2d3e4f5a6'
down_revision = 'c9d0e1f2a3b4'
branch_labels = None
depends_on = None

PARTNER_COLORS = ("saffron", "lagoon", "rose", "indigo", "emerald")


def _in(col, values):
    return f"{col} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.add_column('places', sa.Column('model_url', sa.String(length=300), nullable=True))
    op.add_column('businesses', sa.Column('label_color', sa.String(length=10), nullable=True))
    op.create_check_constraint(op.f('businesses_label_color_chk'), 'businesses', "label_color IS NULL OR " + _in('label_color', PARTNER_COLORS))


def downgrade() -> None:
    op.drop_constraint(op.f('businesses_label_color_chk'), 'businesses', type_='check')
    op.drop_column('businesses', 'label_color')
    op.drop_column('places', 'model_url')
