// ===== 3D TILT EFFECT =====
// Uses event delegation (not per-card listeners) so it keeps working after
// cards are re-rendered via innerHTML. Skipped entirely on touch devices
// and when the user prefers reduced motion.
(function initTiltEffect() {
  const TILT_SELECTOR = '.feedback-card, .event-card, .gallery-item, .poll-card, .stat-card';
  const MAX_TILT_DEG = 6;
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;
  if (prefersReduced || isTouch) return;

  document.addEventListener('mousemove', (e) => {
    const card = e.target.closest(TILT_SELECTOR);
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;  // 0..1
    const py = (e.clientY - rect.top) / rect.height;  // 0..1
    const rotateY = (px - 0.5) * 2 * MAX_TILT_DEG;
    const rotateX = (0.5 - py) * 2 * MAX_TILT_DEG;
    card.style.transform = `perspective(800px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(0)`;
  });

  document.addEventListener('mouseleave', (e) => {
    const card = e.target.closest && e.target.closest(TILT_SELECTOR);
    if (!card) return;
    card.style.transform = '';
  }, true);
})();

// ===== SECURITY: HTML ESCAPING =====
// Escapes user-supplied text before it is ever inserted via innerHTML.
// Required because ANONION renders feedback/comments/event text straight
// into the DOM — without this, a user could submit feedback containing a
// <script> tag or an onerror-image and it would run for every other
// visitor who views that card (stored XSS).
function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ===== LOCAL STORAGE MANAGER =====
const StorageManager = {
  // Keys for localStorage
  KEYS: {
    FEEDBACKS: 'anonion_feedbacks',
    EVENTS: 'anonion_events',
    GALLERY: 'anonion_gallery',
    TRENDING: 'anonion_trending',
    ADMIN_STATUS: 'anonion_admin_logged_in',
    REGISTRATIONS: 'anonion_registrations',
    POLLS: 'anonion_polls'
  },

  // Save data to localStorage
  save(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
  },

  // Load data from localStorage
  load(key, defaultValue = null) {
    try {
      const data = localStorage.getItem(key);
      return data ? JSON.parse(data) : defaultValue;
    } catch (e) {
      console.error('Error loading from localStorage:', e);
      return defaultValue;
    }
  },

  // Clear all app data
  clearAll() {
    Object.values(this.KEYS).forEach(key => {
      localStorage.removeItem(key);
    });
  },

  // Save all app data
  saveAllData() {
    this.save(this.KEYS.FEEDBACKS, allFeedback);
    this.save(this.KEYS.EVENTS, eventsData);
    this.save(this.KEYS.GALLERY, galleryData);
    this.save(this.KEYS.TRENDING, trendingData);
    this.save(this.KEYS.ADMIN_STATUS, isAdminLoggedIn);
    this.save(this.KEYS.REGISTRATIONS, registrations);
  },

  // Load all app data
  loadAllData() {
    allFeedback = this.load(this.KEYS.FEEDBACKS, []);
    eventsData = this.load(this.KEYS.EVENTS, []);
    galleryData = this.load(this.KEYS.GALLERY, []);
    trendingData = this.load(this.KEYS.TRENDING, []);
    isAdminLoggedIn = this.load(this.KEYS.ADMIN_STATUS, false);
    registrations = this.load(this.KEYS.REGISTRATIONS, []);
    pollsData = this.load(this.KEYS.POLLS, []);

    // Auto-remove the default sample poll if it exists (Fix for user)
    pollsData = pollsData.filter(p => p.question !== 'Best place to eat on campus?');
  }
};

// ===== DATA =====
// NOTE ON ADMIN AUTH: this is a static, backend-less site (localStorage only),
// so a determined visitor can eventually see/bypass this via dev tools no
// matter what we do client-side. The hash below (instead of a plaintext
// password) just stops the password being trivially copy-pasteable, and the
// attempt-lockout + session expiry add basic abuse resistance. Treat the
// admin panel as a demo convenience, not a real access-control boundary.
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD_HASH = 'b52f9454ba6e1ef562a0082f4159f294f0bf24db80bd1f76300d1b15f5e09a38'; // sha256 of the real password
const ADMIN_SESSION_KEY = 'anonion_admin_session_expires';
const ADMIN_LOCKOUT_KEY = 'anonion_admin_lockout';
const ADMIN_MAX_ATTEMPTS = 5;
const ADMIN_LOCKOUT_MS = 60 * 1000; // 1 minute
const ADMIN_SESSION_MS = 30 * 60 * 1000; // 30 minutes

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

let isAdminLoggedIn = false;
let selectedSentiment = 'positive';
let currentEventId = null;
let selectedEventRating = null;
let uploadedPhotos = [];
let eventBannerFile = null;
let editingEventId = null; // Track if we are editing an event

let allFeedback = [];

let eventsData = [];

let galleryData = [];

let trendingData = [];
let registrations = [];
let pollsData = [];

// ===== NAVIGATION =====
function navigate(page, el) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  if (el) el.classList.add('active');

  if (page === 'feed') renderFeed(allFeedback);
  if (page === 'events') {
    renderEvents(eventsData);
    // renderUpcomingEvents() is called inside renderEvents logic usually or separate
  }
  if (page === 'upcoming') renderUpcomingEvents();
  if (page === 'polls') renderPolls(); // Added
  if (page === 'gallery') renderGallery();
  if (page === 'trending') renderTrending();
  if (page === 'analytics') {
    renderAnalytics();
    updateStats();
  }
  if (page === 'admin') renderAdminDashboard();

  const titles = {
    feed: 'Feedback Feed',
    events: 'Campus Events',
    upcoming: 'Upcoming Events',
    search: 'Search Results',
    gallery: 'Campus Gallery',
    trending: 'Trending Topics',
    analytics: 'Analytics Dashboard',
    admin: 'Admin Panel'
  };
  document.getElementById('page-subtitle').textContent = titles[page];

  // Show gallery upload section only for admin
  if (page === 'gallery') {
    document.getElementById('gallery-upload-section').style.display = isAdminLoggedIn ? 'block' : 'none';
  }
}

// ===== RENDER FEED =====
function renderFeed(data) {
  const emojis = {
    joy: '😊', love: '🥰', surprise: '😲',
    sadness: '😢', anger: '😡', fear: '😨',
    neutral: '😐', positive: '😊', negative: '😟'
  };

  document.getElementById('feedback-list').innerHTML = data.map(f => {
    const emoji = emojis[f.sentiment] || '😐';
    // Fallback to basic classes if no specific one exists
    const sentimentClass = ['joy', 'love', 'surprise', 'sadness', 'anger', 'fear'].includes(f.sentiment) ? f.sentiment : (f.sentiment === 'positive' ? 'positive' : f.sentiment === 'negative' ? 'negative' : 'neutral');

    return `
    <div class="feedback-card">
      <div class="card-header">
        <div class="anon-avatar" style="background:${getAvatarColor(f.anon)};">${f.anon.slice(5, 7)}</div>
        <div class="card-meta">
          <div class="card-anon">${esc(f.anon)}</div>
          <div class="card-time">${f.time}</div>
        </div>
        <div class="sentiment-badge ${sentimentClass}">
          ${emoji} ${f.sentiment}
        </div>
      </div>
      <div class="card-text">${esc(f.text)}</div>
      <div class="card-footer">
        <div class="card-action ${f.isLiked ? 'liked' : ''}" onclick="toggleLike(${f.id})">
          <span>👍</span>
          <span>${f.upvotes}</span>
        </div>
        <div class="card-action" onclick="toggleComments(${f.id})">
          <span>💬</span>
          <span>${f.comments}</span>
        </div>
        <div class="card-action">
          <span>🏷️</span>
          <span>${f.category}</span>
        </div>
      </div>
      
      <!-- COMMENT SECTION -->
      <div id="comments-${f.id}" class="comments-section">
        <div class="comments-list" id="comments-list-${f.id}">
           ${(f.commentsList || []).map(c => `
             <div class="comment-item">
               <div class="comment-header">
                 <span>${esc(c.anon)}</span>
                 <span>${c.time}</span>
               </div>
               <div>${esc(c.text)}</div>
             </div>
           `).join('')}
        </div>
        <div class="comment-input-area">
          <input type="text" id="comment-input-${f.id}" class="comment-input" placeholder="Add a comment...">
          <button class="comment-btn" onclick="submitComment(${f.id})">Post</button>
        </div>
      </div>
    </div>`
  }).join('');
}

function toggleComments(id) {
  const section = document.getElementById(`comments-${id}`);
  if (section.style.display === 'block') {
    section.style.display = 'none';
  } else {
    section.style.display = 'block';
  }
}

