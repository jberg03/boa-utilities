/**
 * Bruce Outreach Academy — Portfolio Uploader
 *
 * Receives photos/PDFs from portfolio.html (the GitHub Pages site), files them in
 * Google Drive as:
 *
 *   BOA Portfolio 2026-2027/
 *     └── <Student Name>/
 *           └── <Subject>/
 *                 └── 2026-12-10_IMG_1234.jpg
 *
 * Each request may contain one file (legacy shape) or a batch of files
 * (body.files array), each file with its own subject.
 *
 * No spreadsheet is created or written to. The enrollment spreadsheet is opened
 * read-only, purely to confirm the parent's email and to resolve the student's
 * enrolled name so folders stay consistent.
 *
 * SETUP
 *   1. Go to https://script.google.com → "New project" and paste this file.
 *      (Do NOT open it from the spreadsheet's Extensions menu: a spreadsheet can
 *      only have one bound script project, and your enrollment script owns it.)
 *   2. Set CONFIG.SPREADSHEET_ID below to your enrollment spreadsheet's ID.
 *   3. Deploy → New deployment → Web app
 *        Execute as:      Me
 *        Who has access:  Anyone
 *   4. Copy the /exec URL into PORTFOLIO_SCRIPT_URL in portfolio.js.
 *
 * ADMIN HELPERS (run manually from the script editor — top toolbar "Run"):
 *   - sharePortfolioWithReviewer()  share the whole portfolio folder with a reviewer
 *   - showPortfolioFolder()         print the portfolio folder's link
 */

const CONFIG = {
  // The ID from your enrollment spreadsheet URL:
  // https://docs.google.com/spreadsheets/d/<THIS_PART>/edit
  SPREADSHEET_ID: 'PASTE_ENROLLMENT_SPREADSHEET_ID_HERE',

  // Optional: exact Drive folder ID for the portfolio root folder. When set it
  // takes precedence over ROOT_FOLDER_NAME — use this if you have multiple
  // folders with similar names. Find the ID in the folder's Drive URL:
  // https://drive.google.com/drive/folders/<THIS_PART>
  ROOT_FOLDER_ID: '',

  // Top-level Drive folder name, used only when ROOT_FOLDER_ID is blank.
  // Change the year each school year if you want clean separation.
  ROOT_FOLDER_NAME: 'BOA Portfolio 2026-2027',

  // Give the uploading family view access to their own student's folder.
  SHARE_WITH_FAMILY: true,

  // Reject uploads whose student name does not match an enrolled student for that email.
  STRICT_STUDENT_MATCH: true,

  MAX_FILE_MB: 8,
  // Batches are budgeted client-side to stay well under Apps Script's 50 MB POST cap.
  MAX_REQUEST_CHARS: 32 * 1024 * 1024,
  ALLOWED_MIME_TYPES: [
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'image/heic', 'image/heif', 'application/pdf'
  ]
};

/* ------------------------------------------------------------------ */
/* Web app entry points                                               */
/* ------------------------------------------------------------------ */

function doGet() {
  return ContentService
    .createTextOutput('BOA portfolio uploader is running.')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    return jsonResponse_(handleUpload_(parseBody_(e)));
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
}

/* ------------------------------------------------------------------ */
/* Upload handling                                                    */
/* ------------------------------------------------------------------ */

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    throw new Error('No upload data was received.');
  }
  const raw = e.postData.contents;
  if (raw.length > CONFIG.MAX_REQUEST_CHARS) {
    throw new Error('That file is too large. Please use a file under ' + CONFIG.MAX_FILE_MB + ' MB.');
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    throw new Error('The upload could not be read. Please reload the page and try again.');
  }
  if (!body || typeof body !== 'object') {
    throw new Error('The upload could not be read. Please reload the page and try again.');
  }
  return body;
}

