/* global document, fetch, FormData, Headers, window */

let accessToken;
let loggedInUser;

const pageMessage = document.querySelector('#page-message');
const heroSection = document.querySelector('#hero-section');
const accessSection = document.querySelector('#access-section');
const healthButton = document.querySelector('#health-button');
const healthIndicator = document.querySelector('#health-indicator');
const healthMessage = document.querySelector('#health-message');
const loginForm = document.querySelector('#login-form');
const registerForm = document.querySelector('#register-form');
const sessionControls = document.querySelector('#session-controls');
const sessionUser = document.querySelector('#session-user');
const logoutButton = document.querySelector('#logout-button');
const passengerDashboard = document.querySelector('#passenger-dashboard');
const driverDashboard = document.querySelector('#driver-dashboard');
const dashboardMessage = document.querySelector('#dashboard-message');
const bookingForm = document.querySelector('#booking-form');
const refreshRidesButton = document.querySelector('#refresh-rides-button');
const ridesLoading = document.querySelector('#rides-loading');
const ridesEmpty = document.querySelector('#rides-empty');
const ridesList = document.querySelector('#rides-list');
const driverMessage = document.querySelector('#driver-message');
const refreshAvailableButton = document.querySelector('#refresh-available-button');
const availableRidesLoading = document.querySelector('#available-rides-loading');
const availableRidesEmpty = document.querySelector('#available-rides-empty');
const availableRidesList = document.querySelector('#available-rides-list');
const assignedRidesLoading = document.querySelector('#assigned-rides-loading');
const assignedRidesEmpty = document.querySelector('#assigned-rides-empty');
const assignedRidesList = document.querySelector('#assigned-rides-list');

function setPageMessage(message, type = 'info') {
  pageMessage.textContent = message;
  pageMessage.className = `alert alert-${type}`;
}

function setDashboardMessage(message, type = 'info') {
  dashboardMessage.textContent = message;
  dashboardMessage.className = `alert alert-${type}`;
}

function setDriverMessage(message, type = 'info') {
  driverMessage.textContent = message;
  driverMessage.className = `alert alert-${type}`;
}

function setHealthState(state, message) {
  healthIndicator.className = `status-indicator status-${state}`;
  healthMessage.textContent = message;
  healthIndicator.setAttribute('aria-label', message);
}

function setFormLoading(form, isLoading) {
  const submitButton = form.querySelector('button[type="submit"]');
  const label = submitButton.querySelector('.button-label');
  const spinner = submitButton.querySelector('.spinner-border');

  submitButton.disabled = isLoading;
  label.classList.toggle('d-none', isLoading);
  spinner.classList.toggle('d-none', !isLoading);
}

function showFormResult(elementId, message, type = 'success') {
  const result = document.querySelector(`#${elementId}`);
  result.textContent = message;
  result.className = `result-panel mt-4 text-${type}`;
}

async function readResponse(response) {
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(body.message || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }

  return body;
}

function clearSession() {
  accessToken = undefined;
  loggedInUser = undefined;
  setInterfaceState(null);
  sessionUser.textContent = '';
  ridesList.replaceChildren();
  ridesEmpty.classList.add('d-none');
  ridesLoading.classList.add('d-none');
  availableRidesList.replaceChildren();
  availableRidesEmpty.classList.add('d-none');
  availableRidesLoading.classList.add('d-none');
  assignedRidesList.replaceChildren();
  assignedRidesEmpty.classList.add('d-none');
  assignedRidesLoading.classList.add('d-none');
}

function setInterfaceState(user) {
  const isAuthenticated = Boolean(user);
  const role = isAuthenticated ? user.role : null;

  heroSection.classList.toggle('d-none', isAuthenticated);
  accessSection.classList.toggle('d-none', isAuthenticated);
  passengerDashboard.classList.toggle('d-none', role !== 'passenger');
  driverDashboard.classList.toggle('d-none', role !== 'driver');

  sessionControls.classList.toggle('d-none', !isAuthenticated);
  sessionControls.classList.toggle('d-flex', isAuthenticated);
}

