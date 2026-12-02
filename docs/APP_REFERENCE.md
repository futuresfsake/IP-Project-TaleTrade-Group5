# App and data reference

Services, Firestore collections and endpoints used by TaleTrade. Setup is in the [README](../README.md).

## API Reference

### External API — Google Books

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| `GET` | `/books/v1/volumes?q={query}&maxResults={n}&key={API_KEY}` | Fetch books by genre. Genre names are mapped to search queries via `GENRE_QUERY_MAP` in `bookService.ts` (e.g. `Fantasy` → `fantasy fiction`) | No (API key only) |
| `GET` | `/books/v1/volumes?q={query}&maxResults={n}&key={API_KEY}` | Search books by title, author, or ISBN | No (API key only) |

Base URL: `https://www.googleapis.com/books/v1`

### TaleTrade API — Feed, Locations, Book Details (`feedService.ts` → `server/`)

New here? Read [How the own API works](OWN_API.md).

TaleTrade's **own** REST API (full reference in [`server/README.md`](../server/README.md)). The app sends the user's Firebase ID token as a bearer token via `apiClient.ts`.

| Method | Endpoint | Description | Auth Required |
|--------|----------|-------------|---------------|
| `GET` | `/v1/feed?filter&lat&lng&radiusKm&limit&cursor` | Community feed (`all`, `available`, `nearby`, `wishlist`), cursor-paginated | Yes |
| `GET` | `/v1/me/listings` | The user's listings and counts | Yes |
| `GET` | `/v1/me/books` | The user's library flagged with listing status | Yes |
| `POST` | `/v1/listings` | List a book (must be in the user's library; 1–3 spots) | Yes |
| `PATCH` | `/v1/listings/:id` | Edit availability, spots, times, condition, note (owner only) | Yes |
| `DELETE` | `/v1/listings/:id` | Remove a listing (owner only, idempotent) | Yes |
| `GET` | `/v1/spots?lat&lng&type` | Meetup locations with distance and listing counts | Yes |
| `GET` | `/v1/spots/:id` | One location with the listings available there | Yes |
| `GET` | `/v1/books/:id` | Book details enriched with community availability and locations | Yes |
| `POST` | `/v1/chats/:chatId/notify` | Push notification for a message the caller just sent | Yes |
| `DELETE` | `/v1/me/chats` | Remove the caller's chats and push tokens (account deletion) | Yes |

Firestore `listings/{ownerUid}_{bookId}` is written only by this API (Admin SDK). Add a `listings` block to `firestore.rules` that denies all client access (it is optional: unlisted paths are already denied). Removing a book from My Books also removes its listing.

### Firebase Auth (`authService.ts`)

| Method | Operation | Description | Auth Required |
|--------|-----------|-------------|---------------|
| `CREATE` | `createUserWithEmailAndPassword(email, password)` | Register a new user and create their Firestore profile | No |
| `READ` | `signInWithEmailAndPassword(email, password)` | Log in an existing user | No |
| `LISTEN` | `onAuthStateChanged()` | Subscribe to auth state changes (used in `App.tsx`) | No |
| `LISTEN` | `onIdTokenChanged()` | Subscribe to user profile/token changes (used in `App.tsx`) | Yes |

Every signed-in reader can read these profiles. Email and birthday are kept in the owner-only `Users/{uid}/private/account`.

**Upgrading an existing project:** deploy the rules (`firebase deploy --only firestore:rules`), update the app and API, then move the old fields out of existing profiles. Run the script without `--apply` first to see how many are affected; run it again later if older app versions are still signing people up.

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\keys\serviceAccount.json'
node scripts/movePrivateUserFields.js
node scripts/movePrivateUserFields.js --apply
```

### Firestore — Users Collection (`userService.ts`)

Collection: `Users/{uid}`

| Method | Operation | Description | Auth Required |
|--------|-----------|-------------|---------------|
| `READ` | `getUserProfile(uid)` | Get a user's full profile document | Yes |
| `READ` | `getUsername(uid)` | Get only the username field for a user | Yes |
| `WRITE` | `updateUserBio(uid, bio)` | Update user's bio field | Yes |
| `WRITE` | `updateUserInDb(uid, username)` | Update user's username | Yes |
| `WRITE` | `updateUserProfileImage(uid, imageUrl)` | Update user's profile photo URL | Yes |
| `WRITE` | `updateUserSocialLink(uid, link)` | Update user's social media link | Yes |

### Firestore — Genre Preferences (`genreService.ts`)

Collection: `Users/{uid}` (genres field)

| Method | Operation | Description | Auth Required |
|--------|-----------|-------------|---------------|
| `READ` | `getUserGenres()` | Get the current user's saved genre preferences | Yes |
| `WRITE` | `saveUserGenres(uid, genres)` | Save/update genre preferences for a user | Yes |

### Firestore — User Books (`userbookService.ts`)

Collections: `Users/{uid}/myBooks/{bookId}`, `Users/{uid}/wishlist/{bookId}`, `bookOwners/{bookId}/owners/{uid}`

| Method | Operation | Description | Auth Required |
|--------|-----------|-------------|---------------|
| `READ` | `getUserInventory(userId?)` | Get all books in a user's inventory | Yes |
| `READ` | `getBookOwners(bookId)` | Get all users who own a specific book (each with their `spotIds`) | Yes |
| `WRITE` | `addBookToUserInventory(bookData)` | Add a book to user's inventory and register as owner; the owner doc also gets `bookId`, `title`, `author`, `thumbnail` and the user's `preferredSpots` as `spotIds` | Yes |
| `WRITE` | `addToWishlist(bookData)` | Add a book to user's wishlist | Yes |
| `WRITE` | `updateBookStatus(bookId, status)` | Update the status of a book in inventory | Yes |
| `DELETE` | `removeBookFromInventory(bookId)` | Remove a book from inventory and owner registry | Yes |

### Firestore — Wishlist (inline in `LibraryScreen.tsx`)

Collection: `Users/{uid}/wishlist/{bookId}`

| Method | Operation | Description | Auth Required |
|--------|-----------|-------------|---------------|
| `LISTEN` | `onSnapshot(Users/{uid}/wishlist)` | Real-time listener for wishlist updates (`LibraryScreen.tsx`) | Yes |
| `DELETE` | `deleteDoc(Users/{uid}/wishlist/{bookId})` | Remove a book from the wishlist | Yes |

### Firestore — Meetup Spots (`map/meetupService.ts`)

Collections: `meetupSpots/{spotId}`, `Users/{uid}` (field `preferredSpots`), `bookOwners/{bookId}/owners/{uid}`

**`meetupSpots/{spotId}`** (curated, written only by the seed script; the app can read, not write): `name`, `type` (`mall` | `library` | `bookstore` | `cafe` | `campus` | `other`), `lat`, `lng`, `address`, `city`, `openHours`, `safetyNote` (optional), `active`.

**`Users/{uid}.preferredSpots`**: array of up to 3 spot ids.

**`bookOwners/{bookId}/owners/{uid}`** (extended): `userId`, `addedAt`, plus `bookId`, `title`, `author`, `thumbnail` and `spotIds` (a copy of the owner's `preferredSpots`, at most 3).

| Method | Operation | Description | Auth Required |
|--------|-----------|-------------|---------------|
| `READ` | `getActiveSpots()` | All spots with `active == true` (throws on failure) | Yes |
| `READ` | `getSpot(id)` | One spot, or `null` | Yes |
| `READ` | `getBooksAtSpot(spotId)` | **Collection-group query** on `owners` where `spotIds` array-contains the spot id; returns `bookId`, `title`, `author`, `thumbnail`, `ownerId` per owner/book pair (throws on failure) | Yes |
| `READ` | `getSpotAvailability(wishlistBookIds?, excludeUserId?)` | Per active spot: `counts` (owner/book pairs) and `wishlistCounts` (pairs matching the wishlist, ignoring `excludeUserId`); uses `array-contains-any` collection-group queries in chunks of 30 and aggregates in the app | Yes |
| `READ` | `getSpotBookCounts()` | `counts` from `getSpotAvailability` | Yes |
| `READ` | `getSpotIdsForBook(bookId)` | Union of the spot ids chosen by everyone who owns the book | Yes |
| `READ` | `getWishlistBookIds(uid)` | Ids in `Users/{uid}/wishlist` (empty on failure) | Yes |
| `READ` | `getPreferredSpots(uid)` | The user's `preferredSpots` (empty on failure) | Yes |
| `WRITE` | `setPreferredSpots(uid, spotIds)` | Saves `preferredSpots` (max 3) and rewrites `spotIds` + denormalized fields on every owner doc built from the user's `myBooks` (batches of 400) | Yes |

Pure helpers in the same file (unit-tested in `__tests__/meetup.test.ts`): `toggleSpotSelection`, `buildOwnerFields`, `groupBooksByBookId`, `filterBooks`, `tallySpotCounts`, `tallyWishlistSpots`, `uniqueSpotIds`, `computeMapView`, `chunk`.

### On-device Location (`map/locationService.ts`)

Not a Firestore API: the user's position is used only to centre the map and compute distances. It is kept in component state, never written to Firestore, AsyncStorage or logs. Foreground only (`ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION`).

| Operation | Description |
|-----------|-------------|
| `requestLocationPermission()` | Shows the Android prompt only if needed; resolves `granted`, `denied` or `blocked` ("never ask again") |
| `getUserLocation()` | One-shot read of the device's last known position via MapLibre's `LocationManager`; resolves `ok` with coordinates, or `denied` / `blocked` / `unavailable` |
| `haversineKm(a, b)`, `formatDistance(km)`, `sortByDistance(items, fn)` | Pure helpers (unit-tested) |
