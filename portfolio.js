// Replace with the /exec URL from the Apps Script "Portfolio Uploader" deployment.
// See README.md → "Deploy the Apps Script".
const PORTFOLIO_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzBQamSb7T_GzKQ2wd8u2weGxJ1dOGd9KAT3ZSNCQ1ZcXis9MaLZ3btC0In42MHNoMR/exec';

const MAX_FILE_BYTES = 8 * 1024 * 1024;   // keep in sync with CONFIG.MAX_FILE_MB
const MAX_DIMENSION = 1600;               // longest edge after resizing
const JPEG_TARGET_BYTES = 1.2 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 180000;
// Base64 character budget per batch request (keep in sync with CONFIG.MAX_REQUEST_CHARS).
const MAX_BATCH_BASE64_CHARS = 24 * 1024 * 1024;
const DRAFT_KEY = 'boa-portfolio-draft-v1';

const form = document.getElementById('portfolioForm');
const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');
const fileList = document.getElementById('fileList');
const statusRegion = document.getElementById('statusRegion');
const validationError = document.getElementById('validationError');
const uploadBtn = document.getElementById('uploadBtn');
const subjectSelect = document.getElementById('subject');
const draftStatus = document.getElementById('draftStatus');
const saveDraftBtn = document.getElementById('saveDraftBtn');

const uploadModal = document.getElementById('uploadModal');
const modalIcon = document.getElementById('modalIcon');
const modalTitle = document.getElementById('modalTitle');
const modalSubtitle = document.getElementById('modalSubtitle');
const resultList = document.getElementById('resultList');
const closeModalBtn = document.getElementById('closeModalBtn');

let selectedFiles = [];
let nextFileId = 1;
let isUploading = false;

/* ------------------------------------------------------------------ */
/* Configuration guard                                                */
/* ------------------------------------------------------------------ */

const isConfigured = PORTFOLIO_SCRIPT_URL.indexOf('PASTE_') !== 0 &&
  /^https:\/\/script\.google\.com\//.test(PORTFOLIO_SCRIPT_URL);

if (!isConfigured) {
  statusRegion.textContent =
    'This page is not connected to the upload service yet. Please contact the academy.';
}

/* ------------------------------------------------------------------ */
/* Drafts (text fields saved in the browser)                          */
/* ------------------------------------------------------------------ */

function collectDraft() {
  return {
    parentEmail: document.getElementById('parentEmail').value,
    studentName: document.getElementById('studentName').value,
    subject: subjectSelect.value,
    notes: document.getElementById('notes').value,
    savedAt: new Date().toISOString()
  };
}

function saveDraft(manual) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(collectDraft()));
    draftStatus.textContent = manual
      ? 'Draft saved. Files need to be re-selected when you return.'
      : 'Draft saved automatically. Files need to be re-selected when you return.';
  } catch (err) {
    if (manual) draftStatus.textContent = 'Could not save a draft in this browser.';
  }
}

function restoreDraft() {
  let draft;
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    draft = JSON.parse(raw);
  } catch (err) {
    return;
  }
  if (!draft || typeof draft !== 'object') return;

  let restored = false;
  if (typeof draft.parentEmail === 'string') {
    document.getElementById('parentEmail').value = draft.parentEmail;
    restored = restored || draft.parentEmail.trim().length > 0;
  }
  if (typeof draft.studentName === 'string') {
    document.getElementById('studentName').value = draft.studentName;
    restored = restored || draft.studentName.trim().length > 0;
  }
  if (typeof draft.subject === 'string' && draft.subject) {
    const hasOption = Array.from(subjectSelect.options)
      .some(opt => opt.value === draft.subject);
    if (hasOption) {
      subjectSelect.value = draft.subject;
      restored = true;
    }
  }
  if (typeof draft.notes === 'string') {
    document.getElementById('notes').value = draft.notes;
    restored = restored || draft.notes.trim().length > 0;
  }

  if (restored) {
    draftStatus.textContent = 'Draft restored from your last visit. Files need to be re-selected.';
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch (err) {
    // Ignore storage errors — nothing to clear.
  }
  draftStatus.textContent = '';
}

['parentEmail', 'studentName', 'notes'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => saveDraft(false));
});
subjectSelect.addEventListener('change', () => {
  applySubjectToAll(subjectSelect.value);
  saveDraft(false);
});
saveDraftBtn.addEventListener('click', () => saveDraft(true));
restoreDraft();

/* ------------------------------------------------------------------ */
/* File selection                                                     */
/* ------------------------------------------------------------------ */

fileInput.addEventListener('change', () => {
  addFiles(fileInput.files);
  fileInput.value = '';
});

