import Service from '../models/Service.js';
import { AppError } from '../utils/errors.js';

export const listServices = async (req, res) => {
  const services = await Service.find({ userId: req.user.id, isDeleted: { $ne: true } }).sort({ createdAt: -1 });
  res.json({ services });
};

export const createService = async (req, res) => {
  const { name, duration, price, description, icon } = req.body || {};

  if (!name || !duration) {
    throw new AppError(400, 'Service name and duration are required');
  }

  const service = await Service.create({
    userId: req.user.id,
    name,
    duration,
    price: price || 0,
    description: description || '',
    icon: icon || 'C1.png',
  });

  res.status(201).json({ message: 'Service created', service });
};

export const updateService = async (req, res) => {
  const updates = {};
  const allowedFields = ['name', 'duration', 'price', 'description', 'isActive', 'icon'];

  allowedFields.forEach((field) => {
    if (req.body?.[field] !== undefined) {
      updates[field] = req.body[field];
    }
  });

  const service = await Service.findOneAndUpdate(
    { _id: req.params.id, userId: req.user.id, isDeleted: { $ne: true } },
    updates,
    // Mongoose skips the schema rules on updates unless we ask for them.
    { returnDocument: 'after', runValidators: true }
  );

  if (!service) throw new AppError(404, 'Service not found');
  res.json({ message: 'Service updated', service });
};

export const deleteService = async (req, res) => {
  const service = await Service.findOneAndUpdate(
    { _id: req.params.id, userId: req.user.id, isDeleted: { $ne: true } },
    { isDeleted: true, isActive: false },
    { returnDocument: 'after' }
  );

  if (!service) throw new AppError(404, 'Service not found');
  res.json({ message: 'Service deleted', service });
};
