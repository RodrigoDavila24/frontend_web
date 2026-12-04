import { useCallback, useEffect, useRef, useState } from 'react';

import { AppShell } from '../components/layout/AppShell.jsx';
import { MapView } from '../features/map/MapView.jsx';
import { isInsideZaragoza, OUTSIDE_ZARAGOZA_MESSAGE } from '../features/map/zaragozaArea.js';
import { GuidedAssistant } from '../features/guided-assistant/GuidedAssistant.jsx';
import { useGuidedAssistant } from '../features/guided-assistant/useGuidedAssistant.js';
import { RouteResult } from '../features/route-comparison/RouteResult.jsx';
import { RoutePreferences } from '../features/route-preferences/RoutePreferences.jsx';
import { hasPreference } from '../features/route-preferences/preferenceTexts.js';
import { useRoutePreferences } from '../features/route-preferences/useRoutePreferences.js';
import { NavigationPanel } from '../features/routing/NavigationPanel.jsx';
import { useRouteNavigation } from '../features/routing/useRouteNavigation.js';
import { getZaragozaDateTime } from '../features/routing/zaragozaDateTime.js';
import { useRoutePlanner } from '../features/routing/useRoutePlanner.js';
import { RouteSearchPanel } from '../features/route-search/RouteSearchPanel.jsx';
import { useDeviceLocation } from '../features/route-search/useDeviceLocation.js';
import { FavoritesDialog } from '../features/route-history/RouteHistory.jsx';
import { useRouteHistory } from '../features/route-history/useRouteHistory.js';
import { useRoutePoints } from '../features/route-search/useRoutePoints.js';
import { WeatherPanel } from '../features/weather/WeatherPanel.jsx';
import { GuidedTour, TOUR_STEPS } from '../features/tutorial/GuidedTour.jsx';
import { reversePlace } from '../services/api/geocodingApi.js';

const ignoreMapPoint = () => {};
// The route chosen with the preferences (or the weather) is "Tu ruta", as in the sketches of the
// team (Mejoras_S4); the other one is "La más rápida".
const ALTERNATIVE_LABEL = 'Tu ruta';
const GUIDED_ROUTE_ERROR_MESSAGE =
  'No he podido buscar la ruta ahora mismo. Vuelve a intentarlo o cambia alguna respuesta.';

// What a route is calculated with: the answers and the minutes, without «Según el tiempo de hoy».
function answersAndMinutes({ sunShade, avoidWind, preferParks, extraMinutes }) {
  return { sunShade, avoidWind, preferParks, extraMinutes };
}

function getStepGeometry(route, stepIndex) {
  const [start, end] = route.steps[stepIndex].wayPoints;
  return { type: 'LineString', coordinates: route.geometry.coordinates.slice(start, end + 1) };
}

