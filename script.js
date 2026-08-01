// Replace with your actual Google Apps Script Web App URL
const scriptURL = 'https://script.google.com/macros/s/AKfycby6bvQvOd6PdFzxtQyx52-c3pXaDnj-f4rYrClhblcGq8zislHSioIu2JSBWcTEoZCm/exec';

const form = document.getElementById('registrationForm');
const studentContainer = document.getElementById('studentContainer');
const addStudentBtn = document.getElementById('addStudentBtn');
const validationError = document.getElementById('validationError');
const submitBtn = document.getElementById('submitBtn');

// Modal Elements
const confirmationModal = document.getElementById('confirmationModal');
const enrolledStudentsList = document.getElementById('enrolledStudentsList');
const closeModalBtn = document.getElementById('closeModalBtn');

// Format Phone Numbers in real-time to (XXX) XXX-XXXX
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

// Attach phone formatting listener
document.querySelectorAll('.phone-input').forEach(input => {
  input.addEventListener('input', () => {
    formatPhoneNumber(input);
    validateField(input);
  });
});

// Real-time field validation styling
function validateField(input) {
  if (input.hasAttribute('required') || input.value.trim().length > 0) {
    if (input.checkValidity()) {
      input.classList.remove('is-invalid');
      input.classList.add('is-valid');
    } else {
      input.classList.remove('is-valid');
      input.classList.add('is-invalid');
    }
  } else {
    input.classList.remove('is-valid', 'is-invalid');
  }
}

// Attach input/blur event listeners for live validation feedback
form.querySelectorAll('input, select').forEach(input => {
  input.addEventListener('blur', () => validateField(input));
  input.addEventListener('input', () => validateField(input));
});

// Dynamically add student inputs
addStudentBtn.addEventListener('click', () => {
  const div = document.createElement('div');
  div.className = 'student-entry';
  div.innerHTML = `
    <input type="text" name="studentName" required placeholder="Alex Smith" />
    <button type="button" class="btn btn-secondary" onclick="this.parentElement.remove()">Remove</button>
  `;
  studentContainer.appendChild(div);

  const newInput = div.querySelector('input');
  newInput.addEventListener('blur', () => validateField(newInput));
  newInput.addEventListener('input', () => validateField(newInput));
});

// Close Modal Event Listener
closeModalBtn.addEventListener('click', () => {
  confirmationModal.classList.add('hidden');
  form.reset();
  
  // Clear validation styling classes
  form.querySelectorAll('.is-valid, .is-invalid').forEach(el => {
    el.classList.remove('is-valid', 'is-invalid');
  });

  // Reset student inputs back to single input
  studentContainer.innerHTML = `
    <div class="student-entry">
      <input type="text" name="studentName" required placeholder="Alex Smith" />
    </div>
  `;
});

// Comprehensive Form Validation and Submission Handler
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  validationError.innerText = '';

  // Trigger visual validation states across all fields
  let isStandardValid = true;
  form.querySelectorAll('input, select').forEach(input => {
    validateField(input);
    if (!input.checkValidity()) {
      isStandardValid = false;
    }
  });

  if (!isStandardValid) {
    validationError.innerText = 'Please fix the highlighted errors in the form before submitting.';
    return;
  }

  // Parent contact details cross-validation
  const motherName = document.getElementById('motherName').value.trim();
  const fatherName = document.getElementById('fatherName').value.trim();
  const motherEmail = document.getElementById('motherEmail').value.trim();
  const fatherEmail = document.getElementById('fatherEmail').value.trim();
  const motherPhone = document.getElementById('motherPhone').value.trim();
  const fatherPhone = document.getElementById('fatherPhone').value.trim();

  const hasCompleteMother = motherName && motherEmail && motherPhone;
  const hasCompleteFather = fatherName && fatherEmail && fatherPhone;

  if (!hasCompleteMother && !hasCompleteFather) {
    validationError.innerText = 
      'Please fully complete ALL details (Name, Phone, and Email) for at least one parent (either Mother OR Father).';
    
    // Highlight incomplete parent fields
    ['motherName', 'motherEmail', 'motherPhone', 'fatherName', 'fatherEmail', 'fatherPhone'].forEach(id => {
      document.getElementById(id).classList.add('is-invalid');
    });
    return;
  }

  // Address concatenation
  const line1 = document.getElementById('addressLine1').value.trim();
  const line2 = document.getElementById('addressLine2').value.trim();
  const city = document.getElementById('city').value.trim();
  const state = document.getElementById('state').value;
  const zip = document.getElementById('zipCode').value.trim();

  let fullAddress = line1;
  if (line2) fullAddress += `, ${line2}`;
  fullAddress += `, ${city}, ${state} ${zip}`;

  // Shared payload assembly
  const sharedData = {
    motherName,
    fatherName,
    address: fullAddress,
    county: document.getElementById('county').value,
    motherEmail,
    fatherEmail,
    motherPhone,
    fatherPhone,
    childResidesWith: document.getElementById('childResidesWith').value,
    pastorName: document.getElementById('pastorName').value.trim()
  };

  // Collect student entries
  const studentInputs = document.querySelectorAll('input[name="studentName"]');
  const studentNames = Array.from(studentInputs)
    .map(input => input.value.trim())
    .filter(name => name.length > 0);

  // Disable button during network request
  submitBtn.disabled = true;
  submitBtn.innerText = 'Submitting Enrollment...';

  try {
    const requests = studentNames.map(studentName => {
      const payload = new FormData();
      payload.append('Student Name', studentName);
      payload.append('Mother Name', sharedData.motherName);
      payload.append('Father Name', sharedData.fatherName);
      payload.append('Address', sharedData.address);
      payload.append('County', sharedData.county);
      payload.append('Mother Email', sharedData.motherEmail);
      payload.append('Father Email', sharedData.fatherEmail);
      payload.append('Mother Phone', sharedData.motherPhone);
      payload.append('Father Phone', sharedData.fatherPhone);
      payload.append('Child Resides With', sharedData.childResidesWith);
      payload.append('Pastor Name', sharedData.pastorName);

      return fetch(scriptURL, { 
        method: 'POST', 
        body: payload,
        mode: 'no-cors'
      });
    });

    await Promise.all(requests);

    // Populate modal with enrolled student names
    enrolledStudentsList.innerHTML = '';
    studentNames.forEach(name => {
      const li = document.createElement('li');
      li.innerText = name;
      enrolledStudentsList.appendChild(li);
    });

    // Show confirmation modal
    confirmationModal.classList.remove('hidden');

  } catch (err) {
    console.error('Submission Error:', err);
    validationError.innerText = 'Error submitting enrollment. Please try again.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerText = 'Submit Enrollment';
  }
});