function handleUpload_(body) {
  if (!CONFIG.SPREADSHEET_ID || CONFIG.SPREADSHEET_ID.indexOf('PASTE_') === 0) {
    throw new Error('The portfolio uploader has not been configured with a spreadsheet ID yet.');
  }

  const email = String(body.email || '').trim().toLowerCase();
  if (!email || email.indexOf('@') < 1) {
    throw new Error('Please enter the parent/guardian email you used at enrollment.');
  }

  // A batch carries body.files; the legacy single-file shape carries body.data.
  const files = Array.isArray(body.files) ? body.files : [body];
  if (files.length === 0) {
    throw new Error('No file data was received.');
  }
  if (files.length > 50) {
    throw new Error('Too many files were sent in one batch.');
  }

  // Read-only use of the enrollment sheet.
  const families = buildEnrollmentIndex_(openSpreadsheet_());
  const family = families[email];
  if (!family) {
    throw new Error('We could not find an enrollment for ' + email +
      '. Please use the parent email listed on your enrollment form, or contact the academy.');
  }

  const student = resolveStudent_(family, body.student);
  if (!student && CONFIG.STRICT_STUDENT_MATCH) {
    throw new Error('We could not find "' + String(body.student || '').trim() +
      '" enrolled under ' + email + '.' +
      (family.students.length ? ' Enrolled student(s): ' + family.students.join(', ') + '.' : ''));
  }

  const studentName = student || String(body.student || '').trim() || 'Unassigned';
  const rootFolder = getOrCreateRootFolder_();
  const studentFolder = getOrCreateChildFolder_(rootFolder, sanitizeSegment_(studentName));

  const results = [];
  files.forEach(function (item) {
    try {
      results.push(uploadOneFile_(item, body, email, studentFolder));
    } catch (err) {
      results.push({
        ok: false,
        filename: item && item.filename ? String(item.filename) : '',
        error: (err && err.message) ? err.message : String(err)
      });
    }
  });

  let sharedWithFamily = false;
  if (CONFIG.SHARE_WITH_FAMILY && results.some(function (r) { return r.ok; })) {
    try {
      studentFolder.addViewer(email);
      sharedWithFamily = true;
    } catch (err) {
      // Usually a non-Google account (e.g. a domain without Google). The upload
      // still succeeds; an admin can share the folder by link later.
      Logger.log('Could not share folder with %s: %s', email, err);
    }
  }

  return {
    ok: true,
    results: results,
    student: studentName,
    folderUrl: studentFolder.getUrl(),
    sharedWithFamily: sharedWithFamily
  };
}

function uploadOneFile_(item, body, email, studentFolder) {
  if (!item || !item.data) {
    throw new Error('No file data was received.');
  }

  const mimeType = resolveMimeType_(item.mimeType, item.filename);
  if (CONFIG.ALLOWED_MIME_TYPES.indexOf(mimeType) === -1) {
    throw new Error('Only photos and PDF files can be uploaded.');
  }

  const bytes = Utilities.base64Decode(item.data);
  const maxBytes = CONFIG.MAX_FILE_MB * 1024 * 1024;
  if (bytes.length === 0) {
    throw new Error('That file appears to be empty.');
  }
  if (bytes.length > maxBytes) {
    throw new Error('That file is too large. Please use a file under ' + CONFIG.MAX_FILE_MB + ' MB.');
  }

  const subject = sanitizeSegment_(item.subject || body.subject || 'General');
  const notes = String(item.notes !== undefined ? item.notes : (body.notes || ''));
  const subjectFolder = getOrCreateChildFolder_(studentFolder, subject);

  const fileName = uniqueFileName_(subjectFolder, buildFileName_(item.filename, mimeType));
  const file = subjectFolder.createFile(Utilities.newBlob(bytes, mimeType, fileName));

  // No index spreadsheet: the notes and submission details live on the file itself.
  try {
    file.setDescription(buildDescription_(item, notes, email, subject));
  } catch (err) {
    Logger.log('Could not set description on %s: %s', file.getId(), err);
  }

  return {
    ok: true,
    filename: String(item.filename || ''),
    fileId: file.getId(),
    fileName: fileName,
    url: file.getUrl(),
    folderUrl: subjectFolder.getUrl(),
    subject: subject
  };
}

/* ------------------------------------------------------------------ */
/* Enrollment lookup (read-only)                                      */
/* ------------------------------------------------------------------ */

function openSpreadsheet_() {
  try {
    return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  } catch (err) {
    throw new Error('The portfolio uploader could not open the enrollment spreadsheet. ' +
      'Check CONFIG.SPREADSHEET_ID and re-authorize the script.');
  }
}

/**
 * Returns { "parent@example.com": { students: ["Alex Smith", ...] } }
 */
function buildEnrollmentIndex_(ss) {
  const sheet = findEnrollmentSheet_(ss);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    return {};
  }

  const headers = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const nameCol = headers.findIndex(function (h) { return h.indexOf('student name') !== -1; });
  const emailCols = headers
    .map(function (h, i) { return /e-?mail/.test(h) ? i : -1; })
    .filter(function (i) { return i !== -1; });

  if (nameCol === -1 || emailCols.length === 0) {
    throw new Error('The enrollment sheet does not look right: expected "Student Name" and email columns.');
  }

  const index = {};
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const name = String(row[nameCol] || '').trim();
    if (!name) continue;

    emailCols.forEach(function (c) {
      const email = String(row[c] || '').trim().toLowerCase();
      if (!email || email.indexOf('@') < 1) return;
      if (!index[email]) index[email] = { students: [] };
      if (index[email].students.indexOf(name) === -1) {
        index[email].students.push(name);
      }
    });
  }
  return index;
}

function findEnrollmentSheet_(ss) {
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const sheet = sheets[i];
    if (sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) continue;
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
      .map(function (h) { return String(h).trim().toLowerCase(); });
    const hasName = headers.some(function (h) { return h.indexOf('student name') !== -1; });
    const hasEmail = headers.some(function (h) { return /e-?mail/.test(h); });
    if (hasName && hasEmail) return sheet;
  }
  throw new Error('Could not find the enrollment sheet (expected "Student Name" and email columns in row 1).');
}

