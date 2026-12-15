"""друзья, аватарки, комментарии с голосами, галерея и подробности мест, секретные места, заметки к остановкам

Revision ID: e5f6a7b8c9d0
Revises: a7c1d2e3f4b5
Create Date: 2026-12-10 20:25:22.256316
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'e5f6a7b8c9d0'
down_revision = 'a7c1d2e3f4b5'
branch_labels = None
depends_on = None

MAP_ICONS = ("fort", "tower", "dune", "oasis", "beach", "museum", "mosque", "camels", "cafe", "market", "park")
ACCESS_STATUSES = ("open", "seasonal", "restricted", "closed")
KINDS = ("receipt_approved", "receipt_rejected", "checkin_approved", "checkin_rejected", "route_starred", "route_hidden",
         "coupon_redeemed", "xp_adjusted", "reward_granted")
NEW_KINDS = ("avatar_approved", "avatar_rejected", "friend_request", "friend_accepted", "comment_reply", "comment_hidden")


def _in(col, values):
    return f"{col} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    op.create_table('comments',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('target_type', sa.String(length=8), nullable=False),
    sa.Column('target_id', sa.Uuid(), nullable=False),
    sa.Column('parent_id', sa.Uuid(), nullable=True),
    sa.Column('depth', sa.SmallInteger(), nullable=False),
    sa.Column('author_id', sa.Uuid(), nullable=True),
    sa.Column('body', sa.Text(), nullable=True),
    sa.Column('score', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=8), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('edited_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("status IN ('visible', 'hidden', 'deleted')", name=op.f('comments_status_chk')),
    sa.CheckConstraint("target_type IN ('place', 'route')", name=op.f('comments_target_type_chk')),
    sa.CheckConstraint('depth BETWEEN 0 AND 5', name=op.f('comments_depth_chk')),
    sa.ForeignKeyConstraint(['author_id'], ['profiles.id'], name=op.f('comments_author_id_fkey'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['parent_id'], ['comments.id'], name=op.f('comments_parent_id_fkey'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('comments_pkey'))
    )
    op.create_index(op.f('comments_author_id_created_at_idx'), 'comments', ['author_id', 'created_at'], unique=False)
    op.create_index(op.f('comments_parent_id_idx'), 'comments', ['parent_id'], unique=False)
    op.create_index(op.f('comments_target_type_target_id_created_at_idx'), 'comments', ['target_type', 'target_id', 'created_at'], unique=False)
    op.create_table('friendships',
    sa.Column('user_a', sa.Uuid(), nullable=False),
    sa.Column('user_b', sa.Uuid(), nullable=False),
    sa.Column('requested_by', sa.Uuid(), nullable=False),
    sa.Column('status', sa.String(length=8), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("status IN ('pending', 'accepted')", name=op.f('friendships_status_chk')),
    sa.CheckConstraint('user_a < user_b', name=op.f('friendships_ordered_chk')),
    sa.ForeignKeyConstraint(['user_a'], ['profiles.id'], name=op.f('friendships_user_a_fkey'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_b'], ['profiles.id'], name=op.f('friendships_user_b_fkey'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_a', 'user_b', name=op.f('friendships_pkey'))
    )
    op.create_index(op.f('friendships_user_b_status_idx'), 'friendships', ['user_b', 'status'], unique=False)
    op.create_table('place_photos',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('place_id', sa.Uuid(), nullable=False),
    sa.Column('url', sa.Text(), nullable=False),
    sa.Column('credit', sa.String(length=200), nullable=True),
    sa.Column('position', sa.SmallInteger(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['place_id'], ['places.id'], name=op.f('place_photos_place_id_fkey'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('place_photos_pkey'))
    )
    op.create_index(op.f('place_photos_place_id_position_idx'), 'place_photos', ['place_id', 'position'], unique=False)
    op.create_table('comment_votes',
    sa.Column('comment_id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('value', sa.SmallInteger(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('value IN (-1, 1)', name=op.f('comment_votes_value_chk')),
    sa.ForeignKeyConstraint(['comment_id'], ['comments.id'], name=op.f('comment_votes_comment_id_fkey'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['profiles.id'], name=op.f('comment_votes_user_id_fkey'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('comment_id', 'user_id', name=op.f('comment_votes_pkey'))
    )
    op.create_index(op.f('comment_votes_user_id_idx'), 'comment_votes', ['user_id'], unique=False)
    op.add_column('places', sa.Column('required_xp', sa.Integer(), server_default='0', nullable=False))
    op.add_column('places', sa.Column('map_icon', sa.String(length=10), nullable=True))
    op.add_column('places', sa.Column('is_featured', sa.Boolean(), server_default=sa.text('false'), nullable=False))
    op.add_column('places', sa.Column('access_status', sa.String(length=10), server_default='open', nullable=False))
    op.add_column('places', sa.Column('access_note_en', sa.String(length=300), nullable=True))
    op.add_column('places', sa.Column('visit_duration_min', sa.SmallInteger(), nullable=True))
    op.add_column('places', sa.Column('opening_hours', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column('places', sa.Column('how_to_get_en', sa.Text(), nullable=True))
    op.add_column('places', sa.Column('best_time_en', sa.String(length=300), nullable=True))
    # Существующим местам — пустой список; дефолт потом снимаем (его задаёт приложение, как у остальных JSON-полей).
    op.add_column('places', sa.Column('facilities', postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False))
    op.alter_column('places', 'facilities', server_default=None)
    op.add_column('profiles', sa.Column('avatar_url', sa.Text(), nullable=True))
    op.add_column('profiles', sa.Column('avatar_pending_path', sa.Text(), nullable=True))
    op.add_column('profiles', sa.Column('avatar_pending_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('profiles', sa.Column('friend_code', sa.String(length=6), nullable=True))
    op.create_unique_constraint(op.f('profiles_friend_code_key'), 'profiles', ['friend_code'])
    op.add_column('route_stops', sa.Column('note_en', sa.String(length=500), nullable=True))
    op.add_column('routes', sa.Column('cover_image_url', sa.Text(), nullable=True))
    op.add_column('routes', sa.Column('distance_km', sa.Float(), nullable=True))

    # CHECK-ограничения автогенерация не видит — вручную, как в моделях.
    op.create_check_constraint(op.f('places_map_icon_chk'), 'places', "map_icon IS NULL OR " + _in('map_icon', MAP_ICONS))
    op.create_check_constraint(op.f('places_access_status_chk'), 'places', _in('access_status', ACCESS_STATUSES))
    op.create_check_constraint(op.f('places_visit_duration_chk'), 'places', 'visit_duration_min IS NULL OR visit_duration_min BETWEEN 5 AND 1440')
    op.create_check_constraint(op.f('places_required_xp_chk'), 'places', 'required_xp >= 0')
    op.drop_constraint(op.f('reports_target_type_chk'), 'reports', type_='check')
    op.create_check_constraint(op.f('reports_target_type_chk'), 'reports', _in('target_type', ('route', 'place', 'comment')))
    op.drop_constraint(op.f('notifications_kind_chk'), 'notifications', type_='check')
    op.create_check_constraint(op.f('notifications_kind_chk'), 'notifications', _in('kind', KINDS + NEW_KINDS))


def downgrade() -> None:
    op.execute("DELETE FROM notifications WHERE " + _in('kind', NEW_KINDS))
    op.drop_constraint(op.f('notifications_kind_chk'), 'notifications', type_='check')
    op.create_check_constraint(op.f('notifications_kind_chk'), 'notifications', _in('kind', KINDS))
    op.execute("DELETE FROM reports WHERE target_type = 'comment'")
    op.drop_constraint(op.f('reports_target_type_chk'), 'reports', type_='check')
    op.create_check_constraint(op.f('reports_target_type_chk'), 'reports', _in('target_type', ('route', 'place')))
    for name in ('map_icon', 'access_status', 'visit_duration', 'required_xp'):
        op.drop_constraint(op.f(f'places_{name}_chk'), 'places', type_='check')
    op.drop_column('routes', 'distance_km')
    op.drop_column('routes', 'cover_image_url')
    op.drop_column('route_stops', 'note_en')
    op.drop_constraint(op.f('profiles_friend_code_key'), 'profiles', type_='unique')
    op.drop_column('profiles', 'friend_code')
    op.drop_column('profiles', 'avatar_pending_at')
    op.drop_column('profiles', 'avatar_pending_path')
    op.drop_column('profiles', 'avatar_url')
    op.drop_column('places', 'facilities')
    op.drop_column('places', 'best_time_en')
    op.drop_column('places', 'how_to_get_en')
    op.drop_column('places', 'opening_hours')
    op.drop_column('places', 'visit_duration_min')
    op.drop_column('places', 'access_note_en')
    op.drop_column('places', 'access_status')
    op.drop_column('places', 'is_featured')
    op.drop_column('places', 'map_icon')
    op.drop_column('places', 'required_xp')
    op.drop_index(op.f('comment_votes_user_id_idx'), table_name='comment_votes')
    op.drop_table('comment_votes')
    op.drop_index(op.f('place_photos_place_id_position_idx'), table_name='place_photos')
    op.drop_table('place_photos')
    op.drop_index(op.f('friendships_user_b_status_idx'), table_name='friendships')
    op.drop_table('friendships')
    op.drop_index(op.f('comments_target_type_target_id_created_at_idx'), table_name='comments')
    op.drop_index(op.f('comments_parent_id_idx'), table_name='comments')
    op.drop_index(op.f('comments_author_id_created_at_idx'), table_name='comments')
    op.drop_table('comments')
