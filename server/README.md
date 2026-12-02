# TaleTrade API

TaleTrade's **own REST API** (Node + Express + Firebase Admin). It serves book details, meetup
locations and the community **Feed**, and is the only thing allowed to write the `listings`
collection. The mobile app calls it with the signed-in user's Firebase ID token.

## Why an API of our own?

Before this API the app talked straight to Google Books (with the key shipped inside the APK) and
read Firestore directly. That meets "uses an API" but not "has its own API". The design below
makes TaleTrade's API the product surface and treats Google Books as just one upstream data source.

| Requirement / weakness | What the API does |
|------------------------|-------------------|
| Own API for **book details** | `GET /v1/books/:id` returns TaleTrade's normalised `Book` (not Google's raw `volumeInfo`) **plus our own data**: how many readers own it, how many listings are available, and the meetup spots where it can be picked up. |
| Own API for **location** | `GET /v1/spots` and `GET /v1/spots/:id` serve our curated meetup spots with server-computed distance (`lat`/`lng` in, `distanceKm` out) and live listing counts, so it is *our* geodata and logic, not MapTiler's. (MapTiler remains only the tile renderer on the Map tab.) |
| Third-party key in the APK | The Google Books key lives only on the server. The Feed never needs it on the device. |
| Third-party outage / quota | Book lookups are cached (10 min TTL) and fall back to the title/author/thumbnail we already store in `bookOwners`, so details still render when Google is down. Only a book we have never seen returns `502`. |
| Business rules in the client | Rules live server-side and are enforced for everyone: you can only list a book that is in *your* library, max 3 meetup places, curated spots must be real and active, valid statuses/conditions, 280-char notes, one listing per user per book. Firestore rules forbid client writes to `listings`. |
| Consistency with existing features | Listings are tied to `Users/{uid}/myBooks`. Removing a book hides its listing immediately: the API drops listings whose book left the library and cleans them up lazily. Deleting an account removes all of its listings first (`DELETE /v1/me/listings`). |
| Abuse / cost | Rate limits per user (120 a minute) and per IP address (1200 a minute; set `TRUST_PROXY` behind a proxy), 10 KB body limit, strict input validation, consistent JSON errors. |

### Suggested next steps (not implemented)

1. Move Home/Search/Genre calls (`bookService.ts`) behind `GET /v1/books/search` so *every* book
   lookup uses our API and the Google key can be removed from the app entirely.
2. Persist a `bookCache` collection so cache survives restarts and multiple instances.
3. Replace the in-memory rate limiter with a shared store (Redis) if the API is scaled out.
4. Add a push-notification hook (FCM, see `BACKLOG.md`) when a listing becomes `reserved`.
5. Publish an OpenAPI file generated from the validators.

## Deploy

Hosting on the DCISM server: [DEPLOY.md](DEPLOY.md).

## Run it

```powershell
cd server
npm install
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\path\to\serviceAccount.json'   # outside the repo
$env:GOOGLE_BOOKS_API_KEY = 'your_key'
npm start                                                                  # http://localhost:3000
```

Android emulator: the app reaches your PC at `http://10.0.2.2:3000`, so put this in the app's
root `.env` and restart Metro with `--reset-cache`:

```
TALETRADE_API_URL=http://10.0.2.2:3000
```

Physical device: use your PC's LAN IP, or `adb reverse tcp:3000 tcp:3000` and `http://localhost:3000`.
Release builds block cleartext HTTP, so deploy the API behind HTTPS (e.g. Cloud Run, Render) and use
that URL for release APKs.

Tests (no Firebase or network needed — an in-memory store is injected):

```powershell
npm test   # from the repository root; the server suite lives in server/__tests__
```

## Conventions

- Base path `/v1`. Everything except `GET /health` needs `Authorization: Bearer <Firebase ID token>`.
- Errors are always `{ "error": { "code": "snake_case", "message": "…" } }`.
- Timestamps are epoch milliseconds. Distances are kilometres (`distanceKm`), only present when
  `lat` and `lng` are sent (both or neither; otherwise `400`).
- Listing ids are `{ownerUid}_{bookId}`, so a user has at most one listing per book.

## Endpoints

### Locations

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/spots?lat&lng&type` | Active meetup spots with `listingCount` (available listings) and `distanceKm`; nearest first when coordinates are sent, otherwise A–Z. `type`: `mall`, `library`, `bookstore`, `cafe`, `campus`, `other`. |
| `GET` | `/v1/spots/:id?lat&lng` | One spot plus the visible listings available there (`spot`, `listingCount`, `listings[]`). `404 spot_not_found`. |

### Books

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/books/:id?lat&lng` | `{ book, community: { ownerCount, listingCount, availableCount }, availableAt: [spot + listingCount], myListing }`. `book.source` is `google-books` or `taletrade` (fallback). `404 book_not_found`, `502 book_provider_unavailable`. |

