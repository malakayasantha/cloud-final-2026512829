// Copy this file to secrets.h (in Wokwi: add a new file named secrets.h) and fill in your values.
// secrets.h is listed in .gitignore and must never be committed.
//
// Generate the SAS token with:
//   az iot hub generate-sas-token --hub-name <your-hub> --device-id s18-2026512829 --duration 2592000
// (2592000 s = 30 days, which covers the deadline and the defense)

#pragma once
#define IOTHUB_HOST "<your-hub>.azure-devices.net"
#define SAS_TOKEN   "SharedAccessSignature sr=...&sig=...&se=..."
