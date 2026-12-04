import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { App } from './App.jsx';
import { reversePlace } from '../services/api/geocodingApi.js';
import {
  getRoutePreferences,
  getWeatherSuggestion,
  saveRoutePreferences,
} from '../services/api/routePreferencesApi.js';
import {
  listRecentPlaces,
  listRouteFavorites,
  recordRecentPlaces,
} from '../services/api/routeHistoryApi.js';
import { getFastestRoute, getPreferredRouteComparison } from '../services/api/routesApi.js';
import { getCurrentWeather } from '../services/api/weatherApi.js';

// The guided assistant (PBI-22) inside the app: the API is simulated and the map is two buttons.
jest.mock('../services/api/geocodingApi.js', () => ({
  autocompletePlaces: jest.fn(),
  reversePlace: jest.fn(),
}));
jest.mock('../services/api/routesApi.js', () => ({
  getFastestRoute: jest.fn(),
  getPreferredRouteComparison: jest.fn(),
}));
jest.mock('../services/api/routeHistoryApi.js', () => ({
  listRecentPlaces: jest.fn(),
  listRouteFavorites: jest.fn(),
  recordRecentPlaces: jest.fn(),
  clearRecentPlaces: jest.fn(),
  addRouteFavorite: jest.fn(),
  removeRouteFavorite: jest.fn(),
}));
jest.mock('../services/api/routePreferencesApi.js', () => ({
  ...jest.requireActual('../services/api/routePreferencesApi.js'),
  getRoutePreferences: jest.fn(),
  getWeatherSuggestion: jest.fn(),
  saveRoutePreferences: jest.fn(),
}));
jest.mock('../services/api/weatherApi.js', () => ({ getCurrentWeather: jest.fn() }));
jest.mock('../features/weather/WeatherPanel.jsx', () => ({
  WeatherPanel: () => <section data-testid="weather-panel" />,
}));
jest.mock('../features/map/MapView.jsx', () => ({
  MapView: ({
    onSelectPoint,
    fastestRoute,
    shadedRoute,
    selectedRouteType,
    onOpenGuidedAssistant,
  }) => {
    let geometry = 'none';
    if (fastestRoute) geometry = JSON.stringify(fastestRoute.geometry.coordinates);
    if (selectedRouteType === 'shaded' && shadedRoute) {
      geometry = JSON.stringify(shadedRoute.geometry.coordinates);
    }
    return (
      <div data-testid="map-view">
        <button onClick={() => onSelectPoint({ lat: 41.65, lng: -0.89, source: 'map' })}>
          Tap Plaza
        </button>
        <button onClick={() => onSelectPoint({ lat: 41.635, lng: -0.894, source: 'map' })}>
          Tap Parque
        </button>
        <span data-testid="route-geometry">{geometry}</span>
        {/* As the real map: the assistant button is in the column of the map. */}
        {onOpenGuidedAssistant && (
          <button
            data-guided-open
            aria-label="Te ayudo paso a paso"
            onClick={onOpenGuidedAssistant}
          />
        )}
      </div>
    );
  },
}));

const SAVED = {
  sunShade: 'any',
  avoidWind: false,
  preferParks: false,
  extraMinutes: 10,
  byWeather: false,
};
const line = (coordinates, duration) => ({
  geometry: { type: 'LineString', coordinates },
  distance: 1000,
  duration,
  exposure: { status: 'available', shadePercentage: 30, sunPercentage: 70 },
});
const FASTEST = line(
  [
    [-0.89, 41.65],
    [-0.894, 41.635],
  ],
  900
);
const SUNNY = line(
  [
    [-0.89, 41.65],
    [-0.9, 41.64],
    [-0.894, 41.635],
  ],
  960
);
const COMPARISON = {
  status: 'selected',
  fastest: FASTEST,
  shaded: SUNNY,
  additionalDurationSeconds: 60,
};

const dialog = () => screen.getByRole('dialog', { name: 'Te ayudo paso a paso' });
const shownGeometry = () => screen.getByTestId('route-geometry').textContent;

