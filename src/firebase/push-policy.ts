export function pushNotificationsDisabled(values: {
  [key: string]: string | undefined;
  DISABLE_PUSH_NOTIFICATIONS?: string;
  NODE_ENV?: string;
  ENV_FILE_PATH?: string;
}): boolean {
  return (
    values.DISABLE_PUSH_NOTIFICATIONS === 'true' ||
    ['development', 'local', 'test'].includes(values.NODE_ENV) ||
    !!values.ENV_FILE_PATH?.endsWith('.env.development.local')
  );
}
