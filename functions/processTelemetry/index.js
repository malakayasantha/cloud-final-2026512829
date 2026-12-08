// Triggered by IoT Hub (built-in Event Hub-compatible endpoint).
// For every message: add dewPoint + status, write to Cosmos DB, push to SignalR.
const { calcDewPoint, calcStatus } = require('./scenario');

module.exports = async function (context, messages) {
  const docs = [];
  const signalr = [];

  messages.forEach((raw, i) => {
    let msg = raw;
    if (Buffer.isBuffer(raw)) msg = JSON.parse(raw.toString('utf8'));
    else if (typeof raw === 'string') msg = JSON.parse(raw);

    const sys = (context.bindingData.systemPropertiesArray || [])[i] || {};
    const enq = (context.bindingData.enqueuedTimeUtcArray || [])[i];
    const deviceId = msg.deviceId || sys['iothub-connection-device-id'];
    const timestamp = new Date(enq || Date.now()).toISOString();

    const T = Number(msg.temperature);
    const RH = Number(msg.humidity);
    const dewPoint = calcDewPoint(T, RH);
    const status = calcStatus(dewPoint);

    const doc = {
      id: `${deviceId}-${Date.parse(timestamp)}-${i}`,
      deviceId,
      scenario: msg.scenario,
      temperature: T,
      humidity: RH,
      dewPoint,
      status,
      msgCount: msg.msgCount,
      timestamp
    };

    context.log(`processTelemetry: ${deviceId} T=${T} RH=${RH} dewPoint=${dewPoint} status=${status}`);
    docs.push(doc);
    signalr.push({ target: 'newReading', arguments: [doc] });
  });

  context.bindings.outputDocument = docs;
  context.bindings.signalRMessages = signalr;
};
