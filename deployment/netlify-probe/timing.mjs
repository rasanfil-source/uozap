// The standard cron in clock.mjs must match this interval. Staging can select the minute fallback.
export const sessionLeaseMs = 20 * 60_000;
export const safetyMinutes = 30;
export const safetyCron = '*/' + safetyMinutes + ' * * * *';
export const maxLateMs = 180 * 60_000;
