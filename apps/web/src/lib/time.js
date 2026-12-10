/** @param {string | Date} value */
function toDate(value) {
  return value instanceof Date ? value : new Date(value);
}

/** @param {string | Date} value */
export function formatClock(value) {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(toDate(value));
}

/** @param {string | Date} value */
export function formatDay(value) {
  const date = toDate(value);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date);
}

/** @param {string | Date} value */
export function formatDateTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(toDate(value));
}

/** @param {string | Date} value */
export function isToday(value) {
  const date = toDate(value);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

/**
 * @param {string | Date} a
 * @param {string | Date} b
 */
export function sameDay(a, b) {
  const first = toDate(a);
  const second = toDate(b);
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

/**
 * Coarse relative time for list previews; exact timestamps are always available
 * via the title attribute and message metadata.
 * @param {string | Date} value
 */
export function relativeTime(value) {
  const date = toDate(value);
  const diff = Date.now() - date.getTime();
  if (diff < 45_000) return 'now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m`;
  if (isToday(date)) return formatClock(date);
  if (diff < 7 * 86_400_000) {
    return new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date);
  }
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}
