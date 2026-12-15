import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import { addDoc, collection, getFirestore, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';

const form = document.getElementById('inquiry-form');
const statusMessage = document.getElementById('inquiry-status');

if (form && statusMessage) {
  const firebaseConfig = window.POWER_GYM_FIREBASE_CONFIG;

  if (!firebaseConfig || !firebaseConfig.projectId) {
    statusMessage.textContent = 'Enquiries are temporarily unavailable. Please contact the gym directly.';
    statusMessage.dataset.error = 'true';
  } else {
    const app = initializeApp(firebaseConfig);
    const db = getFirestore(app);
    const submitButton = form.querySelector('button[type="submit"]');
    const planSelect = form.elements.namedItem('plan');

    document.querySelectorAll('.membership-link[data-plan]').forEach((link) => {
      link.addEventListener('click', () => {
        planSelect.value = link.dataset.plan;
      });
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      statusMessage.textContent = '';
      delete statusMessage.dataset.error;

      const data = new FormData(form);
      if (data.get('website')) {
        return;
      }

      submitButton.disabled = true;
      submitButton.textContent = 'Sending...';

      try {
        await addDoc(collection(db, 'leads'), {
          name: data.get('name').trim(),
          email: data.get('email').trim().toLowerCase(),
          phone: data.get('phone').trim(),
          plan: data.get('plan'),
          message: data.get('message').trim(),
          status: 'new',
          createdAt: serverTimestamp()
        });
        form.reset();
        statusMessage.textContent = 'Thanks — your enquiry has been sent. We will be in touch soon.';
      } catch (error) {
        console.error('Unable to submit membership enquiry:', error);
        statusMessage.textContent = 'We could not send your enquiry. Please try again in a moment.';
        statusMessage.dataset.error = 'true';
      } finally {
        submitButton.disabled = false;
        submitButton.innerHTML = 'Send enquiry <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11M10 5l5 5-5 5" /></svg>';
      }
    });
  }
}
