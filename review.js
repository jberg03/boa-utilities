// Replace with the /exec URL from the Apps Script "Review Manager" deployment.
// See README.md → "Review system setup".
const REVIEW_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwOFl3mkLOPwMkHh8xfoVx6cUtYzWrLZY2vejkQCaGljuhuW6U9kjdRdlIpFEReO5RY2w/exec';

const MAX_TRANSCRIPT_BYTES = 8 * 1024 * 1024; // keep in sync with CONFIG.MAX_FILE_MB
const SUBMIT_TIMEOUT_MS = 180000;
const DRAFT_KEY = 'boa-review-draft-v1';

const form = document.getElementById('reviewForm');
const parentNameInput = document.getElementById('parentName');
const parentEmailInput = document.getElementById('parentEmail');
const phoneInput = document.getElementById('phone');
const studentNameInput = document.getElementById('studentName');
const gradeLevelSelect = document.getElementById('gradeLevel');
const semesterSelect = document.getElementById('semester');
const curriculumInput = document.getElementById('curriculum');
const subjectInputs = {
  languageArts: document.getElementById('subjectLanguageArts'),
  math: document.getElementById('subjectMath'),
  socialStudies: document.getElementById('subjectSocialStudies'),
  science: document.getElementById('subjectScience'),
  art: document.getElementById('subjectArt'),
  music: document.getElementById('subjectMusic'),
  health: document.getElementById('subjectHealth'),
  physicalEducation: document.getElementById('subjectPhysicalEducation'),
  additionalExperiences: document.getElementById('subjectExperiences')
};

const slotStatus = document.getElementById('slotStatus');
const slotPicker = document.getElementById('slotPicker');
const refreshSlotsBtn = document.getElementById('refreshSlotsBtn');

const transcriptFileInput = document.getElementById('transcriptFile');
const transcriptFileName = document.getElementById('transcriptFileName');
const documentPanel = document.getElementById('documentPanel');
const formPanel = document.getElementById('formPanel');
const laterPanel = document.getElementById('laterPanel');
const transcriptRows = document.getElementById('transcriptRows');
const addCourseBtn = document.getElementById('addCourseBtn');

const statusRegion = document.getElementById('statusRegion');
const validationError = document.getElementById('validationError');
const draftStatus = document.getElementById('draftStatus');
const saveDraftBtn = document.getElementById('saveDraftBtn');
const submitBtn = document.getElementById('submitBtn');

const confirmationModal = document.getElementById('confirmationModal');
const modalIcon = document.getElementById('modalIcon');
const modalTitle = document.getElementById('modalTitle');
const modalSubtitle = document.getElementById('modalSubtitle');
const bookingSummary = document.getElementById('bookingSummary');
const closeModalBtn = document.getElementById('closeModalBtn');

let availableSlots = [];
let selectedSlotId = '';
let isSubmitting = false;

/* ------------------------------------------------------------------ */
/* Configuration guard                                                */
/* ------------------------------------------------------------------ */

const isConfigured = REVIEW_SCRIPT_URL.indexOf('PASTE_') !== 0 &&
  /^https:\/\/script\.google\.com\//.test(REVIEW_SCRIPT_URL);

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                 */
/* ------------------------------------------------------------------ */

function formatPhoneNumber(input) {
  let value = input.value.replace(/\D/g, '');
  if (value.length > 10) value = value.slice(0, 10);

  if (value.length === 0) {
    input.value = '';
  } else if (value.length <= 3) {
    input.value = `(${value}`;
  } else if (value.length <= 6) {
    input.value = `(${value.slice(0, 3)}) ${value.slice(3)}`;
  } else {
    input.value = `(${value.slice(0, 3)}) ${value.slice(3, 6)}-${value.slice(6)}`;
  }
}

phoneInput.addEventListener('input', () => formatPhoneNumber(phoneInput));

function formatSlotDate(dateStr) {
  const parts = String(dateStr).split('-');
  if (parts.length !== 3) return dateStr;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
}

