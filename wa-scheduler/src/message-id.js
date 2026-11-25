export function messageId(uuid, {file = false, poll = false, simulation = false} = {}) {
  const prefix = poll ? 'poll-' : file ? 'file-' : '';
  return prefix + uuid + (simulation ? '-sim' : '');
}

export function isSimulationId(id) {
  return /^(?:file-|poll-)?[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}-sim$/i.test(id);
}
