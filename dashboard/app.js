// S18 dashboard: load recent readings from the API, then update live through SignalR.
const MAX_ROWS = 20;
const WIDGET_N = 12;
let readings = [];   // newest first

const $ = (id) => document.getElementById(id);
const fmt = (v) => (v === null || v === undefined || isNaN(v) ? '--' : Number(v).toFixed(2));

function render() {
  const latest = readings[0];
  if (latest) {
    $('temp').textContent = Number(latest.temperature).toFixed(1);
    $('hum').textContent = Number(latest.humidity).toFixed(1);
    $('dp').textContent = fmt(latest.dewPoint);
    $('status').textContent = latest.status;
    $('status').className = 'status ' + latest.status;
    $('updated').textContent = 'updated ' + new Date(latest.timestamp).toLocaleTimeString();
  }

  // Widget: min / max dewPoint over the last 12 readings (browser-side)
  const last = readings.slice(0, WIDGET_N).map(r => r.dewPoint).filter(v => typeof v === 'number');
  $('dpCount').textContent = last.length;
  $('dpMin').textContent = last.length ? Math.min(...last).toFixed(2) : '--';
  $('dpMax').textContent = last.length ? Math.max(...last).toFixed(2) : '--';

  $('rows').innerHTML = readings.map(r => `
    <tr>
      <td>${new Date(r.timestamp).toLocaleString()}</td>
      <td>${Number(r.temperature).toFixed(1)}</td>
      <td>${Number(r.humidity).toFixed(1)}</td>
      <td>${fmt(r.dewPoint)}</td>
      <td><span class="pill ${r.status}">${r.status}</span></td>
    </tr>`).join('');
}

async function loadRecent() {
  const res = await fetch(`${API_BASE}/getReadings`);
  readings = (await res.json()).filter(r => r.deviceId === DEVICE_ID);
  render();
}

async function startSignalR() {
  const conn = new signalR.HubConnectionBuilder()
    .withUrl(API_BASE)              // client calls ${API_BASE}/negotiate
    .withAutomaticReconnect()
    .build();

  conn.on('newReading', (r) => {
    if (r.deviceId !== DEVICE_ID) return;
    readings.unshift(r);
    readings = readings.slice(0, MAX_ROWS);
    render();
  });

  const setConn = (on, text) => { $('conn').textContent = 'SignalR: ' + text; $('conn').className = 'conn ' + (on ? 'on' : 'off'); };
  conn.onreconnecting(() => setConn(false, 'reconnecting'));
  conn.onreconnected(() => setConn(true, 'connected'));
  conn.onclose(() => setConn(false, 'disconnected'));

  await conn.start();
  setConn(true, 'connected');
}

// ---- Extension C3: history chart ----
let chart;
function toLocalInput(d) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d - off).toISOString().slice(0, 16);
}

async function loadHistory(e) {
  if (e) e.preventDefault();
  const from = new Date($('from').value).toISOString();
  const to = new Date($('to').value).toISOString();
  const res = await fetch(`${API_BASE}/getHistory?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  const data = await res.json();
  $('histInfo').textContent = `${data.count} readings`;

  const labels = data.readings.map(r => new Date(r.timestamp).toLocaleTimeString());
  const values = data.readings.map(r => r.dewPoint);
  if (chart) chart.destroy();
  chart = new Chart($('histChart'), {
    type: 'line',
    data: { labels, datasets: [{ label: 'Dew point (°C)', data: values, borderColor: '#1f6feb', tension: 0.2, pointRadius: 2 }] },
    options: {
      scales: { y: { title: { display: true, text: '°C' } } },
      plugins: { legend: { display: true } }
    }
  });
}

(async function init() {
  const now = new Date();
  $('to').value = toLocalInput(now);
  $('from').value = toLocalInput(new Date(now - 60 * 60 * 1000));   // default: last hour
  $('histForm').addEventListener('submit', loadHistory);

  try { await loadRecent(); } catch (err) { console.error('getReadings failed', err); }
  try { await startSignalR(); } catch (err) { console.error('SignalR failed', err); }
  try { await loadHistory(); } catch (err) { console.error('getHistory failed', err); }
})();
