/** Plain-words names for the actions staff and the system write to the audit log. Unknown names show as they are. */
const ACTIONS: Record<string, string> = {
  "review.approve": "Approved a prompt version",
  "review.request_changes": "Sent a version back to its author",
  "review.reject": "Rejected a prompt version",
  "moderation.archive": "Took a prompt down",
  "moderation.restore": "Restored a prompt",
  "revision.body_view": "Opened a prompt's full text",
  "search.reindex": "Re-indexed search",
  "search.retry_failed": "Retried failed search jobs",
  "search.run_now": "Ran the search index queue now",
  "staff.invite": "Invited someone to the staff",
  "staff.reissue_invite": "Sent a new staff invite",
  "staff.set_role": "Changed a staff role",
  "staff.remove": "Removed someone from the staff",
  "staff.disable": "Switched a staff login off",
  "staff.enable": "Switched a staff login on",
  "staff.revoke_sessions": "Signed a staff member out everywhere",
  "staff.bootstrap": "Created the superadmin login",
  "audit.export": "Exported the audit log",
  "analytics.export": "Read analytics totals for a CSV",
  "entitlement.revoke": "Revoked a buyer's access to a paid prompt",
  "report.resolve": "Resolved a report",
  "report.bulk_dismiss": "Dismissed a reporter's open reports",
  "revision.test_record": "Recorded a prompt test",
  "user.view": "Opened a user's page",
  "user.ban": "Banned a member",
  "user.unban": "Unbanned a member",
  "user.sign_out": "Signed a member out everywhere",
  "user.set_official": "Changed the official mark on an account",
};

export const actionLabel = (action: string): string => ACTIONS[action] ?? action;
export const KNOWN_ACTIONS: readonly string[] = Object.keys(ACTIONS);

const EVENTS: Record<string, string> = {
  password_failed: "Wrong password or unknown login",
  password_ok: "Password accepted",
  code_sent: "Code emailed",
  code_failed: "Wrong or expired code",
  sign_in: "Signed in",
  locked: "Login locked",
  rate_limited: "Too many attempts",
  sign_out: "Signed out",
  session_refused: "Session refused",
  invite_issued: "Invite issued",
  invite_accepted: "Invite accepted",
  reset_requested: "Password reset requested",
  reset_done: "Password reset done",
  step_up_ok: "Code confirmed for a risky action",
  step_up_failed: "Wrong code for a risky action",
};
export const eventLabel = (type: string): string => EVENTS[type] ?? type;
export const EVENT_TYPES: readonly string[] = Object.keys(EVENTS);
