// Returns the latest 20 readings for s18-2026512829, newest first.
// The query lives in function.json (Cosmos DB input binding).
module.exports = async function (context, req, readings) {
  context.res = {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    body: readings
  };
};
