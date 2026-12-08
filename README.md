# Cloud Computing Final Project: SenseCloud S18

## 1. Student and scenario

| | |
|---|---|
| Name | Hewa Alankarage Malaka Yasantha |
| Student ID | 2026512829 |
| Scenario | S18 |
| Customer | Kimchi Refrigerator (a family restaurant that keeps kimchi in a fridge just above freezing) |
| Device ID | `s18-2026512829` (sends every 45 s) |
| Extension | C3: History API and chart |

## 2. Architecture

```mermaid
flowchart LR
  W["Wokwi ESP32-S3 + DHT22<br/>s18-2026512829<br/>MQTT/TLS every 45 s"] --> H["Azure IoT Hub (F1)"]
  H -- "route: to-archive" --> B["Blob Storage malakacloud00<br/>container raw-telemetry"]
  H -- "route: to-events (built-in endpoint), consumer group s18func" --> F1["Function: processTelemetry"]
  F1 --> C[("Cosmos DB<br/>iotdb / telemetry")]
  F1 --> S["Azure SignalR Service<br/>hub: sensecloud"]
  C --> F2["Function: getReadings"]
  C --> F3["Function: getHistory (C3)"]
  S --> N["Function: negotiate"]
  F2 --> D["Dashboard (HTML/JS)"]
  F3 --> D
  N --> D
  S -. live push .-> D
  H -- "DeviceTelemetry<br/>temperature > 5" --> E["Event Grid"]
  E --> L["Logic App (Outlook.com action)"] --> M1["Email: [S18] Kimchi ALERT"]
  H -- "metric: d2c.telemetry.ingress.success" --> AM["Azure Monitor alert<br/>silent 10 min"] --> M2["Email"]
```

## 3. Resource inventory

All resources are in resource group **malaka-iot** and carry the tags `course = cloud-final` and `scenario = S18`
(checked with `az resource list -g malaka-iot --query "[].{name:name, course:tags.course, scenario:tags.scenario}" -o table`).

| Resource name | Type | Tier / plan | Region | Tags |
|---|---|---|---|---|
| malaka-iot-hub | IoT Hub | F1 Free (8,000 msg/day) | Korea Central | course=cloud-final, scenario=S18 |
| malakacloud00 | Storage account (Blob archive, container `raw-telemetry`) | Standard | Korea Central | course=cloud-final, scenario=S18 |
| malakaiot829f | Storage account (Function App storage) | Standard | Korea Central | course=cloud-final, scenario=S18 |
| ASP-malakaiot-a98b | App Service plan | Consumption | Korea Central | course=cloud-final, scenario=S18 |
| malaka22Func | Function App (Node.js) | Consumption | Korea Central | course=cloud-final, scenario=S18 |
| malaka22Func | Application Insights | Pay-as-you-go | Korea Central | course=cloud-final, scenario=S18 |
| Application Insights Smart Detection | Action group (auto-created) | – | Global | course=cloud-final, scenario=S18 |
| malaka-iot-cosmos-db | Azure Cosmos DB for NoSQL (db `iotdb`, container `telemetry`, partition key `/deviceId`) | Free tier, 100 RU/s on the container | Korea Central | course=cloud-final, scenario=S18 |
| malaka-signalr-2026512829 | Azure SignalR Service (Serverless mode) | Free_F1 | Korea Central | course=cloud-final, scenario=S18 |
| malaka-iot-hub-6efb58fa-… | Event Grid system topic for the IoT Hub | Basic | Korea Central | course=cloud-final, scenario=S18 |
| s18-alert-logic | Logic App | Consumption | Korea Central | course=cloud-final, scenario=S18 |
| azureeventgrid | API connection (Logic App → Event Grid) | – | Korea Central | course=cloud-final, scenario=S18 |
| outlook | API connection (Logic App → Outlook.com) | – | Korea Central | course=cloud-final, scenario=S18 |
| gmail | API connection (unused, see problem 6) | – | Korea Central | course=cloud-final, scenario=S18 |
| s18-email | Action group (email) | – | Global | course=cloud-final, scenario=S18 |
| s18-silent-device | Metric alert rule | – | Global | course=cloud-final, scenario=S18 |

## 4. Scenario logic: dew point and status

Implemented in [`functions/processTelemetry/scenario.js`](functions/processTelemetry/scenario.js).

```
g        = ln(RH / 100) + (17.62 × T) / (243.12 + T)
dewPoint = (243.12 × g) / (17.62 − g)        → rounded to 2 decimals, stored as dewPoint
```

The status is chosen from the **rounded** value:

| dewPoint (rounded) | status | Dashboard colour |
|---|---|---|
| below −5 | DRY | amber |
| −5 up to (not including) 3 | NORMAL | green |
| 3 or higher | CONDENSATION | blue |

If humidity is missing, 0 or below, or above 100, the logarithm cannot be calculated. In that case `dewPoint` is stored as `null` and the status as `INVALID` (grey), so one bad reading does not stop the Function.

**Test vectors** (`node tests/test-vectors.js`):

| T (°C) | RH (%) | Expected dewPoint | Result | Expected status | Result status | Email alert? |
|---|---|---|---|---|---|---|
| 2 | 70 | −2.90 | −2.90 | NORMAL | NORMAL | No |
| 6 | 95 | 5.26 | 5.26 | CONDENSATION | CONDENSATION | Yes |

Any other vector can be checked with `node tests/test-vectors.js <T> <RH>`.

