import assert from 'node:assert/strict';
import { appendChartPoint, buildChartPoint, buildFiveMinuteCandles, candleBucketStart } from './chartHistory.js';

const snapshot = (t, underlyingPrice, callPrice, putPrice, extra = {}) => ({
  t,
  underlyingPrice,
  strikes: {
    100: { ce: { lastPrice: 20 }, pe: { lastPrice: 4 } },
    110: { ce: { lastPrice: callPrice }, pe: { lastPrice: putPrice } },
    120: { ce: { lastPrice: 5 }, pe: { lastPrice: 25 } },
    ...extra,
  },
});

const first = buildChartPoint(snapshot(300_000, 109, 10, 15));
assert.equal(first.atmStrike, 110, 'nearest strike must be selected as ATM');
assert.equal(first.callPrice, 10);
assert.equal(first.putPrice, -15);
assert.equal(first.putRawPrice, 15);
assert.equal(first.combinedPrice, -5);

const moved = buildChartPoint(snapshot(301_000, 109, 7, 17));
assert.equal(moved.combinedPrice - first.combinedPrice, -5, 'Call -3 plus signed Put -2 must produce -5 combined movement');

const points = [];
appendChartPoint(points, first, 0);
appendChartPoint(points, moved, 0);
appendChartPoint(points, buildChartPoint(snapshot(599_999, 109, 12, 16)), 0);
assert.equal(points.length, 1);
assert.equal(points[0].t, 300_000);
assert.equal(points[0].open, -5);
assert.equal(points[0].high, -4);
assert.equal(points[0].low, -10);
assert.equal(points[0].close, -4);
assert.equal(points[0].sampleCount, 3);

const rollover = buildChartPoint(snapshot(600_000, 116, 99, 1));
assert.equal(rollover.atmStrike, 120, 'ATM must roll to the nearest strike when underlying crosses the midpoint');
assert.equal(rollover.combinedPrice, -20);
appendChartPoint(points, rollover, 0);
assert.equal(points.length, 2, 'a new five-minute bucket must create a new candle');
assert.equal(points[1].open, -20);
assert.equal(points[1].atmStrike, 120);

assert.equal(buildChartPoint(snapshot(900_000, 109, null, 15)), null, 'missing ATM price must not create a partial candle');
assert.equal(candleBucketStart(299_999), 0);
assert.equal(candleBucketStart(300_000), 300_000);

const rebuilt = buildFiveMinuteCandles([
  buildChartPoint(snapshot(601_000, 116, 5, 6)),
  buildChartPoint(snapshot(1_000, 109, 10, 15)),
], null);
assert.deepEqual(rebuilt.map((candle) => candle.t), [0, 600_000]);

console.log('chart-history ATM candle tests passed');
