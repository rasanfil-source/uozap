export function authorize(request, context) {
  const owner = process.env.RITMO_OWNER_EMAIL?.trim().toLowerCase();
  if (!owner || context?.user?.email?.toLowerCase() !== owner) return false;
  return request.method !== 'POST'
    || Boolean(process.env.RITMO_PANEL_ORIGIN
      && request.headers.get('origin') === process.env.RITMO_PANEL_ORIGIN);
}