function handleProtectedError(error) {
  if (error.status === 401) {
    clearSession();
    setPageMessage('Your session has expired. Please log in again.', 'warning');
    loginForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

async function protectedRequest(url, options = {}) {
  if (!accessToken) {
    const error = new Error('Please log in to continue.');
    error.status = 401;
    throw error;
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...options, headers });
  try {
    return await readResponse(response);
  } catch (error) {
    handleProtectedError(error);
    throw error;
  }
}

function createRideCard(ride) {
  const card = document.createElement('article');
  card.className = 'ride-card';

  const header = document.createElement('div');
  header.className = 'd-flex justify-content-between align-items-start gap-3 mb-3';

  const title = document.createElement('h3');
  title.className = 'h6 mb-0';
  title.textContent = `Ride #${ride.id}`;

  const status = document.createElement('span');
  status.className = 'badge text-bg-light status-badge';
  status.textContent = ride.status || 'unknown';

  header.append(title, status);

  const route = document.createElement('p');
  route.className = 'ride-route mb-3';
  route.textContent = `${ride.pickup_location} `;
  const arrow = document.createElement('span');
  arrow.className = 'ride-route-arrow';
  arrow.textContent = '→';
  route.append(arrow, ` ${ride.dropoff_location}`);

  const details = document.createElement('div');
  details.className = 'ride-meta d-flex flex-wrap gap-3 mb-3';
  const distance = document.createElement('span');
  distance.textContent = `${ride.estimated_distance_km} km`;
  const fare = document.createElement('span');
  fare.textContent = `Fare: ${ride.fare}`;
  const requestedAt = document.createElement('span');
  requestedAt.textContent = `Requested: ${ride.requested_at || 'Not available'}`;
  details.append(distance, fare, requestedAt);

  card.append(header, route, details);

  if (ride.status === 'requested') {
    const cancelButton = document.createElement('button');
    cancelButton.className = 'btn btn-outline-danger btn-sm';
    cancelButton.type = 'button';
    cancelButton.textContent = 'Cancel ride';
    cancelButton.addEventListener('click', () => cancelRide(ride.id, cancelButton));
    card.append(cancelButton);
  }

  return card;
}

function renderRides(rides) {
  ridesList.replaceChildren();
  ridesEmpty.classList.toggle('d-none', rides.length !== 0);

  rides.forEach((ride) => {
    ridesList.append(createRideCard(ride));
  });
}

function createAvailableRideCard(ride) {
  const card = document.createElement('article');
  card.className = 'ride-card';

  const header = document.createElement('div');
  header.className = 'd-flex justify-content-between align-items-start gap-3 mb-3';
  const title = document.createElement('h3');
  title.className = 'h6 mb-0';
  title.textContent = `Ride #${ride.id}`;
  const status = document.createElement('span');
  status.className = 'badge text-bg-light status-badge';
  status.textContent = ride.status || 'requested';
  header.append(title, status);

  const route = document.createElement('p');
  route.className = 'ride-route mb-3';
  route.textContent = `${ride.pickup_location} `;
  const arrow = document.createElement('span');
  arrow.className = 'ride-route-arrow';
  arrow.textContent = '→';
  route.append(arrow, ` ${ride.dropoff_location}`);

  const details = document.createElement('div');
  details.className = 'ride-meta d-flex flex-wrap gap-3 mb-3';
  const distance = document.createElement('span');
  distance.textContent = `${ride.estimated_distance_km} km`;
  const fare = document.createElement('span');
  fare.textContent = `Fare: ₹${ride.fare}`;
  const requestedAt = document.createElement('span');
  requestedAt.textContent = `Requested: ${ride.requested_at || 'Not available'}`;
  details.append(distance, fare, requestedAt);
  card.append(header, route, details);

  const acceptButton = document.createElement('button');
  acceptButton.className = 'btn btn-primary btn-sm driver-ride-action';
  acceptButton.type = 'button';
  acceptButton.textContent = 'Accept ride';
  acceptButton.addEventListener('click', () => acceptRide(ride.id, acceptButton));
  card.append(acceptButton);

  return card;
}

function renderAvailableRides(rides) {
  availableRidesList.replaceChildren();
  availableRidesEmpty.classList.toggle('d-none', rides.length !== 0);
  rides.forEach((ride) => {
    availableRidesList.append(createAvailableRideCard(ride));
  });
}

async function loadAvailableRides() {
  if (!accessToken || !loggedInUser || loggedInUser.role !== 'driver') {
    return;
  }

  availableRidesLoading.classList.remove('d-none');
  availableRidesEmpty.classList.add('d-none');
  availableRidesList.replaceChildren();

  try {
    const body = await protectedRequest('/api/rides/available');
    renderAvailableRides(Array.isArray(body.data) ? body.data : []);
  } catch (error) {
    if (error.status !== 401) {
      setDriverMessage(error.message, 'danger');
    }
  } finally {
    availableRidesLoading.classList.add('d-none');
  }
}

function createAssignedRideCard(ride) {
  const card = document.createElement('article');
  card.className = 'ride-card';

  const header = document.createElement('div');
  header.className = 'd-flex justify-content-between align-items-start gap-3 mb-3';
  const title = document.createElement('h3');
  title.className = 'h6 mb-0';
  title.textContent = `Ride #${ride.id}`;
  const status = document.createElement('span');
  status.className = 'badge text-bg-light status-badge';
  status.textContent = ride.status || 'unknown';
  header.append(title, status);

  const route = document.createElement('p');
  route.className = 'ride-route mb-3';
  route.textContent = `${ride.pickup_location} `;
  const arrow = document.createElement('span');
  arrow.className = 'ride-route-arrow';
  arrow.textContent = '→';
  route.append(arrow, ` ${ride.dropoff_location}`);

  const details = document.createElement('div');
  details.className = 'ride-meta d-flex flex-wrap gap-3 mb-3';
  const distance = document.createElement('span');
  distance.textContent = `${ride.estimated_distance_km} km`;
  const fare = document.createElement('span');
  fare.textContent = `Fare: ₹${ride.fare}`;
  details.append(distance, fare);
  card.append(header, route, details);

  if (ride.status === 'accepted' || ride.status === 'in_progress') {
    const actionButton = document.createElement('button');
    actionButton.className = 'btn btn-primary btn-sm driver-ride-action';
    actionButton.type = 'button';
    const nextAction = ride.status === 'accepted' ? 'start' : 'complete';
    actionButton.textContent = nextAction === 'start' ? 'Start ride' : 'Complete ride';
    actionButton.addEventListener('click', () => {
      transitionRide(ride.id, nextAction, actionButton);
    });
    card.append(actionButton);
  }

  return card;
}

function renderAssignedRides(rides) {
  assignedRidesList.replaceChildren();
  assignedRidesEmpty.classList.toggle('d-none', rides.length !== 0);
  rides.forEach((ride) => {
    assignedRidesList.append(createAssignedRideCard(ride));
  });
}

async function loadAssignedRides() {
  if (!accessToken || !loggedInUser || loggedInUser.role !== 'driver') {
    return;
  }

  assignedRidesLoading.classList.remove('d-none');
  assignedRidesEmpty.classList.add('d-none');
  assignedRidesList.replaceChildren();

  try {
    const body = await protectedRequest('/api/rides/driver');
    renderAssignedRides(Array.isArray(body.data) ? body.data : []);
  } catch (error) {
    if (error.status !== 401) {
      setDriverMessage(error.message, 'danger');
    }
  } finally {
    assignedRidesLoading.classList.add('d-none');
  }
}

async function acceptRide(rideId, button) {
  button.disabled = true;
  button.textContent = 'Accepting...';

  try {
    await protectedRequest(`/api/rides/${encodeURIComponent(rideId)}/accept`, {
      method: 'PATCH'
    });
    setDriverMessage('Ride accepted successfully.', 'success');
    await Promise.all([loadAvailableRides(), loadAssignedRides()]);
  } catch (error) {
    if (error.status === 409) {
      setDriverMessage('This ride is no longer available. Refreshing the list.', 'warning');
      await Promise.all([loadAvailableRides(), loadAssignedRides()]);
    } else if (error.status !== 401) {
      setDriverMessage(error.message, 'danger');
      button.disabled = false;
      button.textContent = 'Accept ride';
    }
  }
}

async function transitionRide(rideId, action, button) {
  button.disabled = true;
  button.textContent = action === 'start' ? 'Starting...' : 'Completing...';

  try {
    await protectedRequest(`/api/rides/${encodeURIComponent(rideId)}/${action}`, {
      method: 'PATCH'
    });
    setDriverMessage(
      action === 'start' ? 'Ride started successfully.' : 'Ride completed successfully.',
      'success'
    );
    await Promise.all([loadAvailableRides(), loadAssignedRides()]);
  } catch (error) {
    if (error.status === 409) {
      setDriverMessage('This ride has changed state. Refreshing your rides.', 'warning');
      await Promise.all([loadAvailableRides(), loadAssignedRides()]);
    } else if (error.status !== 401) {
      setDriverMessage(error.message, 'danger');
      button.disabled = false;
      button.textContent = action === 'start' ? 'Start ride' : 'Complete ride';
    }
  }
}


async function loadRides() {
  if (!accessToken || !loggedInUser || loggedInUser.role !== 'passenger') {
    return;
  }

  ridesLoading.classList.remove('d-none');
  ridesEmpty.classList.add('d-none');
  ridesList.replaceChildren();

  try {
    const body = await protectedRequest('/api/rides');
    renderRides(Array.isArray(body.data) ? body.data : []);
  } catch (error) {
    if (error.status !== 401) {
      setDashboardMessage(error.message, 'danger');
    }
  } finally {
    ridesLoading.classList.add('d-none');
  }
}

async function cancelRide(rideId, button) {
  if (!window.confirm('Are you sure you want to cancel this requested ride?')) {
    return;
  }

  button.disabled = true;
  try {
    await protectedRequest(`/api/rides/${encodeURIComponent(rideId)}/cancel`, {
      method: 'PATCH'
    });
    setDashboardMessage('Ride cancelled successfully.', 'success');
    await loadRides();
  } catch (error) {
    if (error.status === 404) {
      setDashboardMessage('This ride could not be found.', 'warning');
    } else if (error.status === 409) {
      setDashboardMessage('This ride can no longer be cancelled.', 'warning');
    } else if (error.status !== 401) {
      setDashboardMessage(error.message, 'danger');
    }
    button.disabled = false;
  }
}

async function checkHealth() {
  healthButton.disabled = true;
  setHealthState('pending', 'Checking connection...');

  try {
    const response = await fetch('/api/health');
    const body = await readResponse(response);
    setHealthState('online', body.message || 'API is online.');
  } catch (error) {
    setHealthState('offline', error.message);
  } finally {
    healthButton.disabled = false;
  }
}

async function handleLogin(event) {
  event.preventDefault();
  clearSession();

  if (!loginForm.checkValidity()) {
    loginForm.reportValidity();
    return;
  }

  setFormLoading(loginForm, true);
  setPageMessage('Logging you in...', 'info');

  const formData = new FormData(loginForm);
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: formData.get('email'),
        password: formData.get('password')
      })
    });
    const body = await readResponse(response);

    accessToken = body.token;
    loggedInUser = body.user;
    setInterfaceState(body.user);
    showFormResult(
      'login-result',
      `Welcome, ${body.user.name}. You are signed in as ${body.user.role}.`
    );

    sessionUser.textContent = body.user.name;
    loginForm.reset();

    if (body.user.role === 'passenger') {
      setPageMessage('Login successful. Your passenger dashboard is ready.', 'success');
      await loadRides();
    } else if (body.user.role === 'driver') {
      setPageMessage('Login successful. Your driver dashboard is ready.', 'success');
      await Promise.all([loadAvailableRides(), loadAssignedRides()]);
    } else {
      setPageMessage('This dashboard is currently available for passenger and driver accounts.', 'warning');
    }
  } catch (error) {
    clearSession();
    showFormResult('login-result', error.message, 'danger');
    setPageMessage(error.message, 'danger');
  } finally {
    setFormLoading(loginForm, false);
  }
}

