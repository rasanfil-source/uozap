// One policy for the cloud worker and the production cron generated at deploy time.
export const sessionLeaseMs = 20 * 60_000;
export const safetyMinutes = 30;
export const safetyCron = '*/' + safetyMinutes + ' * * * *';
export const maxLateMs = 180 * 60_000;
