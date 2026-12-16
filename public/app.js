/* global document, fetch, FormData, Headers, window */

let accessToken;
let loggedInUser;
const sessionStorageKey = 'rideshare-session';
const themeStorageKey = 'rideshare-theme';

const pageMessage = document.querySelector('#page-message');
const themeToggleButton = document.querySelector('#theme-toggle');
const themeMoonIcon = document.querySelector('#theme-moon-icon');
const themeSunIcon = document.querySelector('#theme-sun-icon');
initializeTheme();
const heroSection = document.querySelector('#hero-section');
const accessSection = document.querySelector('#access-section');
const healthButton = document.querySelector('#health-button');
const healthIndicator = document.querySelector('#health-indicator');
const healthMessage = document.querySelector('#health-message');
const loginForm = document.querySelector('#login-form');
const registerForm = document.querySelector('#register-form');
const driverRegisterForm = document.querySelector('#driver-register-form');
const sessionControls = document.querySelector('#session-controls');
const sessionUser = document.querySelector('#session-user');
const logoutButton = document.querySelector('#logout-button');
const passengerDashboard = document.querySelector('#passenger-dashboard');
const driverDashboard = document.querySelector('#driver-dashboard');
const adminDashboard = document.querySelector('#admin-dashboard');
const adminMessage = document.querySelector('#admin-message');
const adminAnalyticsLoading = document.querySelector('#admin-analytics-loading');
const refreshAdminAnalyticsButton = document.querySelector('#refresh-admin-analytics-button');
const analyticsTotalPassengers = document.querySelector('#analytics-total-passengers');
const analyticsTotalDrivers = document.querySelector('#analytics-total-drivers');
const analyticsTotalRides = document.querySelector('#analytics-total-rides');
const analyticsRequestedRides = document.querySelector('#analytics-requested-rides');
const analyticsAcceptedRides = document.querySelector('#analytics-accepted-rides');
const analyticsInProgressRides = document.querySelector('#analytics-in-progress-rides');
const analyticsCompletedRides = document.querySelector('#analytics-completed-rides');
const analyticsCancelledRides = document.querySelector('#analytics-cancelled-rides');
const adminRecentRides = document.querySelector('#admin-recent-rides');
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
const rideNotifications = document.querySelector('#ride-notifications');
const bookingForm = document.querySelector('#booking-form');
const refreshRidesButton = document.querySelector('#refresh-rides-button');
const ridesLoading = document.querySelector('#rides-loading');
const ridesEmpty = document.querySelector('#rides-empty');
const ridesList = document.querySelector('#rides-list');
const receiptDialog = document.querySelector('#receipt-dialog');
const receiptRideId = document.querySelector('#receipt-ride-id');
const receiptBookingDate = document.querySelector('#receipt-booking-date');
const receiptPickup = document.querySelector('#receipt-pickup');
const receiptDestination = document.querySelector('#receipt-destination');
const receiptDriver = document.querySelector('#receipt-driver');
const receiptDistance = document.querySelector('#receipt-distance');
const receiptFare = document.querySelector('#receipt-fare');
const receiptRatingRow = document.querySelector('#receipt-rating-row');
const receiptRating = document.querySelector('#receipt-rating');
const receiptFeedbackRow = document.querySelector('#receipt-feedback-row');
const receiptFeedback = document.querySelector('#receipt-feedback');
const receiptPrintButton = document.querySelector('#receipt-print-button');
const receiptCloseButton = document.querySelector('#receipt-close-button');
const activeRideEmpty = document.querySelector('#active-ride-empty');
const activeRideSummary = document.querySelector('#active-ride-summary');
const activeRideDetails = document.querySelector('#active-ride-details');
const activeRideStatus = document.querySelector('#active-ride-status');
const activeRideId = document.querySelector('#active-ride-id');
const activeRideFare = document.querySelector('#active-ride-fare');
const activeRidePickup = document.querySelector('#active-ride-pickup');
const activeRideDropoff = document.querySelector('#active-ride-dropoff');
const activeRideSteps = document.querySelectorAll('[data-active-ride-step]');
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
let activeRidePollingTimer;
let availableRidePollingTimer;
let completedRideTimeout;
let trackedActiveRideId;
let ridesRequestInFlight = false;
let ridesRequestGeneration = 0;
let passengerRideStatusSnapshot;
let availableRideIdSnapshot;
let availableRideIdsSeen;
let availableRidesRequestInFlight = false;
let availableRidesRequestGeneration = 0;
let availableRidesRefreshRequested = false;
let driverAcceptanceCount = 0;
let driverAcceptanceGeneration = 0;
let driverAcceptanceSessionGeneration = 0;
let adminAnalyticsRequestGeneration = 0;
let activeInterfaceRole = null;
const notificationTimeouts = new Map();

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

