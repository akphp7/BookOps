export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const timeToMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

export const minutesToTime = (totalMinutes) => {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
};

export const isValidTime = (value) => (
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
);

export const isValidDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // 2027-02-30 has the right shape but is not a real day.
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const isValidTimezone = (value) => {
  try {
    Intl.DateTimeFormat('en', { timeZone: value });
    return typeof value === 'string' && value.length > 0;
  } catch {
    return false;
  }
};

export const isValidTimeRange = (startTime, endTime) => {
  return timeToMinutes(startTime) < timeToMinutes(endTime);
};

export const getDayOfWeek = (date) => {
  return new Date(`${date}T00:00:00`).getDay();
};

export const addDays = (date, days) => {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};

// "What day and time is it right now where this business is?"
export const nowInTimezone = (timezone, now = new Date()) => {
  const timeZone = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now).map((part) => [part.type, part.value])
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
};

export const isInPast = ({ date, startTime, timezone, now }) => {
  const current = nowInTimezone(timezone, now);
  if (date !== current.date) return date < current.date;
  return timeToMinutes(startTime) <= current.minutes;
};
