# BOA Utilities

Static site for **Bruce Outreach Academy**, hosted on GitHub Pages.

| Page | Purpose |
| --- | --- |
| `index.html` | Student enrollment form (2026–2027). Submits to a Google Apps Script web app that appends rows to the enrollment spreadsheet. |
| `portfolio.html` | Portfolio work-sample upload. Sends photos/PDFs to a Google Apps Script web app that files them in Google Drive, one folder per student. Supports bulk uploads with a subject per file. |
| `review.html` | Parent review request form: parent/guardian details, semester, curriculum by subject, in-person or Google Meet scheduling, and transcript (document upload or fill-in form). |

Two standalone Apps Script projects back the site:

- `apps-script/PortfolioUploader.gs` — portfolio work-sample uploads (files go to Drive).
- `apps-script/ReviewManager.gs` — review scheduling, transcripts, confirmation emails, and spreadsheet rows for evaluations.

Both are **standalone** Apps Script projects (a spreadsheet can only have one bound script project, and
the enrollment script already owns it).

> **Retention notice:** Work examples are deleted after reviews are finished. Transcripts and
> reviews are kept. This notice is shown on the portfolio and review pages.

---

## Portfolio uploads — one-time setup

### 1. Create the Apps Script project

1. Go to <https://script.google.com> → **New project**.
2. Name it `BOA Portfolio Uploader`.
3. Replace the contents of `Code.gs` with this repo's `apps-script/PortfolioUploader.gs`.
4. At the top of the file, set `CONFIG.SPREADSHEET_ID` to the enrollment spreadsheet ID
   (the long ID in `https://docs.google.com/spreadsheets/d/<ID>/edit`).
5. Optional: set `CONFIG.ROOT_FOLDER_ID` to the exact Drive folder ID for the portfolio
   root (find it in the folder URL: `https://drive.google.com/drive/folders/<ID>`). This is
   the reliable choice when Drive has multiple folders with the same name (e.g. several
   `2026` folders). When blank, the script falls back to `ROOT_FOLDER_NAME`
   (`BOA Portfolio 2026-2027`), creating it if needed.

The spreadsheet is only **read** — to confirm the parent's email and find the student's
enrolled name. No tab is created and nothing is written to it.

### 2. Deploy as a web app

1. **Deploy → New deployment → Web app**.
2. **Execute as:** *Me*.
3. **Who has access:** *Anyone* (the page validates the parent email itself).
4. Authorize when prompted (Drive + Sheets scopes).
5. Copy the **`/exec`** URL.

### 3. Connect the page

In `portfolio.js`, replace:

```js
const PORTFOLIO_SCRIPT_URL = 'PASTE_PORTFOLIO_WEB_APP_URL_HERE';
```

with the `/exec` URL, then commit and push. Until this is set, the page shows a
"not connected yet" message and refuses to upload.

### 4. Test

Open `https://jberg03.github.io/boa-utilities/portfolio.html`, upload a couple of photos
using an email that appears on the enrollment form, and confirm:

- files appear in Drive under `BOA Portfolio 2026-2027/<Student>/<Subject>/`
- the family has view access to their student's folder
- a bad email (not on the enrollment form) is rejected with a clear message
- selecting files for different subjects uploads each file into the right subject folder
- "Save Draft" remembers text fields in the browser (files must be re-selected)

---

## How portfolio files are stored

```
BOA Portfolio 2026-2027/          ← CONFIG.ROOT_FOLDER_ID / CONFIG.ROOT_FOLDER_NAME
  └── Alex Smith/                 ← student's name as enrolled
        ├── Math/
        │     └── 2026-12-10_IMG_1234.jpg
        └── Reading/
              └── 2026-12-11_narration.pdf
```

- There is no "Date of Work" field; filenames use the upload date.
- The uploading email, subject, and notes are stored in each file's **description**
  (Drive → right-click → File information → Details).
- Images are resized to a max 1600 px edge and re-encoded before upload, so a phone photo
  is usually a few hundred KB.
- Bulk uploads: many files can be submitted at once. One subject can be applied to all
  files, and any file can be given its own subject in the file list. The page batches
  files into a few requests automatically.
- Duplicate filenames get a `_2`, `_3`, … suffix rather than overwriting.
- Drafts: text fields are auto-saved in the browser (`localStorage`), with a "Save Draft"
  button. Drafts clear after a successful upload.

### Sharing with a reviewer

At review time you can either:

- run `sharePortfolioWithReviewer()` from the Apps Script editor (it prompts for the reviewer's
  email and shares the whole portfolio folder), or
- open the folder in Drive, right-click → **Share**, and add the reviewer's email as a Viewer.

Use `showPortfolioFolder()` from the editor to print the folder link.

---

## Review system — one-time setup

The parent fills in their half of the review form (contact details, curriculum, scheduling,
transcript). The reviewer completes the evaluation columns in the spreadsheet after the review.

### 1. Create the Apps Script project