### Place names and readers

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/places/reverse?lat&lng` | `{ name, address, city }` for a pinned coordinate (`city` may be `null`) (MapTiler upstream, key server-side, cached). Needs `MAPTILER_API_KEY`; `503` if unset, `404` if nothing is there. |
| `GET` | `/v1/users/:id/listings` | A reader's visible listings, newest first. |

### Availability

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/hidden-owners` | `{ ids }`: book owners who are suspended or inactive (never the caller). The map uses it, because it reads owners straight from Firestore. |
| `GET` | `/v1/availability` | Every owned book (editions grouped by title + first author) with its owners and each owner's meetup places (preferred spots, listing spots and pins). Search/Home badges and Book Detail both use it, so they agree. Reads all libraries; paginate or precompute before scaling up. |

### Feed and listings

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v1/feed?filter&lat&lng&radiusKm&limit&cursor` | Visible (available/reserved) listings, newest first. Your own are included and flagged `isMine`. `filter`: `all` (default), `available`, `nearby` (needs coordinates; `radiusKm` 1–50, default 10), `wishlist` (other readers' listings of books on your wishlist). `limit` 1–50 (default 20). Returns `{ items, nextCursor }`; pass `nextCursor` back unchanged as `cursor`. It is an opaque string (`<updatedAt>_<listingId>`), so listings saved in the same millisecond are not skipped; a bare number from older app versions is still accepted. |
| `GET` | `/v1/me/listings` | Your listings (all statuses) and `summary { listed, available, reserved }`. |
| `GET` | `/v1/me/books` | Your library, each book with `listing: { id, status } \| null` (powers the "List a book" picker). |
| `POST` | `/v1/listings` | Create. Body: `bookId`, `condition` (`like_new`/`good`/`fair`/`well_loved`), `exchange[]` (`trade`/`lend`/`give_away`), `spotIds[]` and/or `customSpots[]` (`{ name, lat, lng }`, pinned on the map; 1–3 places in total), optional `availableTimes` (≤ 80), `note` (≤ 280), `status`. `201` with the feed item. Errors: `400`, `404 book_not_in_library`, `409 listing_exists`. |
| `PATCH` | `/v1/listings/:id` | Owner only. Any subset of the create fields except `bookId`; `403` for other users. |
| `DELETE` | `/v1/listings/:id` | Owner only; idempotent for your own ids. `204`. |
| `DELETE` | `/v1/me/listings` | Removes all of your listings, hidden ones included (used by Delete account). `204`. |

A **feed item**:

```json
{
  "id": "uid_dune", "status": "available", "condition": "good", "exchange": ["trade", "lend"],
  "availableTimes": "Weekends", "note": "", "createdAt": 1764000000000, "updatedAt": 1764000000000,
  "isMine": false, "wishlisted": true,
  "owner": { "id": "uid", "username": "Maria", "photoURL": null },
  "book": { "id": "dune", "title": "Dune", "author": "Frank Herbert", "authors": ["Frank Herbert"], "thumbnail": "https://…" },
  "spots": [{ "id": "ayala-center-cebu", "name": "Ayala Center Cebu", "type": "mall", "distanceKm": 1.2, "…": "…" }],
  "nearestDistanceKm": 1.2
}
```

Hidden (`unavailable`) listings never appear in the community feed but stay in `/v1/me/listings`.

### Messaging

The app writes messages straight to Firestore (see `firestore.rules`). The API handles what a client must not do.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/chats/:chatId/notify` | Body `{ messageId }`. Sends a push (sender's name, up to 120 characters of the stored text) to the other participant's devices. Sender only, messages under 5 minutes old, once per message; nothing is sent if either reader has blocked the other. `200 { delivered }`; `403`, `404 message_not_found`, `503 push_unavailable` (demo mode). |
| `DELETE` | `/v1/me/chats` | Deletes the caller's chats, for both participants, and their push tokens (used by Delete account). Reported chats are kept for review. Needs a sign-in from the last 5 minutes. `204`; `403 recent_login_required`; `503 chats_unavailable` (demo mode). |

Push uses Firebase Cloud Messaging through the same service account. Tokens are read from `Users/{uid}/fcmTokens`, and ones FCM reports as dead are removed. Sent notifications are recorded in `Chats/{chatId}/notified`, which only this API can access.

## Admin dashboard

A web page served by this API at **`/admin`** (`http://localhost:3000/admin` locally) for handling reports.

| Page | What an admin can do |
|------|----------------------|
| Overview | Open reports by reason, oldest open report, counts of users, suspensions, listings, chats and blocks |
| Reports | Review a report with both profiles, block status, report history and the conversation; dismiss, mark actioned, suspend, reopen |
| Users | Search; see a user's reports, blocks, listings and admin history; suspend or restore |
| Listings | See every listing and remove one |
| Blocks | Most-blocked users and all blocks (view only) |
| Activity | Log of admin changes and of opened conversations |

**Set up**

1. Publish `firestore.rules` (suspension is enforced there).
2. Create `server/.env` (ignored by git) with the sign-in you want, using a password of at least 8 characters:

   ```
   ADMIN_EMAIL=you@example.com
   ADMIN_PASSWORD=choose-a-long-password
   ```

3. Run the real API (`npm start`; demo mode has no dashboard sign-in), open `/admin` and sign in.

This sign-in is separate from app accounts. Sessions last 8 hours and end when the server restarts; 10 attempts per address are allowed every 15 minutes. Serve the dashboard over HTTPS, with a strong password, when it is not on your own computer.

**Inactive accounts.** After 180 days without use (the latest of sign-up, sign-in and token refresh) an account shows as *Inactive*, can be filtered on the Users page, and it and its listings are hidden from other readers in the Feed, profiles, spots, book details, availability and the map. The owner still sees them, and they reappear when the owner returns. Nothing is stored, changed or deleted, and no warning is sent. The length is `INACTIVE_AFTER_DAYS` in `src/inactivity.js`.

**Suspending** disables sign-in, revokes sessions (this API rejects their tokens at once), writes `Suspended/{uid}` so the rules block new messages, reports and changes to their profile, books and owner entries (deleting stays allowed), and hides their listings and them from owner lists. Restoring does not re-show the listings.

Endpoints are under `/v1/admin`. `POST /login` (`email`, `password`) returns a session token that every other endpoint needs as a bearer token (`401` otherwise); `POST /logout` ends it. Every change needs a `note`, saved in `AdminActions`.

| Method | Path |
|--------|------|
| `GET` | `/me`, `/overview`, `/reports?status`, `/reports/:id`, `/users`, `/users/:id`, `/listings`, `/blocks`, `/activity` |
| `POST` | `/reports/:id/resolve` (`outcome`: `actioned` or `dismissed`, optional `suspend`), `/reports/:id/reopen`, `/users/:id/suspend`, `/users/:id/unsuspend`, `/listings/:id/remove` |

## Suggested meetup spots

Readers suggest places from Settings in the app; an admin reviews them on the dashboard's **Suggestions** page, can correct the details, then approves or declines with a reason the reader sees. Approving adds an active `meetupSpots` document. The app lists it at once; this API's spot cache catches up within a minute.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/v1/spot-suggestions` | `name` (3–60), `type`, `lat`, `lng`, `city`, optional `address`, `openHours`, `note`. `201`; `409` `spot_exists`, `suggestion_exists`, or `too_many_suggestions` (5 pending). |
| `GET` | `/v1/me/spot-suggestions` | The caller's suggestions with status and the review note. |
| `GET` | `/v1/admin/suggestions?status`, `/v1/admin/suggestions/:id` | Review queue; one suggestion with existing spots within 200 m. |
| `POST` | `/v1/admin/suggestions/:id/approve` | `note` and `place` (the corrected details, optional `safetyNote`). |
| `POST` | `/v1/admin/suggestions/:id/decline` | `note`. |

Suggestions are stored in `SpotSuggestions`, which only this API can access, so no rules change is needed. Deleting an account removes its suggestions; approved spots stay.

## Data

`listings/{ownerUid}_{bookId}`: `ownerId`, `bookId`, `title`, `author`, `thumbnail` (denormalised from
`myBooks`), `status`, `condition`, `exchange[]`, `spotIds[]`, `availableTimes`, `note`, `createdAt`,
`updatedAt`. Only this API writes it (Admin SDK; clients have no rule that allows `listings`).

The feed query orders by `updatedAt` only, so it needs **no composite Firestore index**.

## Layout

```
server/
├── src/
│   ├── index.js              # production entry (Firebase Admin, Google Books, Firestore)
│   ├── app.js                # Express app factory (all dependencies injected)
│   ├── service.js            # business logic (feed, listings, spots, books)
│   ├── validation.js         # request validation
│   ├── auth.js, rateLimit.js, errors.js, geo.js
│   ├── bookProvider.js       # Google Books -> TaleTrade Book, with cache
│   └── store/                # firestoreStore.js (prod) and memoryStore.js (tests)
└── __tests__/api.test.js
```
