const http = require('http');
const Order = require('../models/Order');

const runTests = async () => {
  const testPort = process.env.TEST_PORT || '5051';
  process.env.PORT = testPort;

  // Start server in background
  require('../server.js');

  const baseUrl = `http://localhost:${testPort}`;

  const request = (path, method = 'GET', data = null, headers = {}) => {
    return new Promise((resolve, reject) => {
      const url = new URL(path, baseUrl);
      const reqHeaders = { 'Content-Type': 'application/json', ...headers };

      const req = http.request(url, { method, headers: reqHeaders }, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(body) });
          } catch (e) {
            resolve({ status: res.statusCode, text: body });
          }
        });
      });

      req.on('error', reject);
      if (data) req.write(JSON.stringify(data));
      req.end();
    });
  };

  // Poll health endpoint until MongoDB + Express are listening (up to 25s)
  const waitForServer = async () => {
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      try {
        const res = await request('/api/health');
        if (res.status === 200) return;
      } catch (e) {
        // Server not listening yet
      }
      await new Promise(r => setTimeout(r, 500));
    }
    throw new Error('Server failed to start within 25 seconds');
  };

  let allPassed = true;
  const check = (label, condition, detail = '') => {
    if (!condition) allPassed = false;
    console.log(label, condition ? '✅ PASSED' : '❌ FAILED', detail);
  };

  let placedOrderId = null;

  try {
    await waitForServer();
    console.log('Testing FoodExpress API Endpoints...');

    // 1. Health check
    const health = await request('/api/health');
    check('1. Health Check:', health.status === 200, health.data?.status || '');

    // 2. Fetch restaurants
    const restaurants = await request('/api/restaurants');
    check(
      '2. Fetch Restaurants:',
      restaurants.status === 200 && Array.isArray(restaurants.data) && restaurants.data.length >= 8,
      `Count: ${restaurants.data?.length}`
    );

    // 3. Fetch single restaurant
    const sampleId = restaurants.data[0]._id;
    const singleRest = await request(`/api/restaurants/${sampleId}`);
    check(
      '3. Single Restaurant & Menu:',
      singleRest.status === 200 && singleRest.data.menu?.length > 0,
      `Menu items: ${singleRest.data.menu?.length}`
    );

    // 4. Fetch coupons & test guest coupon apply
    const coupons = await request('/api/coupons');
    check(
      '4. Fetch Coupons:',
      coupons.status === 200 && Array.isArray(coupons.data) && coupons.data.length >= 4,
      `Coupons: ${Array.isArray(coupons.data) ? coupons.data.map(c => c.code).join(', ') : ''}`
    );

    const guestApply = await request('/api/coupons/apply', 'POST', { code: 'WELCOME50', orderTotal: 300 });
    check(
      '4b. Guest Apply Coupon:',
      guestApply.status === 200 && guestApply.data?.discountAmount === 150,
      `Discount: ₹${guestApply.data?.discountAmount}`
    );

    // 4c. Legacy unprefixed route alias check
    const legacyRestaurants = await request('/restaurants');
    check(
      '4c. Legacy Route Alias (/restaurants):',
      legacyRestaurants.status === 200 && Array.isArray(legacyRestaurants.data) && legacyRestaurants.data.length >= 8
    );

    // 5. Test Demo Customer Login
    const customerLogin = await request('/api/auth/demo-login', 'POST', { role: 'customer' });
    check(
      '5. Demo Customer Login:',
      customerLogin.status === 200 && Boolean(customerLogin.data?.token),
      customerLogin.data?.user?.name || ''
    );
    const customerToken = customerLogin.data.token;

    // 6. Test Demo Owner Login
    const ownerLogin = await request('/api/auth/demo-login', 'POST', { role: 'restaurant_owner' });
    check(
      '6. Demo Owner Login:',
      ownerLogin.status === 200 && Boolean(ownerLogin.data?.token),
      ownerLogin.data?.user?.name || ''
    );

    // 7. Test Demo Admin Login
    const adminLogin = await request('/api/auth/demo-login', 'POST', { role: 'admin' });
    check(
      '7. Demo Admin Login:',
      adminLogin.status === 200 && Boolean(adminLogin.data?.token),
      adminLogin.data?.user?.name || ''
    );

    // 8. Test Protected Profile Route
    const profile = await request('/api/auth/me', 'GET', null, { Authorization: `Bearer ${customerToken}` });
    check('8. Authenticated Profile:', profile.status === 200, profile.data?.email || '');

    // 9. Test Order Placement with Server-side Recalculation & Coupon Application
    const sampleItem = singleRest.data.menu[0];
    const orderPayload = {
      restaurantId: sampleId,
      items: [{
        _id: sampleItem._id,
        name: sampleItem.name,
        price: 1, // Tampered price on client should be ignored by server
        quantity: 2,
        isVeg: sampleItem.isVeg
      }],
      deliveryAddress: { street: '123 MG Road', city: 'Bangalore' },
      paymentMethod: 'cod',
      couponCode: 'WELCOME50'
    };

    const placeOrder = await request('/api/orders', 'POST', orderPayload, { Authorization: `Bearer ${customerToken}` });
    placedOrderId = placeOrder.data?._id;
    const expectedSubtotal = sampleItem.price * 2;
    check(
      '9. Place Order with Coupon & Recalculation:',
      placeOrder.status === 201 && placeOrder.data?.subtotal === expectedSubtotal,
      `Total: ₹${placeOrder.data?.totalAmount}, Status: ${placeOrder.data?.status}`
    );

    // 10. Test Get Order by ID
    const fetchOrder = await request(`/api/orders/${placedOrderId}`, 'GET', null, { Authorization: `Bearer ${customerToken}` });
    check(
      '10. Order Tracking Endpoint:',
      fetchOrder.status === 200 && fetchOrder.data?._id === placedOrderId
    );

    // 11. Test Owner Restaurant Orders Populates Restaurant Name
    const ownerToken = ownerLogin.data.token;
    const ownerOrders = await request(`/api/orders/restaurant/${sampleId}`, 'GET', null, { Authorization: `Bearer ${ownerToken}` });
    check(
      '11. Owner Restaurant Orders Populated:',
      ownerOrders.status === 200 &&
        Array.isArray(ownerOrders.data) &&
        ownerOrders.data.some(o => o._id === placedOrderId && Boolean(o.restaurant?.name))
    );

    // 12. Test Switching Pending Razorpay Order to COD
    let switchedOrderId = null;
    try {
      const rzpOrder = await request('/api/orders', 'POST', {
        ...orderPayload,
        paymentMethod: 'razorpay'
      }, { Authorization: `Bearer ${customerToken}` });
      switchedOrderId = rzpOrder.data?._id;
      const switched = await request(`/api/orders/${switchedOrderId}/payment-method`, 'PUT', {
        paymentMethod: 'cod'
      }, { Authorization: `Bearer ${customerToken}` });
      check(
        '12. Switch Pending Order Payment Method:',
        switched.status === 200 &&
          switched.data?.paymentMethod === 'cod' &&
          switched.data?.status === 'Confirmed'
      );
    } finally {
      if (switchedOrderId) {
        await Order.findByIdAndDelete(switchedOrderId).catch(() => {});
      }
    }

    if (placedOrderId) {
      await Order.findByIdAndDelete(placedOrderId).catch(() => {});
    }

    if (!allPassed) {
      console.error('\n❌ SOME BACKEND INTEGRATION TESTS FAILED!\n');
      process.exit(1);
    }

    console.log('\n🎉 ALL BACKEND INTEGRATION TESTS PASSED PERFECTLY!\n');
    process.exit(0);
  } catch (err) {
    console.error('Test execution error:', err);
    if (placedOrderId) {
      await Order.findByIdAndDelete(placedOrderId).catch(() => {});
    }
    process.exit(1);
  }
};

runTests();

