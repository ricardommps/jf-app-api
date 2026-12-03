// Production starts the output of `npm run build`, without invoking TypeScript.
// Keep the local `npm start` safeguard against sending push notifications.
if (process.env.NODE_ENV !== 'production' && process.env.RENDER !== 'true') {
  process.env.DISABLE_PUSH_NOTIFICATIONS = 'true';
}
require('../dist/src/main.js');
