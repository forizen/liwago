-- Сгенерировано из app/models.py — не редактировать вручную.
-- Таблицы в схеме app: она не открыта в Supabase Data API (PostgREST),
-- поэтому anon-ключ из фронтенда не может читать/писать их напрямую. Доступ — только через FastAPI.
CREATE SCHEMA IF NOT EXISTS app;
SET search_path TO app;

CREATE TABLE audit_log (
	id UUID NOT NULL, 
	actor_id UUID, 
	actor_name VARCHAR(80), 
	action VARCHAR(40) NOT NULL, 
	target_type VARCHAR(20) NOT NULL, 
	target_id VARCHAR(64), 
	data JSONB NOT NULL, 
	ip VARCHAR(45), 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT audit_log_pkey PRIMARY KEY (id)
);

CREATE INDEX audit_log_target_type_target_id_idx ON audit_log (target_type, target_id);
CREATE INDEX audit_log_actor_id_created_at_idx ON audit_log (actor_id, created_at);
CREATE INDEX audit_log_created_at_idx ON audit_log (created_at);
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

CREATE TABLE challenges (
	id UUID NOT NULL, 
	code VARCHAR(60) NOT NULL, 
	title_en VARCHAR(120) NOT NULL, 
	title_ar VARCHAR(120), 
	description_en TEXT, 
	requirements JSONB NOT NULL, 
	xp_reward INTEGER NOT NULL, 
	stamp_image_url TEXT, 
	starts_at TIMESTAMP WITH TIME ZONE, 
	ends_at TIMESTAMP WITH TIME ZONE, 
	is_active BOOLEAN NOT NULL, 
	CONSTRAINT challenges_pkey PRIMARY KEY (id), 
	CONSTRAINT challenges_code_key UNIQUE (code)
);

ALTER TABLE challenges ENABLE ROW LEVEL SECURITY;

CREATE TABLE deleted_accounts (
	user_id UUID NOT NULL, 
	deleted_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT deleted_accounts_pkey PRIMARY KEY (user_id)
);

ALTER TABLE deleted_accounts ENABLE ROW LEVEL SECURITY;

CREATE TABLE places (
	id UUID NOT NULL, 
	slug VARCHAR(80) NOT NULL, 
	name_en VARCHAR(120) NOT NULL, 
	name_ar VARCHAR(120), 
	description_en TEXT, 
	description_ar TEXT, 
	category VARCHAR(20) NOT NULL, 
	lat FLOAT NOT NULL, 
	lng FLOAT NOT NULL, 
	rarity VARCHAR(12) NOT NULL, 
	size VARCHAR(5) NOT NULL, 
	checkin_radius_m INTEGER, 
	requires_4x4 BOOLEAN NOT NULL, 
	safety_note_en TEXT, 
	price_level SMALLINT, 
	cover_image_url TEXT, 
	stamp_image_url TEXT, 
	hide_photos_until_visit BOOLEAN NOT NULL, 
	required_xp INTEGER DEFAULT '0' NOT NULL, 
	xp_reward INTEGER, 
	map_icon VARCHAR(10), 
	is_featured BOOLEAN DEFAULT false NOT NULL, 
	access_status VARCHAR(10) DEFAULT 'open' NOT NULL, 
	access_note_en VARCHAR(300), 
	visit_duration_min SMALLINT, 
	opening_hours JSONB, 
	how_to_get_en TEXT, 
	best_time_en VARCHAR(300), 
	facilities JSONB NOT NULL, 
	qr_secret_hash BYTEA, 
	status VARCHAR(12) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT places_pkey PRIMARY KEY (id), 
	CONSTRAINT places_category_chk CHECK (category IN ('attraction', 'viewpoint', 'camping', 'cafe', 'restaurant', 'workshop', 'shop', 'activity', 'heritage')), 
	CONSTRAINT places_rarity_chk CHECK (rarity IN ('common', 'rare', 'legendary')), 
	CONSTRAINT places_status_chk CHECK (status IN ('draft', 'published', 'archived')), 
	CONSTRAINT places_size_chk CHECK (size IN ('small', 'large')), 
	CONSTRAINT places_radius_chk CHECK (checkin_radius_m IS NULL OR checkin_radius_m BETWEEN 30 AND 5000), 
	CONSTRAINT places_in_uae_chk CHECK (lat BETWEEN 22 AND 27 AND lng BETWEEN 51 AND 57), 
	CONSTRAINT places_price_level_chk CHECK (price_level IS NULL OR price_level BETWEEN 1 AND 4), 
	CONSTRAINT places_map_icon_chk CHECK (map_icon IS NULL OR map_icon IN ('fort', 'tower', 'dune', 'oasis', 'beach', 'museum', 'mosque', 'camels', 'cafe', 'market', 'park')), 
	CONSTRAINT places_access_status_chk CHECK (access_status IN ('open', 'seasonal', 'restricted', 'closed')), 
	CONSTRAINT places_visit_duration_chk CHECK (visit_duration_min IS NULL OR visit_duration_min BETWEEN 5 AND 1440), 
	CONSTRAINT places_required_xp_chk CHECK (required_xp >= 0), 
	CONSTRAINT places_xp_reward_chk CHECK (xp_reward IS NULL OR xp_reward BETWEEN 0 AND 100000), 
	CONSTRAINT places_slug_key UNIQUE (slug)
);

