// One policy for the cloud worker and the production cron generated at deploy time.
export const safetyMinutes = 30;
export const safetyCron = '*/' + safetyMinutes + ' * * * *';
export const maxLateMs = Math.max(180, 3 * safetyMinutes) * 60_000;
