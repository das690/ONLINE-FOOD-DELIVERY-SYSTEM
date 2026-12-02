const mongoose = require('mongoose');
const Order = require('../models/Order');
const Restaurant = require('../models/Restaurant');
const Coupon = require('../models/Coupon');

// @desc    Place a new order with server-side price recalculation & validation
// @route   POST /api/orders
exports.placeOrder = async (req, res) => {
  try {
    const {
      restaurantId,
      items,
      deliveryAddress,
      paymentMethod = 'razorpay',
      couponCode = '',
      specialInstructions = '',
      tip = 0,
      deliveryPreferences = {}
    } = req.body || {};

    if (!restaurantId || !items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Restaurant and items are required' });
    }

    if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }

    if (!['razorpay', 'cod', 'upi'].includes(paymentMethod)) {
      return res.status(400).json({ message: 'Invalid payment method' });
    }

    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }
    if (restaurant.isOpen === false) {
      return res.status(400).json({ message: 'This restaurant is currently closed and not accepting orders' });
    }

    // 1. Verify item prices strictly from restaurant menu to prevent price tampering
    let subtotal = 0;
    const verifiedItems = [];

    for (const item of items) {
      const itemId = (item._id || item.menuItemId || '').toString();
      const itemNameInput = (item.name || item.menuItemName || '').toLowerCase();
      const menuItem = restaurant.menu.find(m => m._id.toString() === itemId) ||
        restaurant.menu.find(m => m.name.toLowerCase() === itemNameInput);

      if (!menuItem) {
        return res.status(400).json({
          message: `Menu item "${item.name || item.menuItemName || itemId}" was not found in this restaurant`
        });
      }
      if (menuItem.isAvailable === false) {
        return res.status(400).json({
          message: `"${menuItem.name}" is currently unavailable`
        });
      }

      const qty = Math.floor(Number(item.quantity));
      if (!Number.isFinite(qty) || qty < 1) {
        return res.status(400).json({ message: `Invalid quantity for "${menuItem.name}"` });
      }

      const itemPrice = menuItem.price;
      subtotal += itemPrice * qty;

      verifiedItems.push({
        menuItemId: menuItem._id,
        menuItemName: menuItem.name,
        name: menuItem.name,
        quantity: qty,
        price: itemPrice,
        image: menuItem.image || '',
        isVeg: menuItem.isVeg,
        specialInstructions: item.specialInstructions || ''
      });
    }

    // 2. Compute delivery fee & taxes
    const deliveryFee = subtotal > 500 ? 0 : 40;
    const tax = Math.round(subtotal * 0.05); // 5% GST

    // 3. Validate coupon if provided
    let discount = 0;
    let appliedCoupon = '';

    if (couponCode) {
      const coupon = await Coupon.findOne({
        code: String(couponCode).toUpperCase().trim(),
        isActive: true
      });

      if (coupon && (!coupon.expiresAt || coupon.expiresAt > new Date()) && subtotal >= coupon.minOrderAmount) {
        discount = Math.min(
          Math.round((subtotal * coupon.discountPercent) / 100),
          coupon.maxDiscount ?? 150
        );
        appliedCoupon = coupon.code;
      }
    }

    const parsedTip = Number(tip);
    const tipAmount = Number.isFinite(parsedTip) ? Math.max(0, parsedTip) : 0;
    const totalAmount = Math.max(0, subtotal + deliveryFee + tax - discount + tipAmount);

    // 4. Format delivery address
    let formattedAddress = {};
    if (typeof deliveryAddress === 'string') {
      formattedAddress = { fullAddress: deliveryAddress, street: deliveryAddress, city: restaurant.location || 'Local' };
    } else if (deliveryAddress) {
      formattedAddress = {
        street: deliveryAddress.street || '',
        city: deliveryAddress.city || '',
        state: deliveryAddress.state || '',
        zipCode: deliveryAddress.zipCode || '',
        phone: deliveryAddress.phone || req.user.phone || '',
        fullAddress: `${deliveryAddress.street || ''}, ${deliveryAddress.city || ''} ${deliveryAddress.zipCode || ''}`.trim()
      };
    }

    const initialStatus = paymentMethod === 'cod' ? 'Confirmed' : 'Pending';

    const order = new Order({
      customer: req.user._id,
      restaurant: restaurantId,
      items: verifiedItems,
      subtotal,
      deliveryFee,
      tax,
      discount,
      tip: tipAmount,
      totalAmount,
      couponCode: appliedCoupon,
      deliveryPreferences: {
        noCutlery: !!deliveryPreferences?.noCutlery,
        contactless: !!deliveryPreferences?.contactless,
        dontRingBell: !!deliveryPreferences?.dontRingBell,
        dropAtSecurity: !!deliveryPreferences?.dropAtSecurity
      },
      status: initialStatus,
      statusTimeline: [
        { status: 'Order Placed', timestamp: new Date(), note: 'Order successfully submitted' },
        ...(paymentMethod === 'cod' ? [{ status: 'Confirmed', timestamp: new Date(), note: 'Order confirmed with Cash on Delivery' }] : [])
      ],
      paymentMethod,
      paymentStatus: paymentMethod === 'cod' ? 'Pending' : 'Pending',
      deliveryAddress: formattedAddress,
      specialInstructions: specialInstructions || '',
      deliveryPartner: {
        name: 'Rahul Verma',
        phone: '+91 98765 43210',
        vehicleNumber: 'KA-01-EA-2024',
        rating: 4.8,
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150'
      },
      deliveryCoordinates: {
        lat: 12.9716,
        lng: 77.5946,
        progressPercent: 15
      }
    });

    const savedOrder = await order.save();

    // Populate for response and socket broadcast
    await savedOrder.populate('restaurant', 'name imageUrl location address');
    await savedOrder.populate('customer', 'name email phone');

    // Notify restaurant via Socket.io
    const orderPayload = {
      ...savedOrder.toObject(),
      customerName: savedOrder.customer?.name || 'Valued Customer'
    };
    const io = req.app.get('io');
    if (io) {
      io.to(`restaurant_${restaurantId}`).emit('newOrder', orderPayload);
      io.emit('allOrdersUpdate', orderPayload);
    }

    res.status(201).json(savedOrder);
  } catch (error) {
    console.error('placeOrder error:', error);
    res.status(500).json({ message: 'Failed to place order', error: error.message });
  }
};

