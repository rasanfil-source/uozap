// A retired probe must never become eligible for real delivery.
export const retiredProbe = 'ritmo-collaudo-reale-01';

export function messageId(uuid, {file = false, poll = false, simulation = false} = {}) {
  const prefix = poll ? 'poll-' : file ? 'file-' : '';
  return prefix + uuid + (simulation ? '-sim' : '');
}

export function isSimulationId(id) {
  return /^(?:file-|poll-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}-sim$/i.test(id);
}

// IDs issued by Ritmo in real mode, including manual rows first seen by the worker.
export function isLiveId(id) {
  return /^(?:file-|poll-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
}
