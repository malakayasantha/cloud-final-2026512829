// Run: node tests/test-vectors.js
const { calcDewPoint, calcStatus } = require('../functions/processTelemetry/scenario');

const vectors = [
  { T: 2, RH: 70, dp: -2.90, status: 'NORMAL', alert: false },
  { T: 6, RH: 95, dp: 5.26, status: 'CONDENSATION', alert: true }
];

let pass = true;
for (const v of vectors) {
  const dp = calcDewPoint(v.T, v.RH);
  const st = calcStatus(dp);
  const alert = v.T > 5;   // card rule: temperature > 5 °C
  const ok = dp === v.dp && st === v.status && alert === v.alert;
  pass = pass && ok;
  console.log(`${ok ? 'PASS' : 'FAIL'}  T=${v.T} RH=${v.RH} -> dewPoint=${dp.toFixed(2)} ${st} alert=${alert ? 'Yes' : 'No'}`);
}

// Optional: try any vector from the command line, e.g. node tests/test-vectors.js 4.5 88
if (process.argv.length >= 4) {
  const T = Number(process.argv[2]), RH = Number(process.argv[3]);
  const dp = calcDewPoint(T, RH);
  console.log(`CUSTOM T=${T} RH=${RH} -> dewPoint=${dp} ${calcStatus(dp)} alert=${T > 5 ? 'Yes' : 'No'}`);
}
process.exit(pass ? 0 : 1);