['dragenter', 'dragover'].forEach(eventName => {
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
});

['dragleave', 'drop'].forEach(eventName => {
  dropzone.addEventListener(eventName, (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
  });
});

dropzone.addEventListener('drop', (e) => {
  if (e.dataTransfer && e.dataTransfer.files) {
    addFiles(e.dataTransfer.files);
  }
});

function addFiles(fileListLike) {
  if (!fileListLike || isUploading) return;

  const rejected = [];
  Array.from(fileListLike).forEach(file => {
    const isImage = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf';

    if (!isImage && !isPdf) {
      rejected.push(`${file.name} (not a photo or PDF)`);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      rejected.push(`${file.name} (larger than 8 MB)`);
      return;
    }
    const alreadyAdded = selectedFiles.some(item =>
      item.file.name === file.name &&
      item.file.size === file.size &&
      item.file.lastModified === file.lastModified
    );
    if (alreadyAdded) return;

    selectedFiles.push({
      id: nextFileId++,
      file: file,
      subject: subjectSelect.value || '',
      subjectCustomized: false,
      status: 'pending',
      error: '',
      thumbUrl: isImage ? URL.createObjectURL(file) : ''
    });
  });

  validationError.textContent = rejected.length
    ? `These files were skipped:\n${rejected.join('\n')}`
    : '';

  renderFileList();
}

function applySubjectToAll(subject) {
  let changed = false;
  selectedFiles.forEach(item => {
    if (!item.subjectCustomized) {
      item.subject = subject;
      changed = true;
    }
  });
  if (changed) renderFileList();
}

function buildSubjectSelect(item) {
  const select = document.createElement('select');
  select.className = 'file-subject';
  select.setAttribute('aria-label', `Subject for ${item.file.name}`);

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '-- Subject --';
  placeholder.disabled = true;
  select.appendChild(placeholder);

  Array.from(subjectSelect.options).forEach(opt => {
    if (!opt.value) return;
    const copy = document.createElement('option');
    copy.value = opt.value;
    copy.textContent = opt.textContent;
    select.appendChild(copy);
  });

  select.value = item.subject || '';
  if (!item.subject) select.selectedIndex = -1;

  select.addEventListener('change', () => {
    item.subject = select.value;
    item.subjectCustomized = true;
  });
  return select;
}

/* ------------------------------------------------------------------ */
/* File list rendering                                                */
/* ------------------------------------------------------------------ */

function renderFileList() {
  fileList.innerHTML = '';

  selectedFiles.forEach(item => {
    const li = document.createElement('li');
    li.className = 'file-item';
    li.dataset.id = String(item.id);

    const thumb = document.createElement('div');
    thumb.className = 'file-thumb';
    if (item.thumbUrl) {
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      img.alt = '';
      thumb.appendChild(img);
    } else {
      thumb.classList.add('file-thumb-pdf');
      thumb.textContent = 'PDF';
    }

    const info = document.createElement('div');
    info.className = 'file-info';

    const name = document.createElement('span');
    name.className = 'file-name';
    name.textContent = item.file.name;

    const meta = document.createElement('span');
    meta.className = 'file-size';
    meta.textContent = formatBytes(item.file.size);

    const status = document.createElement('span');
    status.className = `file-status status-${item.status}`;
    status.textContent = statusText(item);

    info.appendChild(name);
    info.appendChild(meta);
    info.appendChild(status);
    if (item.status !== 'done') {
      info.appendChild(buildSubjectSelect(item));
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-secondary file-remove';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${item.file.name}`);
    remove.addEventListener('click', () => removeFile(item.id));

    li.appendChild(thumb);
    li.appendChild(info);
    li.appendChild(remove);
    fileList.appendChild(li);
  });
}

function statusText(item) {
  if (item.status === 'uploading') return 'Uploading…';
  if (item.status === 'done') return 'Uploaded';
  if (item.status === 'error') return item.error || 'Failed';
  return 'Ready';
}

function updateFileStatus(item) {
  const row = fileList.querySelector(`[data-id="${item.id}"]`);
  if (!row) return;
  const statusEl = row.querySelector('.file-status');
  if (!statusEl) return;
  statusEl.className = `file-status status-${item.status}`;
  statusEl.textContent = statusText(item);
}

function removeFile(id) {
  if (isUploading) return;
  const index = selectedFiles.findIndex(item => item.id === id);
  if (index === -1) return;
  if (selectedFiles[index].thumbUrl) URL.revokeObjectURL(selectedFiles[index].thumbUrl);
  selectedFiles.splice(index, 1);
  renderFileList();
}

function clearUploadedFiles() {
  selectedFiles = selectedFiles.filter(item => {
    if (item.status === 'done') {
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      return false;
    }
    return true;
  });
  selectedFiles.forEach(item => {
    if (item.status === 'error') {
      item.status = 'pending';
      item.error = '';
    }
  });
  renderFileList();
}

/* ------------------------------------------------------------------ */
/* Image preparation                                                  */
/* ------------------------------------------------------------------ */

async function prepareForUpload(file) {
  // Re-encoding an animated GIF would lose the animation; PDFs and GIFs go as-is.
  if (file.type === 'application/pdf' || file.type === 'image/gif') return file;

  if (!file.type.startsWith('image/')) {
    throw new Error('Only photos and PDF files can be uploaded.');
  }

  let source;
  try {
    source = await decodeImage(file);
  } catch (err) {
    // Some browsers cannot decode HEIC. Upload the original and let Drive store it.
    return file;
  }

  const width = source.width;
  const height = source.height;
  if (!width || !height) return file;

  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) return file;

  // White background keeps transparent PNGs readable once converted to JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  if (typeof source.close === 'function') source.close();

  let quality = 0.82;
  let blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  while (blob && blob.size > JPEG_TARGET_BYTES && quality > 0.55) {
    quality -= 0.12;
    blob = await canvasToBlob(canvas, 'image/jpeg', quality);
  }

  if (!blob) return file;
  if (blob.size >= file.size && file.size <= MAX_FILE_BYTES) return file;

  const baseName = file.name.replace(/\.[^./\\]+$/, '');
  return new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now()
  });
}

