// Scenario S18 logic: dew point (°C) and status bands.
// g = ln(RH/100) + (17.62*T)/(243.12+T)
// dewPoint = (243.12*g)/(17.62-g), rounded to 2 decimals

function calcDewPoint(T, RH) {
  if (typeof T !== 'number' || typeof RH !== 'number' || RH <= 0 || RH > 100) return null;
  const g = Math.log(RH / 100) + (17.62 * T) / (243.12 + T);
  const dp = (243.12 * g) / (17.62 - g);
  return Math.round(dp * 100) / 100;
}

// Status is chosen from the ROUNDED value
function calcStatus(dewPoint) {
  if (dewPoint === null) return 'INVALID';
  if (dewPoint < -5) return 'DRY';
  if (dewPoint < 3) return 'NORMAL';
  return 'CONDENSATION';
}

module.exports = { calcDewPoint, calcStatus };
