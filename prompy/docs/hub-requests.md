# Request a hub

A member who cannot find a fitting hub while choosing one for a prompt can ask for a new
one. Hubs themselves stay managed by staff only (`docs/taxonomy-admin.md`).

## Flow

1. **Member** (creator editor, section "Foundations"): the Hub list ends with
   "+ Request a new hub…", and a link under the list opens the same panel. The panel asks for a
   name (2 to 60 characters) and why it is needed (10 to 500). Picking the option never changes
   the chosen hub, so the member keeps writing and picks the closest hub meanwhile.
2. **API** `POST /api/me/hub-requests` (signed in, verified email, trusted origin, 8 KB body,
   only `name` and `reason`). `GET` returns the caller's own latest 10 requests.
3. **Admin website**, Hubs page, "Requests from members": each waiting request shows the
   requester's handle, the reason and how many members asked for the same name. Buttons:
   *Add this hub* (opens the existing add form with the name filled in), *Mark accepted*, and
   *Decline* (a note is required; the member sees it).
4. **Member** sees the result under "Your requests" in the same panel (waiting, accepted,
   declined, with the note).

Accepting only marks the request. A request never creates a hub by itself.

## Limits

- 3 waiting requests per member (database trigger) and 5 new requests in 24 hours.
- The same name twice while waiting from the same member: refused (unique index on the lower-cased
  name). Two members may ask for the same name; the admin sees the count.
- A name that is already a hub (any capitals) is refused.

## Database (migration `20261226000000_hub_requests`)

- Table `hub_request`, enum `hub_request_status` (`open`, `accepted`, `declined`).
- CHECKs: name and reason lengths and trimming, note length, `handled_at` set only when decided.
- Trigger `hub_request_guard` (insert): tidies the name, sets the repeat key, only `open`, refuses an
  existing hub name, enforces 3 open per member under an advisory lock.
- Trigger `hub_request_frozen` (update): a decided request cannot change, and name, reason and
  requester never change.
- View `admin_hub_request_queue` and function `prompy_admin_resolve_hub_request(actor, id, status,
  note, expected)` for the admin role: admins only, stale-checked, audited as `hub_request.resolve`.
  See `docs/admin-database.md`.

## Not included

- No email to the member when a request is decided.
- Requests are not shown to reviewers (the Hubs page needs `taxonomy.manage`: admin or superadmin).
