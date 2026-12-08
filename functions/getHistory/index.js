// Extension C3: GET /api/getHistory?from=<ISO time>&to=<ISO time>
// {from} and {to} in function.json are filled from the query string and sent to
// Cosmos DB as SQL parameters (not string concatenation), so the query is injection-safe.
// Timestamps are ISO-8601 UTC strings, so string comparison = time comparison.
module.exports = async function (context, req, history) {
  context.res = {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    body: {
      from: req.query.from,
      to: req.query.to,
      count: history.length,
      readings: history
    }
  };
};
