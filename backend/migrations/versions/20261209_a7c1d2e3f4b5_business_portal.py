"""бизнес-кабинет: роли сотрудников, приглашения, история событий, применённые скидки, заявки на фото/описание

Revision ID: a7c1d2e3f4b5
Revises: b422c481ae59
Create Date: 2026-12-09 10:00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'a7c1d2e3f4b5'
down_revision = 'b422c481ae59'
branch_labels = None
depends_on = None

NEW_TABLES = ("business_invites", "business_events", "discount_uses", "business_content")
EVENT_KINDS = ("coupon_redeemed", "discount_applied", "profile_updated", "tiers_updated", "member_joined",
               "member_removed", "member_role_changed", "content_submitted", "content_approved", "content_rejected")


def _in(col, values):
    return f"{col} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    with op.batch_alter_table('business_members') as b:
        b.add_column(sa.Column('role', sa.String(length=8), server_default='owner', nullable=False))
        b.create_check_constraint(op.f('business_members_role_chk'), _in('role', ('owner', 'cashier')))

    op.create_table('business_invites',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('business_id', sa.Uuid(), nullable=False),
    sa.Column('code_hash', sa.LargeBinary(length=32), nullable=False),
    sa.Column('role', sa.String(length=8), nullable=False),
    sa.Column('created_by', sa.Uuid(), nullable=True),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint(_in('role', ('owner', 'cashier')), name=op.f('business_invites_role_chk')),
    sa.ForeignKeyConstraint(['business_id'], ['businesses.id'], name=op.f('business_invites_business_id_fkey'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['created_by'], ['profiles.id'], name=op.f('business_invites_created_by_fkey'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('business_invites_pkey')),
    sa.UniqueConstraint('code_hash', name=op.f('business_invites_code_hash_key'))
    )
    op.create_index(op.f('business_invites_business_id_idx'), 'business_invites', ['business_id'], unique=False)

    op.create_table('business_events',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('business_id', sa.Uuid(), nullable=False),
    sa.Column('kind', sa.String(length=24), nullable=False),
    sa.Column('actor_id', sa.Uuid(), nullable=True),
    sa.Column('data', sa.JSON().with_variant(postgresql.JSONB(), 'postgresql'), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint(_in('kind', EVENT_KINDS), name=op.f('business_events_kind_chk')),
    sa.ForeignKeyConstraint(['actor_id'], ['profiles.id'], name=op.f('business_events_actor_id_fkey'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['business_id'], ['businesses.id'], name=op.f('business_events_business_id_fkey'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('business_events_pkey'))
    )
    op.create_index(op.f('business_events_business_id_created_at_idx'), 'business_events', ['business_id', 'created_at'], unique=False)

    op.create_table('discount_uses',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('business_id', sa.Uuid(), nullable=False),
    sa.Column('customer_id', sa.Uuid(), nullable=True),
    sa.Column('actor_id', sa.Uuid(), nullable=True),
    sa.Column('percent', sa.SmallInteger(), nullable=False),
    sa.Column('bill_fils', sa.Integer(), nullable=True),
    sa.Column('discount_fils', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('percent BETWEEN 1 AND 50', name=op.f('discount_uses_percent_chk')),
    sa.CheckConstraint('bill_fils IS NULL OR bill_fils > 0', name=op.f('discount_uses_bill_chk')),
    sa.ForeignKeyConstraint(['actor_id'], ['profiles.id'], name=op.f('discount_uses_actor_id_fkey'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['business_id'], ['businesses.id'], name=op.f('discount_uses_business_id_fkey'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['customer_id'], ['profiles.id'], name=op.f('discount_uses_customer_id_fkey'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('discount_uses_pkey'))
    )
    op.create_index(op.f('discount_uses_business_id_created_at_idx'), 'discount_uses', ['business_id', 'created_at'], unique=False)
    op.create_index(op.f('discount_uses_customer_id_business_id_created_at_idx'), 'discount_uses', ['customer_id', 'business_id', 'created_at'], unique=False)

    op.create_table('business_content',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('business_id', sa.Uuid(), nullable=False),
    sa.Column('kind', sa.String(length=12), nullable=False),
    sa.Column('description_en', sa.Text(), nullable=True),
    sa.Column('description_ar', sa.Text(), nullable=True),
    sa.Column('image_path', sa.Text(), nullable=True),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('reject_reason', sa.String(length=300), nullable=True),
    sa.Column('submitted_by', sa.Uuid(), nullable=True),
    sa.Column('reviewed_by', sa.Uuid(), nullable=True),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint(_in('kind', ('photo', 'description')), name=op.f('business_content_kind_chk')),
    sa.CheckConstraint(_in('status', ('pending', 'approved', 'rejected', 'withdrawn')), name=op.f('business_content_status_chk')),
    sa.ForeignKeyConstraint(['business_id'], ['businesses.id'], name=op.f('business_content_business_id_fkey'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['reviewed_by'], ['profiles.id'], name=op.f('business_content_reviewed_by_fkey'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['submitted_by'], ['profiles.id'], name=op.f('business_content_submitted_by_fkey'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('business_content_pkey'))
    )
    op.create_index(op.f('business_content_business_id_created_at_idx'), 'business_content', ['business_id', 'created_at'], unique=False)
    op.create_index(op.f('business_content_status_created_at_idx'), 'business_content', ['status', 'created_at'], unique=False)

    for t in NEW_TABLES:  # как у остальных таблиц: доступ только через FastAPI
        op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    for t in reversed(NEW_TABLES):
        op.drop_table(t)
    with op.batch_alter_table('business_members') as b:
        b.drop_constraint(op.f('business_members_role_chk'), type_='check')
        b.drop_column('role')