1. Go to <https://script.google.com> → **New project**.
2. Name it `BOA Review Manager`.
3. Replace the contents of `Code.gs` with this repo's `apps-script/ReviewManager.gs`.
4. At the top of `CONFIG`, set:
   - `SPREADSHEET_ID` — the enrollment spreadsheet ID (same as the portfolio uploader).
   - `ADMIN_EMAIL` — where new booking notifications are sent.
   - `MEET_LINK` — the standing Google Meet link emailed to families who choose a virtual
     review. Leave the `PASTE_` placeholder to fall back to "Your Google Meet link will be
     emailed to you before the review."
   - `REVIEW_TEMPLATE_ID` (optional) — a Google Doc template ID. It is already set to the
     academy's *Homeschool Semester Portfolio Review Form* template
     (`1ilAP2WbHxl1QzE9lnzTcvsHx8yWRhNaLRIbWHyjp-dg`). The script clones it per student and
     fills its labeled fields — no placeholder tags are required. `createReviewTemplateDoc()`
     (step 5) remains available if you ever want to generate a placeholder-based template
     instead; its stored ID overrides this value.
   - `CALENDAR_ID` (optional) — calendar to put review events on. Leave blank to use your
     default calendar.
   - `TRANSCRIPTS_FOLDER_ID` / `REVIEWS_FOLDER_ID` (optional) — exact Drive folder IDs for
     transcript uploads and filled review documents. Use these when Drive has multiple
     folders with the same name (e.g. several `2026` folders); find an ID in its folder URL:
     `https://drive.google.com/drive/folders/<ID>`. When blank, the script falls back to
     `TRANSCRIPTS_FOLDER_NAME` / `REVIEWS_FOLDER_NAME`.
   - `REVIEW_DAYS` — review days and time ranges to publish with `createReviewSlots()`
     (see step 4).

### 2. Deploy as a web app

1. **Deploy → New deployment → Web app**.
2. **Execute as:** *Me*.
3. **Who has access:** *Anyone* (the page validates the parent email itself).
4. Authorize when prompted (Drive, Sheets, Gmail, Calendar, and Docs scopes).
5. Copy the **`/exec`** URL.

### 3. Connect the page

In `review.js`, replace:

```js
const REVIEW_SCRIPT_URL = 'PASTE_REVIEW_WEB_APP_URL_HERE';
```

with the `/exec` URL, then commit and push.

### 4. Publish review slots

Add your review days to `CONFIG.REVIEW_DAYS` near the top of `ReviewManager.gs`:

```js
REVIEW_DAYS: [
  { date: '2026-12-20', start: '09:00', end: '12:00', slotMinutes: 30 },
  { date: '2026-12-21', start: '13:00', end: '16:00', slotMinutes: 30 }
],
```

Save the file, then run `createReviewSlots()` from the Apps Script editor. The result is
printed in the **Execution log** at the bottom of the editor (and in a pop-up if your
environment supports one).

Slots are written to the **Review Slots** tab (`Slot ID`, `Date`, `Start Time`, `End Time`).
Re-running skips slots that already exist. Each slot holds **one booking**. Use
`showUpcomingReviewSlots()` (results in the Execution log) to check open slots.

> `createReviewSlots()` does not use editor input pop-ups because standalone Apps Script
> projects can silently skip `Browser.inputBox()` when run from the editor.

### 5. Review document template

The template Doc is already preconfigured in `CONFIG.REVIEW_TEMPLATE_ID`:

`https://docs.google.com/document/d/1ilAP2WbHxl1QzE9lnzTcvsHx8yWRhNaLRIbWHyjp-dg/edit`

Each booking copies it into `BOA Reviews 2026-2027/<Student>/` and fills it from the
parent's online form.

**Recommended: use placeholders.** Put `{{TAG}}` tags in the template — keeping the label in
the same cell is fine, e.g. `Student Name: {{STUDENT_NAME}}`. When the script detects any
placeholder tag in the template, it fills only the placeholders and skips label matching.

Supported tags:

- `{{REVIEW_DATE}}` (scheduled review date), `{{REVIEW_TIME}}`, `{{FORMAT}}`, `{{MEET_LINK}}`
- `{{STUDENT_NAME}}`, `{{GRADE_LEVEL}}`, `{{PARENT_NAME}}`, `{{PARENT_EMAIL}}`, `{{PHONE}}`
- `{{SEMESTER}}`, `{{HOMESCHOOL_PROGRAM}}` (alias `{{CURRICULUM}}`)
- `{{LANGUAGE_ARTS}}`, `{{MATH}}`, `{{SOCIAL_STUDIES}}`, `{{SCIENCE}}`, `{{ART}}`,
  `{{MUSIC}}`, `{{HEALTH}}`, `{{PHYSICAL_EDUCATION}}`, `{{ADDITIONAL_EXPERIENCES}}`
- `{{TRANSCRIPT_SUMMARY}}`, `{{TRANSCRIPT_DETAILS}}`

If the template has literal `First Semester` / `Second Semester` bullets and no
`{{SEMESTER}}` tag, the script puts a `✓` next to the selected semester. With `{{SEMESTER}}`
it inserts plain `First Semester` or `Second Semester`.

