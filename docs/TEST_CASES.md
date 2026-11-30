# TaleTrade test cases

Manual tests for every screen, flow and type of user, for the code on branch `test`.

Expected results come from reading the code. **No case in this file has been run yet.** Case numbers
replace the older `TC-xx` list, which is still in the Git history.

## How to use this file

1. Do the [setup](#setup) once.
2. Run the sections in order. Later cases reuse the accounts and data made earlier.
3. Follow the numbered steps exactly, then compare with **Expected**.
4. Tick **Pass** or **Fail**. For a fail, write what happened on the **Notes** line.
5. If a case cannot be run, leave both boxes empty and write why.

| Section | Cases | Who is tested | Needs |
|---|---|---|---|
| [1. Sign-up and sign-in](#1-sign-up-and-sign-in) | AUTH | Visitor, new reader | One phone |
| [2. Home, Search and genres](#2-home-search-and-genres) | HOME | Reader | One phone |
| [3. Book details](#3-book-details) | BOOK | Reader, owner | Two accounts |
| [4. Library](#4-library) | LIB | Owner | One phone |
| [5. Settings and profiles](#5-settings-and-profiles) | PROF | Reader, other reader | Two accounts |
| [6. Listing a book](#6-listing-a-book) | LIST | Owner | One phone |
| [7. Feed](#7-feed) | FEED | Owner, other reader | Two accounts |
| [8. Map](#8-map) | MAP | Reader | One phone |
| [9. Messages and chat](#9-messages-and-chat) | CHAT | Two readers | Two phones |
| [10. Notifications](#10-notifications) | PUSH | Two readers | Two phones, real API |
| [11. Block and report](#11-block-and-report) | SAFE | Reader, blocked reader | Two phones |
| [12. Admin dashboard](#12-admin-dashboard) | ADM | Admin | Computer browser |
| [13. Suspended reader](#13-suspended-reader) | SUS | Suspended reader, others | Phone and browser |
| [14. Delete account](#14-delete-account) | DEL | Leaving reader, others | Two phones |
| [15. Connection problems](#15-connection-problems) | NET | Reader | One phone |
| [16. Access control](#16-access-control) | SEC | Visitor, outsider | Computer |
| [17. Server deployment](#17-server-deployment) | DEP | Developer | DCISM access |
| [18. Meetup spot suggestions](#18-meetup-spot-suggestions) | SPOT | Reader, admin | Phone and browser, real API |

## Setup

**These tests write to the real Firebase project.** Use new test accounts only. Never delete,
suspend or report a real person's account.

### Get the app running

You need Node 22.11 or newer, and two Android phones (or one phone and one emulator).

1. Get the code and packages:
   ```powershell
   git fetch
   git checkout test
   git pull
   npm install --legacy-peer-deps
   cd server; npm install; cd ..
   ```
2. In the root `.env` (never commit it):
   ```
   GOOGLE_BOOKS_API_KEY=your_key
   MAPTILER_API_KEY=your_key
   TALETRADE_API_URL=http://10.0.2.2:3000
   ```
   On a real phone use `http://localhost:3000` instead.
3. Put `google-services.json` in `android/app/`.
4. Ask the team before publishing rules, because it affects everyone using the project. Then open
   the Firebase console → Firestore Database → Rules, paste `firestore.rules` from `test` and
   press **Publish**.
5. Create `server/.env` (git-ignored):
   ```
   ADMIN_EMAIL=you@example.com
   ADMIN_PASSWORD=choose-a-long-password
   ```
6. Start the API in its own terminal. Get the service-account key privately from a team member.
   ```powershell
   cd server
   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\path\to\serviceAccount.json'
   $env:GOOGLE_BOOKS_API_KEY = 'your_key'
   $env:MAPTILER_API_KEY = 'your_key'
   npm start
   ```
   Use the real API, not `npm run demo`, unless a case says otherwise.
7. Start the app in two more terminals:
   ```powershell
   npx react-native start --reset-cache
   npx react-native run-android
   ```
   On a real phone also run `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:3000 tcp:3000`.
   With two devices, add `-s <device id>` (see `adb devices`) and run both commands for each.

Meetup spots must already exist in Firestore (`meetupSpots`).

### Test accounts

| Name | Role | Use it for |
|---|---|---|
| **A** | Owner | Lists books, starts chats |
| **B** | Other reader | Receives messages, wishlists A's books |
| **C** | Outsider | Must not see A and B's data |
| **S** | Will be suspended | Section 13 |
| **D** and **E** | Will be deleted | Section 14 |
| **Admin** | Dashboard login | The email and password in `server/.env` |

Create A in AUTH-07. Create the others the same way when first needed.

---

## 1. Sign-up and sign-in

### AUTH-01 Welcome screen
**Who:** visitor (signed out)
1. Open the app while signed out.
2. Tap anywhere.

**Expected:** The logo, "Trade tales. Meet fellow readers." and "Tap anywhere" show. Tapping opens "Welcome back".

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-02 Log in with empty fields
**Who:** visitor
1. On "Welcome back", leave both fields empty and tap **Log in**.
2. Fill only the email and tap **Log in**.

**Expected:** Both times: "Please enter both email and password".

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-03 Log in with wrong details
**Who:** visitor
1. Enter an email that has no account and any password. Tap **Log in**.
2. Once account A exists, enter A's email with a wrong password.

**Expected:** "Login Failed — Invalid email or password." The app stays on the log-in screen.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-04 Move between log in and register
**Who:** visitor
1. Tap **Create account**.
2. Tap the back button.
3. Tap **Create account** again, then **Log in** at the bottom.

**Expected:** Each time you land on the expected screen. Back never leaves the app unexpectedly.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-05 Register with missing fields
**Who:** visitor
1. Open **Create account**.
2. Tap **Create account** with everything empty.
3. Fill every field except Birthday and tap it again.

**Expected:** "Please fill in all fields" both times.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-06 Register with a bad birthday or password
**Who:** visitor
1. Fill all fields. Type `13012000` as the birthday and submit.
2. Change it to `01402000` and submit.
3. Change it to `0101` and submit.
4. Use `01012000`, two different passwords, and submit.
5. Use the same password in both fields but only 3 characters.
6. Try an email that is already registered (after AUTH-07).
7. Type `02312000` as the birthday and submit.
8. Enter a 2-character username with everything else valid.

**Expected:**
- The birthday formats itself as MM-DD-YYYY while typing.
- Step 1: "Month must be between 01 and 12". Step 2: "Day must be between 01 and 31". Step 3: "Use MM-DD-YYYY format".
- Step 4: "Passwords do not match".
- Steps 5 and 6: "Registration Failed" with a reason.
- Step 7: "That month does not have that many days". Step 8: "Username must be at least 3 characters".

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-07 Register successfully
**Who:** new reader (account A)
1. Enter a username, a new email, birthday `01012000` and a password of 6 or more characters, twice.
2. Tap **Create account**.
3. Close the pop-up.

**Expected:** "Account created successfully!", then "What do you love to read?". In Firebase, `Users/{A}` holds the username, email and birthday.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-08 Pick genres
**Who:** new reader
1. Check **Continue** before selecting anything.
2. Tap two genres.
3. Tap a third.
4. Tap one again to unselect it, then select it again.
5. Tap **Continue**.

**Expected:** The counter and progress bar follow your selection. Continue works only with 3 or more. Home opens afterwards. Android may ask to allow notifications; allow it.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-09 Leave genre picking
**Who:** new reader (register another account)
1. On the genre screen tap **Sign out**, then **Stay**.
2. Tap **Sign out** again and confirm.
3. Log in with that account.

**Expected:** Stay keeps you there. Signing out returns to the signed-out screens. Logging in shows the genre screen again.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-10 Stay signed in
**Who:** reader A
1. Close the app completely.
2. Open it again.

**Expected:** Home opens without asking to log in.

- [ ] Pass  - [ ] Fail — Notes:

### AUTH-11 Log out
**Who:** reader A
1. Profile tab → settings icon → scroll down → **Log out**.
2. Tap **Stay**.
3. Tap **Log out** again and confirm.
4. Press the phone's back button.
5. Log in again.

**Expected:** Stay does nothing. Confirming returns to the signed-out screens, and back does not reopen signed-in screens.

- [ ] Pass  - [ ] Fail — Notes:

## 2. Home, Search and genres

### HOME-01 Home content
**Who:** reader A
1. Open the Home tab and wait for it to load.
2. Scroll to the bottom, and scroll one row sideways.

**Expected:** "Good day, (your name)", a search bar, "Recommended for you" and a row per genre. The last row is not hidden behind the tab bar.

- [ ] Pass  - [ ] Fail — Notes:

### HOME-02 Tab bar
**Who:** reader A
1. Tap Home, Feed, Messages, Library and Profile in turn.

**Expected:** Each opens its screen; the active tab is highlighted and shows its name.

- [ ] Pass  - [ ] Fail — Notes:

### HOME-03 Shortcuts on Home
**Who:** reader A
1. Tap your picture at the top right.
2. Return to Home and tap any book.
3. Go back.

**Expected:** The picture opens Profile. A book opens its details. Back returns to Home.

- [ ] Pass  - [ ] Fail — Notes:

### HOME-04 View all
**Who:** reader A
1. Tap **View all** beside "Fantasy".
2. Scroll, open a book, go back, go back.
3. Repeat for "Recommended for you".

**Expected:** A three-column grid titled with the genre opens. Back returns one screen at a time.

- [ ] Pass  - [ ] Fail — Notes:

### HOME-05 Available near you
**Who:** reader B (after A has saved meetup spots and added a book, PROF-04 and BOOK-03)
1. In Settings, choose one of the same spots as A and save.
2. Open Home.

**Expected:** "Available near you" lists A's book with "1 nearby" or more. Your own books are not counted.

- [ ] Pass  - [ ] Fail — Notes:

### HOME-06 Search
**Who:** reader A
1. Tap the search bar.
2. Type 2 letters.
3. Type 3 or more letters of a known book.
4. Search by an author name, then by an ISBN.
5. Tap the X.

**Expected:** Under 3 characters: "Type at least 3 characters to search." Then results with cover, title and author. X clears the box and results.

- [ ] Pass  - [ ] Fail — Notes:

### HOME-07 No search results
**Who:** reader A
1. Search `zzqxqzzqxq`.

**Expected:** "No books match your search."

- [ ] Pass  - [ ] Fail — Notes:

### HOME-08 Fast typing in search
**Who:** reader A
1. Type a long title quickly, delete it, and type a different one.

**Expected:** Results match what is in the box now, not an earlier word.

- [ ] Pass  - [ ] Fail — Notes:

## 3. Book details

### BOOK-01 Open details from every place
**Who:** reader A
1. Open a book from Home, from "View all", and from Search.
2. Later, repeat from Library, Feed, a reader's profile and a map spot.

**Expected:** Cover, title, author, **Wishlist**, **I own this**, "About this book" and "Users who own this book" show each time. Back returns to where you came from.

- [ ] Pass  - [ ] Fail — Notes:

### BOOK-02 Book with no owners
**Who:** reader A
1. Open an unusual book nobody has added.

**Expected:** "Be the first to own this!". If a map shows, a note says these are the public meetup spots.

- [ ] Pass  - [ ] Fail — Notes:

### BOOK-03 I own this
**Who:** owner A
1. Tap **I own this**.
2. Close the pop-up.
3. Open Library → My Books.

**Expected:** "Book added to your inventory!". "You" appears first under owners. The book is in Library as "Not listed".

- [ ] Pass  - [ ] Fail — Notes:

### BOOK-04 Add to wishlist
**Who:** reader B
1. Open A's book and tap **Wishlist**.
2. Open Library → Wishlist.

**Expected:** "Added to your hearts!" and the book is in the wishlist.

- [ ] Pass  - [ ] Fail — Notes:

### BOOK-05 See and contact an owner
**Who:** reader B
1. Open A's book.
2. Check A's row.
3. Tap the row, then go back.
4. Tap the message button on the row.

**Expected:** The row shows A's name and meetup places, with "Nearby" if you share a spot. The row opens A's profile. The button opens a chat whose ready-made messages name the book. Your own row has no message button.

- [ ] Pass  - [ ] Fail — Notes:

### BOOK-06 Where to meet
**Who:** reader B
1. On a book with owners, find "Where to meet".
2. Tap the map card.

**Expected:** Pins show on the preview. The map opens filtered with "Spots with: (title)".

- [ ] Pass  - [ ] Fail — Notes:

### BOOK-07 Same book, different edition
**Who:** owner A and reader B
1. A adds a book with an apostrophe in its title and has a saved spot.
2. B, with the same spot, opens a different edition of that book.

**Expected:** A is listed as an owner, with "1 owner nearby" or more.

- [ ] Pass  - [ ] Fail — Notes:

## 4. Library

### LIB-01 Empty shelves
**Who:** new reader (account C)
1. Open Library → My Books.
2. Switch to Wishlist.
3. Tap **Find books**.

**Expected:** "Your shelf is empty", then "No wishlisted books yet". Find books opens Search.

- [ ] Pass  - [ ] Fail — Notes:

### LIB-02 My Books
**Who:** owner A
1. Add two books.
2. Open Library and pull down to refresh.
3. Tap a book.

**Expected:** The count is correct, newest first, each with a listing status. Tapping opens details.

- [ ] Pass  - [ ] Fail — Notes:

### LIB-03 Menu on an unlisted book
**Who:** owner A
1. Tap ⋯ on a book that is "Not listed".
2. Tap **List on Feed**.

**Expected:** The menu offers "List on Feed" and "Remove book". The listing form opens with that book selected.

- [ ] Pass  - [ ] Fail — Notes:

### LIB-04 Menu on a listed book
**Who:** owner A (after LIST-02)
1. Tap ⋯ on a listed book.
2. Tap **Edit listing**.

**Expected:** The menu offers "Edit listing" and "Remove book". Feed → My listings opens with that book's editor.

- [ ] Pass  - [ ] Fail — Notes:

### LIB-05 Listing status labels
**Who:** owner A
1. Set a listing to Available and open Library.
2. Set it to Reserved and check again.
3. Hide it and check again.

**Expected:** "Listed · Available", "Listed · Reserved", "Listed · Hidden".

- [ ] Pass  - [ ] Fail — Notes:

### LIB-06 Remove a book
**Who:** owner A
1. ⋯ → **Remove book** on a listed book, then **Keep it**.
2. Remove it again and confirm.
3. Check Feed → My listings, and the book's details.

**Expected:** Keep it changes nothing. After removing, the book, its Feed post and your owner row are gone.

- [ ] Pass  - [ ] Fail — Notes:

### LIB-07 Wishlist
**Who:** reader B with a saved spot
1. Open Library → Wishlist.
2. Check the label under a book A owns at that spot.
3. Tap the heart, then **Keep**.
4. Tap the heart and confirm.

**Expected:** The label reads "1 owner nearby" or "No owners nearby". Keep leaves it; confirming removes it.

- [ ] Pass  - [ ] Fail — Notes:

## 5. Settings and profiles

### PROF-01 Own profile
**Who:** reader A
1. Open the Profile tab.

**Expected:** Picture or initials, name, bio, "Books owned" count, "Where I can meet", "Socials" and a settings icon. There is no "Send message" button.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-02 Settings loads
**Who:** reader A
1. Tap the settings icon.
2. Scroll to the bottom.

**Expected:** Fields are filled in. Save changes, Log out and Delete account are reachable.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-03 Edit profile
**Who:** reader A
1. Set the username to `ab` and tap **Save changes**.
2. Set a valid username, a bio and a contact link. Save and tap **OK**.
3. Check Profile and Home.

**Expected:** Step 1: "Username is too short!". Step 2: "Your changes are saved", then back to Profile with the new values. Home shows the new name.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-04 Meetup preferences
**Who:** reader A
1. Select three spots.
2. Try a fourth.
3. Unselect one, select another, save.
4. Reopen Settings and Profile.

**Expected:** The fourth is refused with "You can only pick 3 spots". Saved spots show in Settings and under "Where I can meet".

- [ ] Pass  - [ ] Fail — Notes:

### PROF-05 Change photo
**Who:** reader A
1. Tap **Change photo**.
2. Pick a photo, save, and reopen the app.

**Expected:** The phone's photo picker opens without a permission prompt. The new photo shows in Settings, Profile and Home, and to other readers.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-06 Settings without a connection
**Who:** reader A
1. Close the app, clear its storage, log in, then turn off the connection and open Settings.

**Expected:** "Couldn’t load your profile", with **Try again** and the Account card (Log out, Delete account).

- [ ] Pass  - [ ] Fail — Notes:

### PROF-07 Unsaved changes
**Who:** reader A
1. Change the bio and press back.
2. Tap **Keep editing**.
3. Press back and tap **Discard**. Reopen Settings.

**Expected:** You are asked first. Keep editing keeps the change; Discard restores the saved bio.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-08 Another reader's profile
**Who:** reader B
1. Open A's profile from a Feed post, a book's owner list and a map spot.

**Expected:** "Reader Profile" with a back button, **Send message**, "Their listings (n)", meetup spots and socials. No settings icon. A's email and birthday are not shown.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-09 Profile listings and contact link
**Who:** reader B
1. On A's profile, tap one of the listings and go back.
2. Tap **Contact reader**.

**Expected:** The listing opens the book. The link opens in the browser.

- [ ] Pass  - [ ] Fail — Notes:

### PROF-10 Empty profile
**Who:** reader B viewing account C
1. Open C's profile (C has no listings, spots or link). C needs a Feed post or owned book to be reachable; otherwise skip.

**Expected:** "No books listed yet.", "No meetup spots chosen." and "No contact links shared."

- [ ] Pass  - [ ] Fail — Notes:

## 6. Listing a book

### LIST-01 Open the form
**Who:** owner A
1. Feed → **+** (or **List a book**).

**Expected:** "List a book" shows your unlisted books, condition, exchange options, your saved spots already ticked, times and a note.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-02 Post a listing
**Who:** owner A
1. Choose a book, a condition, "Trade" and "Lend", and one spot.
2. Add times `Weekends, after 3 PM` and a note.
3. Tap **Post to feed**.

**Expected:** The form closes and the post is at the top of the Feed, marked "(you)", with your details.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-03 Missing information
**Who:** owner A
1. Open the form and tap **Post to feed** without choosing a book.
2. Choose a book, unselect every exchange option, and post.
3. Choose an option, untick every spot, and post.

**Expected:** "Choose a book to list.", "Choose how others can get it.", "Pick at least one meetup spot."

- [ ] Pass  - [ ] Fail — Notes:

### LIST-04 Spot limit and text limits
**Who:** owner A
1. Tick 3 spots, then try a fourth.
2. Type past 80 characters in times and 280 in the note.

**Expected:** The fourth is refused with a message. The boxes stop at their limits.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-05 Choose spots from the list
**Who:** owner A
1. Tap **+ Choose a spot or pin one on the map**.
2. Search by a spot name, then use the type chips.
3. Tap **Nearest first** and allow location.
4. Select a spot and tap **Confirm**.

**Expected:** The list filters; distances appear when sorting. You return to the same form with your earlier choices kept.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-06 Pin a place on the map
**Who:** owner A
1. Open the spot chooser → **Pin on map**.
2. Tap an empty place.
3. Rename the pin below the map.
4. Confirm, then post.

**Expected:** A numbered pin appears with a place name you can change. The post shows the new name, and the map opens at the pin.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-07 Remove a pin and the shared limit
**Who:** owner A
1. In the chooser, select 2 spots and drop 1 pin.
2. Try to add another.
3. Tap the pin's X and confirm.
4. Clear everything.

**Expected:** Pins and spots share the limit of 3. Removal asks first. With nothing chosen the button reads "Pick at least one place" and is disabled.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-08 Discard warnings
**Who:** owner A
1. In the chooser, change a selection and press back. Try **Keep editing**, then **Discard**.
2. In the listing form, type a note and press back. Try both buttons.

**Expected:** Both screens warn before losing changes.

- [ ] Pass  - [ ] Fail — Notes:

### LIST-09 Nothing to list
**Who:** account C with no books, then owner A with every book listed
1. As C open the form.
2. As A, after listing every book, open the form.

**Expected:** C sees "Your library is empty" with **Find books**. A sees "All your books are already listed."

- [ ] Pass  - [ ] Fail — Notes:

## 7. Feed

### FEED-01 Community posts
**Who:** reader B
1. Open Feed → Community.
2. Pull down to refresh, then scroll to the end.

**Expected:** Newest posts first, each with owner, book, status, condition, exchange, "Meet at" and **Message**. Older posts load without duplicates.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-02 Filters
**Who:** reader B with A's book on the wishlist
1. Tap **All**, **Available**, **Near me**, **Wishlist matches**.

**Expected:** Each shows only matching posts. Wishlist matches never shows your own. An empty filter explains why and offers **List a book**.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-03 Near me without location
**Who:** reader who refuses location
1. Tap **Near me** and refuse.

**Expected:** "Location needed", and the filter does not change.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-04 Post shortcuts
**Who:** reader B
1. On A's post tap the owner, then back.
2. Tap the book, then back.
3. Tap "Meet at", then back.
4. Tap **Message**.

**Expected:** Profile, book details, the filtered map and a chat naming the book, in that order.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-05 Bookmark a post
**Who:** reader B
1. Tap the bookmark on A's post.
2. Tap **View** in the confirmation.
3. Return, tap the bookmark again, try **Keep**, then **Remove**.

**Expected:** "Saved to your wishlist", View opens the wishlist, and removing asks first.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-06 My listings
**Who:** owner A
1. Open Feed → My listings.
2. Check the three counters.
3. Tap a listing's cover, then close the preview.

**Expected:** Listed, Available and Reserved counts are correct. The preview "Your post" shows the post as readers see it.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-07 Hide and show a listing
**Who:** owner A and reader B
1. A switches a listing off and taps **Keep visible**.
2. Switch it off again and tap **Hide**.
3. B refreshes the Feed.
4. A switches it on; B refreshes.

**Expected:** Hiding asks first. B stops seeing it, then sees it again.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-08 Edit a listing
**Who:** owner A
1. Tap **Edit**. Choose **Reserved**.
2. Add a spot, remove a spot, change the times.
3. Tap **Save changes**.

**Expected:** The post shows Reserved and the new places and times. The last spot cannot be removed.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-09 Close the editor with changes
**Who:** owner A
1. Change something in the editor and tap the X.
2. Try **Keep editing**, then **Discard**.

**Expected:** You are asked first; Discard saves nothing.

- [ ] Pass  - [ ] Fail — Notes:

### FEED-10 Remove a listing
**Who:** owner A
1. Edit → **Remove listing** → **Keep listing**.
2. Remove again and confirm.
3. Open Library.

**Expected:** The post disappears. The book stays in the library as "Not listed".

- [ ] Pass  - [ ] Fail — Notes:

### FEED-11 Empty states
**Who:** account C
1. Open My listings.
2. In an empty Community filter, tap **Edit my meetup spots**.

**Expected:** "You haven't listed any books" with **List a book**. The second button opens Settings, and back works.

- [ ] Pass  - [ ] Fail — Notes:

## 8. Map

### MAP-01 Open the map and allow location
**Who:** reader A
1. Tap "Meet at" on a Feed post.
2. Allow location.
3. Tap the X on "Spots with:".

**Expected:** The map shows the post's places. Clearing the filter shows all spots with book counts.

- [ ] Pass  - [ ] Fail — Notes:

### MAP-02 Location refused or off
**Who:** reader who refuses location
1. Open the map and refuse.
2. Tap the locate button. Refuse again until Android stops asking.
3. Tap it once more.

**Expected:** The map still works. A message explains; once blocked it offers **Open settings**.

- [ ] Pass  - [ ] Fail — Notes:

### MAP-03 Spot list
**Who:** reader A
1. Tap the list button.
2. Tap **Nearest first**.
3. Tap a spot.

**Expected:** Spots list with type, book count and distance. Sorting changes the order. Tapping centres the map and opens the spot.

- [ ] Pass  - [ ] Fail — Notes:

### MAP-04 Spot details
**Who:** reader B
1. Tap a pin with books.
2. Tap "owners" under a book.
3. Open **Spot info**.
4. Tap an owner, go back, then tap a book.
5. Close the sheet.

**Expected:** Books, owner names, address, hours and safety note show. Owner and book open their screens. A tap on empty map also closes the sheet.

- [ ] Pass  - [ ] Fail — Notes:

### MAP-05 Empty and busy spots
**Who:** reader A
1. Tap a spot with no books.
2. If a spot has more than 10 books, search it. If more than 20, tap **Show more**.

**Expected:** "No books here yet." The search filters, and Show more loads the rest.

- [ ] Pass  - [ ] Fail — Notes:

### MAP-06 Wishlist highlight
**Who:** reader B with A's book on the wishlist
1. Open the map.

**Expected:** A's spot shows a star, and the legend "Has a book from your wishlist" appears.

- [ ] Pass  - [ ] Fail — Notes:

## 9. Messages and chat

### CHAT-01 No messages yet
**Who:** account C
1. Open the Messages tab.
2. Tap **Go to the Feed**.

**Expected:** "No messages yet", and the button opens the Feed.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-02 Start a chat from each entry point
**Who:** reader B
1. A's profile → **Send message**. Go back.
2. A book A owns → message button. Go back.
3. A's Feed post → **Message**.

**Expected:** All three open the same conversation with A. It appears in Messages only after a message is sent.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-03 Ready-made messages
**Who:** reader B
1. Open the chat from A's book.
2. Tap "Is … still available?".
3. Edit the text, then tap Send.
4. Open the chat from A's profile instead.

**Expected:** Tapping only fills the box. From a book the text names it; from a profile it says "this" or "it". Suggestions hide while the box has text.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-04 Send and receive
**Who:** A and B, both with the app open
1. B sends "Hello".
2. A opens Messages.
3. A opens the chat and replies.

**Expected:** A sees a count on the tab, a bold row and the message under "Today". Opening the chat clears both. B receives the reply live, and B's list shows "You: …" for B's own last message.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-05 Empty and long messages
**Who:** reader B
1. Type only spaces and try Send.
2. Paste more than 2000 characters.
3. Send a message with emoji and several lines.

**Expected:** Spaces cannot be sent. Text stops at 2000. Emoji and line breaks arrive correctly.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-06 Typing and Seen
**Who:** A and B, same chat open
1. B starts typing, then stops for 6 seconds.
2. A sends a message while B watches.

**Expected:** A sees "typing…", which disappears. A's newest message shows "Seen" once B has it open.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-07 Older messages
**Who:** A and B
1. Exchange more than 30 messages.
2. Reopen the chat and scroll to the oldest.
3. Check the unread badge after 10 or more unread chats, if you have them.

**Expected:** Older messages load as you scroll, without jumps or duplicates. The badge shows "9+" above nine.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-08 Send while offline
**Who:** reader B
1. Turn off the network.
2. Send a message.
3. Turn it back on.

**Expected:** "Sending…" shows and Send is disabled until the message is delivered. It arrives once.

- [ ] Pass  - [ ] Fail — Notes:

### CHAT-09 Profile and back inside a chat
**Who:** reader B
1. Tap A's name at the top.
2. On the profile tap **Send message**.
3. Repeat twice, then press back until Home.

**Expected:** No crash and no endless stack of the same chat. This case checks a known risk; record the phone model.

- [ ] Pass  - [ ] Fail — Notes:

## 10. Notifications

Android only. The real API must be running and both phones connected to it.

### PUSH-01 Notification in the background
**Who:** A sends, B receives
1. B allows notifications, then goes to the phone's home screen.
2. A sends a message.
3. B taps the notification.

**Expected:** B sees A's name and the message. Tapping opens that chat.

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-02 App fully closed
**Who:** A sends, B receives
1. B closes the app from recent apps.
2. A sends. B taps the notification.

**Expected:** The app opens straight into the chat.

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-03 Banner inside the app
**Who:** A sends, B receives
1. B stays on Home. A sends.
2. B taps the banner.
3. B stays in that chat while A sends again.

**Expected:** A banner shows for about 4 seconds and opens the chat. No banner while that chat is open.

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-04 Several messages
**Who:** A sends, B receives in the background
1. A sends three messages, a few seconds apart.

**Expected:** One notification for the chat, showing the latest message.

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-05 Notifications refused
**Who:** reader who refuses the permission
1. Refuse notifications, then use the app and chat.

**Expected:** Everything else works; no notification arrives.

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-06 Log out online
**Who:** B logs out, A sends
1. B logs out with the network on.
2. A sends a message.

**Expected:** B's phone shows no notification.

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-07 Log out offline
**Who:** B logs out, A sends
1. B turns off the network and logs out.
2. B turns the network on, closes the app and opens it again. Wait 30 seconds.
3. B stays signed out. A sends a message.

**Expected:** No notification on B's phone. A message sent between going online and reopening the app may still arrive (known limit).

- [ ] Pass  - [ ] Fail — Notes:

### PUSH-08 Switching accounts on one phone
**Who:** B logs out, C logs in on the same phone
1. A sends a message to B.
2. A sends a message to C.

**Expected:** Only C's notification arrives.

- [ ] Pass  - [ ] Fail — Notes:

## 11. Block and report

### SAFE-01 Block
**Who:** A blocks B
1. In the chat, ⋮ → **Block** → **Cancel**.
2. ⋮ → **Block** → confirm.

**Expected:** Cancel changes nothing. A sees "You blocked (name). Unblock to send messages." and no text box.

- [ ] Pass  - [ ] Fail — Notes:

### SAFE-02 Blocked reader tries to message
**Who:** B (blocked by A)
1. B opens the chat and sends a message.
2. B types while A watches.

**Expected:** "Message not sent — You can't send messages to this reader." The text returns to the box. A sees no message, notification or "typing…".

- [ ] Pass  - [ ] Fail — Notes:

### SAFE-03 Unblock
**Who:** A, then B
1. A taps **Unblock**.
2. B sends a message.

**Expected:** A's text box returns and the message arrives.

- [ ] Pass  - [ ] Fail — Notes:

### SAFE-04 Report a reader
**Who:** A reports B
1. A and B exchange two messages.
2. A: ⋮ → **Report**. Check **Send report** before choosing a reason.
3. Choose "Scam or fraud", add details, send.
4. Tap **Not now**.

**Expected:** Send works only after choosing a reason. "Report sent" offers to block. A document appears in `Reports` with A, B, the reason and details.

- [ ] Pass  - [ ] Fail — Notes:

### SAFE-05 Report then block
**Who:** C reports B
1. C chats with B, reports B, and taps **Block** in the pop-up. Confirm.

**Expected:** The report is saved and B is blocked.

- [ ] Pass  - [ ] Fail — Notes:

### SAFE-06 Cancel and reopen the report sheet
**Who:** reader A
1. Open Report, choose a reason, type details, tap **Cancel**.
2. Open Report again.
3. Try details longer than 500 characters.

**Expected:** The sheet starts empty. Details stop at 500.

- [ ] Pass  - [ ] Fail — Notes:

## 12. Admin dashboard

Open `http://localhost:3000/admin` on the computer running the API. SAFE-04 and SAFE-05 must be done first.

### ADM-01 Wrong sign-in
**Who:** visitor
1. Enter the right email with a wrong password.
2. Enter a wrong email with the right password.

**Expected:** "Wrong email or password." both times.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-02 Sign in and out
**Who:** admin
1. Sign in.
2. Refresh the browser page.
3. Tap **Sign out**, then use the browser's back button.

**Expected:** Overview opens and survives a refresh. After signing out no data is visible.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-03 Overview
**Who:** admin
1. Compare the counters with the Firebase console.
2. Click each counter.

**Expected:** Open reports, suspended, users, inactive, listings, conversations and blocks are correct and open their pages. "Needs attention" shows the oldest open report.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-04 Report list
**Who:** admin
1. Open **Reports** and click Open, Actioned, Dismissed and All.

**Expected:** Each filter shows only its reports, with reporter, reported, reason and date.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-05 Review a report
**Who:** admin
1. Open SAFE-04's report with **Review**.
2. Open **Activity**.

**Expected:** Details, both profiles, block status, history, the conversation and listings show. Activity records "Opened a reported conversation".

- [ ] Pass  - [ ] Fail — Notes:

### ADM-06 Reason is required
**Who:** admin
1. On a report click **Dismiss** and confirm with an empty reason, then with spaces only.
2. Click **Cancel**.

**Expected:** Neither is accepted. Cancel changes nothing.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-07 Dismiss and reopen
**Who:** admin
1. Dismiss a report with a reason.
2. Open it under Dismissed and click **Reopen** with a reason.

**Expected:** It moves to Dismissed, then back to Open. Both actions appear in Activity.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-08 Mark actioned
**Who:** admin
1. Click **Mark actioned** with a reason.

**Expected:** It moves to Actioned; the reported account is not suspended.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-09 Users
**Who:** admin
1. Open **Users**.
2. Search by name, email and ID.
3. Use all, active, inactive and suspended.
4. Open one user.

**Expected:** Search and filters work. The user page shows reports, blocks, listings and admin history.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-10 Remove a listing
**Who:** admin, then readers
1. A lists a test book.
2. **Listings** → **Remove** on that post, with a reason.
3. B refreshes the Feed; A opens Library.

**Expected:** The post is gone, the book stays in A's library, and Activity records it.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-11 Blocks
**Who:** admin
1. Open **Blocks**.

**Expected:** "Most blocked" and "All blocks" match the app. Blocks cannot be edited here.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-12 Reader text stays text
**Who:** reader A, then admin
1. A sets the username to `<b>x</b>` and reports B with details `<img src=x onerror=alert(1)>`.
2. Admin opens that report.
3. Restore A's username.

**Expected:** The characters show as typed. No bold text, image or pop-up.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-13 Session ends on restart
**Who:** admin
1. While signed in, restart the API.
2. Click **Refresh**.

**Expected:** "Your session ended. Sign in again."

- [ ] Pass  - [ ] Fail — Notes:

### ADM-14 Sign-in limit
**Who:** visitor (run after every other case in this section: it locks sign-in for 15 minutes)
1. Enter a wrong password up to 11 times.

**Expected:** By the 11th attempt (sooner if you signed in during the last 15 minutes) it says "Too many requests. Try again shortly."

- [ ] Pass  - [ ] Fail — Notes:

### ADM-15 Dashboard not configured
**Who:** developer
1. Remove `ADMIN_PASSWORD` from `server/.env`, restart, and try to sign in.
2. Restore it.

**Expected:** A message asks to set the admin email and password on the server.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-16 Inactive accounts
**Who:** admin
1. Users → **Inactive**.

**Expected:** Only accounts unused for 180 days or more. If none exist, the list is empty; hiding their listings is covered by automated tests.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-17 Activity log
**Who:** admin (after ADM-05, ADM-07, ADM-08, ADM-10 and SUS-06; come back if not done yet)
1. Open **Activity**.
2. Find one entry for each action you took: opened a conversation, dismissed, reopened, marked actioned, removed a listing, suspended and restored.
3. For each, compare **When**, **Action**, **Admin**, **About** and **Reason** with what you did.
4. Click a name under **About**, then go back.

**Expected:** Newest entries are first. Admin shows the sign-in email and Reason shows your note. "Opened a reported conversation" names both readers and shows "—" as the reason. Names open the user page.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-18 Suspending from a report is logged twice
**Who:** admin, with an open report about a test account
1. Open the report and click **Suspend and close** with a reason.
2. Open **Activity**.
3. Restore the account from **Users**.

**Expected:** Both "Suspended an account" and "Closed a report: action taken" appear with your reason.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-19 Listings page
**Who:** owner A, then admin
1. A prepares one Available post with a note, one Reserved and one hidden.
2. Admin opens **Listings**.
3. Compare the number in the heading with the rows, and check **Book**, **Owner**, **Status**, **Note** and **Updated**.
4. Click an owner name, then go back.

**Expected:** All posts are listed, hidden ones included, with title, author, owner, status, note ("—" if empty) and date. The owner name opens the user page.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-20 Cancel removing a listing
**Who:** admin
1. On **Listings**, click **Remove** on a test post.
2. Read the pop-up and click **Cancel**.
3. Click **Remove** again, leave the reason empty and click **Remove listing**.
4. Click **Cancel**, then **Refresh**.

**Expected:** The pop-up names the book and says it stays in the owner’s library. Nothing is removed without a reason or after cancelling, and Activity has no new entry.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-21 Inactive owner note
**Who:** admin (skip if no test account has been unused for 180 days)
1. Open **Listings** and find a post by an inactive account.
2. As reader B, refresh the Feed.

**Expected:** The row says "Hidden: owner inactive" and B does not see the post. If skipped, write "no inactive account".

- [ ] Pass  - [ ] Fail — Notes:

### ADM-22 Suspend and restore from Blocks
**Who:** admin (a test account must be blocked: do SAFE-01 or SAFE-05)
1. Open **Blocks**. Under **Most blocked**, check **Blocked by** and **Reports** for the test account.
2. Click **Suspend account**, then **Cancel**.
3. Click it again, enter a reason and confirm.
4. Click **Restore account** on the same row, enter a reason and confirm.
5. Open **Activity**.

**Expected:** Cancel changes nothing. The account shows as suspended and the button changes to Restore account, then back. Both actions are logged.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-23 Suspend from a report profile card
**Who:** admin, with an open report about a test account
1. Open the report. On the **Reported user** card click **Suspend account** and enter a reason.
2. Check the report status and the buttons at the top.
3. Click **Restore account** on the same card.

**Expected:** The account is suspended but the report stays **Open**, and "Suspend and close" is hidden while suspended. Restoring brings the button back.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-24 Suspend and restore the reporter
**Who:** admin, with a report filed by a test account
1. Open the report. On the **Reporter** card click **Suspend account** with a reason.
2. Click **Restore account** with a reason.

**Expected:** Only the reporter changes; the reported user does not.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-25 Remove a listing from a report
**Who:** admin, with a report about a test account that has a post
1. Open the report and scroll to **Their listings**.
2. Click **Remove**, then **Cancel**.
3. Click **Remove**, enter a reason and confirm.
4. As reader B, refresh the Feed.

**Expected:** The post leaves the list and the Feed, the report stays as it was, and the book stays in the owner’s library.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-26 Remove a listing from a user page
**Who:** admin
1. **Users** → a test account with a post → **Listings**.
2. Click **Remove**, enter a reason and confirm.
3. Check **Admin actions** on the same page.

**Expected:** The post is gone from the page and the Feed, and "Removed a listing" appears with your reason.

- [ ] Pass  - [ ] Fail — Notes:

### ADM-27 Moving around the dashboard
**Who:** admin
1. Click each menu item: Overview, Reports, Users, Listings, Blocks, Activity.
2. Open a report, click **← All reports**; open a user, click **← All users**.
3. Use the browser’s back and forward buttons.
4. Stop the API, click **Refresh**, then start it again, click **Refresh** and sign in.

**Expected:** The current page is highlighted and links and browser buttons work. With the API off, "Could not load this page" shows. After restarting you are asked to sign in again.

- [ ] Pass  - [ ] Fail — Notes:

## 13. Suspended reader

S needs a username, an owned book, a Feed post and a chat with A. A reports S first.

### SUS-01 Suspend from a report
**Who:** admin, S signed in on a phone
1. Open A's report about S and click **Suspend and close** with a reason.

**Expected:** The report is Actioned and S shows as suspended.

- [ ] Pass  - [ ] Fail — Notes:

### SUS-02 Signed-in suspended reader
**Who:** S, immediately after SUS-01
1. Send a message to A.
2. Pull to refresh the Feed.
3. Try to report A.
4. Try **I own this** on a new book.

**Expected:** The message is refused, the Feed shows an error, and the report and new book are refused. (Editing the profile may still work for up to an hour; known limit.)

- [ ] Pass  - [ ] Fail — Notes:

### SUS-03 Cannot log in
**Who:** S
1. Log out, then log in.

**Expected:** "This account has been suspended."

- [ ] Pass  - [ ] Fail — Notes:

### SUS-04 What others see
**Who:** reader A
1. Refresh the Feed and open S's profile.

**Expected:** S's posts are gone, and S is no longer listed as an owner in Search, Book Detail or the map (the API must be running).

- [ ] Pass  - [ ] Fail — Notes:

### SUS-05 Restore
**Who:** admin, then S
1. Users → S → **Restore account** with a reason.
2. S logs in and sends a message.
3. Check S's listings.

**Expected:** S can log in and send again. Old listings stay hidden until S turns them on.

- [ ] Pass  - [ ] Fail — Notes:

### SUS-06 Suspend from the Users page
**Who:** admin
1. Users → S → **Suspend account**, then restore it.

**Expected:** Both work and appear in Activity.

- [ ] Pass  - [ ] Fail — Notes:

## 14. Delete account

Use only accounts D and E, or new ones. Deletion cannot be undone.

**Prepare:** D and E each add books. D picks spots, lists two books, hides one, wishlists a book,
chats with B and blocks C. E chats with A, and A **reports** E.

### DEL-01 Cancel
**Who:** D
1. Settings → **Delete account** → **Cancel**.

**Expected:** Nothing changes.

- [ ] Pass  - [ ] Fail — Notes:

### DEL-02 Old sign-in
**Who:** D, signed in more than 5 minutes ago
1. Delete account → **Delete Everything**.

**Expected:** "Please log out and log back in before deleting." Nothing is deleted. (Other failures say what went wrong and whether any data was removed.)

- [ ] Pass  - [ ] Fail — Notes:

### DEL-03 API off
**Who:** D
1. Log out and in. Stop the API.
2. Delete account and confirm.
3. Check D's books, posts and chats. Start the API.

**Expected:** "Could not delete account". D stays signed in and nothing is missing.

- [ ] Pass  - [ ] Fail — Notes:

### DEL-04 Demo mode
**Who:** D, with the API started by `npm run demo`
1. Log out and in, then delete the account.
2. Check Firestore. Switch back to `npm start`.

**Expected:** "Could not delete account". D's account and real chats remain.

- [ ] Pass  - [ ] Fail — Notes:

### DEL-05 Successful deletion
**Who:** D, then A and B
1. Note the map counts at D's spots.
2. D logs out and in, then deletes the account.
3. B checks Messages and the Feed.
4. Check the Firebase console.

**Expected:** D returns to the signed-out screens and cannot log in. D's posts (including hidden) are gone, counts drop, the chat with B is gone, and no D documents remain in `Users`, `bookOwners` or `listings`.

- [ ] Pass  - [ ] Fail — Notes:

### DEL-06 A reported chat is kept
**Who:** E, then A and the admin
1. E logs out and in, then deletes the account.
2. A opens Messages and the chat with E.
3. Admin opens A's report.

**Expected:** E's account is deleted, but the reported chat remains. A sees "Deleted account" in the chat and cannot send. The admin can still read the messages. The list may show "Reader", or E's old name until the app restarts.

- [ ] Pass  - [ ] Fail — Notes:

## 15. Connection problems

### NET-01 Feed with the API off
**Who:** reader A
1. Stop the API and open Feed → Community and My listings.
2. Start it and tap **Try again**.

**Expected:** "Couldn't load the Feed" with Try again, then the posts load.

- [ ] Pass  - [ ] Fail — Notes:

### NET-02 Other screens with the API off
**Who:** reader A
1. With the API off, open Home, Library, a book, the map, a profile and a chat.
2. Send a chat message.

**Expected:** All open. Listing labels and "nearby" counts may be missing. Profile listings say they could not load. The message is delivered without a notification.

- [ ] Pass  - [ ] Fail — Notes:

### NET-03 Listing screens with the API off
**Who:** owner A
1. Open the listing form and the spot chooser.

**Expected:** An error with **Try again**; no crash.

- [ ] Pass  - [ ] Fail — Notes:

### NET-04 No internet
**Who:** reader A
1. Turn off all networks and visit every tab.
2. Open Settings and a chat.
3. Turn the network on and retry.

**Expected:** No crash. Screens show saved data or a retry message and recover. Settings never saves empty fields over your profile.

- [ ] Pass  - [ ] Fail — Notes:

### NET-05 Normal heavy use
**Who:** A and B on the same network
1. Browse quickly for two minutes.

**Expected:** Neither sees "Too many requests".

- [ ] Pass  - [ ] Fail — Notes:

## 16. Access control

Run on a computer. In the Firebase console open Firestore → Rules → **Rules Playground**. Playground
requests change no data. Turn **Authenticated** on and enter the UID where a case names a reader.
A chat id is the two UIDs in sorted order joined by `_`.

### SEC-01 API without signing in
**Who:** visitor
1. Run `curl.exe -i http://localhost:3000/v1/feed`.
2. Run `curl.exe -i -X DELETE http://localhost:3000/v1/me/chats`.
3. Run `curl.exe -i http://localhost:3000/v1/admin/overview`.
4. Run `curl.exe -i http://localhost:3000/health`.

**Expected:** Steps 1 to 3 answer `401`. Health answers `200`.

- [ ] Pass  - [ ] Fail — Notes:

### SEC-02 Outsider reads a chat
**Who:** C
1. Simulate **get** on `/Chats/{A_B}` as C.
2. Simulate **get** on `/Chats/{A_B}/Messages/{a real message id}` as C.
3. Repeat step 1 as A.

**Expected:** Denied for C, allowed for A.

- [ ] Pass  - [ ] Fail — Notes:

### SEC-03 Private reader data
**Who:** C
1. Simulate **get** on `/Users/{A}/blocked/{B}` and `/Users/{A}/fcmTokens/test` as C.
2. Simulate **create** on `/Users/{A}/myBooks/test` as C.

**Expected:** All denied.

- [ ] Pass  - [ ] Fail — Notes:

### SEC-04 Server-only data
**Who:** any reader
1. Simulate **get** on `/Reports/test`, `/Suspended/{A}` and `/AdminActions/test`.
2. Simulate **create** on `/listings/test`.

**Expected:** All denied.

- [ ] Pass  - [ ] Fail — Notes:

### SEC-05 Signed out
**Who:** visitor (Authenticated off)
1. Simulate **get** on `/Users/{A}` and `/Chats/{A_B}`.

**Expected:** Both denied.

- [ ] Pass  - [ ] Fail — Notes:

## 17. Server deployment

Only the person deploying runs these. See `server/DEPLOY.md`.

### DEP-01 Deploy and open
**Who:** developer
1. Run `.\scripts\deploy-server.ps1 -User your-username`.
2. Open `https://taletradeadmin.dcism.org`.

**Expected:** The script ends with "Deployed." and the site opens the admin sign-in.

- [ ] Pass  - [ ] Fail — Notes:

### DEP-02 Port is not public
**Who:** developer, on a network outside the university
1. Open `http://ver.dcism.org:20344/health`.

**Expected:** It does **not** respond. If it does, record a fail and tell the team.

- [ ] Pass  - [ ] Fail — Notes:

### DEP-03 Phone uses the deployed API
**Who:** reader A
1. Set `TALETRADE_API_URL=https://taletradeadmin.dcism.org`, restart Metro with `--reset-cache` and rebuild.
2. Repeat FEED-01, LIST-02 and PUSH-01.

**Expected:** All pass against the deployed server.

- [ ] Pass  - [ ] Fail — Notes:

---

## 18. Meetup spot suggestions

Needs the real API with the suggestion feature and the dashboard signed in. Approved test spots are visible to
everyone and the dashboard cannot remove them: afterwards delete them in the Firebase console (`meetupSpots`)
and remove them from test accounts’ meetup preferences.

### SPOT-01 Open the suggestion screen
**Who:** reader A
1. Profile tab → settings icon → **Meetup preferences**.
2. Tap **Suggest a place**.
3. Press back.

**Expected:** "Suggest a place" shows a map preview, "About the place" fields and "Your suggestions" ("Nothing suggested yet." the first time). Back returns to Settings.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-02 Use the full-screen map
**Who:** reader A
1. Tap **Open map and drop a pin**.
2. Drag the map and pinch to zoom.
3. Check **Use this place** before tapping the map.
4. Tap the map, then tap **Use this place**.
5. Tap **Move the pin**, then press the phone’s back button.

**Expected:** The map opens full screen and moves and zooms smoothly. Grey dots mark existing spots. The button works only after a pin is placed. Back closes the map and keeps the form.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-03 Name and city follow the pin
**Who:** reader A (API running)
1. Drop a pin on a named building and return to the form.
2. Move the pin to a named place in another city, for example from Cebu City to Mandaue.
3. Move it to a spot with no label, such as open water.

**Expected:** Name and city fill in, then change to match each new pin. Where nothing is known, the old values clear and are not left behind.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-04 Typed values are kept
**Who:** reader A
1. Drop a pin, then type your own name and city.
2. Move the pin somewhere else.
3. Clear both boxes and move the pin again.

**Expected:** Your typed name and city stay when the pin moves. Cleared boxes fill automatically again.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-05 Required fields
**Who:** reader A
1. On an empty form tap **Send for review**.
2. Drop a pin, clear the name, and send.
3. Enter a 2-letter name and send.
4. Enter a valid name without choosing a type, and send.
5. Choose a type, clear the city, and send.

**Expected:** In order: "Tap the map to mark where the place is.", then "Enter the name of the place (at least 3 characters)." twice, "Choose what kind of place it is.", "Enter the city." Nothing is sent.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-06 Text limits
**Who:** reader A
1. Type past 60 characters in Name and City, 120 in Address, 80 in Opening hours and 280 in the reason.

**Expected:** Each box stops at its limit.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-07 Send a suggestion
**Who:** reader A
1. Drop a pin on a test place, complete the name, type and city, and add an address, hours and reason.
2. Tap **Send for review**, then close the pop-up.
3. Reopen Settings → Meetup preferences.

**Expected:** "Suggestion sent". The form clears and the place appears under "Your suggestions" as "Waiting for review". It is not yet in the list of meetup spots.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-08 Duplicates
**Who:** reader A
1. Send the same name and city as SPOT-07 again.
2. Send the name and city of an existing meetup spot, in capital letters.

**Expected:** "Could not send": "You already suggested that place.", then "That place is already a meetup spot."

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-09 Limit of five waiting
**Who:** reader A
1. Send new suggestions until five are waiting.
2. Send a sixth.

**Expected:** The sixth is refused: "You have 5 suggestions waiting for review. Try again later." Another reader can still send one.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-10 Leave with an unsent suggestion
**Who:** reader A
1. Drop a pin or type a name, then press back.
2. Tap **Keep editing**.
3. Press back and tap **Discard**.
4. Open the screen and press back without changing anything.

**Expected:** "Discard this suggestion?" appears. Keep editing stays; Discard leaves. An untouched form closes without asking.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-11 API off
**Who:** reader A
1. Stop the API and open **Suggest a place**.
2. Fill in the form and send.
3. Start the API and tap **Try again** under "Your suggestions".

**Expected:** "Couldn’t load your suggestions." and "Could not send". The form keeps what you typed, and the list loads after the API returns.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-12 Review queue
**Who:** admin (after SPOT-07)
1. Check **Spot suggestions to review** on Overview and click it.
2. Use the pending, approved, declined and all filters.
3. Click **Review** on SPOT-07’s suggestion.
4. Click **Check the location on OpenStreetMap**.

**Expected:** The count matches the pending list. The review shows the sender, reason, details, spots within 200 m (or "None. This does not look like a duplicate.") and a map link at the right place.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-13 Nearby spot warning
**Who:** reader B, then admin
1. B suggests a differently named place right beside an existing spot.
2. Admin opens its review.

**Expected:** The existing spot is listed under "Spots within 200 m" with its distance.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-14 Approve with corrections
**Who:** admin
1. On SPOT-07’s review, correct the name and add a safety note.
2. Click **Approve** and confirm with an empty reason, then enter one and click **Approve spot**.
3. Check the approved and pending filters and **Activity**.

**Expected:** A reason is required. The suggestion becomes approved with no buttons left, and Activity shows "Approved a meetup spot". The new spot does not list itself as a nearby duplicate.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-15 Approved spot reaches readers
**Who:** reader A and reader B (after SPOT-14)
1. A reopens **Suggest a place**.
2. Both open Settings → Meetup preferences, choose the new spot and save.
3. Open the map, and after a minute open the spot chooser in the listing form.

**Expected:** A sees "Approved" with the admin’s reason. The corrected name appears in Settings, on the map with its safety note, and in the spot chooser.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-16 Decline
**Who:** admin, then the sender
1. Open another pending suggestion, click **Decline**, then **Cancel**.
2. Decline it with a reason.
3. The sender reopens **Suggest a place**.

**Expected:** Cancel changes nothing. The sender sees "Not approved" with the reason, no spot is added, and Activity shows "Declined a meetup spot".

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-17 Invalid corrections
**Who:** admin
1. On a pending suggestion clear the latitude, then try to approve with a reason.
2. Restore it, clear the city and try again.

**Expected:** An error explains the problem. The suggestion stays pending and no spot is added.

- [ ] Pass  - [ ] Fail — Notes:

### SPOT-18 Deleted account
**Who:** reader D, then admin
1. D sends two suggestions; the admin approves one.
2. D logs out and in, then deletes the account.
3. Admin refreshes Suggestions and checks the meetup spots.

**Expected:** D’s suggestions are gone from the dashboard. The approved spot remains.

- [ ] Pass  - [ ] Fail — Notes:

## Automated tests

Run `npm test` from the repository root. They cover server rules that are hard to test by hand:
notification limits and blocked readers, the recent sign-in rule for deleting chats, kept reported
chats, admin actions, inactive accounts, listing validation, spot suggestions, pin autofill and rate limits. They do not tap through
the app or test the Firestore rules.

## Known limits (do not report as new bugs)

- Messages are not end-to-end encrypted. Push notifications are Android only and need the API.
- The listing editor cannot change condition, exchange type or note, or add a new pin.
- "Wishlist matches" and the map star match only the exact same edition.
- Blocking does not hide profiles or posts.
- Reports have no rate limit. A report sent offline may say "Report sent" before it uploads.
- Reported chats are kept after account deletion.
- When the API is unreachable, suspended and inactive readers can still appear in book owner lists.
- All admins share one login.
- The dashboard cannot edit or remove an approved spot, and readers are not notified of a decision.

## Reporting a problem

Send the case ID, the steps you took, what happened, the phone model and Android version, a
screenshot, and the API terminal output. Remove emails, keys and tokens before sharing.

## Sign-off

| Tester | Date | Commit tested | Passed | Failed | Not run |
|---|---|---|---|---|---|
| | | | | | |
