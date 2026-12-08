# Setup commands (S18)

Replace `malaka-iot`, `malaka-iot-hub`, `malakacloud00`, `<cosmos>`, `<signalr>`, `malaka22Func`, `malakayasantha2000@gmail.com` with your lab resource names.
Run in Azure Cloud Shell (Bash). No output of these commands should ever be pasted into the repo.

## 1. Register the device
```bash
az iot hub device-identity create --hub-name malaka-iot-hub --device-id s18-2026512829
# The CLI token had a wrong host (".device."), so the token is built directly:
export KEY=$(az iot hub device-identity show -n malaka-iot-hub -d s18-2026512829 --query authentication.symmetricKey.primaryKey -o tsv)
python3 -c '
import base64,hmac,hashlib,time,urllib.parse,os
uri=urllib.parse.quote("malaka-iot-hub.azure-devices.net/devices/s18-2026512829",safe="")
exp=int(time.time())+2592000
sig=base64.b64encode(hmac.new(base64.b64decode(os.environ["KEY"]),(uri+"\n"+str(exp)).encode(),hashlib.sha256).digest()).decode()
print("SharedAccessSignature sr="+uri+"&sig="+urllib.parse.quote(sig,safe="")+"&se="+str(exp))'
# paste the token into secrets.h in Wokwi only
```

## 2. Tags on every resource
```bash
az resource list -g malaka-iot --query "[].id" -o tsv | while read -r id; do
  az tag update --resource-id "$id" --operation merge --tags course=cloud-final scenario=S18 -o none
done
az resource list -g malaka-iot --query "[].{name:name, type:type, tags:tags}" -o table
```

## 3. Message routes (Blob archive + built-in events)
```bash
az iot hub message-endpoint create storage-container --hub-name malaka-iot-hub -g malaka-iot \
  --endpoint-name archive --container-name telemetry-archive \
  --connection-string "$(az storage account show-connection-string -n malakacloud00 -o tsv)" \
  --encoding json
az iot hub message-route create --hub-name malaka-iot-hub -g malaka-iot --route-name toArchive \
  --endpoint-name archive --source devicemessages --condition true
az iot hub message-route create --hub-name malaka-iot-hub -g malaka-iot --route-name toBuiltIn \
  --endpoint-name events --source devicemessages --condition true
```
(If the lab routes already exist, keep them.)

## 4. Function App settings and CORS
```bash
az iot hub consumer-group create --hub-name malaka-iot-hub --name s18func
az functionapp config appsettings set -n malaka22Func -g malaka-iot --settings \
  CosmosDatabase=iotdb CosmosContainer=telemetry \
  IoTHubEventHubName=$(az iot hub show -n malaka-iot-hub --query properties.eventHubEndpoints.events.path -o tsv) \
  IoTHubConnection="$(az iot hub connection-string show -n malaka-iot-hub --default-eventhub -o tsv)"
az signalr create -n malaka-signalr-2026512829 -g malaka-iot --sku Free_F1 --unit-count 1 --service-mode Serverless --tags course=cloud-final scenario=S18
az functionapp config appsettings set -n malaka22Func -g malaka-iot --settings \
  AzureSignalRConnectionString="$(az signalr key list -n malaka-signalr-2026512829 -g malaka-iot --query primaryConnectionString -o tsv)"
# IoTHubConnection, CosmosDBConnection, AzureSignalRConnectionString should already exist from the labs

az functionapp cors add -n malaka22Func -g malaka-iot --allowed-origins "http://localhost:5500" "http://127.0.0.1:5500"
az functionapp cors credentials -n malaka22Func -g malaka-iot --enable true   # needed by SignalR client
```
Deploy (Cloud Shell, zip of the functions folder): `az functionapp deployment source config-zip -n malaka22Func -g malaka-iot --src functions-deploy.zip`

## 5. Event Grid + Logic App email
0. `az provider register --namespace Microsoft.EventGrid --wait` (needed once per subscription)
1. Logic App → designer → trigger **Azure Event Grid: When a resource event occurs**
   - Resource type `Microsoft.Devices.IoTHubs`, resource = your hub, event type `Microsoft.Devices.DeviceTelemetry`
2. Action **Outlook.com: Send an email (V2)** (Gmail is blocked together with Event Grid)
   - Subject expression:
     `concat('[S18] Kimchi ALERT: ', string(triggerBody()?['data']?['body']?['temperature']), ' C, ', string(triggerBody()?['data']?['body']?['humidity']), ' %')`
3. Save. Then IoT Hub → Events → the new subscription → **Filters**:
   - Subject begins with: `devices/s18-2026512829`
   - Advanced filter: `data.body.temperature`, **Number is greater than**, `5`
4. Copy the Code view JSON into `logicapp/workflow.json`.

## 6. Silent-device alert (10 minutes)
```bash
az monitor action-group create -g malaka-iot -n s18-email --short-name s18mail \
  --action email me malakayasantha2000@gmail.com --tags course=cloud-final scenario=S18
az monitor metrics alert create -g malaka-iot -n s18-silent-device \
  --scopes $(az iot hub show -n malaka-iot-hub --query id -o tsv) \
  --condition "total 'd2c.telemetry.ingress.success' < 1" \
  --window-size 10m --evaluation-frequency 5m \
  --action s18-email --description "S18: no telemetry for 10 minutes" \
  --tags course=cloud-final scenario=S18
```

## 7. Budget alert
Cost Management → Budgets → add (e.g. USD 20 / month, 80 % alert to your email).

## 8. Before submitting
```bash
git grep -n -i -E "Account[K]ey|SharedAccess[K]ey|SharedAccessSignature sr[=]|code[=]" $(git rev-list --all) -- . ':!docs/SETUP.md' ':!firmware/secrets.example.h'
node tests/test-vectors.js
```
