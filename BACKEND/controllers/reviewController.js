const mongoose = require('mongoose');
const Review = require('../models/Review');
const Restaurant = require('../models/Restaurant');

// @desc    Add review for a restaurant
// @route   POST /api/reviews
exports.addReview = async (req, res) => {
  try {
    const { restaurantId, rating, comment } = req.body || {};
    const parsedRating = Number(rating);

    if (!restaurantId || !comment || !Number.isFinite(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return res.status(400).json({ message: 'Restaurant, rating (1-5), and comment are required' });
    }

    if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }

    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }

    // Prevent duplicate reviews from the same user for the same restaurant
    const existingReview = await Review.findOne({
      user: req.user._id,
      restaurant: restaurantId
    });
    if (existingReview) {
      return res.status(400).json({ message: 'You have already reviewed this restaurant. You can only submit one review per restaurant.' });
    }

    const review = new Review({
      user: req.user._id,
      userName: req.user.name,
      restaurant: restaurantId,
      rating: parsedRating,
      comment: String(comment).trim()
    });

    await review.save();

    // Recalculate average restaurant rating
    const allReviews = await Review.find({ restaurant: restaurantId });
    const avgRating = (allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length).toFixed(1);

    restaurant.rating = Number(avgRating);
    restaurant.numRatings = allReviews.length;
    await restaurant.save();

    res.status(201).json({ review, restaurantRating: restaurant.rating });
  } catch (error) {
    res.status(500).json({ message: 'Failed to add review', error: error.message });
  }
};

// @desc    Get reviews for a restaurant
// @route   GET /api/reviews/:restaurantId
exports.getReviewsByRestaurant = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.restaurantId)) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }

    const reviews = await Review.find({ restaurant: req.params.restaurantId })
      .populate('user', 'name avatar')
      .sort({ createdAt: -1 });

    res.status(200).json(reviews);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch reviews', error: error.message });
  }
};