// @desc    Get current user's orders
// @route   GET /api/orders/myorders
exports.getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find({ customer: req.user._id })
      .populate('restaurant', 'name imageUrl location cuisine')
      .populate('customer', 'name email phone')
      .sort({ createdAt: -1 });

    res.status(200).json(orders);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch orders', error: error.message });
  }
};

// @desc    Get single order by ID
// @route   GET /api/orders/:id
exports.getOrderById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Order not found' });
    }
    const order = await Order.findById(req.params.id)
      .populate('restaurant', 'name imageUrl location address phone owner')
      .populate('customer', 'name email phone');

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    // Check authorization: customer, restaurant owner of that restaurant, or admin
    const isCustomer = order.customer && order.customer._id.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';
    const isOwner = req.user.role === 'restaurant_owner' &&
      order.restaurant?.owner?.toString() === req.user._id.toString();

    if (!isCustomer && !isAdmin && !isOwner) {
      return res.status(403).json({ message: 'Not authorized to view this order' });
    }

    res.status(200).json(order);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch order', error: error.message });
  }
};

// @desc    Get orders for restaurant
// @route   GET /api/orders/restaurant/:restaurantId
exports.getRestaurantOrders = async (req, res) => {
  try {
    const { restaurantId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) {
      return res.status(404).json({ message: 'Restaurant not found' });
    }
    if (
      req.user.role !== 'admin' &&
      restaurant.owner?.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: 'Not authorized to view orders for this restaurant' });
    }

    const orders = await Order.find({ restaurant: restaurantId })
      .populate('restaurant', 'name location imageUrl')
      .populate('customer', 'name email phone address')
      .sort({ createdAt: -1 });

    const formattedOrders = orders.map(order => ({
      ...order.toObject(),
      customerName: order.customer?.name || 'Valued Customer'
    }));

    res.status(200).json(formattedOrders);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch restaurant orders', error: error.message });
  }
};