function applyTheme(theme) {
  const selectedTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-bs-theme', selectedTheme);
  themeMoonIcon.hidden = selectedTheme === 'dark';
  themeSunIcon.hidden = selectedTheme !== 'dark';
  themeToggleButton.setAttribute(
    'aria-label',
    selectedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  );
  themeToggleButton.setAttribute('aria-pressed', String(selectedTheme === 'dark'));
}

function initializeTheme() {
  const savedTheme = window.localStorage.getItem(themeStorageKey);
  const selectedTheme = savedTheme === 'dark' ? 'dark' : 'light';
  applyTheme(selectedTheme);
  window.localStorage.setItem(themeStorageKey, selectedTheme);
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-bs-theme');
  const selectedTheme = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(selectedTheme);
  window.localStorage.setItem(themeStorageKey, selectedTheme);
}

function setDashboardMessage(message, type = 'info') {
  dashboardMessage.textContent = message;
  dashboardMessage.className = `alert alert-${type}`;
}

function setDriverMessage(message, type = 'info') {
  driverMessage.textContent = message;
  driverMessage.className = `alert alert-${type}`;
}

function setAdminMessage(message, type = 'info') {
  adminMessage.textContent = message;
  adminMessage.className = `alert alert-${type}`;
}

function showRideNotification(message) {
  const notification = document.createElement('div');
  notification.className = 'alert alert-primary shadow-sm mb-0';
  notification.setAttribute('role', 'status');
  notification.textContent = message;
  rideNotifications.append(notification);

  const timeout = window.setTimeout(() => {
    notification.remove();
    notificationTimeouts.delete(notification);
  }, 6000);
  notificationTimeouts.set(notification, timeout);
}

