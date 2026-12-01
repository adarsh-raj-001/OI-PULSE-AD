// Chart helpers for the ATM combined-premium candlestick chart.
// Every price comes from the current Dhan option-chain/live snapshot. The
// Call premium is positive and Put premium is negative. The candle value is
// their signed sum, preserving the directional convention requested by the
// dashboard while retaining the raw Dhan Put price for auditability.
const finite = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function sortedStrikes(strikes) {
  return Object.keys(strikes || {})
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

function nearestStrike(strikes, price) {
  const numericPrice = finite(price);
  if (numericPrice === null || !strikes.length) return null;
  return strikes.reduce((best, strike) => (
    Math.abs(strike - numericPrice) < Math.abs(best - numericPrice) ? strike : best
  ), strikes[0]);
}

function legPrice(leg) {
  if (typeof leg === 'number' || typeof leg === 'string') return finite(leg);
  return finite(leg?.lastPrice);
}

/** Build one live ATM price sample from a complete Dhan snapshot. */
export function buildChartPoint(snapshot) {
  const timestamp = finite(snapshot?.t);
  const underlyingPrice = finite(snapshot?.underlyingPrice);
  const strikes = sortedStrikes(snapshot?.strikes);
  const atmStrike = nearestStrike(strikes, underlyingPrice);
  const atm = atmStrike === null ? null : snapshot?.strikes?.[atmStrike];
  const callPrice = legPrice(atm?.ce);
  const putRawPrice = legPrice(atm?.pe);
  if (timestamp === null || underlyingPrice === null || atmStrike === null || callPrice === null || putRawPrice === null) return null;
  const putPrice = -putRawPrice;
  return {
    t: timestamp,
    underlyingPrice,
    atmStrike,
    callPrice,
    putPrice,
    putRawPrice,
    combinedPrice: callPrice + putPrice,
  };
}

export function candleBucketStart(timestamp, intervalMs = 5 * 60 * 1000) {
  const t = finite(timestamp);
  const interval = Math.max(1, Math.floor(Number(intervalMs) || 0));
  return t === null ? null : Math.floor(t / interval) * interval;
}

function updateCandle(candle, point) {
  const value = finite(point?.combinedPrice);
  if (!candle || value === null) return candle;
  const previousCall = finite(candle.callPrice);
  const previousPut = finite(candle.putPrice);
  const previousCombined = finite(candle.close);
  candle.high = Math.max(candle.high, value);
  candle.low = Math.min(candle.low, value);
  candle.close = value;
  candle.underlyingPrice = point.underlyingPrice;
  candle.atmStrike = point.atmStrike;
  candle.callPrice = point.callPrice;
  candle.putPrice = point.putPrice;
  candle.putRawPrice = point.putRawPrice;
  candle.callMove = previousCall === null ? null : point.callPrice - previousCall;
  candle.putMove = previousPut === null ? null : point.putPrice - previousPut;
  candle.combinedMove = previousCombined === null ? null : value - previousCombined;
  candle.sampleCount += 1;
  return candle;
}

/** Insert or update one five-minute candle without interpolation. */
export function appendChartPoint(points, point, cutoffMs, intervalMs = 5 * 60 * 1000) {
  if (!point) return points;
  const bucket = candleBucketStart(point.t, intervalMs);
  if (bucket === null) return points;
  const last = points[points.length - 1];
  if (last && last.t === bucket) {
    updateCandle(last, point);
  } else if (!last || bucket > last.t) {
    const value = finite(point.combinedPrice);
    if (value === null) return points;
    points.push({
      t: bucket,
      open: value,
      high: value,
      low: value,
      close: value,
      underlyingPrice: point.underlyingPrice,
      atmStrike: point.atmStrike,
      callPrice: point.callPrice,
      putPrice: point.putPrice,
      putRawPrice: point.putRawPrice,
      callMove: null,
      putMove: null,
      combinedMove: null,
      sampleCount: 1,
    });
  } else {
    const existing = points.find((item) => item.t === bucket);
    if (existing) updateCandle(existing, point);
  }
  const cutoff = finite(cutoffMs);
  if (cutoff !== null) while (points.length && points[0].t < cutoff) points.shift();
  return points;
}

export function buildFiveMinuteCandles(points, cutoffMs = null, intervalMs = 5 * 60 * 1000) {
  const candles = [];
  for (const point of [...(points || [])].sort((a, b) => Number(a?.t) - Number(b?.t))) {
    appendChartPoint(candles, point, cutoffMs, intervalMs);
  }
  return candles;
}
