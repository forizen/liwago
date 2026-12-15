"""убрать 3D-модель места (places.model_url): функцию выпилили

Revision ID: d2e3f4a5b6c7
Revises: b1c2d3e4f5a6
Create Date: 2026-12-15 18:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

revision = 'd2e3f4a5b6c7'
down_revision = 'b1c2d3e4f5a6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_column('places', 'model_url')


def downgrade() -> None:
    op.add_column('places', sa.Column('model_url', sa.String(length=300), nullable=True))
