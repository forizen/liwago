"""per-place XP override

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Create Date: 2026-12-11

"""
import sqlalchemy as sa
from alembic import op

revision = 'c9d0e1f2a3b4'
down_revision = 'b8c9d0e1f2a3'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('places', sa.Column('xp_reward', sa.Integer(), nullable=True))
    op.create_check_constraint(op.f('places_xp_reward_chk'), 'places', "xp_reward IS NULL OR xp_reward BETWEEN 0 AND 100000")


def downgrade() -> None:
    op.drop_constraint(op.f('places_xp_reward_chk'), 'places', type_='check')
    op.drop_column('places', 'xp_reward')
