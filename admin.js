import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  updateDoc
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';

const firebaseConfig = window.POWER_GYM_FIREBASE_CONFIG;
const loginPanel = document.getElementById('login-panel');
const restrictedPanel = document.getElementById('restricted-panel');
const dashboardPanel = document.getElementById('dashboard-panel');
const loginForm = document.getElementById('login-form');
const loginFeedback = document.getElementById('login-feedback');
const restrictedFeedback = document.getElementById('restricted-feedback');
const dashboardFeedback = document.getElementById('dashboard-feedback');
const tableBody = document.getElementById('leads-table-body');
const emptyState = document.getElementById('empty-state');
const resultsSummary = document.getElementById('results-summary');
const searchInput = document.getElementById('search-input');
const statusFilter = document.getElementById('status-filter');
const statusLabels = {
  new: 'Needs follow-up',
  contacted: 'Contacted',
  trial_booked: 'Trial booked',
  joined: 'Joined',
  closed: 'Closed'
};
const allowedStatusTransitions = {
  new: ['contacted', 'closed'],
  contacted: ['trial_booked', 'joined', 'closed'],
  trial_booked: ['contacted', 'joined', 'closed'],
  joined: ['closed'],
  closed: []
};
let leads = [];
let db;
let auth;

function showPanel(panel) {
  loginPanel.hidden = panel !== 'login';
  restrictedPanel.hidden = panel !== 'restricted';
  dashboardPanel.hidden = panel !== 'dashboard';
}

function showLoginError(message) {
  loginFeedback.textContent = message;
}

function formatDate(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== 'function') {
    return 'Just now';
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(timestamp.toDate());
}

function makeCell(value, className) {
  const cell = document.createElement('td');
  if (className) {
    cell.className = className;
  }
  cell.textContent = value;
  return cell;
}

function renderLead(lead) {
  const row = document.createElement('tr');
  const prospectCell = document.createElement('td');
  const name = document.createElement('span');
  name.className = 'prospect-name';
  name.textContent = lead.name;
  prospectCell.append(name);

  const email = document.createElement('span');
  email.className = 'prospect-email';
  email.textContent = lead.email;
  prospectCell.append(email);

  if (lead.phone) {
    const phone = document.createElement('span');
    phone.className = 'prospect-phone';
    phone.textContent = lead.phone;
    prospectCell.append(phone);
  }

  const planNames = {
    'self-led': 'Build your routine',
    guided: 'Train with a plan',
    'all-in': 'Make it your own'
  };
  row.append(
    prospectCell,
    makeCell(planNames[lead.plan] || lead.plan),
    makeCell(lead.message || '—'),
    makeCell(formatDate(lead.createdAt))
  );

  const statusCell = document.createElement('td');
  const select = document.createElement('select');
  select.className = 'lead-status';
  select.setAttribute('aria-label', `Update status for ${lead.name}`);

  Object.entries(statusLabels).forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    option.disabled = value !== lead.status && !allowedStatusTransitions[lead.status].includes(value);
    select.append(option);
  });
  select.value = lead.status;
  select.addEventListener('change', () => updateLeadStatus(lead, select));
  statusCell.append(select);
  row.append(statusCell);
  return row;
}

function renderLeads() {
  const searchTerm = searchInput.value.trim().toLowerCase();
  const selectedStatus = statusFilter.value;
  const filtered = leads.filter((lead) => {
    const matchesSearch = `${lead.name} ${lead.email}`.toLowerCase().includes(searchTerm);
    return matchesSearch && (selectedStatus === 'all' || lead.status === selectedStatus);
  });

  tableBody.replaceChildren(...filtered.map(renderLead));
  emptyState.hidden = filtered.length > 0;
  resultsSummary.textContent = `${filtered.length} ${filtered.length === 1 ? 'enquiry' : 'enquiries'}`;
}

function renderStats() {
  document.getElementById('total-count').textContent = String(leads.length);
  document.getElementById('new-count').textContent = String(leads.filter((lead) => lead.status === 'new').length);
  document.getElementById('trial-count').textContent = String(leads.filter((lead) => lead.status === 'trial_booked').length);
  document.getElementById('joined-count').textContent = String(leads.filter((lead) => lead.status === 'joined').length);
}

async function loadLeads() {
  dashboardFeedback.textContent = '';
  resultsSummary.textContent = 'Loading enquiries...';

  try {
    const snapshot = await getDocs(query(collection(db, 'leads')));
    leads = snapshot.docs
      .map((leadDoc) => ({ id: leadDoc.id, ...leadDoc.data() }))
      .sort((first, second) => {
        const firstDate = first.createdAt?.toMillis?.() || 0;
        const secondDate = second.createdAt?.toMillis?.() || 0;
        return secondDate - firstDate;
      });
    renderStats();
    renderLeads();
  } catch (error) {
    console.error('Unable to load membership enquiries:', error);
    resultsSummary.textContent = 'Could not load enquiries.';
    dashboardFeedback.textContent = 'We could not load enquiries. Check the Firebase connection and Firestore rules, then refresh.';
  }
}

