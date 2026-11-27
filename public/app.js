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
const rideMapContainer = document.querySelector('#ride-map');
const pickupLocationInput = document.querySelector('#pickup-location');
const pickupSuggestions = document.querySelector('#pickup-suggestions');
const destinationLocationInput = document.querySelector('#dropoff-location');
const destinationSuggestions = document.querySelector('#destination-suggestions');
const estimatedDistanceInput = document.querySelector('#estimated-distance');
const pickupCoordinates = document.querySelector('#pickup-coordinates');
const destinationCoordinates = document.querySelector('#destination-coordinates');
const locationSelectionHint = document.querySelector('#location-selection-hint');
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

let rideMap;
let pickupMarker;
let destinationMarker;
let nextLocationSelection = 'pickup';
let pickupSearchTimer;
let pickupSearchRequestId = 0;
let pickupSearchController;
let pickupSearchResults = [];
let activePickupSuggestionIndex = -1;
let destinationSearchTimer;
let destinationSearchRequestId = 0;
let destinationSearchController;
let destinationSearchResults = [];
let activeDestinationSuggestionIndex = -1;
let reverseGeocodeController;
let reverseGeocodeRequestId = 0;
let routePolyline;
let routeRequestController;
let routeRequestId = 0;

function formatCoordinates(latLng) {
  return `${latLng.lat.toFixed(5)}, ${latLng.lng.toFixed(5)}`;
}

function updateLocationSelectionPanel() {
  pickupCoordinates.textContent = pickupMarker
    ? formatCoordinates(pickupMarker.getLatLng())
    : 'Not selected';
  destinationCoordinates.textContent = destinationMarker
    ? formatCoordinates(destinationMarker.getLatLng())
    : 'Not selected';

  if (!pickupMarker) {
    locationSelectionHint.textContent = 'Click the map to select your pickup location.';
  } else if (!destinationMarker) {
    locationSelectionHint.textContent = 'Click the map to select your destination.';
  } else {
    locationSelectionHint.textContent =
      `Next click will update the ${nextLocationSelection === 'pickup' ? 'pickup' : 'destination'} location.`;
  }
}

function clearPickupSuggestions() {
  pickupSearchResults = [];
  activePickupSuggestionIndex = -1;
  pickupSuggestions.replaceChildren();
  pickupSuggestions.classList.add('d-none');
  pickupLocationInput.setAttribute('aria-expanded', 'false');
  pickupLocationInput.removeAttribute('aria-activedescendant');
}

function invalidatePickupSearch() {
  window.clearTimeout(pickupSearchTimer);
  pickupSearchRequestId += 1;
  if (pickupSearchController) {
    pickupSearchController.abort();
    pickupSearchController = undefined;
  }
}

function setPickupSuggestionsMessage(message) {
  clearPickupSuggestions();
  const messageElement = document.createElement('div');
  messageElement.className = 'pickup-suggestion-message';
  messageElement.textContent = message;
  pickupSuggestions.append(messageElement);
  pickupSuggestions.classList.remove('d-none');
  pickupLocationInput.setAttribute('aria-expanded', 'true');
}

function formatPhotonAddress(properties) {
  const addressParts = [
    properties.name,
    properties.housenumber,
    properties.street,
    properties.district,
    properties.city,
    properties.state,
    properties.country
  ].filter((part) => typeof part === 'string' && part.trim());

  return [...new Set(addressParts)].join(', ');
}

function invalidateReverseGeocode() {
  reverseGeocodeRequestId += 1;
  if (reverseGeocodeController) {
    reverseGeocodeController.abort();
    reverseGeocodeController = undefined;
  }
}

async function reverseGeocodeMapLocation(latLng, target) {
  invalidateReverseGeocode();
  const requestId = reverseGeocodeRequestId;
  const controller = new AbortController();
  reverseGeocodeController = controller;

  const targetInput =
    target === 'pickup' ? pickupLocationInput : destinationLocationInput;
  targetInput.value = '';

  try {
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(latLng.lat));
    url.searchParams.set('lon', String(latLng.lng));
    url.searchParams.set('limit', '1');

    const response = await fetch(url.toString(), { signal: controller.signal });
    if (!response.ok) {
      throw new Error('Photon reverse geocoding failed.');
    }

    const body = await response.json();
    if (controller.signal.aborted || requestId !== reverseGeocodeRequestId) {
      return;
    }

    const feature = Array.isArray(body.features) ? body.features[0] : undefined;
    if (!feature) {
      return;
    }

    const readableAddress = formatPhotonAddress(feature.properties || {});
    if (readableAddress) {
      targetInput.value = readableAddress;
    }
  } catch (error) {
    if (error.name === 'AbortError' || requestId !== reverseGeocodeRequestId) {
      return;
    }
  } finally {
    if (requestId === reverseGeocodeRequestId) {
      reverseGeocodeController = undefined;
    }
  }
}

