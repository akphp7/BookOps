import Availability from '../models/Availability.js';
import { AppError } from '../utils/errors.js';
import { timesOverlap } from '../utils/overlap.js';
import { isValidTime, isValidTimeRange } from '../utils/time.js';

export const listAvailability = async (req, res) => {
  const availability = await Availability.find({ userId: req.user.id }).sort({ dayOfWeek: 1 });
  res.json({ availability });
};

export const saveAvailability = async (req, res) => {
  const { dayOfWeek, slots = [] } = req.body || {};

  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    throw new AppError(400, 'Valid day of week is required');
  }
  if (!Array.isArray(slots) || slots.length > 24) {
    throw new AppError(400, 'Time windows are not valid');
  }

  const cleanedSlots = slots
    .filter((slot) => (
      isValidTime(slot?.startTime) && isValidTime(slot?.endTime)
        && isValidTimeRange(slot.startTime, slot.endTime)
    ))
    .map(({ startTime, endTime }) => ({ startTime, endTime }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const hasOverlap = cleanedSlots.some((slot, index) => (
    index > 0 && timesOverlap(cleanedSlots[index - 1].startTime, cleanedSlots[index - 1].endTime, slot.startTime, slot.endTime)
  ));
  if (hasOverlap) throw new AppError(400, 'Time windows on the same day cannot overlap');

  const availability = await Availability.findOneAndUpdate(
    { userId: req.user.id, dayOfWeek },
    { slots: cleanedSlots },
    { returnDocument: 'after', upsert: true }
  );

  res.json({ message: 'Availability saved', availability });
};