async function answerUntilSummary(user) {
  await user.click(screen.getByRole('button', { name: 'Te ayudo paso a paso' }));
  await user.click(within(dialog()).getByRole('button', { name: 'Señalarlo en el mapa' }));
  await user.click(screen.getByText('Tap Plaza'));
  await within(dialog()).findByText('Plaza de España');
  await user.click(within(dialog()).getByRole('button', { name: 'Señalarlo en el mapa' }));
  await user.click(screen.getByText('Tap Parque'));
  await user.click(within(dialog()).getByRole('button', { name: /Al sol/ }));
  await user.click(within(dialog()).getByRole('button', { name: 'Me da igual' }));
  await user.click(within(dialog()).getByRole('button', { name: 'Me da igual' }));
  await user.click(within(dialog()).getByRole('button', { name: '5 min' }));
}

describe('App with the guided assistant (PBI-22)', () => {
  beforeEach(() => {
    getFastestRoute.mockReset().mockResolvedValue(FASTEST);
    getPreferredRouteComparison.mockReset().mockResolvedValue(COMPARISON);
    getRoutePreferences.mockReset().mockResolvedValue(SAVED);
    getWeatherSuggestion.mockReset().mockResolvedValue({
      status: 'unavailable',
      answers: null,
      message: 'Sin datos del tiempo.',
    });
    getCurrentWeather.mockReset().mockRejectedValue(new Error('Sin datos'));
    saveRoutePreferences.mockReset().mockImplementation(async (preferences) => preferences);
    listRecentPlaces.mockReset().mockResolvedValue([]);
    listRouteFavorites.mockReset().mockResolvedValue([]);
    recordRecentPlaces.mockReset().mockResolvedValue([]);
    reversePlace.mockReset().mockImplementation(async ({ lat }) => ({
      place: { label: lat > 41.64 ? 'Plaza de España' : 'Parque Grande' },
    }));
  });

  it('calculates the route of the answers with the real services and shows it', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });

    await answerUntilSummary(user);
    expect(dialog()).toHaveTextContent('Sales desdePlaza de España');
    expect(dialog()).toHaveTextContent('Vas aParque Grande');
    await user.click(within(dialog()).getByRole('button', { name: 'Buscar mi ruta' }));

    expect(getPreferredRouteComparison).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: expect.objectContaining({ lat: 41.65, lng: -0.89, label: 'Plaza de España' }),
        destination: expect.objectContaining({ lat: 41.635, label: 'Parque Grande' }),
        preferences: { sunShade: 'sun', avoidWind: false, preferParks: false, extraMinutes: 5 },
      }),
      expect.anything()
    );
    // «Tu ruta está lista» (#210), with the route of the answers on the map.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Tu ruta está lista' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '16 minutos andando' })).toHaveFocus();
    expect(screen.getByText('Solo 1 minuto más que el camino más rápido.')).toBeInTheDocument();
    expect(shownGeometry()).toBe(JSON.stringify(SUNNY.geometry.coordinates));
    // The answers are now the user's, saved in the account.
    expect(saveRoutePreferences).toHaveBeenLastCalledWith(
      expect.objectContaining({ sunShade: 'sun', extraMinutes: 5, byWeather: false }),
      expect.anything()
    );
  });

  it('goes back to the summary to change an answer, keeping the route on the map', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });
    await answerUntilSummary(user);
    await user.click(within(dialog()).getByRole('button', { name: 'Buscar mi ruta' }));
    await screen.findByRole('heading', { name: 'Tu ruta está lista' });

    await user.click(screen.getByRole('button', { name: 'Cambiar alguna respuesta' }));

    expect(dialog()).toHaveTextContent('Esto es lo que me has dicho:');
    expect(dialog()).toHaveTextContent('PrefieresIr al sol');
    expect(shownGeometry()).toBe(JSON.stringify(SUNNY.geometry.coordinates));
  });

  it('leaves the result for the panel with every detail, keeping the route', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });
    await answerUntilSummary(user);
    await user.click(within(dialog()).getByRole('button', { name: 'Buscar mi ruta' }));
    await screen.findByRole('heading', { name: 'Tu ruta está lista' });

    await user.click(screen.getByRole('button', { name: 'Ver más detalles' }));

    expect(screen.queryByRole('heading', { name: 'Tu ruta está lista' })).not.toBeInTheDocument();
    expect(shownGeometry()).toBe(JSON.stringify(SUNNY.geometry.coordinates));
    expect(screen.getByRole('button', { name: 'Ver detalle' })).toBeInTheDocument();
  });

  it('tries the suggested minutes from the result and keeps them in the summary', async () => {
    const user = userEvent.setup();
    getPreferredRouteComparison
      .mockResolvedValueOnce({
        status: 'no_better_alternative',
        fastest: FASTEST,
        shaded: null,
        strategy: { maximumExtraMinutes: 5 },
        explanation: { suggestion: { kind: 'more_minutes', minutes: 10 } },
      })
      .mockResolvedValueOnce(COMPARISON);
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });
    await answerUntilSummary(user);
    await user.click(within(dialog()).getByRole('button', { name: 'Buscar mi ruta' }));

    await user.click(await screen.findByRole('button', { name: 'Probar con +10 min' }));

    expect(
      await screen.findByText('Solo 1 minuto más que el camino más rápido.')
    ).toBeInTheDocument();
    expect(getPreferredRouteComparison).toHaveBeenLastCalledWith(
      expect.objectContaining({ preferences: expect.objectContaining({ extraMinutes: 10 }) }),
      expect.anything()
    );
    await user.click(screen.getByRole('button', { name: 'Cambiar alguna respuesta' }));
    expect(dialog()).toHaveTextContent('Andar másHasta 10 minutos');
  });

  it('keeps the route and the preferences there were when leaving', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });
    await user.click(screen.getByText('Tap Plaza'));
    await user.click(screen.getByText('Tap Parque'));
    await user.click(screen.getByRole('button', { name: 'Calcular ruta' }));
    await waitFor(() => expect(shownGeometry()).not.toBe('none'));
    const before = shownGeometry();
    saveRoutePreferences.mockClear();

    await answerUntilSummary(user);
    await user.click(within(dialog()).getByRole('button', { name: 'Salir del asistente' }));

    expect(shownGeometry()).toBe(before);
    // The route panel is back, with the focus on the button that opened the assistant.
    expect(screen.getByRole('button', { name: 'Te ayudo paso a paso' })).toHaveFocus();
    expect(getPreferredRouteComparison).not.toHaveBeenCalled();
    expect(saveRoutePreferences).not.toHaveBeenCalled();
  });

  it('says so on the summary when the route cannot be calculated, keeping the answers', async () => {
    const user = userEvent.setup();
    getPreferredRouteComparison.mockRejectedValue(new Error('OpenRouteService no responde.'));
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });

    await answerUntilSummary(user);
    await user.click(within(dialog()).getByRole('button', { name: 'Buscar mi ruta' }));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(
      'No he podido buscar la ruta ahora mismo.'
    );
    expect(dialog()).toHaveTextContent('PrefieresIr al sol');
    expect(within(dialog()).getByRole('button', { name: 'Buscar mi ruta' })).toBeEnabled();
  });

  it('hides the route panel while it is open', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('radio', { name: 'Me da igual', checked: true });
    await user.click(screen.getByText('Tap Plaza'));
    await user.click(screen.getByText('Tap Parque'));
    await user.click(screen.getByRole('button', { name: 'Calcular ruta' }));
    await screen.findByRole('button', { name: 'Iniciar ruta' });

    await user.click(screen.getByRole('button', { name: 'Te ayudo paso a paso' }));

    // The route panel would repeat its questions: the assistant is the only one.
    expect(screen.queryByRole('button', { name: 'Calcular ruta' })).not.toBeInTheDocument();
    // Nor is its button on the map while it is open.
    expect(screen.queryByRole('button', { name: 'Te ayudo paso a paso' })).not.toBeInTheDocument();
  });
});