function submitComment(id) {
  const input = document.getElementById(`comment-input-${id}`);
  const text = input.value.trim();
  if (!text) return;

  const feedback = allFeedback.find(f => f.id === id);
  if (!feedback) return;

  if (!feedback.commentsList) feedback.commentsList = [];

  const newComment = {
    id: Date.now(),
    text: text,
    anon: 'Anon ' + Math.floor(Math.random() * 1000),
    time: 'Just now'
  };

  feedback.commentsList.push(newComment);
  feedback.comments++; // Update count

  StorageManager.save(StorageManager.KEYS.FEEDBACKS, allFeedback);

  // Re-render feed to show new comment (or just append specifically to DOM for better UX)
  renderFeed(allFeedback);

  // Re-open the comment section since re-render closes it
  setTimeout(() => {
    const section = document.getElementById(`comments-${id}`);
    if (section) section.style.display = 'block';
  }, 50);
}

function toggleLike(id) {
  const feedback = allFeedback.find(f => f.id === id);
  if (feedback) {
    if (feedback.isLiked) {
      feedback.upvotes--;
      feedback.isLiked = false;
    } else {
      feedback.upvotes++;
      feedback.isLiked = true;
    }
    StorageManager.save(StorageManager.KEYS.FEEDBACKS, allFeedback); // Save to localStorage
    renderFeed(allFeedback);
    showToast('👍', feedback.isLiked ? 'Liked!' : 'Unliked');
  }
}

function getAvatarColor(anon) {
  const colors = ['#b08fd4', '#60a5fa', '#4ade80', '#fb923c', '#f472b6', '#fbbf24'];
  const hash = anon.split('').reduce((a, b) => { a = ((a << 5) - a) + b.charCodeAt(0); return a & a }, 0);
  return colors[Math.abs(hash) % colors.length];
}

function filterFeed(cat, el) {
  document.querySelectorAll('#page-feed .filter-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  const filtered = cat === 'all' ? allFeedback : allFeedback.filter(f => f.category === cat);
  renderFeed(filtered);
}

// ===== RENDER EVENTS (PAST ONLY) =====
function renderEvents(data) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Filter for PAST events only
  const pastEvents = data.filter(e => new Date(e.date) < today);

  document.getElementById('events-grid').innerHTML = pastEvents.map(e => `
    <div class="event-card" onclick="showEventDetail(${e.id})">
      <div class="event-banner ${e.image ? '' : e.bg + ' has-gradient'}">
        ${e.image ? `<img src="${e.image}" alt="${esc(e.name)}">` : e.emoji}
      </div>
      <div class="event-feedbacks">${e.feedbacks + (e.userFeedbacks?.length || 0)} 💬</div>
      <div class="event-body">
        <div class="event-cat">${e.category}</div>
        <div class="event-name">${esc(e.name)}</div>
        <div class="event-desc">${esc(e.desc)}</div>
        <div class="event-meta">
          <span>📅 ${formatDate(e.date)}</span>
        </div>
      </div>
    </div>`).join('');
}

// ... (renderUpcomingEvents below)

// ===== UPCOMING EVENTS (FUTURE ONLY) =====
function renderUpcomingEvents() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Filter for FUTURE events only
  const upcoming = eventsData.filter(e => new Date(e.date) >= today)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  const container = document.getElementById('upcoming-events-grid');

  if (upcoming.length === 0) {
    container.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text3);">No upcoming events found.</div>';
    return;
  }

  container.innerHTML = upcoming.map(e => `
    <div class="event-card" onclick="showEventDetail(${e.id})">
      <div class="event-banner ${e.image ? '' : e.bg + ' has-gradient'}">
        ${e.image ? `<img src="${e.image}" alt="${esc(e.name)}">` : e.emoji}
      </div>
      <div class="event-body">
        <div class="event-cat">${e.category}</div>
        <div class="event-name">${esc(e.name)}</div>
        <div class="event-meta">
          <span>📅 ${formatDate(e.date)}</span>
        </div>
      </div>
    </div>`).join('');
}

function filterEvents(cat, el) {
  document.querySelectorAll('#page-events .filter-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  const filtered = cat === 'all' ? eventsData : eventsData.filter(e => e.category === cat);
  renderEvents(filtered);
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function showEventDetail(eventId) {
  const event = eventsData.find(e => e.id === eventId);
  if (!event) return;

  currentEventId = eventId;
  selectedEventRating = null;

  // Update header
  const header = document.getElementById('event-detail-header');
  if (event.image) {
    header.className = 'detail-header';
    header.innerHTML = `<img src="${event.image}" alt="${esc(event.name)}"><button class="detail-close" onclick="closeEventDetail()">✕</button>`;
  } else {
    header.className = 'detail-header has-gradient ' + event.bg;
    header.innerHTML = `${event.emoji}<button class="detail-close" onclick="closeEventDetail()">✕</button>`;
  }

  // Update content
  document.getElementById('event-detail-cat').textContent = event.category;
  document.getElementById('event-detail-name').textContent = event.name;
  document.getElementById('event-detail-date').textContent = formatDate(event.date);
  document.getElementById('event-detail-feedback-count').textContent = (event.feedbacks + (event.userFeedbacks?.length || 0)) + ' feedbacks';

  // Registration & Feedback Logic
  const isRegistered = registrations.some(r => r.eventId === eventId);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(event.date);
  const isPast = eventDate < today;

  let actionBtn = '';
  const feedbackSection = document.querySelector('.event-feedback-section');

  if (isPast) {
    // PAST EVENT: Show Feedback, Hide Registration
    actionBtn = '<div class="status-badge">Event Ended</div>';
    if (feedbackSection) feedbackSection.style.display = 'block';
  } else {
    // FUTURE EVENT: Show Registration, Hide Feedback
    if (isRegistered) {
      actionBtn = '<button class="btn btn-accent" disabled>✅ Registered</button>';
    } else {
      actionBtn = `<button class="btn btn-primary" onclick="openRegistrationModal(${eventId})">📝 Register Now</button>`;
    }
    if (feedbackSection) feedbackSection.style.display = 'none';
  }

  document.getElementById('event-detail-desc').innerHTML = `
    ${esc(event.desc)}
    <div style="margin-top: 20px;">${actionBtn}</div>
  `;

  // Clear feedback form
  document.getElementById('event-feedback-text').value = '';
  document.querySelectorAll('.rating-btn').forEach(btn => btn.classList.remove('selected', 'positive', 'negative', 'neutral'));

  // Render existing feedbacks
  renderEventFeedbacks(event);

  document.getElementById('event-detail-modal').classList.add('open');
}

function renderEventFeedbacks(event) {
  const feedbacksList = document.getElementById('event-feedbacks-list');
  const feedbacks = event.userFeedbacks || [];

  const emojis = {
    joy: '😊', love: '🥰', surprise: '😲',
    sadness: '😢', anger: '😡', fear: '😨',
    neutral: '😐', positive: '😊', negative: '😟'
  };

  document.getElementById('event-feedbacks-count').textContent = feedbacks.length;

  if (feedbacks.length === 0) {
    feedbacksList.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text3);font-size:13px;">No feedback yet. Be the first to share!</div>';
    return;
  }

  feedbacksList.innerHTML = feedbacks.map(fb => {
    const emoji = emojis[fb.rating] || '😐'; // fb.rating stores the sentiment string
    const sentimentClass = ['joy', 'love', 'surprise', 'sadness', 'anger', 'fear'].includes(fb.rating) ? fb.rating : (fb.rating === 'positive' ? 'positive' : fb.rating === 'negative' ? 'negative' : 'neutral');

    return `
    <div class="event-feedback-item">
      <div class="feedback-item-header">
        <div class="feedback-anon">${esc(fb.anon)}</div>
        <div class="sentiment-badge ${sentimentClass}" style="display:inline-flex;font-size:10px;padding:3px 8px;">
          ${emoji} ${fb.rating}
        </div>
      </div>
      <div class="feedback-item-text">${esc(fb.text)}</div>
      <div class="feedback-time">${fb.time}</div>
    </div>
  `}).join('');
}

function selectEventRating(btn) {
  document.querySelectorAll('.rating-btn').forEach(b => b.classList.remove('selected', 'positive', 'negative', 'neutral'));
  const rating = btn.dataset.rating;
  btn.classList.add('selected', rating);
  selectedEventRating = rating;
}

function submitEventFeedback() {
  const text = document.getElementById('event-feedback-text').value.trim();

  if (!text) {
    showToast('⚠️', 'Please write your feedback');
    return;
  }

  if (!selectedEventRating) {
    showToast('⚠️', 'Please select a rating');
    return;
  }

  const event = eventsData.find(e => e.id === currentEventId);
  if (!event) return;

  // Initialize userFeedbacks array if it doesn't exist
  if (!event.userFeedbacks) event.userFeedbacks = [];

  // Create new feedback for Event
  const newFeedback = {
    id: Date.now(),
    anon: 'Anon-' + Math.random().toString(36).substr(2, 4).toUpperCase(),
    text: text,
    rating: selectedEventRating,
    time: 'Just now'
  };

  event.userFeedbacks.unshift(newFeedback);

  // --- SYNC TO MAIN FEED ---
  const mainFeedItem = {
    id: Date.now() + 1, // Ensure unique ID
    anon: newFeedback.anon,
    time: 'Just now',
    category: 'events',
    sentiment: selectedEventRating, // 'positive', 'negative', 'neutral'
    text: `[${esc(event.name)}] ${text}`, // Add event context
    upvotes: 0,
    comments: 0,
    isLiked: false
  };
  allFeedback.unshift(mainFeedItem);
  StorageManager.save(StorageManager.KEYS.FEEDBACKS, allFeedback); // Save main feed
  renderFeed(allFeedback); // Update feed UI if visible
  // -------------------------

  // Save to localStorage
  StorageManager.save(StorageManager.KEYS.EVENTS, eventsData);

  // Clear form
  document.getElementById('event-feedback-text').value = '';
  selectedEventRating = null;
  document.querySelectorAll('.rating-btn').forEach(btn => btn.classList.remove('selected', 'positive', 'negative', 'neutral'));

  // Update display
  renderEventFeedbacks(event);
  renderEvents(eventsData);
  showToast('✅', 'Feedback submitted successfully!');
}

function closeEventDetail() {
  document.getElementById('event-detail-modal').classList.remove('open');
}

// ===== RENDER GALLERY =====
function renderGallery(data) {
  document.getElementById('gallery-grid').innerHTML = data.map(g => `
    <div class="gallery-item" onclick="openGalleryLightbox('${g.url}')">
      ${isAdminLoggedIn ? `<button class="btn-action delete gallery-delete-btn" title="Delete photo" onclick="event.stopPropagation(); deleteGalleryPhoto(${g.id})">🗑️</button>` : ''}
      <img src="${g.url}" alt="${esc(g.title)}">
      <div class="gallery-overlay">
        <div class="gallery-cat">${g.category}</div>
        <div class="gallery-title">${esc(g.title)}</div>
      </div>
    </div>`).join('');
}

function deleteGalleryPhoto(id) {
  if (confirm('Delete this photo? This cannot be undone.')) {
    galleryData = galleryData.filter(g => g.id !== id);
    StorageManager.save(StorageManager.KEYS.GALLERY, galleryData);
    renderGallery(galleryData);
    showToast('🗑️', 'Photo deleted successfully.');
  }
}

function filterGallery(cat, el) {
  document.querySelectorAll('#page-gallery .filter-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  const filtered = cat === 'all' ? galleryData : galleryData.filter(g => g.category === cat);
  renderGallery(filtered);
}

function openGalleryLightbox(url) {
  const lightbox = document.createElement('div');
  lightbox.className = 'gallery-lightbox';
  lightbox.id = 'active-lightbox';
  lightbox.innerHTML = `
    <div class="lightbox-content">
      <div class="lightbox-close" onclick="closeGalleryLightbox()">✕</div>
      <img src="${url}" alt="Gallery Image">
    </div>
  `;

  // Close on background click
  lightbox.onclick = (e) => {
    if (e.target === lightbox) closeGalleryLightbox();
  };

  document.body.appendChild(lightbox);

  // Trigger animation
  requestAnimationFrame(() => {
    lightbox.classList.add('open');
  });

  // Add Escape key listener
  document.addEventListener('keydown', handleLightboxEsc);
}

function closeGalleryLightbox() {
  const lightbox = document.getElementById('active-lightbox');
  if (!lightbox) return;

  lightbox.classList.remove('open');

  // Remove after animation
  setTimeout(() => {
    lightbox.remove();
    document.removeEventListener('keydown', handleLightboxEsc);
  }, 300);
}

function handleLightboxEsc(e) {
  if (e.key === 'Escape') closeGalleryLightbox();
}

// ===== PHOTO UPLOAD =====
document.getElementById('photoInput').addEventListener('change', handlePhotoSelect);

// Drag & Drop
const dropArea = document.getElementById('dropArea');
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
  dropArea.addEventListener(eventName, preventDefaults, false);
});