export function App({ userMenu = null, user = null, onSaveTutorialStatus = null }) {
  const routePoints = useRoutePoints();
  const routePlanner = useRoutePlanner();
  const routePreferences = useRoutePreferences();
  const { preferences } = routePreferences;
  const routeHistory = useRouteHistory();
  // The guided assistant (PBI-22): its answers are a draft until «Buscar mi ruta».
  const guided = useGuidedAssistant();
  const [isGuidedSearching, setIsGuidedSearching] = useState(false);
  // Which of the two calculated routes is shown: the fastest one or the one chosen with the weights.
  const [shownRoute, setShownRoute] = useState('shaded');
  const [solarDateTime, setSolarDateTime] = useState(getZaragozaDateTime);
  const [selectedStep, setSelectedStep] = useState(null);
  const [tourStep, setTourStep] = useState(null);
  const [isFavoritesOpen, setIsFavoritesOpen] = useState(false);
  const [tourError, setTourError] = useState('');
  const [isSavingTutorial, setIsSavingTutorial] = useState(false);
  const autoStartedTour = useRef(false);
  const previousFocus = useRef(null);

  const openTutorial = useCallback(() => {
    previousFocus.current = document.activeElement;
    setTourError('');
    setTourStep(0);
  }, []);

  useEffect(() => {
    if (user && user.tutorialStatus == null && !autoStartedTour.current) {
      autoStartedTour.current = true;
      openTutorial();
    }
  }, [user, openTutorial]);

  useEffect(() => {
    function listen() {
      openTutorial();
    }
    window.addEventListener('weathermapz:open-tour', listen);
    return () => window.removeEventListener('weathermapz:open-tour', listen);
  }, [openTutorial]);

  useEffect(() => {
    function listen() {
      setIsFavoritesOpen(true);
    }
    window.addEventListener('weathermapz:open-favorites', listen);
    return () => window.removeEventListener('weathermapz:open-favorites', listen);
  }, []);

  // The weather details open on their step of the tour and close on the others; the profile menu
  // opens on the steps about the favourites and «Ver tutorial», and closes when the tour ends.
  useEffect(() => {
    const id = tourStep === null ? null : TOUR_STEPS[tourStep].id;
    if (id !== null) {
      const event = id === 'current-weather' ? 'open' : 'close';
      window.dispatchEvent(new window.Event(`weathermapz:${event}-weather`));
    }
    window.dispatchEvent(
      new window.CustomEvent('weathermapz:tour-user-menu', {
        detail: { open: id === 'favorites' || id === 'repeat' },
      })
    );
  }, [tourStep]);

  async function finishTutorial(status) {
    setTourError('');
    setIsSavingTutorial(true);
    try {
      await onSaveTutorialStatus?.(status);
      setTourStep(null);
      window.setTimeout(() => previousFocus.current?.focus?.(), 0);
    } catch (error) {
      setTourError(error.message || 'Error de conexión');
    } finally {
      setIsSavingTutorial(false);
    }
  }

  async function nextTutorialStep() {
    if (tourStep === TOUR_STEPS.length - 1) {
      await finishTutorial('completed');
      return true;
    }
    setTourStep((current) => current + 1);
    return false;
  }
  const geolocation = useDeviceLocation({
    onLocated: (pointType, point) => {
      routePlanner.clearRoutes();
      routePoints.setPoint(pointType, point);
    },
    validatePoint: (point) => (isInsideZaragoza(point) ? null : OUTSIDE_ZARAGOZA_MESSAGE),
  });
  function withSelectionUpdated(action) {
    return (...args) => {
      geolocation.clearGeolocationMessage();
      routePlanner.clearRoutes();
      action(...args);
    };
  }

  // The answers decide how "Calcular ruta" works and whether a date is asked for: with every answer
  // indifferent only the fastest route is calculated (PBI-18).
  const routeType = hasPreference(preferences) ? 'shaded' : 'fastest';
  // Shade and sun depend on the date and time, and so does the wind: for another moment of the next
  // 16 days the backend uses the forecast wind. «Según el tiempo de hoy» is the weather of now.
  const asksSolarDateTime =
    !routePreferences.byWeather &&
    routeType === 'shaded' &&
    (preferences.sunShade !== 'any' || preferences.avoidWind);
  const alternativeLabel = ALTERNATIVE_LABEL;
  const selectedRouteType =
    routeType === 'shaded' && shownRoute === 'shaded' && routePlanner.shaded ? 'shaded' : 'fastest';
  const activeRoute = selectedRouteType === 'shaded' ? routePlanner.shaded : routePlanner.fastest;
  // The selected step belongs to one route: with another route (or none) nothing is selected.
  const selectedStepIndex = selectedStep?.route === activeRoute ? selectedStep.index : null;
  const selectedStepGeometry =
    selectedStepIndex === null ? null : getStepGeometry(activeRoute, selectedStepIndex);
  const navigation = useRouteNavigation(activeRoute);

  // A new answer means another route: the calculated ones go away. Shade, sun or the wind chosen by
  // hand also turn «Según el tiempo de hoy» off (useRoutePreferences).
  function changePreferences(changes) {
    routePlanner.clearRoutes();
    setShownRoute('shaded');
    routePreferences.change(changes);
  }

  function toggleWeather() {
    routePlanner.clearRoutes();
    setShownRoute('shaded');
    routePreferences.toggleWeather();
  }

  // The places of a route that is calculated go to the recent places (#180); a failed one does not.
  async function calculateRoute(
    origin,
    destination,
    dateTime = solarDateTime,
    answers = preferences
  ) {
    setShownRoute('shaded');
    const result = await routePlanner.calculateRoute(origin, destination, {
      routeType: hasPreference(answers) ? 'shaded' : 'fastest',
      preferences: answersAndMinutes(answers),
      ...dateTime,
    });
    if (result) routeHistory.recordPlaces([origin, destination]);
    return result;
  }

  // A tap on the map while the guided assistant asks for a place is its answer. The point works with
  // its coordinates at once; its name replaces them when it arrives, as in the panel.
  async function answerGuidedFromMap(point) {
    const { step } = guided;
    const mapPoint = { lat: point.lat, lng: point.lng, source: 'map' };
    guided.answer(mapPoint);
    try {
      const { place } = await reversePlace(mapPoint);
      if (place?.label) guided.nameAnswer(step, mapPoint, place.label);
    } catch {
      // Keeps the coordinates.
    }
  }

  // «Buscar mi ruta»: the answers become the points and the preferences of the app, and the route is
  // calculated now with the same services as from the panel; then «Tu ruta está lista» (#210). If it
  // fails, the assistant says so on its summary and the answers stay.
  async function confirmGuided() {
    const { origin, destination, preferences: answers } = guided.request(preferences.extraMinutes);
    geolocation.clearGeolocationMessage();
    routePlanner.clearRoutes();
    if (!routePoints.setTrip(origin, destination)) return;
    const applied = routePreferences.change(answers);
    const now = getZaragozaDateTime();
    setSolarDateTime(now);
    setIsGuidedSearching(true);
    const result = await calculateRoute(origin, destination, now, applied);
    setIsGuidedSearching(false);
    if (result) guided.showResult();
    else guided.fail(GUIDED_ROUTE_ERROR_MESSAGE);
  }

  // «Probar con +N min» (PBI-19): the suggested minutes become the user's and the route is calculated
  // again with them.
  function trySuggestion(minutes) {
    const answers = routePreferences.change({ extraMinutes: minutes });
    calculateRoute(routePoints.origin, routePoints.destination, solarDateTime, answers);
  }

  // «Probar con +N min» from the result of the assistant: the same as from the panel (PBI-19), and the
  // summary of the assistant keeps the new minutes.
  function tryGuidedSuggestion(minutes) {
    guided.setAnswer('extraMinutes', minutes);
    trySuggestion(minutes);
  }

  // «Empezar a caminar»: the GPS navigation of the route on the map (PBI-16), without the assistant.
  function startGuidedRoute() {
    guided.close();
    navigation.start();
  }

  // A favourite trip is calculated again for now, with the route type chosen.
  function repeatTrip({ origin, destination }) {
    geolocation.clearGeolocationMessage();
    routePlanner.clearRoutes();
    if (!routePoints.setTrip(origin, destination)) return;
    const now = getZaragozaDateTime();
    setSolarDateTime(now);
    calculateRoute(origin, destination, now);
  }

  function updateSolarDateTime(field, value) {
    routePlanner.clearRoutes();
    setSolarDateTime((current) => ({ ...current, [field]: value }));
  }

  return (
    <AppShell
      userMenu={userMenu}
      weather={<WeatherPanel />}
      overlay={
        <>
          <GuidedAssistant
            assistant={guided}
            recentPlaces={routeHistory.places}
            onConfirm={confirmGuided}
            isConfirming={isGuidedSearching || routePlanner.status === 'loading'}
            result={
              routePlanner.comparison ??
              (routePlanner.fastest && {
                status: 'fastest_only',
                fastest: routePlanner.fastest,
                shaded: null,
                preferences: answersAndMinutes(preferences),
              })
            }
            resultError={routePlanner.errorMessage}
            onStart={startGuidedRoute}
            onTrySuggestion={tryGuidedSuggestion}
            onShowDetails={guided.close}
          />
          {tourStep !== null && (
            <GuidedTour
              step={tourStep}
              onPrevious={() => setTourStep((step) => Math.max(0, step - 1))}
              onNext={nextTutorialStep}
              onSkip={() => finishTutorial('skipped')}
              saving={isSavingTutorial}
              error={tourError}
            />
          )}
          {isFavoritesOpen && (
            <FavoritesDialog
              history={routeHistory}
              currentTrip={
                routePoints.origin && routePoints.destination
                  ? { origin: routePoints.origin, destination: routePoints.destination }
                  : null
              }
              onSelectTrip={repeatTrip}
              onClose={() => setIsFavoritesOpen(false)}
            />
          )}
        </>
      }
      map={
        <MapView
          activePoint={routePoints.activePoint}
          destination={routePoints.destination}
          focusPoint={routePoints.lastSelectedPoint}
          // While walking a route, a tap on the map must not change it.
          onSelectPoint={
            // While walking a route a tap does nothing; while the guided assistant asks for a place,
            // the tap is its answer.
            (navigation.isActive && ignoreMapPoint) ||
            (guided.isPickingOnMap && answerGuidedFromMap) ||
            withSelectionUpdated(routePoints.selectPoint)
          }
          origin={routePoints.origin}
          fastestRoute={routePlanner.fastest}
          shadedRoute={routePlanner.shaded}
          showWind={routePlanner.comparison?.weights?.wind > 0}
          alternativeLabel={alternativeLabel}
          selectedRouteType={selectedRouteType}
          selectedStepGeometry={navigation.isActive ? null : selectedStepGeometry}
          navigationPosition={navigation.position}
          followNavigation={navigation.followsPosition}
          onNavigationDrag={navigation.pauseFollowing}
          solarDate={solarDateTime.date}
          solarTime={solarDateTime.time}
          // Not while walking a route nor with the assistant already open, as with the route panel.
          onOpenGuidedAssistant={navigation.isActive || guided.isOpen ? null : guided.open}
        />
      }
      sidebar={
        // While the guided assistant is open it is the only panel: the route panel would repeat its
        // result behind it (and a screen reader would read both), and hidden it leaves more map to
        // point at a place.
        !guided.isOpen &&
        (navigation.isActive ? (
          <NavigationPanel
            progress={navigation.progress}
            signalLost={navigation.signalLost}
            onStop={navigation.stop}
            onRecenter={navigation.canRecenter ? navigation.resumeFollowing : null}
          />
        ) : (
          <>
            <RouteSearchPanel
              activePoint={routePoints.activePoint}
              destination={routePoints.destination}
              geolocation={geolocation.geolocation}
              onClearGeolocationMessage={geolocation.clearGeolocationMessage}
              onCalculateRoute={() => calculateRoute(routePoints.origin, routePoints.destination)}
              originInput={routePoints.originInput}
              destinationInput={routePoints.destinationInput}
              onEditPoint={withSelectionUpdated(routePoints.editPoint)}
              onClearPoint={withSelectionUpdated(routePoints.clearPoint)}
              onRequestCurrentLocation={geolocation.requestCurrentLocation}
              onResetPoints={withSelectionUpdated(routePoints.resetPoints)}
              onSetActivePoint={routePoints.setActivePoint}
              onSetPoint={withSelectionUpdated(routePoints.setPoint)}
              origin={routePoints.origin}
              pointErrorMessage={routePoints.pointError}
              guidedTourActive={tourStep !== null}
              routeCalculation={{ ...routePlanner, activeRoute }}
              selectedStepIndex={selectedStepIndex}
              onSelectStep={(index) => setSelectedStep({ route: activeRoute, index })}
              onStartNavigation={navigation.start}
              navigationError={navigation.errorMessage}
              routeType={routeType}
              asksSolarDateTime={asksSolarDateTime}
              alternativeLabel={alternativeLabel}
              recentPlaces={routeHistory.places}
              preferences={
                <RoutePreferences
                  preferences={preferences}
                  byWeather={routePreferences.byWeather}
                  weather={routePreferences.weather}
                  // With a route the questions are the dropdown «Cambiar preferencias» of the
                  // result, always in full.
                  isCompact={false}
                  showExtraTimeForTour={TOUR_STEPS[tourStep]?.id === 'extra-time'}
                  loadFailed={routePreferences.loadFailed}
                  saveError={routePreferences.saveError}
                  onChange={changePreferences}
                  onToggleWeather={toggleWeather}
                />
              }
              solarDate={solarDateTime.date}
              solarTime={solarDateTime.time}
              onSolarDateChange={(value) => updateSolarDateTime('date', value)}
              onSolarTimeChange={(value) => updateSolarDateTime('time', value)}
              renderComparison={(sections) =>
                routePlanner.comparison || routePlanner.fastest ? (
                  <RouteResult
                    {...sections}
                    // Only the fastest route (every answer indifferent): the same result, alone.
                    comparison={
                      routePlanner.comparison ?? {
                        status: 'fastest_only',
                        fastest: routePlanner.fastest,
                        shaded: null,
                        preferences: answersAndMinutes(preferences),
                      }
                    }
                    selectedRouteType={selectedRouteType}
                    alternativeLabel={alternativeLabel}
                    onSelectRoute={setShownRoute}
                    onTrySuggestion={trySuggestion}
                  />
                ) : null
              }
            />
          </>
        ))
      }
    />
  );
}
