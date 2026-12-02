# Final Definition of Done audit: branch `test`

| | |
|---|---|
| Date | 2026-12-01, re-run 2026-12-02 (final audit) |
| Re-run on 2026-12-02 | Same commit `bebde1b`. Jest re-run: app 10 of 10 suites, 173 of 173 tests; server 4 of 4 suites, 86 of 86 tests. `tsc` 3 errors (same old file). ESLint 0 errors, 4 warnings. CR-1, R-1, CR-2 and CR-3 checked again in the code and still present. The end-to-end API script and the emulator rules checks were not re-run; their results below are from 2026-12-01 on the same commit. Release build is signed with the debug keystore (`android/app/build.gradle:105`, F-5). |
| Audited | `test` at `bebde1b` (after #31), same as `origin/test`. Clean working tree. |
| Compared with | `origin/main` (`50bf3b3`). `test` is 14 commits and 124 files (+22,011 / −4,932) ahead. |
| How it was run | Jest; `tsc`; ESLint; `npm audit`; 71 end-to-end API requests against the real Express app (in-memory store, fake token check); 61 Firestore rules checks in the local Firestore emulator (project `demo-audit`); a code review of `origin/main...test`, with its top findings checked against the code or reproduced |
| Not audited | Logging (left out at the owner's request). No Jira ticket, so no ticket ACs. The manual test cases in `docs/TEST_CASES.md` and UAT need two phones, the real API and DCISM, so they were not run. The live Firebase project was not read. The app was not run on a device. The demo-chat-peer change in `stash@{0}` is not on `test`. |
| Definition of Done used | Tests pass; types and lint clean; security checked (API, rules, secrets, private data); data changes safe for existing users; manual test cases and UAT run; code reviewed; merged into `main` |

## Fixes made on 2026-12-02 (uncommitted, on top of `bebde1b`)

| ID | Fix | Where | Proof |
|---|---|---|---|
| R-1 | The real cause: `match /Users/{userId}/{document=**}` also matched the profile document itself (`**` matches zero segments), and rules are OR'd. The wildcard now starts one level down (`{subcollection}/{document=**}`), and the profile allows only `username`, `bio`, `photoURL`, `socialLink`, `genres`, `preferredSpots`, `createdAt`, `lastUpdated`. Updates check changed keys only, so older profiles that still hold email can be edited but never gain it. | `firestore.rules:7-25`, `profileKeys()` | Emulator: 61 of 61 old checks and 14 of 14 new profile checks (every app write allowed; email, birthday, role refused) |
| CR-1 | New script copies `genres`, `myBooks` and `wishlist` from `users/{uid}` to `Users/{uid}`. Dry run by default, never overwrites newer data, keeps the old data, safe to run again. Uses `listDocuments` so readers with only subcollections are found. | `scripts/moveLowercaseUsers.js` | 2 unit tests with a fake Firestore (`__tests__/fixes.test.tsx`). Not run on the live project. |
| CR-2 | `App.tsx` also listens to `onUserChanged`, which `updateProfile` + `reload` raise. | `App.tsx:54-60`, `jest.setup.js` | Unit test: onboarding switches to the tabs. Fails with the listener removed. Not run on a phone. |
| CR-3 | Feed cursor is now `<updatedAt>_<listingId>`; Firestore orders by `updatedAt` then document id and starts after both. A bare number from older app versions still works. | `server/src/validation.js`, `service.js`, `store/firestoreStore.js`, `store/memoryStore.js`, client cursor type | New API test: 3 listings with the same time, page size 1, all 3 shown. Fails with the id removed from the cursor. Cursor parsing tests added. |
| F-5 | Release builds use the upload key when `MYAPP_UPLOAD_*` values are set in `~/.gradle/gradle.properties`; otherwise they warn and use the debug key. | `android/app/build.gradle` | Not built yet: the upload key passwords are not on this machine. |

After the fixes: app Jest 10 of 10 suites, 177 of 177 tests; server Jest 4 of 4 suites, 87 of 87 tests; ESLint 0 errors, 4 warnings; `tsc` only the 3 old errors in the unused `src/api/firebaseConfig.ts`.

## Verdict

**Code blockers fixed. Not yet released.**

1. CR-1, R-1, CR-2 and CR-3 are fixed and tested (above). CR-2 and the data move still need a check on a phone and on the live project.
2. Before a release: run `scripts/moveLowercaseUsers.js` and `scripts/movePrivateUserFields.js` (dry run, then `--apply`), publish `firestore.rules`, deploy the API.
3. The release APK needs the upload key passwords. If v1.0.0 was signed with the debug key, phones that have it must uninstall it before installing an APK signed with the upload key.
4. Still open, not blocking the build: CR-4 to CR-7 (Medium), the 164 manual test cases and UAT, no review on #30 and #31, `tsc` old file.

## Engineering checks

| Check | Result |
|---|---|
| `npx jest` (app and server) | PASS: 10 of 10 suites, 173 of 173 tests |
| `npx tsc --noEmit` | FAIL: 3 errors (TS2307) in `src/api/firebaseConfig.ts`, an unused file from `8ef6f5f` (old debt) |
| `npx eslint .` | PASS: 0 errors, 4 warnings |
| `npm audit --omit=dev` | App: 25 (3 critical, 11 high), all in libraries pulled in by other packages, and `package.json` is unchanged in #30 and #31 (old debt). Server: 0. |
| Secrets | Only `android/app/debug.keystore` (standard) is tracked. `.env`, `google-services.json` and `serviceAccount*.json` are ignored. GitGuardian passed on #30 and #31. |

## End-to-end API checks: 70 of 71 PASS

These were run over real HTTP against `createApp`. The script is outside the repo.

| Group | Result | What was checked |
|---|---|---|
| Security | 32 of 32 | All 18 app endpoints return 401 without a token and with a forged token. All 12 admin endpoints return 401 with no session and with a reader's token. `/health` is open. `x-powered-by` is hidden. |
| Admin sign-in | 3 of 3 | Wrong password 401, malformed 400, email in any case accepted |
| Privacy | 1 of 1 | Feed, availability and profile listings contain no email or birthday, even when the stored profile has them |
| Validation | 6 of 6 | Bad JSON 400, body over 10 kB 413, bad spot type or coordinates 400, empty listing 400, a book not in my library 404 |
| Listings | 5 of 5 | Create 201, duplicate 409, unknown spot refused, cannot edit or delete another reader's listing, `ownerId` in an edit ignored |
| Chat | 4 of 4 | Notify for a chat I'm not in 403, self-chat 400, only the sender can notify, deleting chats needs a recent sign-in |
| Suggestions | 6 of 6 | Create 201, duplicate 409, existing spot 409, sixth pending suggestion 409, bad input 400, readers see only their own |
| Admin actions | 11 of 12 | Suspend needs a note, unknown account 404, a suspended reader's token stops working and their listings leave the Feed, approving twice 409, activity log, logout, login rate limit 429. **Miss:** an approved place takes up to 60 s to appear in `/v1/spots` (`SPOT_CACHE_MS`, `server/src/service.js:11`). |
| Misc | 2 of 2 | Unknown endpoint returns a JSON 404; the dashboard page is served |

The admin dashboard never uses `innerHTML` and sets a Content-Security-Policy, so stored text cannot inject HTML.

## Firestore rules in the emulator: 59 of 61 PASS

| Group | Result | Notes |
|---|---|---|
| Profiles | 6 of 8 | **FAIL:** an owner can write `email` and `birthday` back to the public `Users/{uid}`. **FAIL:** an owner can add any field (for example `role: 'admin'`). Everything else holds: signed-out readers are refused, nobody can change someone else's profile, and a suspended reader cannot update but can delete. |
| Private data | 7 of 7 | `private/account` and `blocked` are owner-only. `myBooks` can be read by others but not written. `Suspended` cannot be written by readers. |
| bookOwners | 12 of 12 | Extra field, `javascript:` thumbnail, `bookId` mismatch, long title, 4 spots, another reader's uid and suspended readers are all refused |
| Meetup spots | 2 of 2 | Read-only |
| Chats | 21 of 21 | Outsiders cannot read, list or post. Client timestamps, long text and a message without the summary are refused. A second message within 0.5 s is refused. A reader can mark only their own read state. Messages and chats cannot be edited or deleted. Participants are fixed. Unsorted ids are refused. Blocked and suspended readers cannot send or show typing. |
| Reports | 9 of 9 | Wrong reporter, another pair's chat, self, unknown reason, long details and suspended readers are refused. Readers cannot read reports. Unknown collections are closed. |

## Code review (`origin/main...test`)

The review covered 124 files. Each finding was checked against the code. "Reproduced" means a request or test showed the bug happening.

| ID | Finding | Where | Severity | Evidence |
|---|---|---|---|---|
| CR-1 | Existing readers' library, wishlist and genres disappear. `main` uses `users/{uid}/...` and `test` uses `Users/{uid}/...`, with no data move. The new rules also have no match for `users`. | `src/services/userbookService.ts:33`, `genreService.ts:6`, `LibraryScreen.tsx:96` | High | Confirmed: `git grep "'users'" origin/main` |
| CR-2 | A new reader can stay stuck on onboarding after picking genres. `App.tsx:50` listens to `onIdTokenChanged`, but `updateProfile` and `reload` only raise `onUserChanged` (`@react-native-firebase/auth/lib/index.js:193`). | `App.tsx:50`, `PickAGenreScreen.tsx:69-73` | High | Confirmed in the library code. Not run on a device. |
| CR-3 | Feed paging skips listings with the same `updatedAt` as the page cursor (`startAfter(updatedAt)`) | `server/src/service.js:364`, `server/src/store/firestoreStore.js:93` | High | Reproduced |
| CR-4 | A pinned place can be posted named "Finding place name…" if Confirm is tapped before the name lookup finishes | `src/screens/feed/ChooseSpotsScreen.tsx:176` | Medium | Code reading |
| CR-5 | "Edit listing" from Library can fail to open the editor when My listings holds data from an earlier visit | `src/screens/feed/FeedScreen.tsx:303` | Medium | Code reading |
| CR-6 | Delete account can remove listings and then fail on chats. The app and the server both use a 5-minute sign-in window, and listings are deleted before chats. | `src/screens/SettingScreen.tsx:231-241` | Medium | Confirmed by code reading |
| CR-7 | Two approvals of one suggestion at the same moment can create two spots (no transaction) | `server/src/admin/adminService.js:334-353` | Medium | Not reproduced with the in-memory store. Possible on real Firestore with two dashboard tabs. |
| CR-8 | When the API is down, Book Detail falls back to Firestore and shows suspended or inactive owners | `src/services/userbookService.ts:117` | Low | Code reading |
| CR-9 | The Wishlist tab spins forever if its listener errors (no error callback) | `src/screens/LibraryScreen.tsx:96` | Low | Code reading |
| CR-10 | `listSpots` does not pass the viewer's uid, so a returning inactive reader's own listings are left out of spot counts | `server/src/service.js:284` | Low | Code reading |

## Test cases and UAT

| Source | Cases | PASS | FAIL | NOT RUN |
|---|---|---|---|---|
| `docs/TEST_CASES.md` | 164 | 0 | 0 | 164 (need two phones, the real API and DCISM) |
| UAT | none recorded | 0 | 0 | all |

The audit's own API and rules checks above stand in for parts of the SEC, ADM, SUS, SAFE and SPOT sections. They do not replace a run on a phone.

## Definition of Done

| Item | Status |
|---|---|
| Automated tests pass | PASS (173 of 173) |
| Types compile | NOT MET (old unused file) |
| Lint | PASS (warnings only) |
| API security | PASS (end-to-end, 32 of 32 auth checks) |
| Firestore rules | PARTIAL (59 of 61; public profile accepts any field) |
| Safe for existing users' data | NOT MET (CR-1; private fields need the move script) |
| Code review | NOT MET (#30 and #31 had no review; this audit's review found 3 High issues) |
| Manual test cases and UAT | NOT MET |
| Docs and changelog | PASS |
| Merged into `main` | NOT MET (no pull request open) |

## Product owner decisions

None were found in a ticket or in the conversation, and none was invented.

## Findings to fix before release

| ID | Finding | Severity | Suggested action |
|---|---|---|---|
| CR-1 | Data under lowercase `users` is lost to the app | High | FIXED in code (`scripts/moveLowercaseUsers.js`). Run it on the live project before the release. |
| R-1 | The public profile accepts any field, including email and birthday | High | FIXED (`firestore.rules`). Publish the rules. |
| CR-2 | Onboarding can hang after picking genres | High | FIXED (`App.tsx`). Check on a phone. |
| CR-3 | Feed skips listings | High | FIXED (composite cursor). Deploy the API. |
| CR-4 to CR-7 | See above | Medium | Fix, or log them as known issues |
| F-1 | 164 manual cases not run | High | Run them and record the results |
| F-2 | `tsc` fails on `src/api/firebaseConfig.ts` | Medium (existing) | Delete the unused file |
| F-3 | 3 critical and 11 high issues in pulled-in app libraries | Medium (existing) | `npm audit fix` on its own branch |
| F-4 | An approved spot appears up to 60 s late | Low | Accept, or clear the spot cache on approve |
| F-5 | The release build type used the debug signing config, although `android/app/my-upload-key.keystore` exists | Medium | FIXED in `build.gradle`; set the `MYAPP_UPLOAD_*` values in `~/.gradle/gradle.properties` |
| CR-8 to CR-10, lint warnings | See above | Low | Optional |

## Release steps still open

1. Done: CR-1, R-1, CR-2 and CR-3 fixed (uncommitted).
2. Run `scripts/moveLowercaseUsers.js` and `scripts/movePrivateUserFields.js` (dry run, then `--apply`).
3. Publish `firestore.rules`.
4. Deploy the API to DCISM.
5. Run the manual test cases and get a UAT sign-off.
6. Open a pull request from `test` to `main`, have it reviewed, and merge it.

## Where the test data lived and what was cleaned up

| Item | Where | Cleanup |
|---|---|---|
| API checks | In-memory store inside the test process, fake accounts `@audit.test` | Gone when the process ended. The server was closed. |
| Rules checks (both days) | Local Firestore emulator, project `demo-audit`; the 14 new profile checks in the scratchpad (`profile-rules.js`) | The emulator was stopped by `emulators:exec`. Its data is not saved. |
| Scripts and tools | Scratchpad outside the repo (`e2e/`, `rules/` with firebase-tools) | Not in the repo. Nothing was written to the real Firebase project. |
