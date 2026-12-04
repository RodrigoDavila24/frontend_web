import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { GuidedTour, TOUR_STEPS } from './GuidedTour.jsx';

const stepIndex = (id) => TOUR_STEPS.findIndex((step) => step.id === id);
const renderStep = (id, handlers = {}) =>
  render(
    <GuidedTour
      step={stepIndex(id)}
      onNext={jest.fn()}
      onPrevious={jest.fn()}
      onSkip={jest.fn()}
      {...handlers}
    />
  );

describe('GuidedTour', () => {
  it('shows the accessible steps with navigation and skip actions', async () => {
    const user = userEvent.setup();
    const next = jest.fn();
    const skip = jest.fn();
    renderStep('points', { onNext: next, onSkip: skip });
    expect(TOUR_STEPS.map((step) => step.id)).toEqual([
      'points',
      'guided-assistant',
      'preferences',
      'weather-today',
      'extra-time',
      'compare',
      'map-3d',
      'map-wind',
      'start-navigation',
      'current-weather',
      'favorites',
      'repeat',
    ]);
    expect(screen.getByRole('dialog', { name: 'Origen y destino' })).toHaveAttribute(
      'aria-modal',
      'true'
    );
    expect(screen.getByText('Paso 1 de 12')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(next).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Saltar tutorial' }));
    expect(skip).toHaveBeenCalledTimes(1);
  });

  it('can skip with Escape', async () => {
    const user = userEvent.setup();
    const skip = jest.fn();
    renderStep('preferences', { onSkip: skip });
    await user.keyboard('{Escape}');
    expect(skip).toHaveBeenCalledTimes(1);
  });

  it('presents the guided assistant (PBI-22) right after the points, pointing at its button', () => {
    renderStep('guided-assistant');
    expect(screen.getByRole('dialog', { name: '¿Prefieres que te guíe?' })).toHaveTextContent(
      'Toca este botón (el bocadillo)'
    );
    expect(screen.getByText('Paso 2 de 12')).toBeInTheDocument();
    expect(TOUR_STEPS[stepIndex('guided-assistant')].target).toBe('[data-tour="guided-assistant"]');
  });

  it('explains the 3D view and the wind button of the map after the comparison', () => {
    renderStep('map-3d');
    expect(screen.getByRole('dialog', { name: 'Sol y sombras en 3D' })).toHaveTextContent(
      'Pulsa «3D» para ver los edificios'
    );
    expect(TOUR_STEPS[stepIndex('map-3d')].target).toBe('[data-tour="map-3d"]');

    // The wind button only exists with a route of «Evitar el viento»: else, the place under «3D».
    const wind = TOUR_STEPS[stepIndex('map-wind')];
    expect(wind.title).toBe('Tu ruta y el viento');
    expect(wind.text).toContain('aparece este botón debajo de «3D»');
    expect(wind.target).toBe('[data-tour="map-wind"]');
    expect(wind.fallback).toBe('[data-tour="map-3d"]');
    expect(stepIndex('map-wind')).toBe(stepIndex('map-3d') + 1);
  });

  it('explains «Según el tiempo de hoy» on its own step', () => {
    renderStep('weather-today');
    expect(screen.getByRole('dialog', { name: 'Según el tiempo de hoy' })).toBeInTheDocument();
    expect(TOUR_STEPS[stepIndex('weather-today')].target).toBe('[data-tour="weather-today"]');
  });

  it('simulates the comparison, and the example routes can be chosen', async () => {
    const user = userEvent.setup();
    renderStep('compare');
    const dialog = screen.getByRole('dialog', { name: 'Calcula y compara' });
    // The real result of PBI-19 with example routes: title, reasons, cards and «Ver detalle».
    expect(within(dialog).getByRole('heading', { name: 'Tu ruta · 16 min' })).toBeInTheDocument();
    expect(within(dialog).getByText(/las cifras no son de una ruta real/)).toBeInTheDocument();
    expect(within(dialog).getByRole('list', { name: 'Por qué esta ruta' })).toHaveTextContent(
      '«Tu ruta» va más a la sombra por la Calle Alfonso I'
    );
    const fastest = within(dialog).getByRole('button', { name: /^Más rápida/ });
    expect(fastest).toHaveAttribute('aria-pressed', 'false');
    await user.click(fastest);
    expect(fastest).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Ver detalle' }));
    expect(within(dialog).getByRole('table')).toBeInTheDocument();
  });

  it('points at the profile for the favourites and to repeat the tutorial, which ends the tour', () => {
    const { unmount } = renderStep('favorites');
    expect(screen.getByRole('dialog', { name: 'Tus favoritos' })).toBeInTheDocument();
    expect(TOUR_STEPS[stepIndex('favorites')].target).toBe('.user-menu-item-favorites');
    expect(TOUR_STEPS[stepIndex('repeat')].target).toBe('.user-menu-item-tutorial');

    unmount();
    renderStep('repeat');
    expect(screen.getByRole('dialog', { name: 'Vuelve a verlo cuando quieras' })).toHaveTextContent(
      'Ver tutorial'
    );
    expect(screen.getByRole('button', { name: 'Terminar' })).toBeInTheDocument();
  });

  it('includes the weather details in the step of the current weather', () => {
    const step = TOUR_STEPS[stepIndex('current-weather')];
    expect(step.target).toBe('[data-tour="current-weather"]');
    expect(step.include).toBe('.weather-details:not([hidden])');
  });
});