**Label mode (no placeholders):** the script looks for table cells whose entire text is a
label like `Student Name:` and appends the value next to it. Keep those labels and colons
intact if you use this mode. The script only fills the template — it does not change its
layout.

`createReviewTemplateDoc()` can still generate a starter placeholder-based template named
**BOA Review Form Template**; its ID is stored in script properties (overriding
`CONFIG.REVIEW_TEMPLATE_ID`).

### 6. Test

Open `review.html`, submit a request using an email from the enrollment form, and confirm:

- the row appears in the **Review Requests** tab with the evaluation columns left blank
- the booked slot disappears from the slot picker for the next visitor
- the parent receives a confirmation email; remote bookings include the Google Meet link
- an event appears on your calendar for the slot, with the parent added as a guest
- an uploaded transcript appears in Drive under `BOA Transcripts 2026-2027/<Student>/`
- form-style transcript entries appear in the **Transcript Entries** tab
- a filled review Doc appears under `BOA Reviews 2026-2027/<Student>/` with the parent's
  answers filled in once, the chosen semester shown, and its link in the **Review Doc** column

---

## How review data is stored

The review manager writes to three tabs in the enrollment spreadsheet. Their headers are
deliberately named so the portfolio uploader never mistakes them for the enrollment sheet.

### `Review Slots`

| Slot ID | Date | Start Time | End Time |
| --- | --- | --- | --- |

### `Review Requests`

One row per booking. The parent fills the first half:

`Timestamp`, `Slot ID`, `Review Date`, `Start Time`, `End Time`, `Format`, `Meet Link`,
`Parent Name`, `Parent Email`, `Phone`, `Student`, `Grade Level`, `Semester`, `Curriculum`,
`Language Arts/English`, `Math`, `Social Studies`, `Science`, `Art`, `Music`, `Health`,
`Physical Education`, `Additional Home Instruction Experiences`,
`Transcript Mode`, `Transcript File`, `Review Doc`

After the review, the reviewer fills the evaluation half directly in the sheet:

`Subjects Reviewed`, `Progress Assessment`, `Narrative Comments`, `Recommendation`,
`Reviewer Name`, `Review Completed Date`

(The same evaluation section also appears blank in the student's cloned review Doc.)

### `Transcript Entries`

When a parent fills in the transcript form, each course becomes a row:

`Timestamp`, `Parent Email`, `Student`, `Review Date`, `Course`, `Grade`, `Progress`

### Transcript documents

```
BOA Transcripts 2026-2027/        ← CONFIG.TRANSCRIPTS_FOLDER_ID / CONFIG.TRANSCRIPTS_FOLDER_NAME
  └── Alex Smith/
        └── 2026-12-10_transcript.pdf
```

Transcripts are kept permanently and are separate from the portfolio work-example folders.
Use `showTranscriptsFolder()` from the editor to print the transcripts folder link.

### Review documents

```
BOA Reviews 2026-2027/           ← CONFIG.REVIEWS_FOLDER_ID / CONFIG.REVIEWS_FOLDER_NAME
  └── Alex Smith/
        └── Alex_Smith_Review_2026-12-20
```

Each booking copies the preconfigured template Doc into the student's folder and fills in
the parent's half of the form next to the matching labels (details, semester, homeschool
program, subject curriculum). The Doc link is saved in the **Review Doc** column of
`Review Requests`. Use `showReviewsFolder()` from the editor to print the reviews folder
link.

### Calendar + email behaviour

- Each booking creates an event on your default Google Calendar (or `CONFIG.CALENDAR_ID`)
  for the slot, with the parent added as a guest so Google Calendar sends them an invitation.
  The event description includes the parent/student details, curriculum, Meet link, and
  review Doc link.
- The parent also receives the confirmation email (with the Google Meet link if virtual),
  and `ADMIN_EMAIL` receives the booking notification with links to the calendar event and
  review Doc.
- Calendar events and review Doc creation are best-effort: if either fails, the booking is
  still saved and the confirmation still sends.

### Scheduling + draft behaviour

- Slots are checked again under a script lock when a booking is submitted, so two families
  cannot book the same slot.
- The page automatically refreshes the slot list if a chosen time was just taken.
- Parent form fields, scheduling choice, and transcript form rows are auto-saved in the
  browser (`localStorage`) with a "Save Draft" button. Uploaded transcript documents must be
  re-selected after restoring a draft. Drafts clear after a successful submission.

---

## Privacy notes

- Portfolio files and transcripts are **never** stored in this repository or served by GitHub
  Pages; the repo is public. Only the static pages live here.
- Uploads require an email that appears on the enrollment spreadsheet (mother or father email).
- Each family only gets view access to their own student's portfolio folder.
- `CONFIG.SHARE_WITH_FAMILY` can be set to `false` if families should not see the folder at all.
- `CONFIG.STRICT_STUDENT_MATCH` can be set to `false` to accept any student name typed by a
  validated parent (student/folder names then come from what they type).

## Local development

```bash
python3 -m http.server 8000
# then open http://localhost:8000/portfolio.html or review.html
```

Uploads and bookings still go to the live Apps Script deployment — there is no local mock backend.