**Alert rule:** temperature > 5 °C. Event Grid advanced filter `NumberGreaterThan: data.body.temperature, 5`, plus subject filter `devices/s18-2026512829`. Email subject (format from the card): `[S18] Kimchi ALERT: <temperature> C, <humidity> %`, for example `[S18] Kimchi ALERT: 6 C, 95 %`.
The filter on `data.body` works because the device sends `content-type = application/json` and `content-encoding = utf-8` (the `$.ct` and `$.ce` properties in the MQTT topic). Without these, Event Grid receives the body as base64 and cannot read the temperature.

**Silent-device alert:** Azure Monitor metric alert on IoT Hub `d2c.telemetry.ingress.success`, total < 1 over a 10-minute window, evaluated every 5 minutes.

**Dashboard widget:** minimum and maximum `dewPoint` over the last 12 readings, computed in the browser from the in-memory reading list (`app.js → render()`), updated on every SignalR message.

## 5. Extension C3: History API and chart

**What it does:** `GET /api/getHistory?from=<ISO time>&to=<ISO time>` returns all S18 readings in that time range, oldest first (max 1000). The dashboard has *From* / *To* pickers (default: last hour) and draws a Chart.js line chart of `dewPoint`.

**How it works:**
- `processTelemetry` stores `timestamp` as an ISO-8601 UTC string (IoT Hub enqueued time), so string comparison in Cosmos DB equals time comparison.
- `getHistory/function.json` uses a Cosmos DB input binding with
  `... WHERE c.deviceId = 's18-2026512829' AND c.timestamp >= {from} AND c.timestamp <= {to} ORDER BY c.timestamp ASC`.
  The Functions runtime fills `{from}` and `{to}` from the query string and sends them as **SQL parameters**, not by string concatenation, so the query cannot be injected.
- The browser converts the local `datetime-local` inputs to UTC with `toISOString()` before calling the API.

**Why I chose it:** it uses the Cosmos DB and HTTP API parts I already built in the labs, it needs no new paid resource and no new container (so it stays inside the free 1000 RU/s), and it is useful for the restaurant: they can see if the condensation risk goes up overnight or after the fridge door is opened many times during busy hours.

## 6. Problems and solutions

**1. The device could not connect to IoT Hub (MQTT error `rc=5`).**
The SAS token made with `az iot hub generate-sas-token` had the host `malaka-iot-hub.device.azure-devices.net`, but the real host name of my hub is `malaka-iot-hub.azure-devices.net`. Because the signed resource did not match, IoT Hub refused the connection. I made the token myself in Cloud Shell with a short Python script (HMAC-SHA256 of the URL-encoded resource URI and the expiry time, signed with the device primary key). After that the device connected.

**2. The DHT22 always returned NaN.**
On GPIO 4 of the ESP32-S3 every reading failed, with both the DHTesp and the Adafruit library. I added a test read at start-up and moved the data wire to GPIO 15, and the readings worked. I kept GPIO 15, the Adafruit DHT library, a 2 second delay after power-up and a quick retry if one read fails.

**3. processTelemetry was deployed but never ran.**
Application Insights showed `Unable to configure binding 'messages' of type 'eventHubTrigger' ... Can't figure out which ctor to call`. I added `eventHubName` to the trigger binding (read from the app setting `IoTHubEventHubName`), set `IoTHubConnection` to the Event Hub-compatible endpoint of the hub, and created a separate consumer group `s18func` for the Function. After redeploying, every message was processed and saved.

**4. The email alert did not trigger.**
The trigger history of the Logic App showed `Microsoft.EventGrid is not registered in Azure Subscription`. I registered the provider with `az provider register --namespace Microsoft.EventGrid`, disabled and enabled the Logic App so it created the Event Grid subscription again, and then added the subject filter and the advanced filter `NumberGreaterThan data.body.temperature 5`.

**5. The silent-device alert could not be created, and later sent no email.**
The CLI answered `Couldn't find a metric named success` because the dots in `d2c.telemetry.ingress.success` were read as separators. Putting the name in single quotes fixed it. The first time the alert fired I received no email, because Azure Monitor first needs the email address of the action group to be verified. After verifying it, the alert email arrived.

**6. The Gmail action was not allowed.**
Saving the Logic App failed with `GmailConnectorPolicyViolation`, because a personal Gmail connection cannot be used together with the Event Grid connector. I replaced it with the Outlook.com "Send an email (V2)" action. The alert is still sent to my Gmail inbox.

## 7. Demo video

Video (unlisted, under 5 minutes): VIDEO_LINK

## How to run the dashboard

The dashboard is a static web page. Open the `dashboard` folder in VS Code and start it with the Live Server extension (`http://127.0.0.1:5500/index.html`). It calls the Function App at the address in `dashboard/config.js`, and CORS on the Function App allows `http://127.0.0.1:5500` and `http://localhost:5500`.

## Repository layout

| Path | Contents |
|---|---|
| `firmware/` | `sketch.ino`, `diagram.json`, `libraries.txt`, `secrets.example.h`, Wokwi link in `WOKWI.md` |
| `functions/` | `processTelemetry`, `getReadings`, `getHistory`, `negotiate` (each with `index.js` + `function.json`), `host.json` |
| `dashboard/` | `index.html`, `app.js`, `config.js`, `style.css` |
| `logicapp/` | `workflow.json` (Logic App Code view) |
| `docs/evidence/` | Screenshots 01 to 10 (plus two extra detail screenshots) |
| `docs/SETUP.md` | Azure CLI commands used to configure the resources |
| `tests/` | Test-vector check for the dew point logic |

## Security

- No keys or connection strings are stored in this repository. They are kept only in the Function App settings in Azure. `local.settings.json` and `secrets.h` are listed in `.gitignore`, and only the example files without real values are committed.
- The API Functions use `authLevel: anonymous`, so the dashboard does not need a function key in its URLs.
- No key, connection string or token is visible in the screenshots in `docs/evidence/`.