ALTER TABLE places ENABLE ROW LEVEL SECURITY;

CREATE TABLE profiles (
	id UUID NOT NULL, 
	display_name VARCHAR(40) NOT NULL, 
	locale VARCHAR(2) NOT NULL, 
	home_country VARCHAR(2), 
	offers_opt_in BOOLEAN NOT NULL, 
	consent_version VARCHAR(20), 
	consented_at TIMESTAMP WITH TIME ZONE, 
	avatar_url TEXT, 
	avatar_pending_path TEXT, 
	avatar_pending_at TIMESTAMP WITH TIME ZONE, 
	friend_code VARCHAR(6), 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT profiles_pkey PRIMARY KEY (id), 
	CONSTRAINT profiles_locale_chk CHECK (locale IN ('en', 'ar')), 
	CONSTRAINT profiles_friend_code_key UNIQUE (friend_code)
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE seasons (
	id UUID NOT NULL, 
	code VARCHAR(20) NOT NULL, 
	name_en VARCHAR(80) NOT NULL, 
	starts_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	ends_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	festival_starts_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	festival_ends_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT seasons_pkey PRIMARY KEY (id), 
	CONSTRAINT seasons_dates_chk CHECK (starts_at <= festival_starts_at AND festival_starts_at < festival_ends_at AND festival_ends_at < ends_at), 
	CONSTRAINT seasons_code_key UNIQUE (code)
);

ALTER TABLE seasons ENABLE ROW LEVEL SECURITY;

CREATE TABLE announcements (
	id UUID NOT NULL, 
	title_en VARCHAR(120) NOT NULL, 
	title_ar VARCHAR(120), 
	body_en TEXT, 
	body_ar TEXT, 
	link_url TEXT, 
	starts_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	ends_at TIMESTAMP WITH TIME ZONE, 
	created_by UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT announcements_pkey PRIMARY KEY (id), 
	CONSTRAINT announcements_dates_chk CHECK (ends_at IS NULL OR starts_at < ends_at), 
	CONSTRAINT announcements_created_by_fkey FOREIGN KEY(created_by) REFERENCES profiles (id) ON DELETE SET NULL
);

ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;

CREATE TABLE bans (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	reason VARCHAR(500) NOT NULL, 
	banned_by UUID, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE, 
	lifted_at TIMESTAMP WITH TIME ZONE, 
	lifted_by UUID, 
	CONSTRAINT bans_pkey PRIMARY KEY (id), 
	CONSTRAINT bans_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE, 
	CONSTRAINT bans_banned_by_fkey FOREIGN KEY(banned_by) REFERENCES profiles (id) ON DELETE SET NULL, 
	CONSTRAINT bans_lifted_by_fkey FOREIGN KEY(lifted_by) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX bans_one_open_per_user ON bans (user_id) WHERE lifted_at IS NULL;
CREATE INDEX bans_user_id_lifted_at_idx ON bans (user_id, lifted_at);
ALTER TABLE bans ENABLE ROW LEVEL SECURITY;

CREATE TABLE businesses (
	id UUID NOT NULL, 
	place_id UUID NOT NULL, 
	trn VARCHAR(15), 
	receipt_names JSONB NOT NULL, 
	phone VARCHAR(20), 
	whatsapp VARCHAR(20), 
	opening_hours JSONB, 
	label_color VARCHAR(10), 
	is_pickup_point BOOLEAN NOT NULL, 
	allow_gps_checkin BOOLEAN NOT NULL, 
	xp_per_aed FLOAT, 
	status VARCHAR(12) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT businesses_pkey PRIMARY KEY (id), 
	CONSTRAINT businesses_status_chk CHECK (status IN ('active', 'suspended')), 
	CONSTRAINT businesses_label_color_chk CHECK (label_color IS NULL OR label_color IN ('saffron', 'lagoon', 'rose', 'indigo', 'emerald')), 
	CONSTRAINT businesses_place_id_key UNIQUE (place_id), 
	CONSTRAINT businesses_place_id_fkey FOREIGN KEY(place_id) REFERENCES places (id) ON DELETE RESTRICT, 
	CONSTRAINT businesses_trn_key UNIQUE (trn)
);

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;

CREATE TABLE challenge_completions (
	user_id UUID NOT NULL, 
	challenge_id UUID NOT NULL, 
	xp_year VARCHAR(4) NOT NULL, 
	completed_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT challenge_completions_pkey PRIMARY KEY (user_id, challenge_id, xp_year), 
	CONSTRAINT challenge_completions_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE, 
	CONSTRAINT challenge_completions_challenge_id_fkey FOREIGN KEY(challenge_id) REFERENCES challenges (id) ON DELETE CASCADE
);

ALTER TABLE challenge_completions ENABLE ROW LEVEL SECURITY;

CREATE TABLE checkins (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	place_id UUID NOT NULL, 
	method VARCHAR(4) NOT NULL, 
	lat FLOAT NOT NULL, 
	lng FLOAT NOT NULL, 
	accuracy_m INTEGER NOT NULL, 
	distance_m INTEGER NOT NULL, 
	visit_date DATE NOT NULL, 
	recorded_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	photo_path TEXT, 
	flags JSONB NOT NULL, 
	status VARCHAR(16) NOT NULL, 
	xp_awarded INTEGER NOT NULL, 
	review_reason VARCHAR(32), 
	reviewed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT checkins_pkey PRIMARY KEY (id), 
	CONSTRAINT checkins_user_id_place_id_visit_date_key UNIQUE (user_id, place_id, visit_date), 
	CONSTRAINT checkins_method_chk CHECK (method IN ('gps', 'qr')), 
	CONSTRAINT checkins_status_chk CHECK (status IN ('accepted', 'pending_review', 'rejected')), 
	CONSTRAINT checkins_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE, 
	CONSTRAINT checkins_place_id_fkey FOREIGN KEY(place_id) REFERENCES places (id) ON DELETE RESTRICT
);

CREATE INDEX checkins_user_id_created_at_idx ON checkins (user_id, created_at);
CREATE INDEX checkins_place_id_idx ON checkins (place_id);
CREATE INDEX checkins_user_id_recorded_at_idx ON checkins (user_id, recorded_at);
ALTER TABLE checkins ENABLE ROW LEVEL SECURITY;

CREATE TABLE comments (
	id UUID NOT NULL, 
	target_type VARCHAR(8) NOT NULL, 
	target_id UUID NOT NULL, 
	parent_id UUID, 
	depth SMALLINT NOT NULL, 
	author_id UUID, 
	body TEXT, 
	score INTEGER NOT NULL, 
	status VARCHAR(8) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	edited_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT comments_pkey PRIMARY KEY (id), 
	CONSTRAINT comments_target_type_chk CHECK (target_type IN ('place', 'route')), 
	CONSTRAINT comments_status_chk CHECK (status IN ('visible', 'hidden', 'deleted')), 
	CONSTRAINT comments_depth_chk CHECK (depth BETWEEN 0 AND 5), 
	CONSTRAINT comments_parent_id_fkey FOREIGN KEY(parent_id) REFERENCES comments (id) ON DELETE CASCADE, 
	CONSTRAINT comments_author_id_fkey FOREIGN KEY(author_id) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX comments_target_type_target_id_created_at_idx ON comments (target_type, target_id, created_at);
CREATE INDEX comments_author_id_created_at_idx ON comments (author_id, created_at);
CREATE INDEX comments_parent_id_idx ON comments (parent_id);
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;

CREATE TABLE friendships (
	user_a UUID NOT NULL, 
	user_b UUID NOT NULL, 
	requested_by UUID NOT NULL, 
	status VARCHAR(8) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	accepted_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT friendships_pkey PRIMARY KEY (user_a, user_b), 
	CONSTRAINT friendships_ordered_chk CHECK (user_a < user_b), 
	CONSTRAINT friendships_status_chk CHECK (status IN ('pending', 'accepted')), 
	CONSTRAINT friendships_user_a_fkey FOREIGN KEY(user_a) REFERENCES profiles (id) ON DELETE CASCADE, 
	CONSTRAINT friendships_user_b_fkey FOREIGN KEY(user_b) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX friendships_user_b_status_idx ON friendships (user_b, status);
ALTER TABLE friendships ENABLE ROW LEVEL SECURITY;

CREATE TABLE notifications (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	kind VARCHAR(32) NOT NULL, 
	ref_id UUID, 
	data JSONB NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	read_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT notifications_pkey PRIMARY KEY (id), 
	CONSTRAINT notifications_kind_chk CHECK (kind IN ('receipt_approved', 'receipt_rejected', 'checkin_approved', 'checkin_rejected', 'route_starred', 'route_hidden', 'coupon_redeemed', 'xp_adjusted', 'reward_granted', 'avatar_approved', 'avatar_rejected', 'friend_request', 'friend_accepted', 'comment_reply', 'comment_hidden')), 
	CONSTRAINT notifications_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX notifications_user_id_created_at_idx ON notifications (user_id, created_at);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE TABLE place_photos (
	id UUID NOT NULL, 
	place_id UUID NOT NULL, 
	url TEXT NOT NULL, 
	credit VARCHAR(200), 
	position SMALLINT NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT place_photos_pkey PRIMARY KEY (id), 
	CONSTRAINT place_photos_place_id_fkey FOREIGN KEY(place_id) REFERENCES places (id) ON DELETE CASCADE
);

CREATE INDEX place_photos_place_id_position_idx ON place_photos (place_id, position);
ALTER TABLE place_photos ENABLE ROW LEVEL SECURITY;

CREATE TABLE place_stars (
	user_id UUID NOT NULL, 
	place_id UUID NOT NULL, 
	period VARCHAR(8) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT place_stars_pkey PRIMARY KEY (user_id, place_id, period), 
	CONSTRAINT place_stars_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE, 
	CONSTRAINT place_stars_place_id_fkey FOREIGN KEY(place_id) REFERENCES places (id) ON DELETE CASCADE
);

CREATE INDEX place_stars_period_place_id_idx ON place_stars (period, place_id);
ALTER TABLE place_stars ENABLE ROW LEVEL SECURITY;

CREATE TABLE receipt_attempts (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT receipt_attempts_pkey PRIMARY KEY (id), 
	CONSTRAINT receipt_attempts_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX receipt_attempts_user_id_created_at_idx ON receipt_attempts (user_id, created_at);
ALTER TABLE receipt_attempts ENABLE ROW LEVEL SECURITY;

CREATE TABLE reports (
	id UUID NOT NULL, 
	reporter_id UUID, 
	target_type VARCHAR(10) NOT NULL, 
	target_id UUID NOT NULL, 
	reason VARCHAR(20) NOT NULL, 
	comment VARCHAR(500), 
	status VARCHAR(12) NOT NULL, 
	resolved_by UUID, 
	resolved_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT reports_pkey PRIMARY KEY (id), 
	CONSTRAINT reports_reporter_id_target_type_target_id_key UNIQUE (reporter_id, target_type, target_id), 
	CONSTRAINT reports_target_type_chk CHECK (target_type IN ('route', 'place', 'comment')), 
	CONSTRAINT reports_reason_chk CHECK (reason IN ('spam', 'inappropriate', 'wrong_location', 'closed', 'unsafe', 'other')), 
	CONSTRAINT reports_status_chk CHECK (status IN ('open', 'action_taken', 'dismissed')), 
	CONSTRAINT reports_reporter_id_fkey FOREIGN KEY(reporter_id) REFERENCES profiles (id) ON DELETE SET NULL, 
	CONSTRAINT reports_resolved_by_fkey FOREIGN KEY(resolved_by) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX reports_status_created_at_idx ON reports (status, created_at);
CREATE INDEX reports_target_type_target_id_idx ON reports (target_type, target_id);
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;

CREATE TABLE routes (
	id UUID NOT NULL, 
	author_id UUID, 
	is_official BOOLEAN NOT NULL, 
	title_en VARCHAR(120) NOT NULL, 
	title_ar VARCHAR(120), 
	description_en TEXT, 
	difficulty VARCHAR(10) NOT NULL, 
	requires_4x4 BOOLEAN NOT NULL, 
	estimated_duration_min INTEGER, 
	cover_image_url TEXT, 
	distance_km FLOAT, 
	road JSONB, 
	status VARCHAR(16) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT routes_pkey PRIMARY KEY (id), 
	CONSTRAINT routes_difficulty_chk CHECK (difficulty IN ('easy', 'moderate', 'hard', 'expert')), 
	CONSTRAINT routes_status_chk CHECK (status IN ('draft', 'pending_review', 'published', 'rejected', 'archived')), 
	CONSTRAINT routes_author_id_fkey FOREIGN KEY(author_id) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX routes_author_id_idx ON routes (author_id);
ALTER TABLE routes ENABLE ROW LEVEL SECURITY;

CREATE TABLE staff_members (
	user_id UUID NOT NULL, 
	role VARCHAR(10) NOT NULL, 
	name VARCHAR(80) NOT NULL, 
	telegram_id BIGINT, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT staff_members_pkey PRIMARY KEY (user_id), 
	CONSTRAINT staff_members_role_chk CHECK (role IN ('admin')), 
	CONSTRAINT staff_members_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

ALTER TABLE staff_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE xp_events (
	id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	reason VARCHAR(32) NOT NULL, 
	source_id UUID NOT NULL, 
	xp_year VARCHAR(4) NOT NULL, 
	amount INTEGER NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT xp_events_pkey PRIMARY KEY (id), 
	CONSTRAINT xp_events_user_id_reason_source_id_xp_year_key UNIQUE (user_id, reason, source_id, xp_year), 
	CONSTRAINT xp_events_reason_chk CHECK (reason IN ('place_first_visit', 'place_qr_bonus', 'business_first_purchase', 'return_purchase', 'purchase', 'challenge_completed', 'admin_adjustment')), 
	CONSTRAINT xp_events_amount_chk CHECK (amount <> 0 AND (amount > 0 OR reason = 'admin_adjustment')), 
	CONSTRAINT xp_events_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX xp_events_user_id_xp_year_idx ON xp_events (user_id, xp_year);
CREATE INDEX xp_events_user_id_created_at_idx ON xp_events (user_id, created_at);
ALTER TABLE xp_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE business_content (
	id UUID NOT NULL, 
	business_id UUID NOT NULL, 
	kind VARCHAR(12) NOT NULL, 
	description_en TEXT, 
	description_ar TEXT, 
	image_path TEXT, 
	status VARCHAR(10) NOT NULL, 
	reject_reason VARCHAR(300), 
	submitted_by UUID, 
	reviewed_by UUID, 
	reviewed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT business_content_pkey PRIMARY KEY (id), 
	CONSTRAINT business_content_kind_chk CHECK (kind IN ('photo', 'description')), 
	CONSTRAINT business_content_status_chk CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')), 
	CONSTRAINT business_content_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	CONSTRAINT business_content_submitted_by_fkey FOREIGN KEY(submitted_by) REFERENCES profiles (id) ON DELETE SET NULL, 
	CONSTRAINT business_content_reviewed_by_fkey FOREIGN KEY(reviewed_by) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX business_content_status_created_at_idx ON business_content (status, created_at);
CREATE INDEX business_content_business_id_created_at_idx ON business_content (business_id, created_at);
ALTER TABLE business_content ENABLE ROW LEVEL SECURITY;

CREATE TABLE business_events (
	id UUID NOT NULL, 
	business_id UUID NOT NULL, 
	kind VARCHAR(24) NOT NULL, 
	actor_id UUID, 
	data JSONB NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT business_events_pkey PRIMARY KEY (id), 
	CONSTRAINT business_events_kind_chk CHECK (kind IN ('coupon_redeemed', 'discount_applied', 'profile_updated', 'tiers_updated', 'member_joined', 'member_removed', 'member_role_changed', 'content_submitted', 'content_approved', 'content_rejected')), 
	CONSTRAINT business_events_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	CONSTRAINT business_events_actor_id_fkey FOREIGN KEY(actor_id) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX business_events_business_id_created_at_idx ON business_events (business_id, created_at);
ALTER TABLE business_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE business_invites (
	id UUID NOT NULL, 
	business_id UUID NOT NULL, 
	code_hash BYTEA NOT NULL, 
	role VARCHAR(8) NOT NULL, 
	created_by UUID, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	used_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT business_invites_pkey PRIMARY KEY (id), 
	CONSTRAINT business_invites_role_chk CHECK (role IN ('owner', 'cashier')), 
	CONSTRAINT business_invites_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	CONSTRAINT business_invites_code_hash_key UNIQUE (code_hash), 
	CONSTRAINT business_invites_created_by_fkey FOREIGN KEY(created_by) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX business_invites_business_id_idx ON business_invites (business_id);
ALTER TABLE business_invites ENABLE ROW LEVEL SECURITY;

CREATE TABLE business_members (
	business_id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	role VARCHAR(8) DEFAULT 'owner' NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT business_members_pkey PRIMARY KEY (business_id, user_id), 
	CONSTRAINT business_members_role_chk CHECK (role IN ('owner', 'cashier')), 
	CONSTRAINT business_members_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	CONSTRAINT business_members_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX business_members_user_id_idx ON business_members (user_id);
ALTER TABLE business_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE comment_votes (
	comment_id UUID NOT NULL, 
	user_id UUID NOT NULL, 
	value SMALLINT NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT comment_votes_pkey PRIMARY KEY (comment_id, user_id), 
	CONSTRAINT comment_votes_value_chk CHECK (value IN (-1, 1)), 
	CONSTRAINT comment_votes_comment_id_fkey FOREIGN KEY(comment_id) REFERENCES comments (id) ON DELETE CASCADE, 
	CONSTRAINT comment_votes_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX comment_votes_user_id_idx ON comment_votes (user_id);
ALTER TABLE comment_votes ENABLE ROW LEVEL SECURITY;

CREATE TABLE discount_tiers (
	id UUID NOT NULL, 
	business_id UUID NOT NULL, 
	min_xp INTEGER NOT NULL, 
	percent SMALLINT NOT NULL, 
	title_en VARCHAR(120), 
	CONSTRAINT discount_tiers_pkey PRIMARY KEY (id), 
	CONSTRAINT discount_tiers_business_id_min_xp_key UNIQUE (business_id, min_xp), 
	CONSTRAINT discount_tiers_percent_chk CHECK (percent BETWEEN 1 AND 50), 
	CONSTRAINT discount_tiers_min_xp_chk CHECK (min_xp > 0), 
	CONSTRAINT discount_tiers_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

ALTER TABLE discount_tiers ENABLE ROW LEVEL SECURITY;

CREATE TABLE discount_uses (
	id UUID NOT NULL, 
	business_id UUID NOT NULL, 
	customer_id UUID, 
	actor_id UUID, 
	percent SMALLINT NOT NULL, 
	bill_fils INTEGER, 
	discount_fils INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT discount_uses_pkey PRIMARY KEY (id), 
	CONSTRAINT discount_uses_percent_chk CHECK (percent BETWEEN 1 AND 50), 
	CONSTRAINT discount_uses_bill_chk CHECK (bill_fils IS NULL OR bill_fils > 0), 
	CONSTRAINT discount_uses_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	CONSTRAINT discount_uses_customer_id_fkey FOREIGN KEY(customer_id) REFERENCES profiles (id) ON DELETE SET NULL, 
	CONSTRAINT discount_uses_actor_id_fkey FOREIGN KEY(actor_id) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX discount_uses_business_id_created_at_idx ON discount_uses (business_id, created_at);
CREATE INDEX discount_uses_customer_id_business_id_created_at_idx ON discount_uses (customer_id, business_id, created_at);
ALTER TABLE discount_uses ENABLE ROW LEVEL SECURITY;

CREATE TABLE receipts (
	id UUID NOT NULL, 
	user_id UUID, 
	business_id UUID, 
	status VARCHAR(16) NOT NULL, 
	review_reason VARCHAR(40), 
	receipt_number VARCHAR(64), 
	receipt_key VARCHAR(64), 
	receipt_digits VARCHAR(64), 
	amount_fils INTEGER NOT NULL, 
	purchased_at TIMESTAMP WITH TIME ZONE, 
	merchant_name VARCHAR(200), 
	items JSONB NOT NULL, 
	image_sha256 BYTEA NOT NULL, 
	image_path TEXT, 
	extractor VARCHAR(40) NOT NULL, 
	discovery_source VARCHAR(16), 
	xp_awarded INTEGER NOT NULL, 
	reviewed_by UUID, 
	reviewed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT receipts_pkey PRIMARY KEY (id), 
	CONSTRAINT receipts_business_id_receipt_key_key UNIQUE (business_id, receipt_key), 
	CONSTRAINT receipts_status_chk CHECK (status IN ('verified', 'pending_review', 'rejected')), 
	CONSTRAINT receipts_amount_chk CHECK (amount_fils > 0), 
	CONSTRAINT receipts_discovery_source_chk CHECK (discovery_source IS NULL OR discovery_source IN ('app_map', 'app_route', 'app_ranking', 'app_reward', 'already_knew', 'walk_in', 'other')), 
	CONSTRAINT receipts_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE SET NULL, 
	CONSTRAINT receipts_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE RESTRICT, 
	CONSTRAINT receipts_image_sha256_key UNIQUE (image_sha256), 
	CONSTRAINT receipts_reviewed_by_fkey FOREIGN KEY(reviewed_by) REFERENCES profiles (id) ON DELETE SET NULL
);

CREATE INDEX receipts_business_id_receipt_digits_idx ON receipts (business_id, receipt_digits);
CREATE INDEX receipts_business_id_purchased_at_idx ON receipts (business_id, purchased_at);
CREATE INDEX receipts_user_id_created_at_idx ON receipts (user_id, created_at);
ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;

CREATE TABLE rewards (
	id UUID NOT NULL, 
	code VARCHAR(60) NOT NULL, 
	kind VARCHAR(10) NOT NULL, 
	title_en VARCHAR(120) NOT NULL, 
	title_ar VARCHAR(120), 
	description_en TEXT, 
	image_url TEXT, 
	rarity VARCHAR(12) NOT NULL, 
	business_id UUID, 
	unlock_challenge_id UUID, 
	min_xp INTEGER NOT NULL, 
	total_supply INTEGER, 
	issued_count INTEGER NOT NULL, 
	is_numbered BOOLEAN NOT NULL, 
	claimable_from TIMESTAMP WITH TIME ZONE, 
	claimable_until TIMESTAMP WITH TIME ZONE, 
	redeemable_from TIMESTAMP WITH TIME ZONE, 
	redeemable_until TIMESTAMP WITH TIME ZONE, 
	status VARCHAR(10) NOT NULL, 
	CONSTRAINT rewards_pkey PRIMARY KEY (id), 
	CONSTRAINT rewards_kind_chk CHECK (kind IN ('sticker', 'coupon', 'digital')), 
	CONSTRAINT rewards_status_chk CHECK (status IN ('draft', 'active', 'archived')), 
	CONSTRAINT rewards_supply_chk CHECK (total_supply IS NULL OR issued_count <= total_supply), 
	CONSTRAINT rewards_coupon_business_chk CHECK (kind <> 'coupon' OR business_id IS NOT NULL), 
	CONSTRAINT rewards_min_xp_chk CHECK (min_xp >= 0), 
	CONSTRAINT rewards_code_key UNIQUE (code), 
	CONSTRAINT rewards_business_id_fkey FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	CONSTRAINT rewards_unlock_challenge_id_fkey FOREIGN KEY(unlock_challenge_id) REFERENCES challenges (id) ON DELETE RESTRICT
);

ALTER TABLE rewards ENABLE ROW LEVEL SECURITY;

CREATE TABLE route_stars (
	user_id UUID NOT NULL, 
	route_id UUID NOT NULL, 
	period VARCHAR(8) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	CONSTRAINT route_stars_pkey PRIMARY KEY (user_id, route_id, period), 
	CONSTRAINT route_stars_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE CASCADE, 
	CONSTRAINT route_stars_route_id_fkey FOREIGN KEY(route_id) REFERENCES routes (id) ON DELETE CASCADE
);

CREATE INDEX route_stars_period_route_id_idx ON route_stars (period, route_id);
ALTER TABLE route_stars ENABLE ROW LEVEL SECURITY;

CREATE TABLE route_stops (
	route_id UUID NOT NULL, 
	position SMALLINT NOT NULL, 
	place_id UUID NOT NULL, 
	note_en VARCHAR(500), 
	leg_mode VARCHAR(5), 
	leg_via JSONB, 
	CONSTRAINT route_stops_pkey PRIMARY KEY (route_id, position), 
	CONSTRAINT route_stops_route_id_place_id_key UNIQUE (route_id, place_id), 
	CONSTRAINT route_stops_position_chk CHECK (position BETWEEN 1 AND 30), 
	CONSTRAINT route_stops_leg_mode_chk CHECK (leg_mode IS NULL OR leg_mode IN ('road', 'sand')), 
	CONSTRAINT route_stops_route_id_fkey FOREIGN KEY(route_id) REFERENCES routes (id) ON DELETE CASCADE, 
	CONSTRAINT route_stops_place_id_fkey FOREIGN KEY(place_id) REFERENCES places (id) ON DELETE RESTRICT
);

CREATE INDEX route_stops_place_id_idx ON route_stops (place_id);
ALTER TABLE route_stops ENABLE ROW LEVEL SECURITY;

CREATE TABLE user_rewards (
	id UUID NOT NULL, 
	user_id UUID, 
	reward_id UUID NOT NULL, 
	serial_no INTEGER, 
	status VARCHAR(10) NOT NULL, 
	claimed_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	redeemed_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT user_rewards_pkey PRIMARY KEY (id), 
	CONSTRAINT user_rewards_user_id_reward_id_key UNIQUE (user_id, reward_id), 
	CONSTRAINT user_rewards_reward_id_serial_no_key UNIQUE (reward_id, serial_no), 
	CONSTRAINT user_rewards_status_chk CHECK (status IN ('claimed', 'redeemed')), 
	CONSTRAINT user_rewards_user_id_fkey FOREIGN KEY(user_id) REFERENCES profiles (id) ON DELETE SET NULL, 
	CONSTRAINT user_rewards_reward_id_fkey FOREIGN KEY(reward_id) REFERENCES rewards (id) ON DELETE RESTRICT
);

ALTER TABLE user_rewards ENABLE ROW LEVEL SECURITY;