function preventDefaults(e) {
  e.preventDefault();
  e.stopPropagation();
}

['dragenter', 'dragover'].forEach(eventName => {
  dropArea.addEventListener(eventName, () => dropArea.classList.add('drag-over'), false);
});

['dragleave', 'drop'].forEach(eventName => {
  dropArea.addEventListener(eventName, () => dropArea.classList.remove('drag-over'), false);
});

dropArea.addEventListener('drop', handleDrop, false);

function handleDrop(e) {
  const dt = e.dataTransfer;
  const files = dt.files;
  document.getElementById('photoInput').files = files;
  handlePhotoSelect({ target: { files } });
}

function handlePhotoSelect(e) {
  const files = Array.from(e.target.files);
  if (files.length === 0) return;

  const preview = document.getElementById('photoPreview');
  preview.innerHTML = '';
  uploadedPhotos = [];

  files.forEach((file, idx) => {
    if (!file.type.startsWith('image/')) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('⚠️', `${file.name} exceeds 5MB limit`);
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      uploadedPhotos.push({ file, dataUrl: ev.target.result });
      const div = document.createElement('div');
      div.className = 'preview-item';
      div.innerHTML = `
        <img src="${ev.target.result}" alt="Preview">
        <button class="preview-remove" onclick="removePhoto(${idx})">✕</button>
      `;
      preview.appendChild(div);
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('uploadActions').style.display = 'flex';
}

function removePhoto(idx) {
  uploadedPhotos.splice(idx, 1);
  const preview = document.getElementById('photoPreview');
  preview.children[idx].remove();
  if (uploadedPhotos.length === 0) {
    document.getElementById('uploadActions').style.display = 'none';
  }
}

function clearPhotoPreview() {
  uploadedPhotos = [];
  document.getElementById('photoPreview').innerHTML = '';
  document.getElementById('photoInput').value = '';
  document.getElementById('uploadActions').style.display = 'none';
}

function uploadPhotos() {
  if (uploadedPhotos.length === 0) {
    showToast('⚠️', 'No photos selected');
    return;
  }

  const categories = ['events', 'campus', 'sports', 'cultural'];
  const count = uploadedPhotos.length; // Save count before clearing

  uploadedPhotos.forEach(photo => {
    const newPhoto = {
      id: Date.now() + Math.random(),
      url: photo.dataUrl,
      title: photo.file.name.replace(/\.[^/.]+$/, ''),
      category: categories[Math.floor(Math.random() * categories.length)],
      date: new Date().toISOString()
    };
    galleryData.unshift(newPhoto);
  });

  // Save to localStorage with error handling
  try {
    StorageManager.save(StorageManager.KEYS.GALLERY, galleryData);
  } catch (e) {
    console.error('Storage error:', e);
    showToast('⚠️', 'Photos added but storage is full. Some may not persist after refresh.');
  }

  renderGallery(galleryData);
  clearPhotoPreview();
  showToast('📸', `${count} photo(s) uploaded successfully!`);
}

// ===== RENDER TRENDING (MOST LOVED EVENTS) =====
function renderTrending() {
  // Calculate Event Popularity (Feedbacks + Registrations)
  const eventPopularity = eventsData.map(e => {
    // Count feedbacks for this event
    const feedbackCount = allFeedback.filter(f => f.eventId == e.id || f.text.toLowerCase().includes(e.name.toLowerCase())).length;
    // Add registrations
    const regCount = registrations.filter(r => r.eventId === e.id).length;
    // Base popularity from mock data if needed, or just sum
    const totalLove = (e.feedbacks || 0) + feedbackCount + regCount;

    return {
      name: e.name,
      count: totalLove,
      id: e.id
    };
  });

  trendingData = eventPopularity
    .sort((a, b) => b.count - a.count)
    .slice(0, 5); // Top 5 Events

  // Save to localStorage (optional, but keeping consistent)
  StorageManager.save(StorageManager.KEYS.TRENDING, trendingData);

  document.getElementById('trending-badge').textContent = trendingData.length;

  const list = document.getElementById('trending-list');
  // Update Title dynamically if possible, or just assume HTML is updated
  // list.previousElementSibling.textContent = '❤️ Most Loved Events'; 

  if (trendingData.length === 0) {
    list.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);"><div style="font-size:48px;margin-bottom:12px;">💔</div><div>No loved events yet.</div></div>';
  } else {
    // Find max count for popularity bar
    const maxCount = trendingData[0].count || 1;

    list.innerHTML = trendingData.map((t, i) => {
      const popularity = Math.round((t.count / maxCount) * 100);
      const rankClass = i < 3 ? `top-${i + 1}` : '';

      return `
      <div class="trending-item" style="animation-delay: ${i * 0.05}s;" onclick="showEventDetail(${t.id})">
        <div class="trending-rank ${rankClass}">#${i + 1}</div>
        <div class="trending-info">
          <div class="trending-word">${esc(t.name)}</div>
          <div class="trending-stats-row">
            <div class="trending-popularity-track">
              <div class="trending-popularity-bar" style="width: ${popularity}%"></div>
            </div>
          </div>
        </div>
        <div class="loved-badge">
          <span>${t.count}</span>
          <span style="font-size:14px; margin-left:4px;">❤️</span>
        </div>
      </div>
      `;
    }).join('');
  }

  // Category sentiment
  const catSentiment = {};
  const catEmojis = {
    facilities: '🏢',
    events: '🎉',
    academics: '📚',
    dining: '🍽️',
    campus: '🌳'
  };

  // Helper to map specific emotions to buckets
  const emotionBuckets = {
    joy: 'positive', love: 'positive', surprise: 'positive', positive: 'positive',
    sadness: 'negative', anger: 'negative', fear: 'negative', negative: 'negative',
    neutral: 'neutral'
  };

  allFeedback.forEach(f => {
    if (!catSentiment[f.category]) {
      catSentiment[f.category] = { positive: 0, negative: 0, neutral: 0, total: 0 };
    }

    // Fix: Map emotion to bucket safely
    const bucket = emotionBuckets[f.sentiment] || 'neutral';

    catSentiment[f.category][bucket]++;
    catSentiment[f.category].total++;
  });

  const catDiv = document.getElementById('category-sentiment');
  if (Object.keys(catSentiment).length === 0) {
    catDiv.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);"><div style="font-size:48px;margin-bottom:12px;">📈</div><div>No category data yet.</div></div>';
    return;
  }

  catDiv.innerHTML = Object.entries(catSentiment).map(([cat, sent]) => {
    const posPercent = sent.total ? ((sent.positive / sent.total) * 100).toFixed(0) : 0;
    const negPercent = sent.total ? ((sent.negative / sent.total) * 100).toFixed(0) : 0;
    const neuPercent = sent.total ? ((sent.neutral / sent.total) * 100).toFixed(0) : 0;
    const emoji = catEmojis[cat] || '📊';
    return `
      <div class="category-bar">
        <div class="cat-label">${emoji} ${cat.charAt(0).toUpperCase() + cat.slice(1)}</div>
        <div class="sentiment-bar">
          <div class="bar-seg positive" style="width:${posPercent}%;" title="${posPercent}% Positive"></div>
          <div class="bar-seg neutral" style="width:${neuPercent}%;" title="${neuPercent}% Neutral"></div>
          <div class="bar-seg negative" style="width:${negPercent}%;" title="${negPercent}% Negative"></div>
        </div>
        <div class="cat-stats">
          <span>😊 ${posPercent}%</span>
          <span>😐 ${neuPercent}%</span>
          <span>😟 ${negPercent}%</span>
        </div>
      </div>
      `;
  }).join('');
}