function invalidateRouteRequest() {
  routeRequestId += 1;
  if (routeRequestController) {
    routeRequestController.abort();
    routeRequestController = undefined;
  }
  if (routePolyline && rideMap) {
    rideMap.removeLayer(routePolyline);
  }
  routePolyline = undefined;
  if (estimatedDistanceInput) {
    estimatedDistanceInput.value = '';
  }
}

function handleRouteFailure() {
  invalidateRouteRequest();
  setPageMessage(
    'Unable to calculate the road distance. Please adjust your pickup and destination.',
    'warning'
  );
}

async function calculateRoadRoute() {
  if (!pickupMarker || !destinationMarker || !rideMap) {
    invalidateRouteRequest();
    return;
  }

  invalidateRouteRequest();
  const requestId = routeRequestId;
  const controller = new AbortController();
  routeRequestController = controller;
  const pickupLatLng = pickupMarker.getLatLng();
  const destinationLatLng = destinationMarker.getLatLng();

  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${pickupLatLng.lng},${pickupLatLng.lat};` +
      `${destinationLatLng.lng},${destinationLatLng.lat}` +
      `?overview=full&geometries=geojson`;

    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error('OSRM route request failed.');
    }

    const body = await response.json();
    if (controller.signal.aborted || requestId !== routeRequestId) {
      return;
    }

    if (
      body.code !== 'Ok' ||
      !Array.isArray(body.routes) ||
      body.routes.length === 0
    ) {
      handleRouteFailure();
      return;
    }

    const route = body.routes[0];
    const coordinates = route?.geometry?.coordinates;
    if (
      !Array.isArray(coordinates) ||
      coordinates.length < 2 ||
      !Number.isFinite(route.distance)
    ) {
      handleRouteFailure();
      return;
    }

    const latLngCoordinates = coordinates.map((coordinate) => {
      if (
        !Array.isArray(coordinate) ||
        coordinate.length < 2 ||
        !Number.isFinite(coordinate[0]) ||
        !Number.isFinite(coordinate[1])
      ) {
        return null;
      }
      return [coordinate[1], coordinate[0]];
    }).filter(Boolean);

    if (latLngCoordinates.length < 2) {
      handleRouteFailure();
      return;
    }

    routePolyline = window.L.polyline(latLngCoordinates, {
      color: '#2563eb',
      weight: 5,
      opacity: 0.85
    }).addTo(rideMap);

    const distanceKm = Number((route.distance / 1000).toFixed(2));
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      handleRouteFailure();
      return;
    }

    estimatedDistanceInput.value = distanceKm.toFixed(2);
  } catch (error) {
    if (
      error.name === 'AbortError' ||
      controller.signal.aborted ||
      requestId !== routeRequestId
    ) {
      return;
    }
    handleRouteFailure();
  } finally {
    if (requestId === routeRequestId) {
      routeRequestController = undefined;
    }
  }
}

function setActivePickupSuggestion(index) {
  if (pickupSearchResults.length === 0) {
    return;
  }

  activePickupSuggestionIndex =
    (index + pickupSearchResults.length) % pickupSearchResults.length;

  const options = pickupSuggestions.querySelectorAll('[role="option"]');
  options.forEach((option, optionIndex) => {
    const isActive = optionIndex === activePickupSuggestionIndex;
    option.classList.toggle('active', isActive);
    option.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  const activeOptionId = `pickup-suggestion-${activePickupSuggestionIndex}`;
  pickupLocationInput.setAttribute('aria-activedescendant', activeOptionId);
  options[activePickupSuggestionIndex]?.scrollIntoView({ block: 'nearest' });
}

function placePickupLocation(feature) {
  invalidateReverseGeocode();
  const coordinates = feature?.geometry?.coordinates;
  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    !Number.isFinite(coordinates[0]) ||
    !Number.isFinite(coordinates[1])
  ) {
    return;
  }

  const latLng = window.L.latLng(coordinates[1], coordinates[0]);
  if (!pickupMarker) {
    pickupMarker = window.L.circleMarker(latLng, {
      radius: 9,
      color: '#ffffff',
      weight: 2,
      fillColor: '#22c55e',
      fillOpacity: 1
    }).addTo(rideMap);
  } else {
    pickupMarker.setLatLng(latLng);
  }

  if (!destinationMarker) {
    nextLocationSelection = 'destination';
  }

  const readableAddress = formatPhotonAddress(feature.properties || {});
  pickupLocationInput.value = readableAddress || pickupLocationInput.value;
  updateLocationSelectionPanel();
  rideMap.setView(latLng, Math.max(rideMap.getZoom(), 14));
  clearPickupSuggestions();
  calculateRoadRoute();
}

function selectPickupSuggestion(index) {
  const feature = pickupSearchResults[index];
  if (feature) {
    placePickupLocation(feature);
  }
}

function renderPickupSuggestions(features) {
  clearPickupSuggestions();
  pickupSearchResults = features.slice(0, 5);

  if (pickupSearchResults.length === 0) {
    setPickupSuggestionsMessage('No pickup locations found.');
    return;
  }

  pickupSearchResults.forEach((feature, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.id = `pickup-suggestion-${index}`;
    option.className = 'pickup-suggestion';
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');

    const label = formatPhotonAddress(feature.properties || {});
    option.textContent = label || 'Unnamed location';
    option.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    option.addEventListener('click', () => selectPickupSuggestion(index));
    pickupSuggestions.append(option);
  });

  pickupSuggestions.classList.remove('d-none');
  pickupLocationInput.setAttribute('aria-expanded', 'true');
}

async function searchPickupLocations(query) {
  invalidatePickupSearch();
  const requestId = pickupSearchRequestId;
  const controller = new AbortController();
  pickupSearchController = controller;

  setPickupSuggestionsMessage('Searching...');

  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', query);

    const response = await fetch(url.toString(), { signal: controller.signal });
    if (!response.ok) {
      throw new Error('Photon request failed.');
    }

    const body = await response.json();
    if (requestId !== pickupSearchRequestId) {
      return;
    }

    const features = Array.isArray(body.features) ? body.features : [];
    renderPickupSuggestions(features);
  } catch (error) {
    if (error.name === 'AbortError' || requestId !== pickupSearchRequestId) {
      return;
    }
    setPickupSuggestionsMessage('Unable to search pickup locations.');
  } finally {
    if (requestId === pickupSearchRequestId) {
      pickupSearchController = undefined;
    }
  }
}

function handlePickupLocationInput() {
  invalidateReverseGeocode();
  invalidatePickupSearch();
  const query = pickupLocationInput.value.trim();

  if (query.length < 3) {
    clearPickupSuggestions();
    return;
  }

  pickupSearchTimer = window.setTimeout(() => {
    searchPickupLocations(query);
  }, 300);
}

function clearDestinationSuggestions() {
  destinationSearchResults = [];
  activeDestinationSuggestionIndex = -1;
  destinationSuggestions.replaceChildren();
  destinationSuggestions.classList.add('d-none');
  destinationLocationInput.setAttribute('aria-expanded', 'false');
  destinationLocationInput.removeAttribute('aria-activedescendant');
}

function invalidateDestinationSearch() {
  window.clearTimeout(destinationSearchTimer);
  destinationSearchRequestId += 1;
  if (destinationSearchController) {
    destinationSearchController.abort();
    destinationSearchController = undefined;
  }
}

function setDestinationSuggestionsMessage(message) {
  clearDestinationSuggestions();
  const messageElement = document.createElement('div');
  messageElement.className = 'destination-suggestion-message';
  messageElement.textContent = message;
  destinationSuggestions.append(messageElement);
  destinationSuggestions.classList.remove('d-none');
  destinationLocationInput.setAttribute('aria-expanded', 'true');
}

function setActiveDestinationSuggestion(index) {
  if (destinationSearchResults.length === 0) {
    return;
  }

  activeDestinationSuggestionIndex =
    (index + destinationSearchResults.length) % destinationSearchResults.length;

  const options = destinationSuggestions.querySelectorAll('[role="option"]');
  options.forEach((option, optionIndex) => {
    const isActive = optionIndex === activeDestinationSuggestionIndex;
    option.classList.toggle('active', isActive);
    option.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  const activeOptionId = `destination-suggestion-${activeDestinationSuggestionIndex}`;
  destinationLocationInput.setAttribute('aria-activedescendant', activeOptionId);
  options[activeDestinationSuggestionIndex]?.scrollIntoView({ block: 'nearest' });
}

function placeDestinationLocation(feature) {
  invalidateReverseGeocode();
  const coordinates = feature?.geometry?.coordinates;
  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    !Number.isFinite(coordinates[0]) ||
    !Number.isFinite(coordinates[1])
  ) {
    return;
  }

  const latLng = window.L.latLng(coordinates[1], coordinates[0]);
  if (!destinationMarker) {
    destinationMarker = window.L.circleMarker(latLng, {
      radius: 9,
      color: '#ffffff',
      weight: 2,
      fillColor: '#2563eb',
      fillOpacity: 1
    }).addTo(rideMap);
  } else {
    destinationMarker.setLatLng(latLng);
  }

  nextLocationSelection = 'pickup';
  const readableAddress = formatPhotonAddress(feature.properties || {});
  destinationLocationInput.value =
    readableAddress || destinationLocationInput.value;
  updateLocationSelectionPanel();
  rideMap.setView(latLng, Math.max(rideMap.getZoom(), 14));
  clearDestinationSuggestions();
  calculateRoadRoute();
}

function selectDestinationSuggestion(index) {
  const feature = destinationSearchResults[index];
  if (feature) {
    placeDestinationLocation(feature);
  }
}

function renderDestinationSuggestions(features) {
  clearDestinationSuggestions();
  destinationSearchResults = features.slice(0, 5);

  if (destinationSearchResults.length === 0) {
    setDestinationSuggestionsMessage('No destination locations found.');
    return;
  }

  destinationSearchResults.forEach((feature, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.id = `destination-suggestion-${index}`;
    option.className = 'destination-suggestion';
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');

    const label = formatPhotonAddress(feature.properties || {});
    option.textContent = label || 'Unnamed location';
    option.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    option.addEventListener('click', () => selectDestinationSuggestion(index));
    destinationSuggestions.append(option);
  });

  destinationSuggestions.classList.remove('d-none');
  destinationLocationInput.setAttribute('aria-expanded', 'true');
}

async function searchDestinationLocations(query) {
  invalidateDestinationSearch();
  const requestId = destinationSearchRequestId;
  const controller = new AbortController();
  destinationSearchController = controller;

  setDestinationSuggestionsMessage('Searching...');

  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', query);

    const response = await fetch(url.toString(), { signal: controller.signal });
    if (!response.ok) {
      throw new Error('Photon request failed.');
    }

    const body = await response.json();
    if (requestId !== destinationSearchRequestId) {
      return;
    }

    const features = Array.isArray(body.features) ? body.features : [];
    renderDestinationSuggestions(features);
  } catch (error) {
    if (error.name === 'AbortError' || requestId !== destinationSearchRequestId) {
      return;
    }
    setDestinationSuggestionsMessage('Unable to search destination locations.');
  } finally {
    if (requestId === destinationSearchRequestId) {
      destinationSearchController = undefined;
    }
  }
}

function handleDestinationLocationInput() {
  invalidateReverseGeocode();
  invalidateDestinationSearch();
  const query = destinationLocationInput.value.trim();

  if (query.length < 3) {
    clearDestinationSuggestions();
    return;
  }

  destinationSearchTimer = window.setTimeout(() => {
    searchDestinationLocations(query);
  }, 300);
}

function resetLocationSelection() {
  invalidatePickupSearch();
  clearPickupSuggestions();
  invalidateDestinationSearch();
  clearDestinationSuggestions();
  invalidateReverseGeocode();
  invalidateRouteRequest();
  if (rideMap) {
    if (pickupMarker) {
      rideMap.removeLayer(pickupMarker);
    }
    if (destinationMarker) {
      rideMap.removeLayer(destinationMarker);
    }
  }

  pickupMarker = undefined;
  destinationMarker = undefined;
  nextLocationSelection = 'pickup';
  updateLocationSelectionPanel();
}

function initializePassengerMap() {
  if (
    typeof window.L === 'undefined' ||
    !rideMapContainer ||
    passengerDashboard.classList.contains('d-none')
  ) {
    return;
  }

  if (!rideMap) {
    rideMap = window.L.map(rideMapContainer, {
      dragging: true,
      zoomControl: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      boxZoom: true,
      keyboard: true
    }).setView([20.5937, 78.9629], 5);

    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(rideMap);

    rideMap.on('click', (event) => {
      let selectedTarget;
      if (!pickupMarker) {
        pickupMarker = window.L.circleMarker(event.latlng, {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor: '#22c55e',
          fillOpacity: 1
        }).addTo(rideMap);
        nextLocationSelection = 'destination';
        selectedTarget = 'pickup';
      } else if (!destinationMarker) {
        destinationMarker = window.L.circleMarker(event.latlng, {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor: '#2563eb',
          fillOpacity: 1
        }).addTo(rideMap);
        nextLocationSelection = 'pickup';
        selectedTarget = 'destination';
      } else if (nextLocationSelection === 'pickup') {
        pickupMarker.setLatLng(event.latlng);
        nextLocationSelection = 'destination';
        selectedTarget = 'pickup';
      } else {
        destinationMarker.setLatLng(event.latlng);
        nextLocationSelection = 'pickup';
        selectedTarget = 'destination';
      }

      updateLocationSelectionPanel();
      reverseGeocodeMapLocation(event.latlng, selectedTarget);
      calculateRoadRoute();
    });
  }

  window.requestAnimationFrame(() => {
    rideMap.invalidateSize();
  });
}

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
  resetLocationSelection();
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

  if (role === 'passenger') {
    initializePassengerMap();
  }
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
pickupLocationInput.addEventListener('input', handlePickupLocationInput);
pickupLocationInput.addEventListener('blur', (event) => {
  if (!pickupSuggestions.contains(event.relatedTarget)) {
    clearPickupSuggestions();
  }
});
pickupLocationInput.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    setActivePickupSuggestion(
      activePickupSuggestionIndex < 0 ? 0 : activePickupSuggestionIndex + 1
    );
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    setActivePickupSuggestion(
      activePickupSuggestionIndex < 0
        ? pickupSearchResults.length - 1
        : activePickupSuggestionIndex - 1
    );
  } else if (event.key === 'Enter' && activePickupSuggestionIndex >= 0) {
    event.preventDefault();
    selectPickupSuggestion(activePickupSuggestionIndex);
  } else if (event.key === 'Escape') {
    clearPickupSuggestions();
  }
});
destinationLocationInput.addEventListener('input', handleDestinationLocationInput);
destinationLocationInput.addEventListener('blur', (event) => {
  if (!destinationSuggestions.contains(event.relatedTarget)) {
    clearDestinationSuggestions();
  }
});
destinationLocationInput.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    setActiveDestinationSuggestion(
      activeDestinationSuggestionIndex < 0
        ? 0
        : activeDestinationSuggestionIndex + 1
    );
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    setActiveDestinationSuggestion(
      activeDestinationSuggestionIndex < 0
        ? destinationSearchResults.length - 1
        : activeDestinationSuggestionIndex - 1
    );
  } else if (event.key === 'Enter' && activeDestinationSuggestionIndex >= 0) {
    event.preventDefault();
    selectDestinationSuggestion(activeDestinationSuggestionIndex);
  } else if (event.key === 'Escape') {
    clearDestinationSuggestions();
  }
});
bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!bookingForm.checkValidity()) {
    bookingForm.reportValidity();
    return;
  }

  if (!pickupMarker || !destinationMarker) {
    setDashboardMessage(
      'Select both pickup and destination locations on the map before requesting a ride.',
      'warning'
    );
    return;
  }

  const pickupLatLng = pickupMarker.getLatLng();
  const destinationLatLng = destinationMarker.getLatLng();

  setFormLoading(bookingForm, true);
  setDashboardMessage('Requesting your ride...', 'info');
  const formData = new FormData(bookingForm);

  try {
    const body = await protectedRequest('/api/rides', {
      method: 'POST',
      body: JSON.stringify({
        pickup_location: formData.get('pickup_location'),
        dropoff_location: formData.get('dropoff_location'),
        pickup_latitude: pickupLatLng.lat,
        pickup_longitude: pickupLatLng.lng,
        destination_latitude: destinationLatLng.lat,
        destination_longitude: destinationLatLng.lng,
        estimated_distance_km: Number(formData.get('estimated_distance_km'))
      })
    });
    setDashboardMessage(
      `Ride #${body.data.id} requested successfully. Server-calculated fare: ${body.data.fare}.`,
      'success'
    );
    bookingForm.reset();
    resetLocationSelection();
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
