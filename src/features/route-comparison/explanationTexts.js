import { formatExtraDuration, formatRouteDuration } from '../routing/RouteSummary.jsx';
import { factorPercentage } from './comfortLevels.js';

/*
 * Why the chosen route suits the answers, in streets, parks and minutes (PBI-19, ADR-038), from the
 * `explanation` of the backend: one sentence for each answer given, with the streets where the route
 * gives more of it (««Tu ruta» va más a la sombra por el Paseo de Sagasta…», #224). No percentages:
 * they stay under «Ver detalle». When the backend could not name a street (no verifiable data), the
 * sentence only compares the two routes in words.
 */

const joined = (items) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`;
const available = (part) => part?.status === 'available';
const plural = (count, singular, pluralForm) => (count === 1 ? singular : pluralForm);
// Each sentence is { text, lead }: the lead is the part in bold, up to the streets.
const sentence = (lead, rest = '') => ({ lead, text: `${lead}${rest}` });

// The article of a street or park by its first word («el Paseo de Sagasta», «la Plaza del Pilar»);
// a name that does not start with one of these words goes without article.
const ARTICLES = {
  el: ['Paseo', 'Puente', 'Camino', 'Parque', 'Pasaje', 'Jardín', 'Barrio', 'Bulevar', 'Corredor'],
  la: [
    'Calle',
    'Avenida',
    'Plaza',
    'Ronda',
    'Vía',
    'Glorieta',
    'Travesía',
    'Carretera',
    'Pasarela',
  ],
};
function withArticle(name) {
  const first = name.split(' ')[0];
  const article = Object.keys(ARTICLES).find((key) => ARTICLES[key].includes(first));
  return article ? `${article} ${name}` : name;
}
// «por el», «a el» → «al»: the streets after a preposition.
const after = (preposition, names) =>
  `${preposition} ${joined(names.map(withArticle))}`
    .replace(/^a el /, 'al ')
    .replace(/^de el /, 'del ');
const streetNames = (streets) => streets.map((street) => street.street);

// The answers behind the comparison: those of the backend or, without them, read from the weights.
function answersOf(comparison) {
  if (comparison.preferences) return comparison.preferences;
  const weights = comparison.weights ?? {};
  let sunShade = 'any';
  if (weights.shade > 0) sunShade = 'shade';
  else if (weights.sun > 0) sunShade = 'sun';
  return { sunShade, avoidWind: weights.wind > 0, preferParks: weights.vegetation > 0 };
}

// The minutes, in bold up to the duration as before (««Tu ruta» tarda 16 min»…).
const TIME_LEAD_ENDS = [' por ', ' de ', ': ', ', '];
function timeLead(text) {
  const cut = Math.min(
    ...TIME_LEAD_ENDS.map((end) => text.indexOf(end)).filter((index) => index > 0),
    text.length
  );
  return sentence(text.slice(0, cut), text.slice(cut));
}

function timeReason(comparison, subject) {
  const { fastest, shaded } = comparison;
  const extra = comparison.additionalDurationSeconds;
  if (!(extra > 0)) {
    return `${subject} tarda lo mismo que la más rápida: ${formatRouteDuration(shaded.duration)}.`;
  }
  const minutes = formatRouteDuration(shaded.duration);
  // Rounded to minutes both may read the same: then only the difference is said.
  if (minutes === formatRouteDuration(fastest.duration)) {
    return `${subject} tarda casi lo mismo que la más rápida (${minutes}): solo ${formatExtraDuration(extra)} más.`;
  }
  return `${subject} tarda ${minutes}, ${formatExtraDuration(extra)} más que la más rápida (${formatRouteDuration(fastest.duration)}).`;
}

// The alternative has more of the factor than the fastest route (or less, for the wind).
function better(comparison, kind) {
  const alternative = factorPercentage(comparison.shaded, kind);
  const fastest = factorPercentage(comparison.fastest, kind);
  if (!Number.isFinite(alternative) || !Number.isFinite(fastest)) return false;
  return kind === 'wind'
    ? Math.round(alternative) < Math.round(fastest)
    : Math.round(alternative) > Math.round(fastest);
}

function sunShadeReason(comparison, kind, subject) {
  const part = comparison.explanation?.sunShade;
  const where = kind === 'shade' ? 'a la sombra' : 'al sol';
  const opposite = kind === 'shade' ? 'al sol' : 'a la sombra';
  if (available(part) && part.streets?.length) {
    const instead = part.instead
      ? `, en vez de ${after('por', [part.instead.street])}, que va ${opposite}`
      : '';
    return sentence(
      `${subject} va más ${where}`,
      ` ${after('por', streetNames(part.streets))}${instead}.`
    );
  }
  return better(comparison, kind)
    ? sentence(`${subject} va más ${where} que la más rápida.`)
    : null;
}

function windReason(comparison, subject) {
  const part = comparison.explanation?.wind;
  if (available(part) && (part.via?.length || part.avoided?.length)) {
    const avoided = part.avoided?.length ? after('de', streetNames(part.avoided)) : '';
    if (!part.via?.length) return sentence(`${subject} evita el viento de cara`, ` ${avoided}.`);
    const andAvoids = avoided ? ` y evita el viento de cara ${avoided}` : '';
    return sentence(
      `${subject} va más resguardada del viento`,
      ` ${after('por', streetNames(part.via))}${andAvoids}.`
    );
  }
  return better(comparison, 'wind')
    ? sentence(`${subject} tiene menos viento de cara que la más rápida.`)
    : null;
}

// The parks along the route: «junto al Parque Pignatelli, y 2 zonas verdes más».
function nearParks({ named, moreNamedCount, unnamedCount }) {
  const others = moreNamedCount + unnamedCount;
  if (!named.length) {
    return others ? `junto a ${others} ${plural(others, 'zona verde', 'zonas verdes')}` : '';
  }
  const more = others ? `, y ${others} ${plural(others, 'zona verde', 'zonas verdes')} más` : '';
  return `${after('junto a', named).replace(/^junto a el /, 'junto al ')}${more}`;
}

function parksReason(comparison, subject) {
  const part = comparison.explanation?.parks;
  if (available(part)) {
    const near = nearParks({ named: [], moreNamedCount: 0, unnamedCount: 0, ...part });
    if (part.streets?.length) {
      return sentence(
        `${subject} pasa por más zonas verdes`,
        ` ${after('por', streetNames(part.streets))}${near ? `, ${near}` : ''}.`
      );
    }
    if (near) return sentence(`${subject} pasa`, ` ${near}.`);
  }
  return better(comparison, 'green')
    ? sentence(`${subject} pasa más junto a árboles y parques que la más rápida.`)
    : null;
}

// The words that go in bold at the start of each reason, as in the sketches (««Tu ruta» va más a la
// sombra»…): up to the street names, or the whole sentence if it has none.
function withLeads(reasons) {
  return reasons.map(({ text, ...rest }) => ({
    ...rest,
    text: text.text,
    lead: text.lead,
    rest: text.text.slice(text.lead.length),
  }));
}

/**
 * The reasons of a comparison with a chosen route, the time first: [{ key, text, asked }]. «asked»
 * marks the reasons of the answers the user gave.
 */
export function explanationReasons(comparison, subject) {
  if (comparison?.status !== 'selected' || !comparison.shaded) return [];
  const answers = answersOf(comparison);
  return withLeads(
    [
      { key: 'time', text: timeLead(timeReason(comparison, subject)), asked: false },
      answers.sunShade !== 'any' && {
        key: 'sunShade',
        text: sunShadeReason(comparison, answers.sunShade, subject),
        asked: true,
      },
      answers.avoidWind && { key: 'wind', text: windReason(comparison, subject), asked: true },
      answers.preferParks && { key: 'parks', text: parksReason(comparison, subject), asked: true },
    ].filter((reason) => reason && reason.text)
  );
}

/**
 * What the user asked for, to say what no route improves: «con más sombra», «con más sol y menos
 * viento de cara»… or, without answers, «mejor para lo que has pedido».
 */
export function askedImprovement(comparison) {
  const answers = answersOf(comparison ?? {});
  const parts = [
    answers.sunShade === 'shade' && 'más sombra',
    answers.sunShade === 'sun' && 'más sol',
    answers.avoidWind && 'menos viento de cara',
    answers.preferParks && 'más zonas verdes',
  ].filter(Boolean);
  return parts.length ? `con ${joined(parts)}` : 'mejor para lo que has pedido';
}

/** The change to try when there is no better route (PBI-19), or null. */
export function suggestionText(suggestion) {
  switch (suggestion?.kind) {
    case 'more_minutes':
      return `Prueba con +${suggestion.minutes} min.`;
    case 'too_long':
      return 'Ni con +15 min hay un camino mejor: prueba con otra preferencia.';
    case 'other_time':
      return 'Prueba con otra hora del día, con el sol más alto.';
    case 'without_sun_shade':
      return 'Aquí faltan datos de sombra: prueba sin «Sombra» ni «Sol».';
    case 'other_preference':
      return 'Prueba con otra preferencia, por ejemplo «Por parques» o «Evitar el viento».';
    default:
      return null;
  }
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Which wind the route used, when wind was asked: the forecast of that moment, the current one for a
 * route of now, or the current one because there is no forecast for that day (past days, more than
 * 15 days ahead). Nothing for a wind given in the request.
 */
export function windNote(comparison) {
  if (!answersOf(comparison).avoidWind) return null;
  const { wind } = comparison;
  if (wind?.source === 'forecast' && typeof wind.time === 'string') {
    const [date, hour] = wind.time.split('T');
    const [, month, day] = date.split('-').map(Number);
    const speed = Math.round(wind.speedKmh);
    return `Viento previsto para el ${day} ${MONTHS[month - 1]} a las ${hour}: ${speed} km/h.`;
  }
  if (wind?.forecastUnavailable) {
    return 'No hay previsión del viento para ese día: se ha usado el viento de ahora.';
  }
  if (wind?.source === 'open-meteo' && Number.isFinite(wind.speedKmh)) {
    return `Viento de ahora: ${Math.round(wind.speedKmh)} km/h.`;
  }
  return null;
}