// @desc    Get all orders (admin view)
// @route   GET /api/orders/all
exports.getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find()
      .populate('restaurant', 'name location owner')
      .populate('customer', 'name email phone')
      .sort({ createdAt: -1 })
      .limit(100);

    const formattedOrders = orders.map(order => ({
      ...order.toObject(),
      customerName: order.customer?.name || 'Valued Customer'
    }));

    res.status(200).json(formattedOrders);
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch all orders', error: error.message });
  }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
exports.updateOrderStatus = async (req, res) => {
  try {
    const { status, note } = req.body || {};
    const orderId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(404).json({ message: 'Order not found' });
    }

    const validStatuses = ['Pending', 'Confirmed', 'Preparing', 'Out for Delivery', 'Delivered', 'Cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    const order = await Order.findById(orderId)
      .populate('restaurant', 'name owner')
      .populate('customer', 'name email phone');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    if (
      req.user.role !== 'admin' &&
      order.restaurant?.owner?.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: 'Not authorized to update status for this order' });
    }

    order.status = status;
    order.statusTimeline.push({
      status,
      timestamp: new Date(),
      note: note || `Order updated to ${status}`
    });

    // Update progress percentage according to step
    const progressMap = {
      'Pending': 10,
      'Confirmed': 25,
      'Preparing': 50,
      'Out for Delivery': 75,
      'Delivered': 100,
      'Cancelled': 0
    };
    if (order.deliveryCoordinates) {
      order.deliveryCoordinates.progressPercent = progressMap[status] ?? 50;
    }

    if (status === 'Delivered') {
      order.paymentStatus = 'Completed';
    }

    await order.save();

    // Emit live WebSocket update
    const io = req.app.get('io');
    if (io) {
      const restId = order.restaurant?._id || order.restaurant;
      const updatePayload = {
        orderId,
        status,
        paymentStatus: order.paymentStatus,
        progressPercent: order.deliveryCoordinates?.progressPercent ?? 50,
        timeline: order.statusTimeline
      };
      io.to(`order_${orderId}`).emit('statusUpdate', updatePayload);
      if (restId) {
        io.to(`restaurant_${restId}`).emit('statusUpdate', updatePayload);
      }
      io.emit('allOrdersUpdate', {
        ...order.toObject(),
        customerName: order.customer?.name || 'Valued Customer'
      });
    }

    res.status(200).json(order);
  } catch (error) {
    console.error('updateOrderStatus error:', error);
    res.status(500).json({ message: 'Failed to update order status', error: error.message });
  }
};

// @desc    Switch payment method on an unpaid pending order (e.g., Razorpay dismissed -> COD/UPI)
// @route   PUT /api/orders/:id/payment-method
exports.updateOrderPaymentMethod = async (req, res) => {
  try {
    const { paymentMethod } = req.body || {};
    const orderId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(404).json({ message: 'Order not found' });
    }
    if (!['razorpay', 'cod', 'upi'].includes(paymentMethod)) {
      return res.status(400).json({ message: 'Invalid payment method' });
    }

    const order = await Order.findById(orderId)
      .populate('restaurant', 'name owner')
      .populate('customer', 'name email phone');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const customerId = order.customer?._id || order.customer;
    if (customerId?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update payment method for this order' });
    }

    if (order.paymentStatus === 'Completed' || order.status !== 'Pending') {
      return res.status(400).json({ message: 'Payment method can no longer be changed for this order' });
    }

    order.paymentMethod = paymentMethod;
    if (paymentMethod === 'cod') {
      order.status = 'Confirmed';
      if (order.deliveryCoordinates) {
        order.deliveryCoordinates.progressPercent = 25;
      }
      order.statusTimeline.push({
        status: 'Confirmed',
        timestamp: new Date(),
        note: 'Order confirmed with Cash on Delivery'
      });
    }

    await order.save();

    if (paymentMethod === 'cod') {
      const io = req.app.get('io');
      if (io) {
        const restId = order.restaurant?._id || order.restaurant;
        const updatePayload = {
          orderId: order._id.toString(),
          status: order.status,
          paymentStatus: order.paymentStatus,
          progressPercent: order.deliveryCoordinates?.progressPercent ?? 25,
          timeline: order.statusTimeline
        };
        io.to(`order_${order._id}`).emit('statusUpdate', updatePayload);
        if (restId) {
          io.to(`restaurant_${restId}`).emit('statusUpdate', updatePayload);
        }
        io.emit('allOrdersUpdate', {
          ...order.toObject(),
          customerName: order.customer?.name || 'Valued Customer'
        });
      }
    }

    res.status(200).json(order);
  } catch (error) {
    console.error('updateOrderPaymentMethod error:', error);
    res.status(500).json({ message: 'Failed to update payment method', error: error.message });
  }
};

