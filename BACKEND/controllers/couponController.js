const Coupon = require('../models/Coupon');

// @desc    Get all active coupons
// @route   GET /api/coupons
exports.getCoupons = async (req, res) => {
  try {
    const coupons = await Coupon.find({
      isActive: true,
      $or: [
        { expiresAt: { $exists: false } },
        { expiresAt: null },
        { expiresAt: { $gte: new Date() } }
      ]
    }).sort({ discountPercent: -1 });

    res.status(200).json(coupons);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch coupons', error: error.message });
  }
};

// @desc    Apply and validate coupon
// @route   POST /api/coupons/apply
exports.applyCoupon = async (req, res) => {
  try {
    const { code, orderTotal } = req.body || {};
    if (!code) return res.status(400).json({ message: 'Coupon code is required' });

    const numericTotal = Number(orderTotal);
    if (!Number.isFinite(numericTotal) || numericTotal < 0) {
      return res.status(400).json({ message: 'Valid order total is required' });
    }

    const coupon = await Coupon.findOne({
      code: String(code).toUpperCase().trim(),
      isActive: true
    });

    if (!coupon) {
      return res.status(404).json({ message: 'Invalid coupon code' });
    }

    if (coupon.expiresAt && coupon.expiresAt < new Date()) {
      return res.status(400).json({ message: 'Coupon has expired' });
    }

    if (numericTotal < coupon.minOrderAmount) {
      return res.status(400).json({
        message: `Minimum order amount of ₹${coupon.minOrderAmount} required for this coupon`
      });
    }

    const maxDiscount = coupon.maxDiscount ?? 150;
    const calculatedDiscount = Math.min(
      Math.round((numericTotal * coupon.discountPercent) / 100),
      maxDiscount
    );

    res.status(200).json({
      success: true,
      code: coupon.code,
      discountPercent: coupon.discountPercent,
      maxDiscount,
      minOrderAmount: coupon.minOrderAmount,
      discountAmount: calculatedDiscount,
      message: `Coupon applied! You saved ₹${calculatedDiscount}`
    });
  } catch (error) {
    res.status(500).json({ message: 'Failed to apply coupon', error: error.message });
  }
};

// @desc    Create new coupon
// @route   POST /api/coupons
exports.createCoupon = async (req, res) => {
  try {
    const { code, description, discountPercent, maxDiscount, minOrderAmount, expiresAt } = req.body || {};
    if (!code || !description || discountPercent === undefined) {
      return res.status(400).json({ message: 'Coupon code, description, and discountPercent are required' });
    }
    const parsedPercent = Number(discountPercent);
    if (!Number.isFinite(parsedPercent) || parsedPercent < 1 || parsedPercent > 100) {
      return res.status(400).json({ message: 'discountPercent must be between 1 and 100' });
    }

    const coupon = new Coupon({
      code: String(code).toUpperCase().trim(),
      description,
      discountPercent: parsedPercent,
      maxDiscount: maxDiscount !== undefined ? Number(maxDiscount) : 150,
      minOrderAmount: minOrderAmount !== undefined ? Number(minOrderAmount) : 199,
      expiresAt: expiresAt ? new Date(expiresAt) : null
    });

    await coupon.save();
    res.status(201).json(coupon);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ message: 'A coupon with this code already exists' });
    }
    res.status(500).json({ message: 'Failed to create coupon', error: error.message });
  }
};