function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).catch(() => decodeImageWithElement(file));
  }
  return decodeImageWithElement(file);
}

function decodeImageWithElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();

    // Guard against browsers that neither load nor error on a format they cannot
    // decode (rare, but it would otherwise leave the upload stuck forever).
    const timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error('Timed out reading image'));
    }, 15000);

    img.onload = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise(resolve => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob(blob => resolve(blob), type, quality);
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(blob);
  });
}

/* ------------------------------------------------------------------ */
/* Submission                                                        */
/* ------------------------------------------------------------------ */

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isUploading) return;

  validationError.textContent = '';

  if (!isConfigured) {
    validationError.textContent = 'This page is not connected to the upload service yet. Please contact the academy.';
    return;
  }

  const email = document.getElementById('parentEmail').value.trim();
  const student = document.getElementById('studentName').value.trim();

  if (!email || email.indexOf('@') < 1) {
    validationError.textContent = 'Please enter the parent/guardian email used at enrollment.';
    return;
  }
  if (!student) {
    validationError.textContent = 'Please enter the student name.';
    return;
  }
  if (selectedFiles.length === 0) {
    validationError.textContent = 'Please choose at least one photo or PDF to upload.';
    return;
  }

  const pending = selectedFiles.filter(item => item.status !== 'done');
  if (pending.length === 0) {
    validationError.textContent = 'All selected files have already been uploaded.';
    return;
  }
  for (const item of pending) {
    if (!item.subject) {
      validationError.textContent = `Please choose a subject for ${item.file.name}.`;
      return;
    }
  }

  const meta = {
    email: email,
    student: student,
    notes: document.getElementById('notes').value.trim()
  };

  setUploading(true);
  clearResults();

  // Prepare (resize/encode) every file first, then group the ready files into
  // batches so a big submission takes a few requests instead of one per file.
  const ready = [];
  for (const item of pending) {
    item.status = 'uploading';
    item.error = '';
    updateFileStatus(item);
    statusRegion.textContent = `Preparing ${ready.length + 1} of ${pending.length}…`;
    try {
      const prepared = await prepareForUpload(item.file);
      if (prepared.size > MAX_FILE_BYTES) {
        throw new Error('Still larger than 8 MB after resizing.');
      }
      const data = await blobToBase64(prepared);
      ready.push({ item: item, blob: prepared, data: data, subject: item.subject });
    } catch (err) {
      console.error('Prepare failed:', err);
      item.status = 'error';
      item.error = err && err.message ? err.message : 'Upload failed.';
      addResult(item.file.name, false, item.error);
      updateFileStatus(item);
    }
  }

  const batches = buildBatches(ready);
  let uploadedCount = 0;

  for (const batch of batches) {
    batch.forEach(entry => {
      entry.item.status = 'uploading';
      updateFileStatus(entry.item);
    });
    statusRegion.textContent =
      `Uploading ${uploadedCount + 1}–${uploadedCount + batch.length} of ${ready.length}…`;

    try {
      const results = await sendBatch(batch, meta);
      batch.forEach((entry, index) => {
        const result = results[index] || {
          ok: false,
          error: 'The upload server did not report on this file.'
        };
        if (result.ok) {
          entry.item.status = 'done';
          entry.item.serverName = result.fileName;
          addResult(entry.item.file.name, true, result.fileName);
        } else {
          entry.item.status = 'error';
          entry.item.error = result.error || 'Upload failed.';
          addResult(entry.item.file.name, false, entry.item.error);
        }
        updateFileStatus(entry.item);
      });
    } catch (err) {
      console.error('Upload failed:', err);
      const message = err && err.message ? err.message : 'Upload failed.';
      batch.forEach(entry => {
        entry.item.status = 'error';
        entry.item.error = message;
        addResult(entry.item.file.name, false, message);
        updateFileStatus(entry.item);
      });
    }

    uploadedCount += batch.length;
  }

  if (ready.length > 0) {
    statusRegion.textContent = `Uploaded ${uploadedCount} of ${ready.length}…`;
  }

  setUploading(false);
  const failures = results.filter(r => !r.ok).length;
  if (ready.length > 0 && failures === 0) clearDraft();
  showSummary(pending.length);
});