async function updateLeadStatus(lead, select) {
  const previousStatus = lead.status;
  const nextStatus = select.value;
  select.disabled = true;
  dashboardFeedback.textContent = '';

  try {
    await updateDoc(doc(db, 'leads', lead.id), {
      status: nextStatus,
      updatedAt: serverTimestamp()
    });
    lead.status = nextStatus;
    renderStats();
    renderLeads();
    dashboardFeedback.textContent = `${lead.name}'s status was updated.`;
  } catch (error) {
    console.error('Unable to update enquiry status:', error);
    select.value = previousStatus;
    select.disabled = false;
    dashboardFeedback.textContent = 'The status could not be updated. Check the connection and try again.';
  }
}

async function checkAdminAccess(user) {
  if (!user) {
    showPanel('login');
    return;
  }

  try {
    const adminDocument = await getDoc(doc(db, 'admins', user.uid));
    const isAdmin = adminDocument.exists() && adminDocument.data().role === 'admin';
    if (!isAdmin) {
      document.getElementById('restricted-uid').textContent = user.uid;
      showPanel('restricted');
      return;
    }

    document.getElementById('admin-account-email').textContent = user.email || 'Administrator';
    showPanel('dashboard');
    await loadLeads();
  } catch (error) {
    console.error('Unable to verify admin access:', error);
    if (error.code === 'permission-denied') {
      restrictedFeedback.textContent = 'Firebase denied admin verification. Ask the project owner to deploy the Firestore security rules.';
      document.getElementById('restricted-uid').textContent = user.uid;
      showPanel('restricted');
    } else {
      restrictedFeedback.textContent = 'Admin access could not be verified. Check your connection and try again.';
      document.getElementById('restricted-uid').textContent = user.uid;
      showPanel('restricted');
    }
  }
}

function authErrorMessage(error) {
  if (error.code === 'auth/invalid-credential' || error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password') {
    return 'The email or password is incorrect.';
  }
  if (error.code === 'auth/too-many-requests') {
    return 'Too many sign-in attempts. Wait a little and try again.';
  }
  if (error.code === 'auth/invalid-email') {
    return 'Enter a valid email address.';
  }
  if (error.code === 'auth/network-request-failed') {
    return 'Could not connect to Firebase. Check your internet connection.';
  }
  return 'Sign-in failed. Check that Email/Password sign-in is enabled in Firebase Authentication.';
}

if (!firebaseConfig || !firebaseConfig.projectId) {
  showLoginError('Firebase is not configured for this website.');
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);

  onAuthStateChanged(auth, checkAdminAccess);

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    showLoginError('');
    const submitButton = document.getElementById('login-button');
    const formData = new FormData(loginForm);
    submitButton.disabled = true;
    submitButton.textContent = 'Signing in...';

    try {
      await signInWithEmailAndPassword(auth, formData.get('email').trim(), formData.get('password'));
    } catch (error) {
      console.error('Admin sign-in failed:', error);
      showLoginError(authErrorMessage(error));
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Sign in';
    }
  });

  document.getElementById('reset-password').addEventListener('click', async () => {
    const email = document.getElementById('admin-email').value.trim();
    if (!email) {
      showLoginError('Enter your admin email address first.');
      return;
    }

    try {
      await sendPasswordResetEmail(auth, email);
      showLoginError('If this email has an account, a password reset link has been sent.');
    } catch (error) {
      console.error('Password reset request failed:', error);
      showLoginError(authErrorMessage(error));
    }
  });

  document.getElementById('signout-button').addEventListener('click', async () => {
    try {
      await signOut(auth);
      dashboardFeedback.textContent = '';
    } catch (error) {
      console.error('Unable to sign out:', error);
      dashboardFeedback.textContent = 'Sign out failed. Refresh the page and try again.';
    }
  });
  document.getElementById('restricted-signout').addEventListener('click', async () => {
    try {
      await signOut(auth);
      restrictedFeedback.textContent = '';
    } catch (error) {
      console.error('Unable to sign out:', error);
      restrictedFeedback.textContent = 'Sign out failed. Refresh the page and try again.';
    }
  });
  document.getElementById('refresh-button').addEventListener('click', loadLeads);
  searchInput.addEventListener('input', renderLeads);
  statusFilter.addEventListener('change', renderLeads);
}
