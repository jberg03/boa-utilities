# BOA Utilities

Static site for **Bruce Outreach Academy**, hosted on GitHub Pages.

| Page | Purpose |
| --- | --- |
| `index.html` | Student enrollment form (2026–2027). Submits to a Google Apps Script web app that appends rows to the enrollment spreadsheet. |
| `portfolio.html` | Portfolio work-sample upload. Sends photos/PDFs to a Google Apps Script web app that files them in Google Drive, one folder per student. |

`apps-script/PortfolioUploader.gs` is the source of the portfolio uploader. It runs as a
**standalone** Apps Script project (a spreadsheet can only have one bound script project, and
the enrollment script already owns it).

---

## Portfolio uploads — one-time setup

### 1. Create the Apps Script project

1. Go to <https://script.google.com> → **New project**.
2. Name it `BOA Portfolio Uploader`.
3. Replace the contents of `Code.gs` with this repo's `apps-script/PortfolioUploader.gs`.
4. At the top of the file, set `CONFIG.SPREADSHEET_ID` to the enrollment spreadsheet ID
   (the long ID in `https://docs.google.com/spreadsheets/d/<ID>/edit`).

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

---

## How files are stored

```
BOA Portfolio 2026-2027/          ← CONFIG.ROOT_FOLDER_NAME
  └── Alex Smith/                 ← student's name as enrolled
        ├── Math/
        │     └── 2026-12-10_IMG_1234.jpg
        └── Reading/
              └── 2026-12-11_narration.pdf
```

- Filenames are prefixed with the date of the work (or the upload date if no date is given).
- The uploader's email, subject, work date, and notes are stored in each file's **description**
  (Drive → right-click → File information → Details).
- Images are resized to a max 1600 px edge and re-encoded before upload, so a phone photo
  is usually a few hundred KB.
- Duplicate filenames get a `_2`, `_3`, … suffix rather than overwriting.

### Sharing with a reviewer

At review time you can either:

- run `sharePortfolioWithReviewer()` from the Apps Script editor (it prompts for the reviewer's
  email and shares the whole portfolio folder), or
- open the folder in Drive, right-click → **Share**, and add the reviewer's email as a Viewer.

Use `showPortfolioFolder()` from the editor to print the folder link.

---

## Privacy notes

- Portfolio files are **never** stored in this repository or served by GitHub Pages; the repo is
  public. Only the static upload page lives here.
- Uploads require an email that appears on the enrollment spreadsheet (mother or father email).
- Each family only gets view access to their own student's folder.
- `CONFIG.SHARE_WITH_FAMILY` can be set to `false` if families should not see the folder at all.
- `CONFIG.STRICT_STUDENT_MATCH` can be set to `false` to accept any student name typed by a
  validated parent (folder names then come from what they type).

## Local development

```bash
python3 -m http.server 8000
# then open http://localhost:8000/portfolio.html
```

Uploads still go to the live Apps Script deployment — there is no local mock backend.