function buildBatches(ready) {
  const batches = [];
  let current = [];
  let currentChars = 0;

  ready.forEach(entry => {
    const approxChars = Math.ceil(entry.blob.size / 3) * 4;
    if (current.length > 0 && currentChars + approxChars > MAX_BATCH_BASE64_CHARS) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(entry);
    currentChars += approxChars;
  });

  if (current.length > 0) batches.push(current);
  return batches;
}

function setUploading(state) {
  isUploading = state;
  uploadBtn.disabled = state;
  uploadBtn.textContent = state ? 'Uploading…' : 'Upload Work Samples';
  fileInput.disabled = state;
  if (!state) statusRegion.textContent = '';
}

async function sendBatch(batch, meta) {
  const payload = {
    email: meta.email,
    student: meta.student,
    notes: meta.notes,
    files: batch.map(entry => ({
      filename: entry.blob.name,
      mimeType: entry.blob.type,
      size: entry.blob.size,
      subject: entry.subject,
      data: entry.data
    }))
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(PORTFOLIO_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: controller.signal
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('The upload timed out. Check your connection and try again.');
    }
    throw new Error('Could not reach the upload server. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }

  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch (err) {
    throw new Error('The upload server returned an unexpected response. Please try again.');
  }

  if (!result.ok) {
    throw new Error(result.error || 'The upload was not accepted.');
  }
  return Array.isArray(result.results) ? result.results : [];
}

/* ------------------------------------------------------------------ */
/* Summary modal                                                      */
/* ------------------------------------------------------------------ */

let results = [];

function clearResults() {
  results = [];
  resultList.innerHTML = '';
}

function addResult(originalName, ok, detail) {
  results.push({ originalName, ok, detail });

  const li = document.createElement('li');
  li.className = ok ? 'result-ok' : 'result-fail';
  li.textContent = ok ? `${originalName} → ${detail}` : `${originalName}: ${detail}`;
  resultList.appendChild(li);
}

function showSummary(total) {
  const failures = results.filter(r => !r.ok).length;
  const successes = results.length - failures;

  if (results.length === 0) return;

  if (failures === 0) {
    modalIcon.className = 'modal-icon';
    modalIcon.textContent = '✓';
    modalTitle.textContent = total === 1 ? 'Upload Complete!' : 'Uploads Complete!';
    modalSubtitle.textContent = successes === 1
      ? 'Your work sample was saved to your student\'s portfolio folder.'
      : `All ${successes} files were saved to your student's portfolio folder.`;
  } else if (successes === 0) {
    modalIcon.className = 'modal-icon modal-icon-error';
    modalIcon.textContent = '!';
    modalTitle.textContent = 'Upload Failed';
    modalSubtitle.textContent = 'Nothing was uploaded. The problem is listed below — you can try again.';
  } else {
    modalIcon.className = 'modal-icon modal-icon-warning';
    modalIcon.textContent = '!';
    modalTitle.textContent = 'Some Files Failed';
    modalSubtitle.textContent =
      `${successes} of ${results.length} files uploaded. The ones that failed are still in the list so you can retry.`;
  }

  uploadModal.classList.remove('hidden');
}

closeModalBtn.addEventListener('click', () => {
  uploadModal.classList.add('hidden');
  validationError.textContent = '';
  clearResults();
  clearUploadedFiles();
});

/* ------------------------------------------------------------------ */
/* Utilities                                                          */
/* ------------------------------------------------------------------ */

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