async function handleRegistration(event) {
  event.preventDefault();
  if (!registerForm.checkValidity()) {
    registerForm.reportValidity();
    return;
  }

  setFormLoading(registerForm, true);
  setPageMessage('Creating your passenger account...', 'info');

  const formData = new FormData(registerForm);
  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: formData.get('name'),
        email: formData.get('email'),
        password: formData.get('password')
      })
    });
    const body = await readResponse(response);

    showFormResult('register-result', body.message || 'Registration successful.');
    setPageMessage('Account created. You can now log in.', 'success');
    registerForm.reset();
  } catch (error) {
    showFormResult('register-result', error.message, 'danger');
    setPageMessage(error.message, 'danger');
  } finally {
    setFormLoading(registerForm, false);
  }
}

function handleLogout() {
  clearSession();
  setPageMessage('You have been logged out.', 'info');
}

healthButton.addEventListener('click', checkHealth);
loginForm.addEventListener('submit', handleLogin);
registerForm.addEventListener('submit', handleRegistration);
logoutButton.addEventListener('click', handleLogout);
refreshRidesButton.addEventListener('click', loadRides);
refreshAvailableButton.addEventListener('click', () => {
  Promise.all([loadAvailableRides(), loadAssignedRides()]);
});
bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!bookingForm.checkValidity()) {
    bookingForm.reportValidity();
    return;
  }

  setFormLoading(bookingForm, true);
  setDashboardMessage('Requesting your ride...', 'info');
  const formData = new FormData(bookingForm);

  try {
    const body = await protectedRequest('/api/rides', {
      method: 'POST',
      body: JSON.stringify({
        pickup_location: formData.get('pickup_location'),
        dropoff_location: formData.get('dropoff_location'),
        estimated_distance_km: Number(formData.get('estimated_distance_km'))
      })
    });
    setDashboardMessage(
      `Ride #${body.data.id} requested successfully. Server-calculated fare: ${body.data.fare}.`,
      'success'
    );
    bookingForm.reset();
    await loadRides();
  } catch (error) {
    if (error.status !== 401) {
      setDashboardMessage(error.message, 'danger');
    }
  } finally {
    setFormLoading(bookingForm, false);
  }
});

checkHealth();
