// Read-only smoke check: no credentials, no activity data and no finalization.
async function checkGarminDeployment(baseURL, request = fetch) {
  const base = new URL(baseURL);
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== '/' ||
    (base.protocol !== 'https:' &&
      !(
        base.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(base.hostname)
      ))
  )
    throw Error(
      'Use an HTTPS origin, or HTTP localhost, without credentials or paths.',
    );
  const docs = await request(new URL('/api/v2/garmin/docs-json', base), {
    signal: AbortSignal.timeout(30000),
  });
  if (docs.status !== 200)
    throw Error(`Garmin OpenAPI unavailable (${docs.status}).`);
  const contract = await docs.json();
  if (!contract.paths?.['/garmin/activities/match']?.post)
    throw Error(
      'GARMIN_DEPLOYMENT_OUTDATED: the published API does not advertise date matching.',
    );
  const route = await request(
    new URL('/api/v2/garmin/activities/match', base),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(30000),
    },
  );
  if (route.status !== 403 && route.status !== 401)
    throw Error(
      `GARMIN_MATCH_ROUTE_UNAVAILABLE: expected protected route (401/403), received ${route.status}.`,
    );
  return 'Garmin date-matching contract and protected route are available.';
}
module.exports = { checkGarminDeployment };
if (require.main === module) {
  checkGarminDeployment(process.argv[2] || 'https://jf-app-api.vercel.app')
    .then((message) => console.log(message))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