function formatTime12(hhmm) {
  const match = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
  if (!match) return hhmm;
  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute} ${suffix}`;
}

/* ------------------------------------------------------------------ */
/* Slots                                                              */
/* ------------------------------------------------------------------ */

async function loadSlots() {
  slotPicker.innerHTML = '';
  slotStatus.className = 'slot-status';

  if (!isConfigured) {
    slotStatus.textContent =
      'This page is not connected to the review service yet. Please contact the academy.';
    return;
  }

  slotStatus.textContent = 'Loading available times…';

  try {
    const separator = REVIEW_SCRIPT_URL.indexOf('?') === -1 ? '?' : '&';
    const response = await fetch(REVIEW_SCRIPT_URL + separator + 'action=listSlots', {
      method: 'GET',
      redirect: 'follow'
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error('The review service returned an unexpected response.');
    }
    if (!data.ok) {
      throw new Error(data.error || 'Could not load available times.');
    }
    availableSlots = Array.isArray(data.slots) ? data.slots : [];
    renderSlots();
  } catch (err) {
    console.error('Slot load failed:', err);
    availableSlots = [];
    selectedSlotId = '';
    slotStatus.className = 'slot-status slot-status-error';
    slotStatus.textContent =
      'Could not load available times. Please check your connection and try again.';
  }
}

function renderSlots() {
  slotPicker.innerHTML = '';

  if (availableSlots.length === 0) {
    selectedSlotId = '';
    slotStatus.className = 'slot-status';
    slotStatus.textContent =
      'No review times are currently open. Please check back soon or contact the academy.';
    return;
  }

  const stillAvailable = availableSlots.some(slot => slot.id === selectedSlotId);
  if (!stillAvailable) selectedSlotId = '';

  slotStatus.className = 'slot-status';
  slotStatus.textContent = 'Choose a time that works for you:';

  const byDate = {};
  const dateOrder = [];
  availableSlots.forEach(slot => {
    if (!byDate[slot.date]) {
      byDate[slot.date] = [];
      dateOrder.push(slot.date);
    }
    byDate[slot.date].push(slot);
  });

  dateOrder.forEach(date => {
    const group = document.createElement('div');
    group.className = 'slot-day';

    const title = document.createElement('div');
    title.className = 'slot-day-title';
    title.textContent = formatSlotDate(date);
    group.appendChild(title);

    const times = document.createElement('div');
    times.className = 'slot-times';

    byDate[date].forEach(slot => {
      const label = document.createElement('label');
      label.className = 'slot-option';

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'slot';
      radio.value = slot.id;
      radio.checked = slot.id === selectedSlotId;
      radio.addEventListener('change', () => {
        if (radio.checked) {
          selectedSlotId = slot.id;
          slotPicker.querySelectorAll('.slot-option').forEach(opt => opt.classList.remove('is-selected'));
          label.classList.add('is-selected');
        }
        validationError.textContent = '';
      });

      const text = document.createElement('span');
      text.textContent = `${formatTime12(slot.start)} – ${formatTime12(slot.end)}`;

      label.appendChild(radio);
      label.appendChild(text);
      if (slot.id === selectedSlotId) label.classList.add('is-selected');
      times.appendChild(label);
    });

    group.appendChild(times);
    slotPicker.appendChild(group);
  });
}

refreshSlotsBtn.addEventListener('click', () => loadSlots());

/* ------------------------------------------------------------------ */
/* Transcript panels + rows                                           */
/* ------------------------------------------------------------------ */

function selectedTranscriptMode() {
  const checked = form.querySelector('input[name="transcriptMode"]:checked');
  return checked ? checked.value : 'later';
}

function updateTranscriptPanels() {
  const mode = selectedTranscriptMode();
  documentPanel.classList.toggle('hidden', mode !== 'document');
  formPanel.classList.toggle('hidden', mode !== 'form');
  laterPanel.classList.toggle('hidden', mode !== 'later');
}

form.querySelectorAll('input[name="transcriptMode"]').forEach(radio => {
  radio.addEventListener('change', updateTranscriptPanels);
});

function addTranscriptRow(values) {
  const row = document.createElement('div');
  row.className = 'transcript-row';

  const course = document.createElement('input');
  course.type = 'text';
  course.className = 'transcript-course';
  course.placeholder = 'Course';
  course.setAttribute('aria-label', 'Course');
  course.value = (values && values.course) || '';

  const grade = document.createElement('input');
  grade.type = 'text';
  grade.className = 'transcript-grade';
  grade.placeholder = 'Grade';
  grade.setAttribute('aria-label', 'Grade');
  grade.value = (values && values.grade) || '';

  const progress = document.createElement('input');
  progress.type = 'text';
  progress.className = 'transcript-progress';
  progress.placeholder = 'Progress';
  progress.setAttribute('aria-label', 'Progress');
  progress.value = (values && values.progress) || '';

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn btn-secondary transcript-remove';
  remove.textContent = 'Remove';
  remove.setAttribute('aria-label', 'Remove course');
  remove.addEventListener('click', () => {
    row.remove();
    if (transcriptRows.children.length === 0) addTranscriptRow();
    saveDraft(false);
  });

  row.appendChild(course);
  row.appendChild(grade);
  row.appendChild(progress);
  row.appendChild(remove);
  transcriptRows.appendChild(row);
}

addCourseBtn.addEventListener('click', () => {
  addTranscriptRow();
  saveDraft(false);
});

transcriptFileInput.addEventListener('change', () => {
  const file = transcriptFileInput.files && transcriptFileInput.files[0];
  transcriptFileName.textContent = file ? `Selected: ${file.name}` : '';
  validationError.textContent = '';
});

function collectTranscriptRows() {
  return Array.from(transcriptRows.querySelectorAll('.transcript-row')).map(row => ({
    course: row.querySelector('.transcript-course').value.trim(),
    grade: row.querySelector('.transcript-grade').value.trim(),
    progress: row.querySelector('.transcript-progress').value.trim()
  })).filter(row => row.course || row.grade || row.progress);
}

/* ------------------------------------------------------------------ */
/* Drafts (text fields saved in the browser)                          */
/* ------------------------------------------------------------------ */

function collectSubjects() {
  const out = {};
  Object.keys(subjectInputs).forEach(key => {
    out[key] = subjectInputs[key].value.trim();
  });
  return out;
}

function collectDraft() {
  const formatRadio = form.querySelector('input[name="format"]:checked');
  return {
    parentName: parentNameInput.value,
    parentEmail: parentEmailInput.value,
    phone: phoneInput.value,
    studentName: studentNameInput.value,
    gradeLevel: gradeLevelSelect.value,
    semester: semesterSelect.value,
    curriculum: curriculumInput.value,
    subjects: collectSubjects(),
    format: formatRadio ? formatRadio.value : '',
    slotId: selectedSlotId,
    transcriptMode: selectedTranscriptMode(),
    transcriptRows: collectTranscriptRows(),
    savedAt: new Date().toISOString()
  };
}

function saveDraft(manual) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(collectDraft()));
    draftStatus.textContent = manual
      ? 'Draft saved. If you chose a transcript document, you will need to re-select it when you return.'
      : 'Draft saved automatically. Transcript documents need to be re-selected when you return.';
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
  if (typeof draft.parentName === 'string') {
    parentNameInput.value = draft.parentName;
    restored = restored || draft.parentName.trim().length > 0;
  }
  if (typeof draft.parentEmail === 'string') {
    parentEmailInput.value = draft.parentEmail;
    restored = restored || draft.parentEmail.trim().length > 0;
  }
  if (typeof draft.phone === 'string') {
    phoneInput.value = draft.phone;
    restored = restored || draft.phone.trim().length > 0;
  }
  if (typeof draft.studentName === 'string') {
    studentNameInput.value = draft.studentName;
    restored = restored || draft.studentName.trim().length > 0;
  }
  if (typeof draft.gradeLevel === 'string' && draft.gradeLevel) {
    const hasOption = Array.from(gradeLevelSelect.options)
      .some(opt => opt.value === draft.gradeLevel);
    if (hasOption) {
      gradeLevelSelect.value = draft.gradeLevel;
      restored = true;
    }
  }
  if (typeof draft.semester === 'string' && draft.semester) {
    const hasOption = Array.from(semesterSelect.options)
      .some(opt => opt.value === draft.semester);
    if (hasOption) {
      semesterSelect.value = draft.semester;
      restored = true;
    }
  }
  if (typeof draft.curriculum === 'string') {
    curriculumInput.value = draft.curriculum;
    restored = restored || draft.curriculum.trim().length > 0;
  }
  if (draft.subjects && typeof draft.subjects === 'object') {
    Object.keys(subjectInputs).forEach(key => {
      if (typeof draft.subjects[key] === 'string') {
        subjectInputs[key].value = draft.subjects[key];
        restored = restored || draft.subjects[key].trim().length > 0;
      }
    });
  }
  if (typeof draft.format === 'string' && draft.format) {
    const radio = Array.from(form.querySelectorAll('input[name="format"]'))
      .find(r => r.value === draft.format);
    if (radio) {
      radio.checked = true;
      restored = true;
    }
  }
  if (typeof draft.slotId === 'string' && draft.slotId) {
    selectedSlotId = draft.slotId;
    restored = true;
  }
  if (typeof draft.transcriptMode === 'string') {
    const radio = Array.from(form.querySelectorAll('input[name="transcriptMode"]'))
      .find(r => r.value === draft.transcriptMode);
    if (radio) {
      radio.checked = true;
      restored = true;
    }
  }
  if (Array.isArray(draft.transcriptRows) && draft.transcriptRows.length) {
    transcriptRows.innerHTML = '';
    draft.transcriptRows.forEach(row => addTranscriptRow(row));
    restored = true;
  }

  updateTranscriptPanels();

  if (restored) {
    draftStatus.textContent =
      'Draft restored from your last visit. Transcript documents need to be re-selected.';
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

form.addEventListener('input', () => saveDraft(false));
form.addEventListener('change', () => saveDraft(false));
saveDraftBtn.addEventListener('click', () => saveDraft(true));

/* ------------------------------------------------------------------ */
/* Submission                                                         */
/* ------------------------------------------------------------------ */

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isSubmitting) return;

  validationError.textContent = '';

  if (!isConfigured) {
    validationError.textContent =
      'This page is not connected to the review service yet. Please contact the academy.';
    return;
  }

  const parentName = parentNameInput.value.trim();
  const email = parentEmailInput.value.trim();
  const phone = phoneInput.value.trim();
  const student = studentNameInput.value.trim();
  const gradeLevel = gradeLevelSelect.value;
  const semester = semesterSelect.value;
  const curriculum = curriculumInput.value.trim();
  const formatRadio = form.querySelector('input[name="format"]:checked');
  const format = formatRadio ? formatRadio.value : '';

  if (!parentName) {
    validationError.textContent = 'Please enter the parent/guardian name.';
    return;
  }
  if (!email || email.indexOf('@') < 1) {
    validationError.textContent = 'Please enter the parent/guardian email used at enrollment.';
    return;
  }
  if (!phone) {
    validationError.textContent = 'Please enter a phone number.';
    return;
  }
  if (!student) {
    validationError.textContent = 'Please enter the student name.';
    return;
  }
  if (!gradeLevel) {
    validationError.textContent = 'Please choose the student\'s grade level.';
    return;
  }
  if (!semester) {
    validationError.textContent = 'Please choose First Semester or Second Semester.';
    return;
  }
  if (!curriculum) {
    validationError.textContent = 'Please tell us what curriculum you used.';
    return;
  }
  if (!format) {
    validationError.textContent = 'Please choose in-person or Google Meet.';
    return;
  }
  if (!selectedSlotId) {
    validationError.textContent = 'Please choose a review time.';
    return;
  }

  const transcriptMode = selectedTranscriptMode();
  let transcript = { mode: 'later' };

  if (transcriptMode === 'document') {
    const file = transcriptFileInput.files && transcriptFileInput.files[0];
    if (!file) {
      validationError.textContent =
        'Please choose a transcript document, switch to the fill-in form, or choose "I\'ll provide it later".';
      return;
    }
    if (file.size > MAX_TRANSCRIPT_BYTES) {
      validationError.textContent = 'That transcript is larger than 8 MB. Please choose a smaller file.';
      return;
    }
    try {
      const data = await blobToBase64(file);
      transcript = {
        mode: 'document',
        filename: file.name,
        mimeType: file.type,
        size: file.size,
        data: data
      };
    } catch (err) {
      validationError.textContent = 'Could not read the selected transcript file. Please try again.';
      return;
    }
  } else if (transcriptMode === 'form') {
    const rows = collectTranscriptRows();
    if (rows.length === 0) {
      validationError.textContent =
        'Please add at least one course to the transcript form, or choose another transcript option.';
      return;
    }
    if (rows.some(row => !row.course)) {
      validationError.textContent = 'Please enter a course name for every transcript row.';
      return;
    }
    transcript = { mode: 'form', rows: rows };
  }

  const payload = {
    action: 'bookReview',
    parentName: parentName,
    email: email,
    phone: phone,
    student: student,
    gradeLevel: gradeLevel,
    semester: semester,
    curriculum: curriculum,
    subjects: collectSubjects(),
    format: format,
    slotId: selectedSlotId,
    transcript: transcript
  };

  setSubmitting(true);
  statusRegion.textContent = 'Scheduling your review…';

  try {
    const result = await sendBooking(payload);
    if (!result.ok) {
      throw new Error(result.error || 'The review request was not accepted.');
    }
    clearDraft();
    showConfirmation(result.booking || {}, payload);
  } catch (err) {
    console.error('Booking failed:', err);
    validationError.textContent = err && err.message ? err.message : 'Could not schedule the review. Please try again.';
    if (err && err.reloadSlots) {
      selectedSlotId = '';
      loadSlots();
    }
  } finally {
    setSubmitting(false);
    statusRegion.textContent = '';
  }
});

function setSubmitting(state) {
  isSubmitting = state;
  submitBtn.disabled = state;
  submitBtn.textContent = state ? 'Scheduling…' : 'Request Review';
}

async function sendBooking(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(REVIEW_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: controller.signal
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('The request timed out. Check your connection and try again.');
    }
    throw new Error('Could not reach the review server. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }

  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch (err) {
    throw new Error('The review server returned an unexpected response. Please try again.');
  }

  if (!result.ok) {
    const message = result.error || 'The review request was not accepted.';
    const error = new Error(message);
    if (/no longer available|just taken|already passed/i.test(message)) {
      error.reloadSlots = true;
    }
    throw error;
  }
  return result;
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
/* Confirmation modal                                                 */
/* ------------------------------------------------------------------ */

function showConfirmation(booking, payload) {
  const format = booking.format || payload.format;
  const student = booking.student || payload.student;
  const date = booking.date || '';
  const start = booking.start || '';
  const end = booking.end || '';

  modalIcon.className = 'modal-icon';
  modalIcon.textContent = '✓';
  modalTitle.textContent = 'Review Request Sent!';
  modalSubtitle.textContent =
    `Your review for ${student} has been scheduled. We've emailed the details to ${payload.email}.`;

  bookingSummary.innerHTML = '';
  addSummaryItem(`Student: ${student}`);
  addSummaryItem(`When: ${formatSlotDate(date)}${start ? `, ${formatTime12(start)} – ${formatTime12(end)}` : ''}`);
  addSummaryItem(format === 'google-meet' ? 'Format: Google Meet (virtual)' : 'Format: In person');

  if (format === 'google-meet') {
    if (booking.meetLink) {
      const li = document.createElement('li');
      li.textContent = 'Google Meet link: ';
      const link = document.createElement('a');
      link.href = booking.meetLink;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = booking.meetLink;
      li.appendChild(link);
      bookingSummary.appendChild(li);
    } else {
      addSummaryItem('Google Meet link: will be emailed to you before the review');
    }
  }

  if (booking.transcriptMode === 'document' && booking.transcriptFileName) {
    addSummaryItem(`Transcript received: ${booking.transcriptFileName}`);
  } else if (booking.transcriptMode === 'form') {
    addSummaryItem('Transcript: submitted using the form');
  } else {
    addSummaryItem('Transcript: to be provided later');
  }

  if (booking.emailSent === false) {
    addSummaryItem('Note: the confirmation email could not be sent — please save these details.');
  }

  confirmationModal.classList.remove('hidden');
}

function addSummaryItem(text) {
  const li = document.createElement('li');
  li.textContent = text;
  bookingSummary.appendChild(li);
}

closeModalBtn.addEventListener('click', () => {
  confirmationModal.classList.add('hidden');
  resetReviewForm();
  loadSlots();
});

function resetReviewForm() {
  form.reset();
  transcriptFileName.textContent = '';
  transcriptRows.innerHTML = '';
  addTranscriptRow();
  selectedSlotId = '';
  updateTranscriptPanels();
  validationError.textContent = '';
}

/* ------------------------------------------------------------------ */
/* Init                                                               */
/* ------------------------------------------------------------------ */

addTranscriptRow();
updateTranscriptPanels();
restoreDraft();
loadSlots();
