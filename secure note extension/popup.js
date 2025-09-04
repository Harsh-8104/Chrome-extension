const noteInput = document.getElementById('noteInput');
const masterPasswordInput = document.getElementById('masterPassword');
const saveBtn = document.getElementById('saveBtn');
const notesContainer = document.getElementById('notesContainer');

async function getKey(password) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    {name: "PBKDF2"},
    false,
    ["deriveKey"]
  );
  return window.crypto.subtle.deriveKey(
    {
      "name": "PBKDF2",
      salt: enc.encode("some_salt_here"), // Use a fixed salt or generate and store it securely
      iterations: 100000,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256},
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptData(key, data) {
  const enc = new TextEncoder();
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await window.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv
    },
    key,
    enc.encode(data)
  );
  // Store iv with encrypted data
  const buffer = new Uint8Array(encrypted);
  const combined = new Uint8Array(iv.length + buffer.length);
  combined.set(iv);
  combined.set(buffer, iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decryptData(key, data) {
  const combined = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const encrypted = combined.slice(12);
  const decrypted = await window.crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: iv
    },
    key,
    encrypted
  );
  const dec = new TextDecoder();
  return dec.decode(decrypted);
}

async function saveNote(note, masterPassword, callback) {
  const key = await getKey(masterPassword);
  const encryptedNote = await encryptData(key, note);

  chrome.storage.sync.get({notes: []}, (result) => {
    const notes = result.notes;
    notes.push(encryptedNote);
    chrome.storage.sync.set({notes: notes}, () => {
      loadNotes(masterPassword);
      if (callback) callback();
    });
  });
}

async function loadNotes(masterPassword) {
  const container = notesContainer;
  container.innerHTML = '';
  if (!masterPassword) {
    container.innerHTML = '<li>Enter master password to view notes.</li>';
    return;
  }
  const key = await getKey(masterPassword);
  chrome.storage.sync.get({notes: []}, async (result) => {
    const notes = result.notes;
    if (notes.length === 0) {
      container.innerHTML = '<li>No notes saved yet.</li>';
      return;
    }
    const decryptedNotes = [];
    for (let i = 0; i < notes.length; i++) {
      try {
        const decryptedNote = await decryptData(key, notes[i]);
        decryptedNotes.push(decryptedNote);
        const noteDiv = document.createElement('div');
        noteDiv.className = 'note-item';
        noteDiv.innerHTML = `
          <span class="note-text">${decryptedNote}</span>
          <input type="text" class="note-edit-input" value="${decryptedNote}" style="display:none">
          <button class="edit-btn">Edit</button>
          <button class="save-btn" style="display:none">Save</button>
          <button class="cancel-btn" style="display:none">Cancel</button>
          <button class="delete-btn">Delete</button>
        `;
        noteDiv.dataset.index = i;
        container.appendChild(noteDiv);
      } catch (e) {
        container.innerHTML = '<li>Wrong master password or corrupted data.</li>';
        break;
      }
    }

    // Add event listeners
    container.addEventListener('click', async (e) => {
      const noteDiv = e.target.closest('.note-item');
      if (!noteDiv) return;
      const index = parseInt(noteDiv.dataset.index);
      const textSpan = noteDiv.querySelector('.note-text');
      const editInput = noteDiv.querySelector('.note-edit-input');
      const editBtn = noteDiv.querySelector('.edit-btn');
      const saveBtn = noteDiv.querySelector('.save-btn');
      const cancelBtn = noteDiv.querySelector('.cancel-btn');

      if (e.target.className === 'edit-btn') {
        textSpan.style.display = 'none';
        editInput.style.display = 'inline-block';
        editBtn.style.display = 'none';
        saveBtn.style.display = 'inline-block';
        cancelBtn.style.display = 'inline-block';
        editInput.focus();
      } else if (e.target.className === 'save-btn') {
        const newNote = editInput.value.trim();
        if (!newNote) {
          alert('Note cannot be empty.');
          return;
        }
        chrome.storage.sync.get({notes: []}, async (result) => {
          const notes = result.notes;
          const key = await getKey(masterPassword);
          const encryptedNewNote = await encryptData(key, newNote);
          notes[index] = encryptedNewNote;
          chrome.storage.sync.set({notes: notes}, () => {
            loadNotes(masterPassword);
          });
        });
      } else if (e.target.className === 'cancel-btn') {
        editInput.value = textSpan.textContent;
        textSpan.style.display = 'inline';
        editInput.style.display = 'none';
        editBtn.style.display = 'inline-block';
        saveBtn.style.display = 'none';
        cancelBtn.style.display = 'none';
      } else if (e.target.className === 'delete-btn') {
        if (confirm('Are you sure you want to delete this note?')) {
          chrome.storage.sync.get({notes: []}, (result) => {
            const notes = result.notes;
            notes.splice(index, 1);
            chrome.storage.sync.set({notes: notes}, () => {
              loadNotes(masterPassword);
            });
          });
        }
      }
    });
  });
}

saveBtn.addEventListener('click', () => {
  const note = noteInput.value.trim();
  const masterPassword = masterPasswordInput.value;
  if (!note || !masterPassword) {
    alert("Please enter both note and master password.");
    return;
  }
  saveNote(note, masterPassword, () => {
    noteInput.value = '';
  });
});

masterPasswordInput.addEventListener('input', () => {
  const masterPassword = masterPasswordInput.value;
  loadNotes(masterPassword);
});

// On popup load, clear container
notesContainer.innerHTML = '<li>Enter master password to view notes.</li>';