// ===== ANALYTICS =====
function renderAnalytics() {
  // Category counts with modern bars
  const catCounts = {};
  const catEmojis = {
    facilities: '🏢',
    events: '🎉',
    academics: '📚',
    dining: '🍽️',
    campus: '🌳'
  };

  allFeedback.forEach(f => {
    catCounts[f.category] = (catCounts[f.category] || 0) + 1;
  });

  const catDiv = document.getElementById('analytics-cats');
  if (allFeedback.length === 0) {
    catDiv.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);"><div style="font-size:48px;margin-bottom:12px;">📊</div><div>No feedback data yet. Start collecting feedback!</div></div>';
  } else {
    catDiv.innerHTML = '<div class="category-bars">' + Object.entries(catCounts).map(([cat, count]) => {
      const percent = ((count / allFeedback.length) * 100).toFixed(1);
      const emoji = catEmojis[cat] || '📊';
      return `
        <div class="category-bar-item">
          <div class="category-bar-header">
            <div class="category-bar-name">
              <span class="category-bar-emoji">${emoji}</span>
              ${cat.charAt(0).toUpperCase() + cat.slice(1)}
            </div>
            <div class="category-bar-value">${count} (${percent}%)</div>
          </div>
          <div class="category-bar-track">
            <div class="category-bar-fill" style="width:${percent}%;"></div>
          </div>
        </div>
        `;
    }).join('') + '</div>';
  }

  // Sentiment with circular progress
  const sentCounts = {
    joy: 0, love: 0, surprise: 0,
    sadness: 0, anger: 0, fear: 0,
    neutral: 0, positive: 0, negative: 0
  };

  // Aggregate both legacy (pos/neg) and new emotion scores
  allFeedback.forEach(f => {
    // Check if the sentiment exists in our counters, otherwise default to neutral
    // This handles cases where f.sentiment might be undefined or a new type
    if (Object.prototype.hasOwnProperty.call(sentCounts, f.sentiment)) {
      sentCounts[f.sentiment]++;
    } else {
      sentCounts.neutral++;
    }
  });

  const total = allFeedback.length || 1;
  const sentDiv = document.getElementById('analytics-sentiment');

  if (allFeedback.length === 0) {
    sentDiv.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);"><div style="font-size:48px;margin-bottom:12px;">😊</div><div>No sentiment data yet.</div></div>';
  } else {
    // Group into 3 main buckets for the circles (to keep UI clean)
    // Positive: Joy, Love, Surprise, Positive
    // Negative: Sadness, Anger, Fear, Negative
    // Neutral: Neutral

    const posCount = sentCounts.positive + sentCounts.joy + sentCounts.love + sentCounts.surprise;
    const negCount = sentCounts.negative + sentCounts.sadness + sentCounts.anger + sentCounts.fear;
    const neuCount = sentCounts.neutral;

    const posPercent = ((posCount / total) * 100).toFixed(1);
    const neuPercent = ((neuCount / total) * 100).toFixed(1);
    const negPercent = ((negCount / total) * 100).toFixed(1);

    // Calculate stroke-dashoffset for circular progress (circumference = 377)
    const posOffset = 377 - (377 * posPercent / 100);
    const neuOffset = 377 - (377 * neuPercent / 100);
    const negOffset = 377 - (377 * negPercent / 100);

    sentDiv.innerHTML = `
        <div class="analytics-circles">
        <div class="circle-stat">
          <div class="circular-progress circle-positive">
            <svg>
              <circle class="circle-bg" cx="70" cy="70" r="60"></circle>
              <circle class="circle-fg" cx="70" cy="70" r="60" style="stroke-dashoffset: ${posOffset};"></circle>
            </svg>
            <div class="circle-value">${posPercent}%</div>
          </div>
          <div class="circle-label">
            <div>😊 Positive</div>
            <div class="circle-count">${posCount} feedbacks</div>
            <div style="font-size:10px; opacity:0.7; margin-top:2px;">(Joy, Love, Surprise)</div>
          </div>
        </div>
        <div class="circle-stat">
          <div class="circular-progress circle-neutral">
            <svg>
              <circle class="circle-bg" cx="70" cy="70" r="60"></circle>
              <circle class="circle-fg" cx="70" cy="70" r="60" style="stroke-dashoffset: ${neuOffset};"></circle>
            </svg>
            <div class="circle-value">${neuPercent}%</div>
          </div>
          <div class="circle-label">
            <div>😐 Neutral</div>
            <div class="circle-count">${neuCount} feedbacks</div>
          </div>
        </div>
        <div class="circle-stat">
          <div class="circular-progress circle-negative">
            <svg>
              <circle class="circle-bg" cx="70" cy="70" r="60"></circle>
              <circle class="circle-fg" cx="70" cy="70" r="60" style="stroke-dashoffset: ${negOffset};"></circle>
            </svg>
            <div class="circle-value">${negPercent}%</div>
          </div>
          <div class="circle-label">
            <div>😟 Negative</div>
            <div class="circle-count">${negCount} feedbacks</div>
            <div style="font-size:10px; opacity:0.7; margin-top:2px;">(Sad, Anger, Fear)</div>
          </div>
        </div>
      </div>

        <div class="analytics-charts-container">
          <!-- Positive Chart -->
          <div class="chart-group">
            <h4>😊 Positive Vibes</h4>
            <div class="bar-chart">
              ${['joy', 'love', 'surprise'].map(e => {
      const count = sentCounts[e];
      const pct = total ? Math.round((count / total) * 100) : 0;
      const height = Math.max(pct, 4) + '%';
      return `
              <div class="chart-bar-wrapper">
                <div class="chart-bar bar-${e}" style="height:${height}" data-val="${count}"></div>
                <div class="chart-label">${e}</div>
              </div>`;
    }).join('')}
            </div>
          </div>

          <!-- Neutral Chart -->
          <div class="chart-group">
            <h4>😐 Neutral</h4>
            <div class="bar-chart">
              ${['neutral'].map(e => {
      const count = sentCounts[e];
      const pct = total ? Math.round((count / total) * 100) : 0;
      const height = Math.max(pct, 4) + '%';
      return `
               <div class="chart-bar-wrapper">
                 <div class="chart-bar bar-neutral" style="height:${height}" data-val="${count}"></div>
                 <div class="chart-label">Neutral</div>
               </div>`;
    }).join('')}
            </div>
          </div>

          <!-- Negative Chart -->
          <div class="chart-group">
            <h4>😟 Negative Vibes</h4>
            <div class="bar-chart">
              ${['sadness', 'anger', 'fear'].map(e => {
      const count = sentCounts[e];
      const pct = total ? Math.round((count / total) * 100) : 0;
      const height = Math.max(pct, 4) + '%';
      return `
               <div class="chart-bar-wrapper">
                 <div class="chart-bar bar-${e}" style="height:${height}" data-val="${count}"></div>
                 <div class="chart-label">${e}</div>
               </div>`;
    }).join('')}
            </div>
          </div>
        </div>
      `;
  }
}