function resolveStudent_(family, rawName) {
  const target = normalizeName_(rawName);
  if (!target) return null;

  for (let i = 0; i < family.students.length; i++) {
    if (normalizeName_(family.students[i]) === target) return family.students[i];
  }

  // Allow a first-name-only entry ("Alex") for an enrolled "Alex Smith".
  const targets = target.split(' ');
  for (let i = 0; i < family.students.length; i++) {
    const enrolled = normalizeName_(family.students[i]).split(' ');
    if (enrolled[0] === target) return family.students[i];
    const isSubset = targets.every(function (token) { return enrolled.indexOf(token) !== -1; });
    if (isSubset) return family.students[i];
  }
  return null;
}

function normalizeName_(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/* ------------------------------------------------------------------ */
/* Drive helpers                                                      */
/* ------------------------------------------------------------------ */

function getOrCreateRootFolder_() {
  const props = PropertiesService.getScriptProperties();
  const configuredId = String(CONFIG.ROOT_FOLDER_ID || '').trim();
  if (configuredId && configuredId.indexOf('PASTE_') !== 0) {
    try {
      return DriveApp.getFolderById(configuredId);
    } catch (err) {
      throw new Error('The portfolio root folder could not be opened. Check CONFIG.ROOT_FOLDER_ID.');
    }
  }
  const storedId = props.getProperty('ROOT_FOLDER_ID');
  if (storedId) {
    try {
      return DriveApp.getFolderById(storedId);
    } catch (err) {
      props.deleteProperty('ROOT_FOLDER_ID');
    }
  }
  const existing = DriveApp.getFoldersByName(CONFIG.ROOT_FOLDER_NAME);
  const folder = existing.hasNext() ? existing.next() : DriveApp.createFolder(CONFIG.ROOT_FOLDER_NAME);
  props.setProperty('ROOT_FOLDER_ID', folder.getId());
  return folder;
}

function getOrCreateChildFolder_(parent, name) {
  const existing = parent.getFoldersByName(name);
  return existing.hasNext() ? existing.next() : parent.createFolder(name);
}

function buildFileName_(originalName, mimeType) {
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const ext = extensionFor_(mimeType);
  let base = String(originalName || '').replace(/\.[^.\/\\]*$/, '');
  base = sanitizeSegment_(base).replace(/\s+/g, '_').slice(0, 60);
  if (!base) base = 'upload';
  return stamp + '_' + base + ext;
}

function buildDescription_(body, notes, email, subject) {
  const lines = [
    'Submitted by: ' + email,
    'Subject: ' + subject
  ];
  if (notes) lines.push('Notes: ' + String(notes));
  lines.push('Uploaded: ' + new Date().toISOString());
  return lines.join('\n').slice(0, 3000);
}

function uniqueFileName_(folder, fileName) {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';

  let candidate = fileName;
  let counter = 2;
  while (folder.getFilesByName(candidate).hasNext()) {
    candidate = base + '_' + counter + ext;
    counter++;
    if (counter > 50) {
      candidate = base + '_' + Date.now() + ext;
      break;
    }
  }
  return candidate;
}

function sanitizeSegment_(value) {
  const cleaned = String(value || '')
    .replace(/[\/\\:*?"<>|]/g, ' ')
    .replace(/[\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80)
    .trim();
  return cleaned || 'Untitled';
}

function resolveMimeType_(declared, fileName) {
  const value = String(declared || '').toLowerCase().trim();
  if (value) return value === 'image/jpg' ? 'image/jpeg' : value;
  const match = String(fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const byExtension = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf'
  };
  return (match && byExtension[match[1]]) || '';
}

function extensionFor_(mimeType) {
  const map = {
    'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
    'image/gif': '.gif', 'image/heic': '.heic', 'image/heif': '.heif',
    'application/pdf': '.pdf'
  };
  return map[mimeType] || '';
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Admin helpers — run these manually from the Apps Script editor     */
/* ------------------------------------------------------------------ */

function sharePortfolioWithReviewer() {
  const email = Browser.inputBox(
    'Share portfolio',
    'Email address of the reviewer (certified teacher):',
    Browser.Buttons.OK_CANCEL
  );
  if (!email || email === 'cancel') return;

  const root = getOrCreateRootFolder_();
  root.addViewer(String(email).trim());
  Browser.msgBox(
    'Portfolio shared',
    'The reviewer can now view all student folders:\n\n' + root.getUrl(),
    Browser.Buttons.OK
  );
}

function showPortfolioFolder() {
  const root = getOrCreateRootFolder_();
  Browser.msgBox('Portfolio folder', root.getUrl(), Browser.Buttons.OK);
}
