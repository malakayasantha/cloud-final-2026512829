// SignalR negotiate: gives the dashboard a URL and access token for the "sensecloud" hub.
module.exports = async function (context, req, connectionInfo) {
  context.res = { body: connectionInfo };
};