// ===== UPDATE STATS =====
// ===== UPDATE STATS =====
function updateStats() {
  const total = allFeedback.length;

  // Group new emotions into main 3 buckets
  const positive = allFeedback.filter(f => ['positive', 'joy', 'love', 'surprise'].includes(f.sentiment)).length;
  const negative = allFeedback.filter(f => ['negative', 'anger', 'sadness', 'fear'].includes(f.sentiment)).length;
  const neutral = allFeedback.filter(f => ['neutral'].includes(f.sentiment)).length;

  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-pos').textContent = total ? ((positive / total) * 100).toFixed(0) + '%' : '0%';
  document.getElementById('stat-neg').textContent = total ? ((negative / total) * 100).toFixed(0) + '%' : '0%';
  document.getElementById('stat-neu').textContent = total ? ((neutral / total) * 100).toFixed(0) + '%' : '0%';
}

// ===== ADMIN =====
// ===== ADMIN AUTH & NAV =====
function handleAdminClick() {
  if (isAdminLoggedIn) {
    navigate('admin');
  } else {
    openAdminLogin();
  }
}

function openAdminLogin() {
  document.getElementById('login-modal').classList.add('open');
  document.getElementById('login-error').style.display = 'none';
}

function closeAdminLogin() {
  document.getElementById('login-modal').classList.remove('open');
}

async function attemptAdminLogin() {
  const lockoutUntil = parseInt(localStorage.getItem(ADMIN_LOCKOUT_KEY) || '0', 10);
  if (Date.now() < lockoutUntil) {
    const secs = Math.ceil((lockoutUntil - Date.now()) / 1000);
    showToast('🔒', `Too many attempts. Try again in ${secs}s`);
    return;
  }

  const username = document.getElementById('admin-username').value;
  const password = document.getElementById('admin-password').value;
  const passwordHash = await sha256Hex(password);

  if (username === ADMIN_USERNAME && passwordHash === ADMIN_PASSWORD_HASH) {
    localStorage.removeItem('anonion_admin_attempts');
    localStorage.removeItem(ADMIN_LOCKOUT_KEY);
    isAdminLoggedIn = true;
    localStorage.setItem(ADMIN_SESSION_KEY, String(Date.now() + ADMIN_SESSION_MS));
    StorageManager.save(StorageManager.KEYS.ADMIN_STATUS, isAdminLoggedIn);
    closeAdminLogin();
    navigate('admin');
    showToast('✅', 'Admin login successful');
    updateAdminSidebarState();
    document.getElementById('gallery-upload-section').style.display = 'block';
  } else {
    const attempts = parseInt(localStorage.getItem('anonion_admin_attempts') || '0', 10) + 1;
    localStorage.setItem('anonion_admin_attempts', String(attempts));
    if (attempts >= ADMIN_MAX_ATTEMPTS) {
      localStorage.setItem(ADMIN_LOCKOUT_KEY, String(Date.now() + ADMIN_LOCKOUT_MS));
      localStorage.setItem('anonion_admin_attempts', '0');
      showToast('🔒', 'Too many failed attempts. Locked for 60s');
    }
    document.getElementById('login-error').style.display = 'block';
  }
}

function logoutAdmin() {
  isAdminLoggedIn = false;
  localStorage.removeItem(ADMIN_SESSION_KEY);
  StorageManager.save(StorageManager.KEYS.ADMIN_STATUS, isAdminLoggedIn);
  showToast('👋', 'Logged out successfully');
  updateAdminSidebarState();
  navigate('feed');
  document.getElementById('gallery-upload-section').style.display = 'none';
}

// Auto-expire admin session (checked on load and periodically)
function checkAdminSessionExpiry() {
  if (!isAdminLoggedIn) return;
  const expires = parseInt(localStorage.getItem(ADMIN_SESSION_KEY) || '0', 10);
  if (!expires || Date.now() > expires) {
    isAdminLoggedIn = false;
    StorageManager.save(StorageManager.KEYS.ADMIN_STATUS, false);
    updateAdminSidebarState();
    document.getElementById('gallery-upload-section').style.display = 'none';
  }
}

function updateAdminSidebarState() {
  const adminText = document.getElementById('admin-btn-text');
  if (adminText) {
    adminText.textContent = isAdminLoggedIn ? 'Admin Dashboard' : 'Admin Panel';
  }
}

function renderAdminPending() {
  const tbody = document.getElementById('admin-pending-table');
  if (!tbody) return;

  const pending = allFeedback.slice(0, 10);
  tbody.innerHTML = pending.map(f => `
    <tr>
      <td>${esc(f.anon)}</td>
      <td>${f.category}</td>
      <td>${f.text.substring(0, 50)}...</td>
      <td><span class="sentiment-badge ${f.sentiment}">${f.sentiment}</span></td>
      <td>${f.time}</td>
      <td>
        <button class="btn-action delete" onclick="deleteFeedback(${f.id})" title="Delete">🗑️</button>
      </td>
    </tr>
        `).join('');
}

function deleteFeedback(id) {
  if (confirm('Are you sure you want to delete this feedback?')) {
    allFeedback = allFeedback.filter(f => f.id !== id);
    StorageManager.save(StorageManager.KEYS.FEEDBACKS, allFeedback); // Save to localStorage
    renderFeed(allFeedback);
    renderAdminPending();
    updateStats();
    renderTrending();
    renderAnalytics();
    showToast('🗑️', 'Feedback deleted successfully.');
  }
}

function renderAdminUpcoming() {
  const tbody = document.getElementById('admin-upcoming-table');
  if (!tbody) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcoming = eventsData.filter(e => new Date(e.date) >= today)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  tbody.innerHTML = upcoming.map(e => `
    <tr>
      <td>${e.emoji} ${esc(e.name)}</td>
      <td>${formatDate(e.date)}</td>
      <td>${e.category}</td>
      <td>${registrations.filter(r => r.eventId === e.id).length} Users</td>
      <td>
        <button class="btn-action edit" onclick="viewRegistrations(${e.id})" title="View Registrations">👥</button>
        <button class="btn-action edit" onclick="editEvent(${e.id})" title="Edit">✏️</button>
        <button class="btn-action delete" onclick="deleteEvent(${e.id})" title="Delete">🗑️</button>
      </td>
    </tr>
        `).join('');
}

function renderAdminPast() {
  const tbody = document.getElementById('admin-past-table');
  if (!tbody) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const past = eventsData.filter(e => new Date(e.date) < today)
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  tbody.innerHTML = past.map(e => `
    <tr>
      <td>${e.emoji} ${esc(e.name)}</td>
      <td>${formatDate(e.date)}</td>
      <td>${e.category}</td>
      <td>${e.feedbacks + (e.userFeedbacks?.length || 0)} Feedbacks</td>
      <td>
        <button class="btn-action edit" onclick="editEvent(${e.id})" title="Edit">✏️</button>
        <button class="btn-action delete" onclick="deleteEvent(${e.id})" title="Delete">🗑️</button>
      </td>
    </tr>
        `).join('');
}

function renderAdminEvents() {
  renderAdminUpcoming();
  renderAdminPast();
}

function viewRegistrations(eventId) {
  const event = eventsData.find(e => e.id === eventId);
  if (!event) return;

  const eventRegs = registrations.filter(r => r.eventId === eventId);
  const listParams = document.getElementById('admin-reg-list');

  document.getElementById('admin-registrations-modal').classList.add('open');
  document.querySelector('#admin-registrations-modal .modal-title').textContent = `Registrations: ${esc(event.name)} `;

  if (eventRegs.length === 0) {
    listParams.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text3);">No registrations yet.</div>';
    return;
  }

  listParams.innerHTML = `
        < table class="admin-table" style = "width:100%" >
      <thead>
        <tr>
          <th>Name</th>
          <th>Student ID</th>
          <th>Email</th>
          <th>Date</th>
        </tr>
      </thead>
      <tbody>
        ${eventRegs.map(r => `
          <tr>
            <td>${esc(r.name)}</td>
            <td>${r.studentId}</td>
            <td>${r.email}</td>
            <td>${new Date(r.date).toLocaleDateString()}</td>
          </tr>
        `).join('')}
      </tbody>
    </table >
        `;
}

