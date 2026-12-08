# Cloud Computing Final Project – SenseCloud S18

## 1. Student and scenario

| | |
|---|---|
| Name | Hewa Alankarage Malaka Yasantha |
| Student ID | 2026512829 |
| Scenario | S18 |
| Customer | Kimchi Refrigerator – a family restaurant that stores kimchi in a dedicated fridge just above freezing |
| Device ID | `s18-2026512829` (sends every 45 s) |
| Extension | C3 – History API and chart |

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

## 4. Scenario logic – dew point and status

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

If humidity is missing, ≤ 0 or > 100 (ln undefined), `dewPoint` is `null` and status is `INVALID` (grey) so a bad reading never crashes the Function.

**Test vectors** (`node tests/test-vectors.js`):

| T (°C) | RH (%) | Expected dewPoint | My result | Expected status | My status | Email alert? |
|---|---|---|---|---|---|---|
| 2 | 70 | −2.90 | −2.90 | NORMAL | NORMAL | No |
| 6 | 95 | 5.26 | 5.26 | CONDENSATION | CONDENSATION | Yes |

Any other vector can be checked with `node tests/test-vectors.js <T> <RH>`.

**Alert rule:** temperature > 5 °C. Event Grid advanced filter `NumberGreaterThan: data.body.temperature, 5`, plus subject filter `devices/s18-2026512829`. Email subject: `[S18] Kimchi ALERT: <temperature> C, <humidity> %`.
The filter on `data.body` only works because the device sends `content-type = application/json` and `content-encoding = utf-8` (the `$.ct` / `$.ce` properties in the MQTT topic). Without them, Event Grid sees the body as base64.

**Silent-device alert:** Azure Monitor metric alert on IoT Hub `d2c.telemetry.ingress.success`, total < 1 over a 10-minute window, evaluated every 5 minutes.

**Dashboard widget:** minimum and maximum `dewPoint` over the last 12 readings, computed in the browser from the in-memory reading list (`app.js → render()`), updated on every SignalR message.

## 5. Extension – C3 History API and chart

**What it does:** `GET /api/getHistory?from=<ISO time>&to=<ISO time>` returns all S18 readings in that time range, oldest first (max 1000). The dashboard has *From* / *To* pickers (default: last hour) and draws a Chart.js line chart of `dewPoint`.

**How it works:**
- `processTelemetry` stores `timestamp` as an ISO-8601 UTC string (IoT Hub enqueued time), so string comparison in Cosmos DB equals time comparison.
- `getHistory/function.json` uses a Cosmos DB input binding with
  `... WHERE c.deviceId = 's18-2026512829' AND c.timestamp >= {from} AND c.timestamp <= {to} ORDER BY c.timestamp ASC`.
  The Functions runtime fills `{from}` and `{to}` from the query string and sends them as **SQL parameters**, not by string concatenation, so the query cannot be injected.
- The browser converts the local `datetime-local` inputs to UTC with `toISOString()` before calling the API.

**Why I chose it:** it builds directly on the Cosmos DB and HTTP API skills from the labs, needs no new paid resources and no new container (stays within the free 1000 RU/s), and gives the customer something useful: seeing whether condensation risk builds up overnight or after the fridge door is opened at busy times.

## 6. Problems and solutions

1. **Device could not authenticate (MQTT `rc=5`).** The SAS token generated by `az iot hub generate-sas-token` contained the host `malaka-iot-hub.device.azure-devices.net`, which does not match the hub's real host name `malaka-iot-hub.azure-devices.net`, so IoT Hub rejected the signature. → I generated the token myself in Cloud Shell with a short Python script (HMAC-SHA256 over the URL-encoded resource URI and expiry, using the device's primary key) so that `sr=` matches the real host name.
2. **DHT22 always returned NaN.** Readings on GPIO 4 of the ESP32-S3 failed with both the DHTesp and the Adafruit library. A test read at start-up showed the sensor worked on another pin. → Moved the data wire to **GPIO 15**, switched to the Adafruit DHT library and added a 2 s start-up delay plus a fast retry when a read fails.
3. **processTelemetry never ran.** Application Insights showed `Unable to configure binding 'messages' of type 'eventHubTrigger' … Can't figure out which ctor to call`. → Added `eventHubName` to the trigger binding (value from app setting `IoTHubEventHubName`), set `IoTHubConnection` to the Event Hub-compatible endpoint, and gave the Function its **own consumer group `s18func`** so it does not compete with other readers of `$Default`.
4. **Email alert never triggered.** The Logic App trigger history showed `Microsoft.EventGrid is not registered in Azure Subscription`. → Registered the provider (`az provider register --namespace Microsoft.EventGrid`), then disabled/enabled the Logic App so it created the Event Grid subscription, and added the subject filter and the `NumberGreaterThan data.body.temperature 5` advanced filter.
5. **Silent-device alert.** The CLI rejected the metric name (`Couldn't find a metric named success`) because the dots split the name. → Quoted it: `"total 'd2c.telemetry.ingress.success' < 1"`. The first alert fired but sent no email because the action-group email address had to be verified first; after verifying, the alert emailed correctly.
6. **Gmail connector blocked.** Saving the Logic App failed with `GmailConnectorPolicyViolation` (personal Gmail cannot be combined with the Event Grid connector). → Replaced it with the **Outlook.com** "Send an email (V2)" action; the alert is still delivered to my Gmail inbox.

## 7. Demo video

`<unlisted YouTube or Google Drive link – max 5 minutes>`

## Repository layout

| Path | Contents |
|---|---|
| `firmware/` | `sketch.ino`, `diagram.json`, `libraries.txt`, `secrets.example.h`, Wokwi link in `WOKWI.md` |
| `functions/` | `processTelemetry`, `getReadings`, `getHistory`, `negotiate` (each with `index.js` + `function.json`), `host.json` |
| `dashboard/` | `index.html`, `app.js`, `config.js`, `style.css` |
| `logicapp/` | `workflow.json` (Logic App Code view) |
| `docs/evidence/` | Screenshots 1–10 |
| `docs/SETUP.md` | Azure CLI commands used to configure the resources |
| `tests/` | Test-vector check for the dew point logic |

## Security

- No keys or connection strings are in this repository. Function App settings hold them in Azure; `local.settings.json` and `secrets.h` are git-ignored, and only `*.example*` templates with placeholders are committed.
- The API Functions use `authLevel: anonymous`, so the dashboard never needs a function key in its URLs.
- All screenshots in `docs/evidence/` have keys, connection strings and tokens blurred.