// @desc    Cancel order (if pending or confirmed)
// @route   PUT /api/orders/:id/cancel
exports.cancelOrder = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Order not found' });
    }
    const order = await Order.findById(req.params.id)
      .populate('restaurant', 'name owner')
      .populate('customer', 'name email phone');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const customerId = order.customer?._id || order.customer;
    if (customerId?.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to cancel this order' });
    }

    if (order.status !== 'Pending' && order.status !== 'Confirmed') {
      return res.status(400).json({ message: 'Cannot cancel order once food preparation has started' });
    }

    order.status = 'Cancelled';
    if (order.deliveryCoordinates) {
      order.deliveryCoordinates.progressPercent = 0;
    }
    order.statusTimeline.push({
      status: 'Cancelled',
      timestamp: new Date(),
      note: req.body?.reason || 'Cancelled by customer'
    });

    await order.save();

    const io = req.app.get('io');
    if (io) {
      const restId = order.restaurant?._id || order.restaurant;
      io.to(`order_${order._id}`).emit('statusUpdate', {
        orderId: order._id.toString(),
        status: 'Cancelled',
        progressPercent: 0,
        timeline: order.statusTimeline
      });
      if (restId) {
        io.to(`restaurant_${restId}`).emit('statusUpdate', {
          orderId: order._id.toString(),
          status: 'Cancelled'
        });
      }
      io.emit('allOrdersUpdate', {
        ...order.toObject(),
        customerName: order.customer?.name || 'Valued Customer'
      });
    }

    res.status(200).json({ message: 'Order cancelled successfully', order });
  } catch (error) {
    res.status(500).json({ message: 'Failed to cancel order', error: error.message });
  }
};

// @desc    Simulate or stream driver GPS location for real-time tracking
// @route   PUT /api/orders/:id/location
exports.updateDeliveryLocation = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Order not found' });
    }
    const { lat, lng, progressPercent } = req.body || {};
    const order = await Order.findById(req.params.id).populate('restaurant', 'owner');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const isCustomer = order.customer?.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin' || req.user.role === 'delivery';
    const isOwner = req.user.role === 'restaurant_owner' &&
      order.restaurant?.owner?.toString() === req.user._id.toString();

    if (!isCustomer && !isAdmin && !isOwner) {
      return res.status(403).json({ message: 'Not authorized to update delivery location for this order' });
    }

    const parsedLat = lat !== undefined ? Number(lat) : undefined;
    const parsedLng = lng !== undefined ? Number(lng) : undefined;
    const parsedProgress = progressPercent !== undefined ? Number(progressPercent) : undefined;

    order.deliveryCoordinates = {
      lat: Number.isFinite(parsedLat) ? parsedLat : (order.deliveryCoordinates ? order.deliveryCoordinates.lat : 12.9716),
      lng: Number.isFinite(parsedLng) ? parsedLng : (order.deliveryCoordinates ? order.deliveryCoordinates.lng : 77.5946),
      progressPercent: Number.isFinite(parsedProgress)
        ? Math.min(100, Math.max(0, parsedProgress))
        : (order.deliveryCoordinates ? order.deliveryCoordinates.progressPercent : 20)
    };

    await order.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`order_${order._id}`).emit('locationUpdate', {
        orderId: order._id.toString(),
        coordinates: order.deliveryCoordinates
      });
    }

    res.status(200).json({ success: true, coordinates: order.deliveryCoordinates });
  } catch (error) {
    res.status(500).json({ message: 'Failed to update location', error: error.message });
  }
};