// Event banner handling
document.getElementById('eventBannerInput').addEventListener('change', function (e) {
  const file = e.target.files[0];
  if (file) {
    if (!file.type.startsWith('image/')) {
      showToast('⚠️', 'Please select an image file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('⚠️', 'Image must be less than 5MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = function (ev) {
      eventBannerFile = ev.target.result;
      document.getElementById('bannerPreview').innerHTML = `
        < div class="preview-item" >
          <img src="${ev.target.result}" alt="Event Banner">
            <button class="preview-remove" onclick="removeEventBanner()">✕</button>
          </div>
      `;
    };
    reader.readAsDataURL(file);
  }
});

function removeEventBanner() {
  eventBannerFile = null;
  document.getElementById('bannerPreview').innerHTML = '';
  document.getElementById('eventBannerInput').value = '';
}

function editEvent(id) {
  const event = eventsData.find(e => e.id === id);
  if (!event) return;

  editingEventId = id;

  // Populate form
  document.getElementById('new-event-name').value = event.name;
  document.getElementById('new-event-desc').value = event.desc;
  document.getElementById('new-event-date').value = event.date;
  document.getElementById('new-event-cat').value = event.category;

  // Update modal title
  document.querySelector('#event-modal .modal-title').textContent = 'Edit Event';
  document.querySelector('#event-modal .btn-primary').textContent = 'Update Event';

  // Show banner if exists
  if (event.image) {
    eventBannerFile = event.image;
    document.getElementById('bannerPreview').innerHTML = `
        <div class="preview-item">
          <img src="${event.image}" alt="Event Banner">
            <button class="preview-remove" onclick="removeEventBanner()">✕</button>
          </div>
      `;
  } else {
    eventBannerFile = null;
    document.getElementById('bannerPreview').innerHTML = '';
  }

  document.getElementById('event-modal').classList.add('open');
}

function deleteEvent(id) {
  if (confirm('Are you sure you want to delete this event?')) {
    eventsData = eventsData.filter(e => e.id !== id);
    StorageManager.save(StorageManager.KEYS.EVENTS, eventsData); // Save to localStorage
    renderEvents(eventsData);
    renderAdminEvents();
    showToast('🗑️', 'Event deleted successfully.');
  }
}

// ===== FEEDBACK MODAL =====
let aiDebounceTimer;

function openFeedbackModal() {
  document.getElementById('feedback-modal').classList.add('open');
  document.getElementById('f-category').value = 'facilities';
  updateEventSelect(); // Refresh event dropdown with latest events
  const textInput = document.getElementById('f-text');
  textInput.value = '';

  // Reset sentiment
  updateSentimentPreview('neutral');

  // Check sentiment engine status
  const engineStatus = window.SENTIMENT_ENGINE_STATUS;
  if (engineStatus && engineStatus.loading) {
    document.getElementById('sentiment-preview').innerHTML =
      '<div class="ai-powered-label"><div class="ai-loading"></div> Loading sentiment engine...</div>';
  } else if (engineStatus && engineStatus.error) {
    document.getElementById('sentiment-preview').innerHTML =
      '<div class="ai-powered-label" style="color:#ff6b6b">⚠️ Sentiment engine unavailable (using basic mode)</div>';
  }
  // Note: no retry-init branch here — the engine is pure local JS with
  // nothing to load, so it is never in a genuinely "not ready" state.

  // Attach listener with Debounce
  textInput.oninput = function () {
    clearTimeout(aiDebounceTimer);
    document.getElementById('sentiment-preview').innerHTML = '<span class="ai-powered-label">Thinking...</span>';

    aiDebounceTimer = setTimeout(async () => {
      const text = this.value;
      if (!text.trim()) {
        updateSentimentPreview('neutral');
        return;
      }

      console.log('📝 Analyzing:', text);

      // Use AI if available
      if (window.analyzeTextAI) {
        try {
          const result = await window.analyzeTextAI(text);
          console.log('🔎 Sentiment engine result:', result);

          if (result && result.label) {
            updateSentimentPreview(result.label, result.score);
          } else {
            console.warn('⚠️ Sentiment engine returned empty result, using fallback.');
            const sentiment = analyzeSentiment(text);
            updateSentimentPreview(sentiment);
          }
        } catch (e) {
          console.error("Sentiment engine error:", e);
          const sentiment = analyzeSentiment(text);
          updateSentimentPreview(sentiment);
        }
      } else {
        console.warn('⚠️ window.analyzeTextAI undefined, using fallback.');
        // Fallback
        const sentiment = analyzeSentiment(text);
        updateSentimentPreview(sentiment);
      }
    }, 500); // 500ms debounce
  };
}

// Keep Fallback logic
function analyzeSentiment(text) {
  const lowerText = text.toLowerCase();
  const positiveWords = ['good', 'great', 'love', 'liked', 'awesome', 'nice', 'happy', 'best', 'excellent', 'amazing', 'fun', 'enjoy', 'support', 'clean', 'helpful'];
  const negativeWords = ['bad', 'hate', 'worst', 'awful', 'terrible', 'sad', 'dirty', 'rude', 'slow', 'boring', 'noisy', 'broken', 'issue', 'problem', 'fail'];

  let score = 0;
  positiveWords.forEach(w => { if (lowerText.includes(w)) score++; });
  negativeWords.forEach(w => { if (lowerText.includes(w)) score--; });

  if (score > 0) return 'positive';
  if (score < 0) return 'negative';
  return 'neutral';
}

function updateSentimentPreview(sentiment, confidence = null) {
  const preview = document.getElementById('sentiment-preview');

  // Map Emotions to Sentiment Categories just for display purposes if needed
  // BUT keep the specific emotion as the selected value
  const emotionMap = {
    'joy': 'positive',
    'love': 'positive',
    'surprise': 'positive',
    'sadness': 'negative',
    'anger': 'negative',
    'fear': 'negative',
    'neutral': 'neutral'
  };

  // CRITICAL FIX: Save the specific emotion (e.g., 'joy'), not the category ('positive')
  // created localized variable for category purely for emoji selection or other logic if needed
  const category = emotionMap[sentiment] || sentiment;
  selectedSentiment = sentiment; // <--- This was the bug source. Now it stores 'joy', 'anger', etc.

  const labelStr = sentiment.charAt(0).toUpperCase() + sentiment.slice(1);
  const confidenceStr = confidence ? `${(confidence * 100).toFixed(0)}%` : '';

  // Emojis for AI emotions
  const emojis = {
    joy: '😊', love: '🥰', surprise: '😲',
    sadness: '😢', anger: '😡', fear: '😨',
    neutral: '😐', positive: '😊', negative: '😟'
  };

  const emoji = emojis[sentiment] || '😐';

  preview.innerHTML = `
    <div class="ai-badge ${sentiment}">
      <span>${emoji}</span>
      <span>${labelStr}</span>
      ${confidenceStr ? `<span class="ai-confidence">${confidenceStr}</span>` : ''}
    </div>
    ${confidence ? '<div class="ai-powered-label">⚡ Auto-detected</div>' : ''}
  `;
}

function submitFeedback() {
  const category = document.getElementById('f-category').value;
  const text = document.getElementById('f-text').value;
  const eventId = document.getElementById('f-event').value;

  if (!text.trim()) {
    showToast('⚠️', 'Please enter your feedback.');
    return;
  }

  const newFeedback = {
    id: Date.now(),
    anon: 'Anon-' + Math.random().toString(36).substr(2, 4).toUpperCase(),
    time: 'Just now',
    category,
    sentiment: selectedSentiment,
    text,
    upvotes: 0,
    comments: 0
  };

  allFeedback.unshift(newFeedback);

  // If linked to event, increment event feedback count AND add to event details
  if (eventId) {
    const event = eventsData.find(e => e.id === parseInt(eventId));
    if (event) {
      event.feedbacks++;

      // --- SYNC TO EVENT DETAILS ---
      if (!event.userFeedbacks) event.userFeedbacks = [];
      event.userFeedbacks.unshift({
        id: newFeedback.id,
        anon: newFeedback.anon,
        text: newFeedback.text,
        rating: newFeedback.sentiment,
        time: 'Just now'
      });
      // -----------------------------
    }
  }

  // Save to localStorage
  StorageManager.save(StorageManager.KEYS.FEEDBACKS, allFeedback);
  StorageManager.save(StorageManager.KEYS.EVENTS, eventsData);

  renderFeed(allFeedback);
  renderEvents(eventsData);

  // Update all stats and charts
  updateStats();
  renderTrending();
  renderAnalytics();
  renderAdminPending();

  closeModal('feedback-modal');
  showToast('✅', 'Feedback submitted successfully!');
}

// ===== ADD EVENT MODAL =====
function openAddEventModal(type) {
  if (!isAdminLoggedIn) {
    showToast('🔒', 'Please login as admin first');
    openAdminLogin();
    return;
  }
  document.getElementById('event-modal').classList.add('open');

  // Reset for new event
  editingEventId = null;
  document.querySelector('#event-modal .modal-title').textContent = type === 'upcoming' ? 'Create Upcoming Event' : 'Create Past Event';
  document.querySelector('#event-modal .btn-primary').textContent = 'Create Event';

  document.getElementById('new-event-name').value = '';
  document.getElementById('new-event-desc').value = '';

  // Set Date Logic
  const dateInput = document.getElementById('new-event-date');
  const today = new Date().toISOString().split('T')[0];

  if (type === 'upcoming') {
    dateInput.min = today;
    dateInput.removeAttribute('max');
    dateInput.value = today;
  } else if (type === 'past') {
    dateInput.max = today;
    dateInput.removeAttribute('min');
    // Set to yesterday
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    dateInput.value = yesterday.toISOString().split('T')[0];
  } else {
    dateInput.removeAttribute('min');
    dateInput.removeAttribute('max');
    dateInput.value = today;
  }

  document.getElementById('new-event-cat').value = 'cultural';
  eventBannerFile = null;
  document.getElementById('bannerPreview').innerHTML = '';
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function addEvent() {
  const name = document.getElementById('new-event-name').value.trim();
  if (!name) {
    showToast('⚠️', 'Please enter an event name.');
    return;
  }

  const emojis = ['📅', '🎉', '🎊', '🎈', '🎁', '⭐', '🌟', '✨'];
  const backgrounds = ['bg-purple', 'bg-blue', 'bg-pink', 'bg-green', 'bg-orange', 'bg-teal', 'bg-red', 'bg-yellow'];

  if (editingEventId) {
    // Update existing event
    const eventIndex = eventsData.findIndex(e => e.id === editingEventId);
    if (eventIndex !== -1) {
      eventsData[eventIndex].name = name;
      eventsData[eventIndex].desc = document.getElementById('new-event-desc').value || 'New campus event.';
      eventsData[eventIndex].date = document.getElementById('new-event-date').value || new Date().toISOString().split('T')[0];
      eventsData[eventIndex].category = document.getElementById('new-event-cat').value;
      if (eventsData[eventIndex].image !== eventBannerFile) {
        eventsData[eventIndex].image = eventBannerFile;
      }

      showToast('✅', 'Event updated successfully!');
    }
  } else {
    // Create new event
    const newEvent = {
      id: Date.now(),
      name,
      desc: document.getElementById('new-event-desc').value || 'New campus event.',
      date: document.getElementById('new-event-date').value || new Date().toISOString().split('T')[0],
      category: document.getElementById('new-event-cat').value,
      emoji: emojis[Math.floor(Math.random() * emojis.length)],
      bg: backgrounds[Math.floor(Math.random() * backgrounds.length)],
      feedbacks: 0,
      image: eventBannerFile,
      userFeedbacks: []
    };
    eventsData.unshift(newEvent);
    showToast('📅', 'Event created successfully!');
  }

  // Save to localStorage
  StorageManager.save(StorageManager.KEYS.EVENTS, eventsData);

  renderEvents(eventsData);
  renderAdminEvents();
  updateEventSelect();
  closeModal('event-modal');

  // Reset banner
  eventBannerFile = null;
  editingEventId = null;
}

// ===== UPDATE EVENT SELECT =====
function updateEventSelect() {
  const select = document.getElementById('f-event');
  select.innerHTML = '<option value="">No specific event</option>' +
    eventsData.map(e => `<option value="${e.id}">${e.emoji} ${esc(e.name)}</option>`).join('');
}

// ===== ADMIN DASHBOARD =====
// ===== ADMIN DASHBOARD =====
function renderAdminDashboard() {
  // Stats removed as per user request
  // document.getElementById('total-feedback').textContent = allFeedback.length;
  // document.getElementById('total-upvotes').textContent = allFeedback.reduce((a, b) => a + b.upvotes, 0);
  // document.getElementById('total-events').textContent = eventsData.length;

  renderAdminPending();
  renderAdminUpcoming();
  renderAdminPast();
  if (typeof renderAdminPolls === 'function') renderAdminPolls(); // Added safely
}

// ===== TOAST =====
function showToast(icon, msg) {
  const t = document.getElementById('toast');
  document.getElementById('toast-icon').textContent = icon;
  document.getElementById('toast-msg').textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

// ===== CLOSE MODAL ON OVERLAY =====
const eventModal = document.getElementById('event-modal');
if (eventModal) {
  eventModal.addEventListener('click', function (e) {
    if (e.target === this) closeModal('event-modal');
  });
}
const eventDetailModal = document.getElementById('event-detail-modal');
if (eventDetailModal) {
  eventDetailModal.addEventListener('click', function (e) {
    if (e.target === this) closeEventDetail();
  });
}
const feedbackModal = document.getElementById('feedback-modal');
if (feedbackModal) {
  feedbackModal.addEventListener('click', function (e) {
    if (e.target === this) closeModal('feedback-modal');
  });
}

// ===== UPCOMING EVENTS =====
function renderUpcomingEvents() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const upcoming = eventsData.filter(e => new Date(e.date) >= today)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  const container = document.getElementById('upcoming-events-grid');

  if (upcoming.length === 0) {
    container.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text3);">No upcoming events found.</div>';
    return;
  }

  container.innerHTML = upcoming.map(e => `
    <div class="event-card" onclick="showEventDetail(${e.id})">
      <div class="event-banner ${e.image ? '' : e.bg + ' has-gradient'}">
        ${e.image ? `<img src="${e.image}" alt="${esc(e.name)}">` : e.emoji}
      </div>
      <div class="event-body">
        <div class="event-cat">${e.category}</div>
        <div class="event-name">${esc(e.name)}</div>
        <div class="event-meta">
          <span>📅 ${formatDate(e.date)}</span>
        </div>
      </div>
    </div>`).join('');
}

// ===== SEARCH FUNCTIONALITY =====
const searchInput = document.querySelector('.search-input');
searchInput.addEventListener('input', (e) => {
  const query = e.target.value.trim();
  if (query.length > 2) {
    navigate('search');
    performSearch(query);
  } else if (query.length === 0 && document.getElementById('page-search').classList.contains('active')) {
    navigate('feed'); // Go back to feed if cleared
  }
});

let searchResults = { events: [], feedbacks: [], gallery: [] };

function performSearch(query) {
  const lowerQuery = query.toLowerCase();

  searchResults.events = eventsData.filter(e =>
    e.name.toLowerCase().includes(lowerQuery) ||
    e.desc.toLowerCase().includes(lowerQuery) ||
    e.category.toLowerCase().includes(lowerQuery)
  );

  searchResults.feedbacks = allFeedback.filter(f =>
    f.text.toLowerCase().includes(lowerQuery) ||
    f.category.toLowerCase().includes(lowerQuery)
  );

  searchResults.gallery = galleryData.filter(g =>
    g.title.toLowerCase().includes(lowerQuery) ||
    g.category.toLowerCase().includes(lowerQuery)
  );

  renderSearchResults('all');
}

function filterSearch(type, el) {
  document.querySelectorAll('#page-search .filter-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderSearchResults(type);
}

function renderSearchResults(type) {
  const container = document.getElementById('search-results-container');
  container.innerHTML = '';

  let html = '';

  // Events Results
  if ((type === 'all' || type === 'events') && searchResults.events.length > 0) {
    html += `
        <div class="search-results-section">
        <div class="search-section-title">📅 Events (${searchResults.events.length})</div>
        <div class="events-grid">
          ${searchResults.events.map(e => `
            <div class="event-card" onclick="showEventDetail(${e.id})">
              <div class="event-banner ${e.image ? '' : e.bg + ' has-gradient'}">
                ${e.image ? `<img src="${e.image}" alt="${esc(e.name)}">` : e.emoji}
              </div>
              <div class="event-body">
                <div class="event-cat">${e.category}</div>
                <div class="event-name">${esc(e.name)}</div>
              </div>
            </div>`).join('')}
        </div>
      </div>`;
  }

  // Feedback Results
  if ((type === 'all' || type === 'feedbacks') && searchResults.feedbacks.length > 0) {
    html += `
        <div class="search-results-section">
        <div class="search-section-title">💬 Feedbacks (${searchResults.feedbacks.length})</div>
        <div>
          ${searchResults.feedbacks.map(f => `
            <div class="feedback-card">
              <div class="card-header">
                <div class="anon-avatar" style="background:${getAvatarColor(f.anon)};">${f.anon.slice(5, 7)}</div>
                <div class="card-meta"><div class="card-anon">${esc(f.anon)}</div></div>
                <div class="sentiment-badge ${f.sentiment}">${f.sentiment}</div>
              </div>
              <div class="card-text">${esc(f.text)}</div>
            </div>`).join('')}
        </div>
      </div>`;
  }

  // Gallery Results
  if ((type === 'all' || type === 'gallery') && searchResults.gallery.length > 0) {
    html += `
        <div class="search-results-section">
        <div class="search-section-title">📸 Gallery (${searchResults.gallery.length})</div>
        <div class="gallery-grid">
          ${searchResults.gallery.map(g => `
            <div class="gallery-item" onclick="openGalleryLightbox('${g.url}')">
              <img src="${g.url}" alt="${esc(g.title)}">
            </div>`).join('')}
        </div>
      </div>`;
  }

  if (!html) {
    html = `
        <div class="search-no-results">
        <div class="search-no-results-icon">🔍</div>
        <div>No results found matching your query.</div>
      </div>`;
  }

  container.innerHTML = html;
}


// ===== REGISTRATION =====
function openRegistrationModal(eventId) {
  closeEventDetail();
  document.getElementById('registration-modal').classList.add('open');
  document.getElementById('reg-event-id').value = eventId;

  // Clear fields
  document.getElementById('reg-name').value = '';
  document.getElementById('reg-email').value = '';
  document.getElementById('reg-student-id').value = '';
}

function submitRegistration() {
  const eventId = parseInt(document.getElementById('reg-event-id').value);
  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const studentId = document.getElementById('reg-student-id').value.trim();

  if (!name || !email || !studentId) {
    showToast('⚠️', 'Please fill in all fields');
    return;
  }

  // Check if already registered
  if (registrations.some(r => r.eventId === eventId && (r.email === email || r.studentId === studentId))) {
    showToast('⚠️', 'You are already registered for this event!');
    return;
  }

  const newReg = {
    id: Date.now(),
    eventId,
    name,
    email,
    studentId,
    date: new Date().toISOString()
  };

  registrations.push(newReg);
  StorageManager.save(StorageManager.KEYS.REGISTRATIONS, registrations);

  closeModal('registration-modal');
  showToast('✅', 'Registration successful!');

  // Refresh event details if open (re-open it to show updated status)
  showEventDetail(eventId);
}

// ===== DATA BACKUP (EXPORT / IMPORT) =====
// Since ANONION only stores data in this browser's localStorage, an export/
// import feature is the only way to back it up or move it to another device.
function exportAllData() {
  const backup = {
    exportedAt: new Date().toISOString(),
    app: 'ANONION',
    version: 1,
    data: {
      feedbacks: allFeedback,
      events: eventsData,
      gallery: galleryData,
      registrations: registrations,
      polls: pollsData
    }
  };

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `anonion-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('⬇️', 'Backup downloaded');
}

function importAllData(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    let parsed;
    try {
      parsed = JSON.parse(e.target.result);
    } catch (err) {
      showToast('⚠️', 'Invalid backup file (not valid JSON)');
      return;
    }

    if (!parsed || parsed.app !== 'ANONION' || !parsed.data) {
      showToast('⚠️', 'This does not look like an ANONION backup file');
      return;
    }

    if (!confirm('Importing will replace all current data in this browser. Continue?')) {
      event.target.value = '';
      return;
    }

    allFeedback = Array.isArray(parsed.data.feedbacks) ? parsed.data.feedbacks : [];
    eventsData = Array.isArray(parsed.data.events) ? parsed.data.events : [];
    galleryData = Array.isArray(parsed.data.gallery) ? parsed.data.gallery : [];
    registrations = Array.isArray(parsed.data.registrations) ? parsed.data.registrations : [];
    pollsData = Array.isArray(parsed.data.polls) ? parsed.data.polls : [];

    StorageManager.save(StorageManager.KEYS.FEEDBACKS, allFeedback);
    StorageManager.save(StorageManager.KEYS.EVENTS, eventsData);
    StorageManager.save(StorageManager.KEYS.GALLERY, galleryData);
    StorageManager.save(StorageManager.KEYS.REGISTRATIONS, registrations);
    StorageManager.save(StorageManager.KEYS.POLLS, pollsData);

    renderFeed(allFeedback);
    updateStats();
    renderEvents(eventsData);
    renderGallery(galleryData);
    renderTrending();
    renderAnalytics();
    renderAdminPending();
    renderAdminEvents();
    updateEventSelect();
    renderUpcomingEvents();
    if (document.getElementById('admin-polls-list')) renderAdminPolls();

    event.target.value = '';
    showToast('✅', 'Backup imported successfully');
  };
  reader.readAsText(file);
}

// ===== INIT =====
// Load data from localStorage first
StorageManager.loadAllData();

// If admin was logged in, verify session hasn't expired
checkAdminSessionExpiry();
if (isAdminLoggedIn) {
  updateAdminSidebarState();
  document.getElementById('gallery-upload-section').style.display = 'block';
}

// Render everything
renderFeed(allFeedback);
updateStats();
renderEvents(eventsData);
renderGallery(galleryData);
renderTrending();
renderAnalytics();
renderAdminPending();
renderAdminEvents();
updateEventSelect();
renderUpcomingEvents();

// ===== POLLS LOGIC =====
function renderPolls() {
  const container = document.getElementById('active-polls-grid');
  if (!container) return;

  if (pollsData.length === 0) {
    container.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:40px;opacity:0.6;">No active polls right now.</div>';
    return;
  }

  container.innerHTML = pollsData.map(poll => {
    const isVoted = localStorage.getItem('poll_voted_' + poll.id);
    const maxVotes = Math.max(...poll.options.map(o => o.votes));

    return `
        <div class="poll-card">
      <div class="poll-question">${esc(poll.question)}</div>
      <div class="poll-options">
        ${poll.options.map(opt => {
      const percent = poll.totalVotes > 0 ? ((opt.votes / poll.totalVotes) * 100).toFixed(1) : 0;
      const isWinner = isVoted && opt.votes === maxVotes && maxVotes > 0;

      return `
          <div class="poll-option ${isWinner ? 'winner' : ''} ${isVoted === opt.id ? 'selected' : ''}" 
               onclick="${!isVoted ? `votePoll(${poll.id}, '${opt.id}')` : ''}" 
               style="${!isVoted ? 'cursor:pointer' : 'cursor:default'}">
            
            ${isVoted ? `<div class="poll-bar" style="width: ${percent}%"></div>` : ''}
            
            <div class="poll-label">
              <span>${esc(opt.text)}</span>
              ${isVoted ? `<span>${percent}%</span>` : ''}
            </div>
          </div>
          `;
    }).join('')}
      </div>
      <div class="poll-meta">
        ${poll.totalVotes} votes • ${isVoted ? 'Refreshed' : 'Tap to vote'}
      </div>
    </div>
        `;
  }).join('');
}

function votePoll(pollId, optionId) {
  const poll = pollsData.find(p => p.id === pollId);
  if (!poll) return;

  if (localStorage.getItem('poll_voted_' + pollId)) {
    showToast('⚠️', 'You already voted!');
    return;
  }

  const option = poll.options.find(o => o.id === optionId);
  if (option) {
    option.votes++;
    poll.totalVotes++;
    StorageManager.save(StorageManager.KEYS.POLLS, pollsData);
    localStorage.setItem('poll_voted_' + pollId, optionId);
    renderPolls();
    if (isAdminLoggedIn && document.getElementById('admin-polls-list')) renderAdminPolls();
    showToast('📊', 'Vote recorded!');
  }
}

// ===== ADMIN POLLS MANAGEMENT =====
function renderAdminPolls() {
  const container = document.getElementById('admin-polls-list');
  if (!container) return;

  if (pollsData.length === 0) {
    container.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:30px;opacity:0.5;border:1px dashed rgba(255,255,255,0.1);border-radius:12px;">No active polls. Create one above!</div>';
    return;
  }

  container.innerHTML = pollsData.map(poll => `
    <div class="admin-poll-item">
      <div class="admin-poll-header">
        <div class="admin-poll-question">${esc(poll.question)}</div>
        <div class="admin-poll-meta">
          <div class="status-dot"></div>
          <span>Active</span>
          <span style="opacity:0.5">•</span>
          <span>${poll.totalVotes} votes</span>
        </div>
      </div>
      <div class="admin-poll-controls">
         <div style="font-size:11px; opacity:0.5;">ID: ${poll.id}</div>
         <button class="btn-delete-poll" onclick="deletePoll(${poll.id})">
           <span>🗑️</span> Delete
         </button>
      </div>
    </div>
        `).join('');
}

function createPoll() {
  const question = document.getElementById('new-poll-question').value.trim();
  const opt1 = document.getElementById('new-poll-opt1').value.trim();
  const opt2 = document.getElementById('new-poll-opt2').value.trim();
  const opt3 = document.getElementById('new-poll-opt3').value.trim();

  if (!question || !opt1 || !opt2) {
    showToast('⚠️', 'Question and at least 2 options required');
    return;
  }

  const newPoll = {
    id: Date.now(),
    question,
    options: [
      { id: 'opt1', text: opt1, votes: 0 },
      { id: 'opt2', text: opt2, votes: 0 }
    ],
    totalVotes: 0,
    isOpen: true
  };

  if (opt3) newPoll.options.push({ id: 'opt3', text: opt3, votes: 0 });

  pollsData.unshift(newPoll);
  StorageManager.save(StorageManager.KEYS.POLLS, pollsData);

  // Clear form
  document.getElementById('new-poll-question').value = '';
  document.getElementById('new-poll-opt1').value = '';
  document.getElementById('new-poll-opt2').value = '';
  document.getElementById('new-poll-opt3').value = '';

  renderAdminPolls();
  showToast('✅', 'Poll Created!');
}

function deletePoll(id) {
  if (confirm('Delete this poll?')) {
    pollsData = pollsData.filter(p => p.id !== id);
    StorageManager.save(StorageManager.KEYS.POLLS, pollsData);
    renderAdminPolls();
  }
}
