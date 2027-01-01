export function toCount(value) {
  const numberValue = Number.parseInt(String(value ?? '0'), 10);
  return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : 0;
}

export function normalizeChildSeats(value) {
  const source = value && typeof value === 'object' ? value : {};

  const counts = { infant: toCount(source.infant), child: toCount(source.child), booster: toCount(source.booster) };
  return { enabled: typeof source.enabled === 'boolean' ? source.enabled : Object.values(counts).some(count => count > 0), ...counts };
}

export function getChildSeatCount(value) {
  const source = normalizeChildSeats(value);

  if (!source.enabled) {
    return 0;
  }

  return source.infant + source.child + source.booster;
}
