// Friends, profile photos and comments (backend v1.1). All of it needs a verified account
// (signed in with Google / Apple); reading comments does not.

export interface PersonRef {
  id: string;
  name: string;
  avatarUrl?: string;
}

export interface Friend extends PersonRef {
  level: number;
  xp: number;
  placesVisited: number;
  since?: string;
}

export interface FriendRequests {
  incoming: Friend[];
  outgoing: Friend[];
}

export interface FriendCode {
  code: string;              // LIWA-7K2QMD
  shareUrl: string;          // opens /friends/add?code=…
}

export interface FriendPassport extends PersonRef {
  xp: number;
  level: number;
  placesVisited: number;
  stampPlaceIds: string[];   // places whose stamp they have (no dates: those stay private)
}

export type CommentSort = 'top' | 'new';

export interface PlaceComment {
  id: string;
  parentId: string | null;
  depth: number;             // 0–5; the list comes in thread order, a reply right after its parent
  removed: boolean;          // deleted by its author or hidden by a moderator: no body, no author
  body: string;
  author?: PersonRef & { visited: boolean };
  score: number;
  /** Separate counts when the server sends them (older servers send the score alone). */
  upvotes?: number;
  downvotes?: number;
  repliesCount: number;
  createdAt: string;
  editedAt?: string;
  mine?: { vote: -1 | 0 | 1; isAuthor: boolean; canEdit: boolean };
}

/** What a vote returns: the new score, your vote, and the separate counts when the server sends them. */
export interface CommentVoteResult {
  score: number;
  vote: -1 | 0 | 1;
  upvotes?: number;
  downvotes?: number;
}

/** Why a social action was refused, from the backend's error code. */
export type SocialProblem =
  | 'not_verified' | 'locked' | 'daily_limit' | 'rate_limited' | 'too_long' | 'too_deep' | 'edit_closed'
  | 'own_vote' | 'code_not_found' | 'self' | 'already_friends' | 'already_requested' | 'friend_limit'
  | 'too_many_pending' | 'not_image' | 'too_large' | CommentRejection | 'other';

/**
 * Why the comment filter turned a comment away (422 COMMENT_REJECTED, details.reason): a link, contact
 * details, insults, an ad, shouting in capitals, the same text again. 'rejected' is a reason we don't know yet.
 */
export type CommentRejection =
  | 'rejected_link' | 'rejected_contact' | 'rejected_abuse' | 'rejected_spam' | 'rejected_caps' | 'rejected_repeat' | 'rejected';
