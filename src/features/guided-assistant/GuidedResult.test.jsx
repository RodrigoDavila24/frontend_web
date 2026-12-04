import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { GuidedResult } from './GuidedResult.jsx';

const route = (duration, sunPercentage, greenPercentage) => ({
  geometry: { type: 'LineString', coordinates: [] },
  distance: 1400,
  duration,
  exposure: { status: 'available', sunPercentage, shadePercentage: 100 - sunPercentage },
  vegetation: { status: 'available', greenPercentage },
});
const FASTEST = route(990, 14, 42);
const SUNNY = route(1056, 40, 54);
const SUN_AND_PARKS = { sunShade: 'sun', avoidWind: false, preferParks: true, extraMinutes: 5 };

const SELECTED = {
  status: 'selected',
  fastest: FASTEST,
  shaded: SUNNY,
  additionalDurationSeconds: 66,
  preferences: SUN_AND_PARKS,
  explanation: {
    sunShade: { status: 'unavailable' },
    parks: {
      status: 'available',
      named: ['Parque del Tío Jorge'],
      moreNamedCount: 0,
      unnamedCount: 2,
    },
  },
};

function renderResult(props = {}) {
  const handlers = {
    onStart: jest.fn(),
    onChangeAnswers: jest.fn(),
    onTrySuggestion: jest.fn(),
    onShowDetails: jest.fn(),
    onClose: jest.fn(),
  };
  render(<GuidedResult comparison={SELECTED} {...handlers} {...props} />);
  return handlers;
}

describe('GuidedResult (PBI-22)', () => {
  it('says the minutes, the extra time and why, with the verified sentences of PBI-19', () => {
    renderResult();

    expect(screen.getByRole('heading', { name: 'Tu ruta está lista' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '18 minutos andando' })).toBeInTheDocument();
    expect(screen.getByText('Solo 2 minutos más que el camino más rápido.')).toBeInTheDocument();
    const reasons = screen.getByRole('list', { name: 'Por qué es tu ruta' });
    expect(reasons).toHaveTextContent('«Tu ruta» va más al sol que la más rápida.');
    expect(reasons).toHaveTextContent(
      '«Tu ruta» pasa junto al Parque del Tío Jorge, y 2 zonas verdes más.'
    );
  });

  it('says less than a minute, or the same time, without inventing minutes', () => {
    const { rerender } = render(
      <GuidedResult comparison={{ ...SELECTED, additionalDurationSeconds: 25 }} />
    );
    expect(
      screen.getByText('Menos de un minuto más que el camino más rápido.')
    ).toBeInTheDocument();

    rerender(<GuidedResult comparison={{ ...SELECTED, additionalDurationSeconds: 0 }} />);
    expect(screen.getByText('Tarda lo mismo que el camino más rápido.')).toBeInTheDocument();
  });

  it('explains that there is no better route and offers more minutes', async () => {
    const user = userEvent.setup();
    const { onTrySuggestion } = renderResult({
      comparison: {
        status: 'no_better_alternative',
        fastest: FASTEST,
        shaded: null,
        preferences: SUN_AND_PARKS,
        strategy: { maximumExtraMinutes: 5 },
        explanation: { suggestion: { kind: 'more_minutes', minutes: 10 } },
      },
    });

    expect(screen.getByRole('heading', { name: '17 minutos andando' })).toBeInTheDocument();
    expect(screen.getByText('Es el camino más rápido.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Entre las rutas comparadas, ninguna ofrece un camino con más sol y más zonas verdes con hasta 5 min extra.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Por qué es tu ruta' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Probar con +10 min' }));
    expect(onTrySuggestion).toHaveBeenCalledWith(10);
  });

  it('gives other suggestions in words', () => {
    renderResult({
      comparison: {
        status: 'over_extra_time',
        fastest: FASTEST,
        shaded: null,
        preferences: SUN_AND_PARKS,
        strategy: { maximumExtraMinutes: 15 },
        explanation: { suggestion: { kind: 'too_long' } },
      },
    });

    expect(
      screen.getByText('Ni con +15 min hay un camino mejor: prueba con otra preferencia.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Probar con/ })).not.toBeInTheDocument();
  });

  it('with every answer indifferent, it is the fastest route and nothing else is looked for', () => {
    renderResult({
      comparison: { status: 'fastest_only', fastest: FASTEST, shaded: null, preferences: {} },
    });

    expect(screen.getByText('Es el camino más rápido.')).toBeInTheDocument();
    expect(
      screen.getByText('Con tus preferencias no hace falta desviarse: esta es la ruta más rápida.')
    ).toBeInTheDocument();
  });

  it('starts walking, changes an answer, shows the details or leaves', async () => {
    const user = userEvent.setup();
    const handlers = renderResult();

    await user.click(screen.getByRole('button', { name: 'Empezar a caminar' }));
    await user.click(screen.getByRole('button', { name: 'Cambiar alguna respuesta' }));
    await user.click(screen.getByRole('button', { name: 'Ver más detalles' }));
    await user.click(screen.getByRole('button', { name: 'Salir' }));

    expect(handlers.onStart).toHaveBeenCalledTimes(1);
    expect(handlers.onChangeAnswers).toHaveBeenCalledTimes(1);
    expect(handlers.onShowDetails).toHaveBeenCalledTimes(1);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('says it is looking for the route, and the error if it fails', () => {
    const { rerender } = render(<GuidedResult comparison={SELECTED} isSearching />);
    expect(screen.getByText('Buscando tu ruta…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Empezar a caminar' })).not.toBeInTheDocument();

    rerender(<GuidedResult comparison={null} errorMessage="OpenRouteService no responde." />);
    expect(screen.getByRole('alert')).toHaveTextContent('OpenRouteService no responde.');
    expect(screen.getByRole('button', { name: 'Cambiar alguna respuesta' })).toBeInTheDocument();
  });
});