function clearRideNotifications() {
  notificationTimeouts.forEach((timeout) => window.clearTimeout(timeout));
  notificationTimeouts.clear();
  rideNotifications.replaceChildren();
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

function resetRideNotificationState() {
  stopActiveRidePolling();
  stopAvailableRidePolling();
  window.clearTimeout(completedRideTimeout);
  completedRideTimeout = undefined;
  trackedActiveRideId = undefined;
  ridesRequestGeneration += 1;
  ridesRequestInFlight = false;
  availableRidesRequestGeneration += 1;
  availableRidesRequestInFlight = false;
  availableRidesRefreshRequested = false;
  driverAcceptanceGeneration += 1;
  driverAcceptanceSessionGeneration += 1;
  driverAcceptanceCount = 0;
  passengerRideStatusSnapshot = undefined;
  availableRideIdSnapshot = undefined;
  availableRideIdsSeen = undefined;
  clearRideNotifications();
}

function clearSession() {
  resetRideNotificationState();
  activeInterfaceRole = null;
  adminAnalyticsRequestGeneration += 1;
  accessToken = undefined;
  loggedInUser = undefined;
  window.sessionStorage.removeItem(sessionStorageKey);
  resetLocationSelection();
  setInterfaceState(null);
  sessionUser.textContent = '';
  activeRideSummary.classList.add('d-none');
  ridesList.replaceChildren();
  ridesEmpty.classList.add('d-none');
  ridesLoading.classList.add('d-none');
  availableRidesList.replaceChildren();
  availableRidesEmpty.classList.add('d-none');
  availableRidesLoading.classList.add('d-none');
  assignedRidesList.replaceChildren();
  assignedRidesEmpty.classList.add('d-none');
  assignedRidesLoading.classList.add('d-none');
  adminMessage.classList.add('d-none');
  adminAnalyticsLoading.classList.add('d-none');
  refreshAdminAnalyticsButton.disabled = false;
  analyticsTotalPassengers.textContent = '0';
  analyticsTotalDrivers.textContent = '0';
  analyticsTotalRides.textContent = '0';
  analyticsRequestedRides.textContent = '0';
  analyticsAcceptedRides.textContent = '0';
  analyticsInProgressRides.textContent = '0';
  analyticsCompletedRides.textContent = '0';
  analyticsCancelledRides.textContent = '0';
  renderRecentRides([]);
}

function setInterfaceState(user) {
  const isAuthenticated = Boolean(user);
  const role = isAuthenticated ? user.role : null;

  if (role !== activeInterfaceRole) {
    resetRideNotificationState();
    activeInterfaceRole = role;
  }

  heroSection.classList.toggle('d-none', isAuthenticated);
  accessSection.classList.toggle('d-none', isAuthenticated);
  passengerDashboard.classList.toggle('d-none', role !== 'passenger');
  driverDashboard.classList.toggle('d-none', role !== 'driver');
  adminDashboard.classList.toggle('d-none', role !== 'admin');

  sessionControls.classList.toggle('d-none', !isAuthenticated);
  sessionControls.classList.toggle('d-flex', isAuthenticated);

  if (role === 'passenger') {
    initializePassengerMap();
  }
}

async function restoreSession() {
  const savedSession = window.sessionStorage.getItem(sessionStorageKey);
  if (!savedSession) {
    return;
  }

  let session;
  try {
    session = JSON.parse(savedSession);
  } catch {
    clearSession();
    setPageMessage('Your saved session could not be restored. Please log in again.', 'warning');
    return;
  }

  if (
    !session ||
    typeof session.token !== 'string' ||
    !session.token ||
    !session.user ||
    typeof session.user.name !== 'string' ||
    !['passenger', 'driver', 'admin'].includes(session.user.role)
  ) {
    clearSession();
    setPageMessage('Your saved session could not be restored. Please log in again.', 'warning');
    return;
  }

  accessToken = session.token;
  loggedInUser = {
    name: session.user.name,
    role: session.user.role
  };
  setInterfaceState(loggedInUser);
  sessionUser.textContent = loggedInUser.name;

  if (loggedInUser.role === 'passenger') {
    await loadRides();
  } else if (loggedInUser.role === 'driver') {
    await Promise.all([loadAvailableRides(), loadAssignedRides()]);
  } else {
    await loadAdminAnalytics();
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
  card.dataset.rideId = String(ride.id);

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

  const hasAssignedDriver = ride.driver_id !== null && ride.driver_id !== undefined;
  if (hasAssignedDriver) {
    const driverDetails = document.createElement('div');
    driverDetails.className = 'ride-meta d-flex flex-wrap gap-3 mb-3';

    const driverName = document.createElement('span');
    driverName.textContent = `Driver: ${ride.driver_name || 'Not available'}`;
    driverDetails.append(driverName);

    const ratingCount = Number(ride.driver_rating_count);
    const averageRating = Number(ride.driver_average_rating);
    const hasAverageRating =
      ride.driver_average_rating !== null &&
      ride.driver_average_rating !== undefined &&
      Number.isFinite(averageRating);
    const driverRating = document.createElement('span');
    if (ratingCount === 0) {
      driverRating.textContent = 'Driver rating: No ratings yet';
    } else if (Number.isFinite(ratingCount) && hasAverageRating) {
      const countLabel = ratingCount === 1 ? 'rating' : 'ratings';
      driverRating.textContent =
        `Driver rating: ${averageRating.toFixed(1)}/5 (${ratingCount} ${countLabel})`;
    } else {
      driverRating.textContent = 'Driver rating: Not available';
    }
    driverDetails.append(driverRating);
    card.append(driverDetails);
  }

  if (ride.status === 'requested') {
    const cancelButton = document.createElement('button');
    cancelButton.className = 'btn btn-outline-danger btn-sm';
    cancelButton.type = 'button';
    cancelButton.textContent = 'Cancel ride';
    cancelButton.addEventListener('click', () => cancelRide(ride.id, cancelButton));
    card.append(cancelButton);
  }

  if (ride.status === 'completed') {
    if (ride.passenger_rating !== null && ride.passenger_rating !== undefined) {
      card.append(createSubmittedRating(ride));
    } else if (hasAssignedDriver) {
      card.append(createRideRatingForm(ride));
    }

    const receiptButton = document.createElement('button');
    receiptButton.className = 'btn btn-outline-primary btn-sm mt-3';
    receiptButton.type = 'button';
    receiptButton.textContent = 'View Receipt';
    receiptButton.addEventListener('click', () => openRideReceipt(ride));
    card.append(receiptButton);
  }

  return card;
}

function getReceiptValue(value, fallback = 'Not available') {
  if (value === null || value === undefined) {
    return fallback;
  }

  const text = String(value).trim();
  return text || fallback;
}

function formatReceiptBookingDate(value) {
  const bookingDate = getReceiptValue(value);
  if (bookingDate === 'Not available') {
    return bookingDate;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? bookingDate : date.toLocaleString();
}

function openRideReceipt(ride) {
  if (!ride || ride.status !== 'completed') {
    return;
  }

  receiptRideId.textContent = `#${getReceiptValue(ride.id)}`;
  receiptBookingDate.textContent = formatReceiptBookingDate(ride.requested_at);
  receiptPickup.textContent = getReceiptValue(ride.pickup_location);
  receiptDestination.textContent = getReceiptValue(ride.dropoff_location);
  receiptDriver.textContent = getReceiptValue(ride.driver_name, 'Not assigned');

  const distance = getReceiptValue(ride.estimated_distance_km);
  receiptDistance.textContent = distance === 'Not available' ? distance : `${distance} km`;

  const fare = getReceiptValue(ride.fare);
  receiptFare.textContent = fare === 'Not available' ? fare : `₹${fare}`;

  const hasRating = getReceiptValue(ride.passenger_rating, '') !== '';
  receiptRatingRow.classList.toggle('d-none', !hasRating);
  receiptRating.textContent = hasRating
    ? `${getReceiptValue(ride.passenger_rating)}/5`
    : '';

  const feedback = getReceiptValue(ride.passenger_feedback, '');
  receiptFeedbackRow.classList.toggle('d-none', !feedback);
  receiptFeedback.textContent = feedback;

  if (!receiptDialog.open) {
    receiptDialog.showModal();
  }
}

function createSubmittedRating(ride) {
  const rating = Number(ride.passenger_rating);
  const summary = document.createElement('div');
  summary.className = 'border rounded p-3 mt-3';

  const title = document.createElement('p');
  title.className = 'small text-secondary mb-1';
  title.textContent = 'Your rating';

  const stars = document.createElement('p');
  stars.className = 'text-warning mb-1';
  stars.setAttribute('aria-label', `${rating} out of 5 stars`);
  stars.textContent = `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)} ${rating}/5`;
  summary.append(title, stars);

  if (ride.passenger_feedback) {
    const feedback = document.createElement('p');
    feedback.className = 'mb-0';
    feedback.textContent = `Your feedback: ${ride.passenger_feedback}`;
    summary.append(feedback);
  }

  return summary;
}

function createRideRatingForm(ride) {
  const form = document.createElement('form');
  form.className = 'ride-rating-form border rounded p-3 mt-3';

  const title = document.createElement('h4');
  title.className = 'h6 mb-2';
  title.textContent = 'Rate your driver';

  const starGroup = document.createElement('div');
  starGroup.className = 'd-flex align-items-center gap-1 mb-2';
  starGroup.setAttribute('role', 'group');
  starGroup.setAttribute('aria-label', 'Select a rating from 1 to 5 stars');

  const ratingLabel = document.createElement('p');
  ratingLabel.className = 'small text-secondary mb-3';
  ratingLabel.setAttribute('aria-live', 'polite');
  ratingLabel.textContent = 'Choose a rating from 1 to 5 stars.';

  const feedbackLabel = document.createElement('label');
  feedbackLabel.className = 'form-label small';
  feedbackLabel.htmlFor = `ride-rating-feedback-${ride.id}`;
  feedbackLabel.textContent = 'Feedback (optional)';

  const feedbackInput = document.createElement('textarea');
  feedbackInput.className = 'form-control mb-3';
  feedbackInput.id = feedbackLabel.htmlFor;
  feedbackInput.name = 'feedback';
  feedbackInput.rows = 3;

  const submitButton = document.createElement('button');
  submitButton.className = 'btn btn-primary btn-sm';
  submitButton.type = 'submit';
  submitButton.disabled = true;
  submitButton.textContent = 'Submit Rating';

  let selectedRating = 0;
  let isSubmitting = false;
  const starButtons = [];

  function updateStarSelection() {
    starButtons.forEach((starButton) => {
      const starValue = Number(starButton.dataset.rating);
      const isSelected = starValue <= selectedRating;
      starButton.classList.toggle('btn-warning', isSelected);
      starButton.classList.toggle('btn-outline-warning', !isSelected);
      starButton.setAttribute(
        'aria-pressed',
        String(starValue === selectedRating)
      );
    });
    ratingLabel.textContent = selectedRating > 0
      ? `Selected rating: ${selectedRating} out of 5`
      : 'Choose a rating from 1 to 5 stars.';
    submitButton.disabled = selectedRating === 0 || isSubmitting;
  }

  for (let starValue = 1; starValue <= 5; starValue += 1) {
    const starButton = document.createElement('button');
    starButton.className = 'btn btn-sm btn-outline-warning px-2 py-0';
    starButton.type = 'button';
    starButton.textContent = '★';
    starButton.setAttribute('aria-label', `${starValue} out of 5 stars`);
    starButton.setAttribute('aria-pressed', 'false');
    starButton.dataset.rating = String(starValue);
    starButton.addEventListener('click', () => {
      if (!isSubmitting) {
        selectedRating = starValue;
        updateStarSelection();
      }
    });
    starButtons.push(starButton);
    starGroup.append(starButton);
  }

  form.append(
    title,
    starGroup,
    ratingLabel,
    feedbackLabel,
    feedbackInput,
    submitButton
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (selectedRating === 0 || isSubmitting) {
      return;
    }

    isSubmitting = true;
    updateStarSelection();
    starButtons.forEach((starButton) => {
      starButton.disabled = true;
    });
    feedbackInput.disabled = true;
    submitButton.textContent = 'Submitting...';
    setDashboardMessage('Submitting your rating...', 'info');

    const feedback = feedbackInput.value.trim();
    const payload = { rating: selectedRating };
    if (feedback) {
      payload.feedback = feedback;
    }

    try {
      const body = await protectedRequest(
        `/api/rides/${encodeURIComponent(ride.id)}/rating`,
        {
          method: 'POST',
          body: JSON.stringify(payload)
        }
      );
      ride.passenger_rating = body.data.rating;
      ride.passenger_feedback = body.data.feedback;
      const ratedRide = { ...ride };
      const currentCard = Array.from(ridesList.children).find(
        (rideCard) => rideCard.dataset.rideId === String(ride.id)
      );
      if (currentCard) {
        const ratingForm = currentCard.querySelector('.ride-rating-form');
        if (ratingForm) {
          ratingForm.replaceWith(createSubmittedRating(ratedRide));
        }
      }
      setDashboardMessage(body.message || 'Your rating was submitted.', 'success');
    } catch (error) {
      if (error.status !== 401) {
        setDashboardMessage(error.message, 'danger');
      }
    } finally {
      if (form.isConnected) {
        isSubmitting = false;
        starButtons.forEach((starButton) => {
          starButton.disabled = false;
        });
        feedbackInput.disabled = false;
        submitButton.textContent = 'Submit Rating';
        updateStarSelection();
      }
    }
  });

  return form;
}

function renderRides(rides) {
  ridesList.replaceChildren();
  ridesEmpty.classList.toggle('d-none', rides.length !== 0);

  rides.forEach((ride) => {
    ridesList.append(createRideCard(ride));
  });

  renderActiveRide(rides);
}

function stopActiveRidePolling() {
  window.clearTimeout(activeRidePollingTimer);
  activeRidePollingTimer = undefined;
}

function stopAvailableRidePolling() {
  window.clearTimeout(availableRidePollingTimer);
  availableRidePollingTimer = undefined;
}

function scheduleActiveRidePolling() {
  if (
    activeRidePollingTimer ||
    completedRideTimeout ||
    !accessToken ||
    !loggedInUser ||
    loggedInUser.role !== 'passenger' ||
    trackedActiveRideId === undefined
  ) {
    return;
  }

  activeRidePollingTimer = window.setTimeout(() => {
    activeRidePollingTimer = undefined;
    loadRides(true);
  }, 5000);
}

function scheduleAvailableRidePolling() {
  if (
    availableRidePollingTimer ||
    !accessToken ||
    !loggedInUser ||
    loggedInUser.role !== 'driver'
  ) {
    return;
  }

  availableRidePollingTimer = window.setTimeout(() => {
    availableRidePollingTimer = undefined;
    if (driverAcceptanceCount > 0) {
      scheduleAvailableRidePolling();
      return;
    }
    loadAvailableRides(true);
  }, 5000);
}

function updatePassengerRideStatusSnapshot(rides) {
  const nextSnapshot = new Map();
  const statusMessages = {
    accepted: 'Driver accepted your ride.',
    in_progress: 'Your ride has started.',
    completed: 'Your ride has been completed.'
  };

  rides.forEach((ride) => {
    const rideId = String(ride.id);
    const previousStatus = passengerRideStatusSnapshot
      ? passengerRideStatusSnapshot.get(rideId)
      : undefined;
    const message = statusMessages[ride.status];

    if (previousStatus !== undefined && previousStatus !== ride.status && message) {
      showRideNotification(`${message} Ride #${ride.id}.`);
    }

    nextSnapshot.set(rideId, ride.status);
  });

  passengerRideStatusSnapshot = nextSnapshot;
}

function renderActiveRide(rides) {
  const activeStatuses = ['requested', 'accepted', 'in_progress'];
  const trackedRide = trackedActiveRideId === undefined
    ? undefined
    : rides.find((ride) => String(ride.id) === String(trackedActiveRideId));
  const completedRide = trackedRide && trackedRide.status === 'completed'
    ? trackedRide
    : undefined;
  const activeRide = completedRide ||
    rides.find((ride) => activeStatuses.includes(ride.status));

  if (!activeRide) {
    stopActiveRidePolling();
    window.clearTimeout(completedRideTimeout);
    completedRideTimeout = undefined;
    trackedActiveRideId = undefined;
    activeRideSummary.classList.remove('d-none');
    activeRideDetails.classList.add('d-none');
    activeRideStatus.classList.add('d-none');
    activeRideEmpty.classList.remove('d-none');
    activeRideEmpty.textContent =
      'No active rides right now. Completed and cancelled rides remain in your history.';
    return;
  }

  stopActiveRidePolling();
  if (!completedRide) {
    trackedActiveRideId = activeRide.id;
  }

  const statusLabels = {
    requested: 'Ride Requested',
    accepted: 'Driver Accepted',
    in_progress: 'Ride In Progress',
    completed: 'Ride Completed'
  };
  const statusIndex = ['requested', 'accepted', 'in_progress', 'completed']
    .indexOf(activeRide.status);

  activeRideSummary.classList.remove('d-none');
  activeRideEmpty.classList.add('d-none');
  activeRideDetails.classList.remove('d-none');
  activeRideStatus.classList.remove('d-none');
  activeRideStatus.textContent = statusLabels[activeRide.status];
  activeRideId.textContent = `Ride #${activeRide.id}`;
  activeRideFare.textContent = `${activeRide.fare}`;
  activeRidePickup.textContent = activeRide.pickup_location;
  activeRideDropoff.textContent = activeRide.dropoff_location;

  activeRideSteps.forEach((step, index) => {
    step.classList.remove(
      'border-success',
      'bg-success-subtle',
      'text-success',
      'text-secondary',
      'border-primary',
      'bg-primary-subtle',
      'text-primary',
      'fw-semibold'
    );

    if (index < statusIndex) {
      step.classList.add('border-success', 'bg-success-subtle', 'text-success');
    } else if (index === statusIndex) {
      step.classList.add(
        'border-primary',
        'bg-primary-subtle',
        'text-primary',
        'fw-semibold'
      );
      step.setAttribute('aria-current', 'step');
    } else {
      step.classList.add('text-secondary');
    }

    if (index !== statusIndex) {
      step.removeAttribute('aria-current');
    }
  });

  if (completedRide && !completedRideTimeout) {
    completedRideTimeout = window.setTimeout(() => {
      activeRideSummary.classList.add('d-none');
      activeRideDetails.classList.add('d-none');
      activeRideStatus.classList.add('d-none');
      activeRideEmpty.classList.remove('d-none');
      activeRideEmpty.textContent =
        'No active rides right now. Completed and cancelled rides remain in your history.';
      trackedActiveRideId = undefined;
      completedRideTimeout = undefined;
    }, 3000);
  }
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

async function loadAvailableRides(isPolling = false) {
  if (!accessToken || !loggedInUser || loggedInUser.role !== 'driver') {
    stopAvailableRidePolling();
    return;
  }

  if (driverAcceptanceCount > 0) {
    if (!isPolling) {
      availableRidesRefreshRequested = true;
    }
    return;
  }

  if (availableRidesRequestInFlight) {
    if (!isPolling) {
      availableRidesRefreshRequested = true;
    }
    return;
  }

  availableRidesRefreshRequested = false;
  availableRidesRequestInFlight = true;
  const requestGeneration = ++availableRidesRequestGeneration;
  const requestToken = accessToken;
  const acceptanceGeneration = driverAcceptanceGeneration;

  if (!isPolling) {
    availableRidesLoading.classList.remove('d-none');
    availableRidesEmpty.classList.add('d-none');
    availableRidesList.replaceChildren();
  }

  try {
    const body = await protectedRequest('/api/rides/available');
    if (
      requestGeneration !== availableRidesRequestGeneration ||
      requestToken !== accessToken ||
      acceptanceGeneration !== driverAcceptanceGeneration ||
      driverAcceptanceCount > 0
    ) {
      return;
    }

    const rides = Array.isArray(body.data) ? body.data : [];
    const currentRideIds = new Set(rides.map((ride) => String(ride.id)));
    let rideIdsChanged = availableRideIdSnapshot === undefined;

    if (availableRideIdSnapshot !== undefined) {
      rides.forEach((ride) => {
        const rideId = String(ride.id);
        if (!availableRideIdSnapshot.has(rideId)) {
          rideIdsChanged = true;
          if (!availableRideIdsSeen.has(rideId)) {
            availableRideIdsSeen.add(rideId);
            showRideNotification(`New ride request: Ride #${ride.id}.`);
          }
        }
      });

      availableRideIdSnapshot.forEach((rideId) => {
        if (!currentRideIds.has(rideId)) {
          rideIdsChanged = true;
        }
      });
    } else {
      availableRideIdsSeen = new Set(currentRideIds);
    }

    availableRideIdSnapshot = currentRideIds;
    if (!isPolling || rideIdsChanged) {
      renderAvailableRides(rides);
    }
  } catch (error) {
    if (
      error.status !== 401 &&
      !isPolling &&
      requestGeneration === availableRidesRequestGeneration
    ) {
      setDriverMessage(error.message, 'danger');
    }
  } finally {
    if (requestGeneration === availableRidesRequestGeneration) {
      availableRidesRequestInFlight = false;
      if (!isPolling) {
        availableRidesLoading.classList.add('d-none');
      }

      if (availableRidesRefreshRequested && driverAcceptanceCount === 0) {
        availableRidesRefreshRequested = false;
        loadAvailableRides();
      } else {
        scheduleAvailableRidePolling();
      }
    }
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

function renderRecentRides(rides) {
  adminRecentRides.replaceChildren();

  if (rides.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.className = 'text-center text-secondary py-4';
    cell.colSpan = 8;
    cell.textContent = 'No recent rides found.';
    row.append(cell);
    adminRecentRides.append(row);
    return;
  }

  rides.forEach((ride) => {
    const row = document.createElement('tr');
    const rideId = ride.id === undefined || ride.id === null
      ? 'Not available'
      : `#${ride.id}`;
    const fare = ride.fare === undefined || ride.fare === null
      ? 'Not available'
      : `₹${ride.fare}`;
    const values = [
      rideId,
      ride.passenger_name || 'Not available',
      ride.driver_name || 'Not assigned',
      ride.pickup_location || 'Not available',
      ride.dropoff_location || 'Not available',
      fare,
      ride.status || 'Not available',
      ride.requested_at || 'Not available'
    ];

    values.forEach((value) => {
      const cell = document.createElement('td');
      cell.textContent = String(value);
      row.append(cell);
    });
    adminRecentRides.append(row);
  });
}

function renderAdminAnalytics(data) {
  if (
    !data ||
    !data.totals ||
    !data.rideStatusCounts ||
    !Array.isArray(data.recentRides)
  ) {
    throw new Error('The analytics response could not be displayed.');
  }

  const counts = [
    data.totals.passengers,
    data.totals.drivers,
    data.totals.rides,
    data.rideStatusCounts.requested,
    data.rideStatusCounts.accepted,
    data.rideStatusCounts.in_progress,
    data.rideStatusCounts.completed,
    data.rideStatusCounts.cancelled
  ];
  if (!counts.every((count) => typeof count === 'number' && Number.isFinite(count))) {
    throw new Error('The analytics response could not be displayed.');
  }

  analyticsTotalPassengers.textContent = String(data.totals.passengers);
  analyticsTotalDrivers.textContent = String(data.totals.drivers);
  analyticsTotalRides.textContent = String(data.totals.rides);
  analyticsRequestedRides.textContent = String(data.rideStatusCounts.requested);
  analyticsAcceptedRides.textContent = String(data.rideStatusCounts.accepted);
  analyticsInProgressRides.textContent = String(data.rideStatusCounts.in_progress);
  analyticsCompletedRides.textContent = String(data.rideStatusCounts.completed);
  analyticsCancelledRides.textContent = String(data.rideStatusCounts.cancelled);
  renderRecentRides(data.recentRides);
}

async function loadAdminAnalytics() {
  if (!accessToken || !loggedInUser || loggedInUser.role !== 'admin') {
    return;
  }

  const requestGeneration = ++adminAnalyticsRequestGeneration;
  const requestToken = accessToken;
  refreshAdminAnalyticsButton.disabled = true;
  adminAnalyticsLoading.classList.remove('d-none');
  adminMessage.classList.add('d-none');

  try {
    const body = await protectedRequest('/api/admin/analytics');
    if (
      requestGeneration !== adminAnalyticsRequestGeneration ||
      requestToken !== accessToken ||
      !loggedInUser ||
      loggedInUser.role !== 'admin'
    ) {
      return;
    }
    renderAdminAnalytics(body.data);
  } catch (error) {
    if (error.status !== 401 && requestGeneration === adminAnalyticsRequestGeneration) {
      setAdminMessage(error.message, 'danger');
    }
  } finally {
    if (requestGeneration === adminAnalyticsRequestGeneration) {
      adminAnalyticsLoading.classList.add('d-none');
      refreshAdminAnalyticsButton.disabled = false;
    }
  }
}

async function acceptRide(rideId, button) {
  const acceptanceSessionGeneration = driverAcceptanceSessionGeneration;
  driverAcceptanceCount += 1;
  driverAcceptanceGeneration += 1;
  button.disabled = true;
  button.textContent = 'Accepting...';

  try {
    await protectedRequest(`/api/rides/${encodeURIComponent(rideId)}/accept`, {
      method: 'PATCH'
    });
    setDriverMessage('Ride accepted successfully.', 'success');
    availableRidesRefreshRequested = true;
  } catch (error) {
    if (error.status === 409) {
      if (error.message === 'Driver is unavailable') {
        setDriverMessage(
          'You already have an active ride. Complete your current ride before accepting another one.',
          'warning'
        );
      } else {
        setDriverMessage('This ride is no longer available. Refreshing the list.', 'warning');
      }

      availableRidesRefreshRequested = true;
    } else if (error.status !== 401) {
      setDriverMessage(error.message, 'danger');
      button.disabled = false;
      button.textContent = 'Accept ride';
    }
  } finally {
    if (acceptanceSessionGeneration === driverAcceptanceSessionGeneration) {
      driverAcceptanceCount = Math.max(0, driverAcceptanceCount - 1);
      if (driverAcceptanceCount === 0 && availableRidesRefreshRequested) {
        availableRidesRefreshRequested = false;
        await Promise.all([loadAvailableRides(), loadAssignedRides()]);
      }
      scheduleAvailableRidePolling();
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
    const scrollPosition = window.scrollY;

    await Promise.all([loadAvailableRides(), loadAssignedRides()]);

    window.scrollTo({
      top: scrollPosition,
      behavior: 'instant'
    });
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


async function loadRides(isPolling = false) {
  if (!accessToken || !loggedInUser || loggedInUser.role !== 'passenger') {
    stopActiveRidePolling();
    return;
  }

  if (ridesRequestInFlight) {
    return;
  }

  ridesRequestInFlight = true;
  const requestGeneration = ++ridesRequestGeneration;
  const requestToken = accessToken;
  stopActiveRidePolling();
  if (!isPolling) {
    ridesLoading.classList.remove('d-none');
    ridesEmpty.classList.add('d-none');
    ridesList.replaceChildren();
  }
  activeRideSummary.classList.remove('d-none');
  if (trackedActiveRideId === undefined) {
    activeRideDetails.classList.add('d-none');
    activeRideStatus.classList.add('d-none');
    activeRideEmpty.classList.remove('d-none');
    activeRideEmpty.textContent = 'Loading active ride...';
  }

  try {
    const body = await protectedRequest('/api/rides');
    if (requestGeneration !== ridesRequestGeneration || requestToken !== accessToken) {
      return;
    }
    const rides = Array.isArray(body.data) ? body.data : [];
    updatePassengerRideStatusSnapshot(rides);
    renderRides(rides);
  } catch (error) {
    if (requestGeneration !== ridesRequestGeneration || requestToken !== accessToken) {
      return;
    }
    if (error.status !== 401) {
      activeRideEmpty.textContent = 'Unable to load active ride status.';
      setDashboardMessage(error.message, 'danger');
    }
  } finally {
    if (requestGeneration === ridesRequestGeneration) {
      ridesRequestInFlight = false;
      if (!isPolling) {
        ridesLoading.classList.add('d-none');
      }
      if (trackedActiveRideId !== undefined && !completedRideTimeout) {
        scheduleActiveRidePolling();
      }
    }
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
    window.sessionStorage.setItem(
      sessionStorageKey,
      JSON.stringify({
        token: body.token,
        user: {
          name: body.user.name,
          role: body.user.role
        }
      })
    );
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
    } else if (body.user.role === 'admin') {
      setPageMessage('Login successful. Your admin dashboard is ready.', 'success');
      await loadAdminAnalytics();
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

async function handleDriverRegistration(event) {
  event.preventDefault();
  if (!driverRegisterForm.checkValidity()) {
    driverRegisterForm.reportValidity();
    return;
  }

  setFormLoading(driverRegisterForm, true);
  setPageMessage('Creating your driver account...', 'info');

  const formData = new FormData(driverRegisterForm);
  try {
    const response = await fetch('/api/auth/register-driver', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: formData.get('name'),
        email: formData.get('email'),
        password: formData.get('password'),
        license_number: formData.get('license_number'),
        vehicle_model: formData.get('vehicle_model'),
        vehicle_number: formData.get('vehicle_number')
      })
    });
    const body = await readResponse(response);

    showFormResult(
      'driver-register-result',
      body.message || 'Driver registration successful.'
    );
    setPageMessage('Driver account created. You can now log in.', 'success');
    driverRegisterForm.reset();
  } catch (error) {
    showFormResult('driver-register-result', error.message, 'danger');
    setPageMessage(error.message, 'danger');
  } finally {
    setFormLoading(driverRegisterForm, false);
  }
}

function handleLogout() {
  clearSession();
  setPageMessage('You have been logged out.', 'info');
}

themeToggleButton.addEventListener('click', toggleTheme);
receiptPrintButton.addEventListener('click', () => window.print());
receiptCloseButton.addEventListener('click', () => receiptDialog.close());
healthButton.addEventListener('click', checkHealth);
loginForm.addEventListener('submit', handleLogin);
registerForm.addEventListener('submit', handleRegistration);
driverRegisterForm.addEventListener('submit', handleDriverRegistration);
logoutButton.addEventListener('click', handleLogout);
refreshRidesButton.addEventListener('click', loadRides);
refreshAdminAnalyticsButton.addEventListener('click', loadAdminAnalytics);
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

restoreSession();
checkHealth();
