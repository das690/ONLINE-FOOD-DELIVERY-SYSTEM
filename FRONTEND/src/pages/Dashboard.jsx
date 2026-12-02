import React, { useState, useEffect, useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { reorderItems } from '../redux/cartSlice';
import { updateUserProfile, setSavedAddresses } from '../redux/authSlice';
import { addToast } from '../redux/uiSlice';
import api from '../utils/api';
import { getSocket } from '../utils/socket';
import InvoiceModal from '../components/InvoiceModal';
import {
  ShoppingBag,
  Clock,
  Plus,
  Trash2,
  DollarSign,
  UtensilsCrossed,
  RefreshCw,
  Receipt,
  Store
} from 'lucide-react';

const Dashboard = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const { user, isAuthenticated, savedAddresses } = useSelector((state) => state.auth);

  const [activeTab, setActiveTab] = useState('orders');
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [invoiceOrder, setInvoiceOrder] = useState(null);

  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    address: user?.address || ''
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');

  // Customer address form
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [newAddress, setNewAddress] = useState({
    label: 'Home',
    street: '',
    city: 'Bangalore',
    zipCode: '',
    phone: user?.phone || ''
  });

  // Owner / Admin metrics & stores
  const [managedRestaurants, setManagedRestaurants] = useState([]);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
  const [menuForm, setMenuForm] = useState({
    name: '',
    description: '',
    price: '',
    category: 'Main Course',
    image: '',
    isVeg: true,
    isBestseller: false
  });
  const [menuSaving, setMenuSaving] = useState(false);

  // Create restaurant form for newly registered restaurant_owner with 0 restaurants
  const [storeForm, setStoreForm] = useState({
    name: '',
    location: 'Bangalore',
    cuisine: 'North Indian, Biryani',
    deliveryTime: '25-35 mins',
    priceForTwo: '400',
    description: ''
  });
  const [creatingStore, setCreatingStore] = useState(false);

  const isAdmin = user?.role === 'admin';
  const isOwner = user?.role === 'restaurant_owner';
  const isOwnerOrAdmin = isOwner || isAdmin;

  const selectedRestaurant =
    managedRestaurants.find((r) => r._id === selectedRestaurantId) || managedRestaurants[0] || null;

  useEffect(() => {
    setProfileForm({
      name: user?.name || '',
      phone: user?.phone || '',
      address: user?.address || ''
    });
  }, [user?.name, user?.phone, user?.address]);

  // Fetch orders & restaurants based on role
  const fetchDashboardData = useCallback(async () => {
    setLoadingOrders(true);
    try {
      if (isAdmin) {
        const [allR, allO] = await Promise.all([
          api.get('/restaurants'),
          api.get('/orders/all')
        ]);
        setManagedRestaurants(allR.data || []);
        setSelectedRestaurantId((prev) => prev || allR.data?.[0]?._id || '');
        setOrders(allO.data || []);
      } else if (isOwner) {
        const allR = await api.get('/restaurants');
        const ownedStores = (allR.data || []).filter((r) => {
          const ownerId = typeof r.owner === 'object' && r.owner !== null ? r.owner._id : r.owner;
          return ownerId && user?._id && ownerId.toString() === user._id.toString();
        });
        setManagedRestaurants(ownedStores);
        setSelectedRestaurantId((prev) =>
          ownedStores.some((s) => s._id === prev) ? prev : (ownedStores[0]?._id || '')
        );

        if (ownedStores.length > 0) {
          const orderResponses = await Promise.all(
            ownedStores.map((store) =>
              api.get(`/orders/restaurant/${store._id}`).then((res) =>
                (res.data || []).map((order) => ({
                  ...order,
                  restaurant:
                    typeof order.restaurant === 'object' && order.restaurant !== null
                      ? order.restaurant
                      : { _id: store._id, name: store.name, location: store.location }
                }))
              )
            )
          );
          const mergedOrders = orderResponses
            .flat()
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          setOrders(mergedOrders);
        } else {
          setOrders([]);
        }
      } else {
        const res = await api.get('/orders/myorders');
        setOrders(res.data || []);
      }
    } catch (err) {
      console.error('Failed to fetch dashboard data', err);
      dispatch(addToast({ message: 'Failed to load dashboard data', type: 'error' }));
    } finally {
      setLoadingOrders(false);
    }
  }, [isAdmin, isOwner, user?._id, dispatch]);

  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    fetchDashboardData();
  }, [isAuthenticated, navigate, fetchDashboardData]);

  const storeIdsKey = managedRestaurants.map((r) => r._id).join(',');

  // Real-time Socket.io listener for Owner / Admin live order updates
  useEffect(() => {
    if (!isAuthenticated || !isOwnerOrAdmin) return;

    const socket = getSocket();
    const storeIds = storeIdsKey ? storeIdsKey.split(',') : [];

    const joinRooms = () => {
      storeIds.forEach((id) => socket.emit('joinRestaurantRoom', id));
    };

    if (socket.connected) joinRooms();
    socket.on('connect', joinRooms);

    const handleNewOrder = (newOrder) => {
      setOrders((prev) => {
        if (prev.some((o) => o._id === newOrder._id)) return prev;
        return [newOrder, ...prev];
      });
      dispatch(addToast({
        message: `New order #${newOrder._id.slice(-6).toUpperCase()} received! 🔔`,
        type: 'success'
      }));
    };

    const handleOrderUpdate = (updated) => {
      const targetId = updated?.orderId || updated?._id;
      if (!targetId) return;
      if (isOwner && updated.restaurant) {
        const restId = typeof updated.restaurant === 'object' ? updated.restaurant._id : updated.restaurant;
        if (storeIds.length > 0 && !storeIds.includes(restId)) return;
      }
      setOrders((prev) => {
        const exists = prev.some((o) => o._id === targetId);
        if (!exists && updated._id) {
          return isAdmin ? [updated, ...prev] : prev;
        }
        return prev.map((o) =>
          o._id === targetId
            ? {
                ...o,
                status: updated.status || o.status,
                paymentStatus: updated.paymentStatus || o.paymentStatus,
                statusTimeline: updated.timeline || updated.statusTimeline || o.statusTimeline
              }
            : o
        );
      });
    };

    socket.on('newOrder', handleNewOrder);
    socket.on('statusUpdate', handleOrderUpdate);
    socket.on('allOrdersUpdate', handleOrderUpdate);

    return () => {
      socket.off('connect', joinRooms);
      socket.off('newOrder', handleNewOrder);
      socket.off('statusUpdate', handleOrderUpdate);
      socket.off('allOrdersUpdate', handleOrderUpdate);
      storeIds.forEach((id) => socket.emit('leaveRestaurantRoom', id));
    };
  }, [isAuthenticated, isOwnerOrAdmin, isOwner, isAdmin, storeIdsKey, dispatch]);

  // Update order status (Owner / Admin)
  const handleUpdateStatus = async (orderId, newStatus) => {
    try {
      await api.put(`/orders/${orderId}/status`, { status: newStatus });
      setOrders((prev) => prev.map((o) => (o._id === orderId ? { ...o, status: newStatus } : o)));
      dispatch(addToast({ message: `Order status updated to ${newStatus}`, type: 'success' }));
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to update status', type: 'error' }));
    }
  };

  // Reorder items (Customer) preserving exact quantities
  const handleReorder = (order) => {
    if (order.items && order.items.length > 0) {
      dispatch(reorderItems({
        items: order.items,
        restaurantId: order.restaurant?._id || order.restaurant,
        restaurantName: order.restaurant?.name || 'Restaurant'
      }));
      dispatch(addToast({ message: 'Past order added to your cart!', type: 'success' }));
      navigate('/cart');
    }
  };

  // Profile save
  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      const response = await api.put('/auth/profile', profileForm);
      dispatch(updateUserProfile(response.data.user));
      setProfileMessage('Profile updated successfully!');
      dispatch(addToast({ message: 'Profile updated successfully!', type: 'success' }));
      setTimeout(() => setProfileMessage(''), 3000);
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to update profile', type: 'error' }));
    } finally {
      setProfileSaving(false);
    }
  };

  // Add new customer address
  const handleAddAddress = async (e) => {
    e.preventDefault();
    if (!newAddress.street.trim() || !newAddress.city.trim()) return;
    try {
      const res = await api.post('/auth/address', newAddress);
      dispatch(setSavedAddresses(res.data));
      setNewAddress({ label: 'Home', street: '', city: 'Bangalore', zipCode: '', phone: user?.phone || '' });
      setShowAddressForm(false);
      dispatch(addToast({ message: 'Address saved!', type: 'success' }));
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to save address', type: 'error' }));
    }
  };

  // Create restaurant (for new restaurant_owner)
  const handleCreateStore = async (e) => {
    e.preventDefault();
    setCreatingStore(true);
    try {
      const res = await api.post('/restaurants', {
        ...storeForm,
        priceForTwo: Number(storeForm.priceForTwo) || 400
      });
      setManagedRestaurants([res.data]);
      setSelectedRestaurantId(res.data._id);
      dispatch(addToast({ message: `${res.data.name} is now live!`, type: 'success' }));
      setActiveTab('menu');
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to create restaurant', type: 'error' }));
    } finally {
      setCreatingStore(false);
    }
  };

  // Add menu item (Owner / Admin)
  const handleAddMenuItem = async (e) => {
    e.preventDefault();
    if (!selectedRestaurant) return;
    setMenuSaving(true);
    try {
      const res = await api.post(`/restaurants/${selectedRestaurant._id}/menu`, menuForm);
      setManagedRestaurants((prev) =>
        prev.map((r) => (r._id === selectedRestaurant._id ? res.data : r))
      );
      dispatch(addToast({ message: 'New dish added to menu!', type: 'success' }));
      setMenuForm({
        name: '',
        description: '',
        price: '',
        category: 'Main Course',
        image: '',
        isVeg: true,
        isBestseller: false
      });
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to add menu item', type: 'error' }));
    } finally {
      setMenuSaving(false);
    }
  };

  const handleToggleMenuItem = async (item) => {
    if (!selectedRestaurant) return;
    try {
      const res = await api.put(`/restaurants/${selectedRestaurant._id}/menu/${item._id}`, {
        isAvailable: item.isAvailable === false
      });
      setManagedRestaurants((prev) =>
        prev.map((r) => (r._id === selectedRestaurant._id ? res.data : r))
      );
      dispatch(addToast({
        message: `${item.name} marked ${item.isAvailable === false ? 'available' : 'unavailable'}`,
        type: 'info'
      }));
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to update item', type: 'error' }));
    }
  };

  const handleDeleteMenuItem = async (itemId) => {
    if (!selectedRestaurant) return;
    try {
      const res = await api.delete(`/restaurants/${selectedRestaurant._id}/menu/${itemId}`);
      setManagedRestaurants((prev) =>
        prev.map((r) => (r._id === selectedRestaurant._id ? res.data : r))
      );
      dispatch(addToast({ message: 'Dish removed from menu', type: 'info' }));
    } catch (err) {
      dispatch(addToast({ message: err.response?.data?.message || 'Failed to remove item', type: 'error' }));
    }
  };

  // Metrics for Owner / Admin
  const totalRevenue = orders
    .filter((o) => o.status !== 'Cancelled')
    .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const activeOrdersCount = orders.filter((o) => o.status !== 'Delivered' && o.status !== 'Cancelled').length;
  const addressesToShow = savedAddresses || user?.savedAddresses || [];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-32">
      {/* Header Profile Summary */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-surface-200/80 mb-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-brand-500 to-amber-500 text-white font-black text-2xl flex items-center justify-center shadow-lg shadow-brand-500/20 shrink-0">
            {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-black text-surface-900">{user?.name}</h1>
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-brand-100 text-brand-700">
                {isOwner ? 'Restaurant Partner' : user?.role}
              </span>
            </div>
            <p className="text-xs text-surface-500 mt-1 font-medium">{user?.email}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchDashboardData}
          className="text-xs font-bold text-surface-700 bg-surface-100 hover:bg-surface-200 px-4 py-2.5 rounded-xl transition flex items-center space-x-2 touch-target"
        >
          <RefreshCw className="w-3.5 h-3.5 text-surface-500" />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* KPI Cards (for Restaurant Owner & Admin) */}
      {isOwnerOrAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-white p-5 rounded-3xl border border-surface-200/80 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] text-surface-400 font-black uppercase tracking-wider">Total Orders</p>
              <h3 className="text-2xl font-black text-surface-900">{orders.length}</h3>
            </div>
          </div>

          <div className="bg-white p-5 rounded-3xl border border-surface-200/80 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <DollarSign className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] text-surface-400 font-black uppercase tracking-wider">Total Revenue</p>
              <h3 className="text-2xl font-black text-surface-900">₹{totalRevenue}</h3>
            </div>
          </div>

          <div className="bg-white p-5 rounded-3xl border border-surface-200/80 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] text-surface-400 font-black uppercase tracking-wider">Active Deliveries</p>
              <h3 className="text-2xl font-black text-purple-600">{activeOrdersCount}</h3>
            </div>
          </div>

          <div className="bg-white p-5 rounded-3xl border border-surface-200/80 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-6 h-6" />
            </div>
            <div>
              <p className="text-[11px] text-surface-400 font-black uppercase tracking-wider">
                {isAdmin ? 'Restaurants' : 'Store Rating'}
              </p>
              <h3 className="text-2xl font-black text-surface-900">
                {isAdmin ? managedRestaurants.length : `${selectedRestaurant?.rating || '4.8'} ★`}
              </h3>
            </div>
          </div>
        </div>
      )}

      {/* Create Restaurant Banner for Brand-New Owners */}
      {isOwner && !loadingOrders && managedRestaurants.length === 0 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-brand-200 shadow-sm mb-8">
          <div className="flex items-center space-x-3 mb-4">
            <div className="w-10 h-10 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-black text-surface-900">Set Up Your Restaurant</h3>
              <p className="text-xs text-surface-500">Launch your kitchen on FoodExpress to start receiving live orders.</p>
            </div>
          </div>
          <form onSubmit={handleCreateStore} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input
              type="text"
              placeholder="Restaurant Name"
              value={storeForm.name}
              onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
              className="p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
              required
            />
            <input
              type="text"
              placeholder="City / Location (e.g. Bangalore)"
              value={storeForm.location}
              onChange={(e) => setStoreForm({ ...storeForm, location: e.target.value })}
              className="p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
              required
            />
            <input
              type="text"
              placeholder="Cuisines (comma separated)"
              value={storeForm.cuisine}
              onChange={(e) => setStoreForm({ ...storeForm, cuisine: e.target.value })}
              className="p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
            />
            <input
              type="number"
              placeholder="Price for Two (₹)"
              value={storeForm.priceForTwo}
              onChange={(e) => setStoreForm({ ...storeForm, priceForTwo: e.target.value })}
              className="p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
            />
            <textarea
              rows="2"
              placeholder="Short description about your kitchen..."
              value={storeForm.description}
              onChange={(e) => setStoreForm({ ...storeForm, description: e.target.value })}
              className="sm:col-span-2 p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
            ></textarea>
            <button
              type="submit"
              disabled={creatingStore}
              className="sm:col-span-2 py-3 bg-brand-500 hover:bg-brand-600 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition touch-target"
            >
              {creatingStore ? 'Creating Restaurant...' : 'Create Restaurant Profile'}
            </button>
          </form>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="flex space-x-2 sm:space-x-3 mb-6 pb-2 border-b border-surface-200/80 overflow-x-auto scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`px-4 sm:px-5 py-2.5 rounded-2xl text-xs font-black transition whitespace-nowrap touch-target ${
            activeTab === 'orders'
              ? 'bg-brand-500 text-white shadow-md shadow-brand-500/25'
              : 'text-surface-600 hover:bg-surface-100 bg-white'
          }`}
        >
          {isAdmin ? 'All Platform Orders' : isOwner ? 'Live Store Orders' : 'My Orders'}
        </button>

        {!isOwnerOrAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('addresses')}
            className={`px-4 sm:px-5 py-2.5 rounded-2xl text-xs font-black transition whitespace-nowrap touch-target ${
              activeTab === 'addresses'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/25'
                : 'text-surface-600 hover:bg-surface-100 bg-white'
            }`}
          >
            Saved Addresses
          </button>
        )}

        {isOwnerOrAdmin && managedRestaurants.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`px-4 sm:px-5 py-2.5 rounded-2xl text-xs font-black transition whitespace-nowrap touch-target ${
              activeTab === 'menu'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/25'
                : 'text-surface-600 hover:bg-surface-100 bg-white'
            }`}
          >
            Manage Restaurant Menu
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`px-4 sm:px-5 py-2.5 rounded-2xl text-xs font-black transition whitespace-nowrap touch-target ${
            activeTab === 'profile'
              ? 'bg-brand-500 text-white shadow-md shadow-brand-500/25'
              : 'text-surface-600 hover:bg-surface-100 bg-white'
          }`}
        >
          Profile Settings
        </button>
      </div>

      {/* TAB 1: ORDERS STREAM */}
      {activeTab === 'orders' && (
        <div>
          {loadingOrders ? (
            <div className="py-20 text-center">
              <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-xs text-surface-500 font-bold">Loading orders...</p>
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-surface-200 shadow-sm max-w-md mx-auto">
              <ShoppingBag className="w-12 h-12 text-surface-300 mx-auto mb-3" />
              <h3 className="text-base font-black text-surface-900 mb-1">No orders yet</h3>
              <p className="text-xs text-surface-500 mb-6 font-medium">Explore the restaurant menu and order your favorite meal.</p>
              <Link to="/" className="bg-brand-500 text-white text-xs font-black px-6 py-2.5 rounded-xl shadow-md inline-block">
                Browse Food
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => (
                <div
                  key={order._id}
                  className="bg-white rounded-3xl p-5 sm:p-6 border border-surface-200/80 shadow-sm hover:shadow-md transition-all flex flex-col md:flex-row justify-between items-start md:items-center gap-6"
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-xs font-black uppercase tracking-wider text-brand-600 bg-brand-50 px-2.5 py-0.5 rounded-md">
                        #{order._id.slice(-6).toUpperCase()}
                      </span>
                      <span
                        className={`text-xs font-black px-2.5 py-0.5 rounded-full ${
                          order.status === 'Delivered'
                            ? 'bg-emerald-100 text-emerald-800'
                            : order.status === 'Cancelled'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800 animate-pulse'
                        }`}
                      >
                        {order.status}
                      </span>
                      <span className="text-xs text-surface-400 font-medium">
                        {new Date(order.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>

                    <h4 className="text-base sm:text-lg font-black text-surface-900">
                      {order.restaurant?.name || selectedRestaurant?.name || 'Restaurant'}
                    </h4>

                    {/* Customer info for owner/admin */}
                    {isOwnerOrAdmin && (order.customerName || order.customer?.name) && (
                      <p className="text-xs text-surface-600 font-medium">
                        Customer: <strong>{order.customerName || order.customer?.name}</strong> • {order.deliveryAddress?.street || 'Local Address'}
                      </p>
                    )}

                    <div className="text-xs text-surface-600 flex flex-wrap gap-2 pt-1">
                      {order.items?.map((item, idx) => (
                        <span key={idx} className="bg-surface-50 border border-surface-200 px-2.5 py-1 rounded-lg font-medium">
                          {item.quantity}x {item.menuItemName || item.name}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Actions & Price */}
                  <div className="flex flex-col md:items-end space-y-3 w-full md:w-auto shrink-0">
                    <span className="text-xl font-black text-surface-900">₹{order.totalAmount}</span>

                    {/* Customer Actions */}
                    {!isOwnerOrAdmin && (
                      <div className="flex flex-wrap gap-2">
                        <Link
                          to={`/track/${order._id}`}
                          className="bg-brand-500 hover:bg-brand-600 text-white font-black text-xs px-3.5 py-2.5 rounded-xl shadow-sm transition touch-target"
                        >
                          Track Live
                        </Link>
                        <button
                          type="button"
                          onClick={() => setInvoiceOrder(order)}
                          className="border border-surface-200 text-surface-700 hover:text-brand-600 font-black text-xs px-3 py-2.5 rounded-xl hover:bg-surface-50 transition touch-target flex items-center space-x-1"
                          title="Tax Invoice"
                        >
                          <Receipt className="w-3.5 h-3.5 text-brand-500" />
                          <span>Invoice</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReorder(order)}
                          className="border border-surface-200 text-surface-700 font-black text-xs px-3.5 py-2.5 rounded-xl hover:bg-surface-50 transition touch-target"
                        >
                          Reorder
                        </button>
                      </div>
                    )}

                    {/* Owner / Admin Status Advance & Invoice Buttons */}
                    {isOwnerOrAdmin && (
                      <div className="flex flex-wrap gap-1.5 justify-end">
                        <Link
                          to={`/track/${order._id}`}
                          className="border border-surface-200 text-surface-700 hover:text-brand-600 font-black text-xs px-3 py-2 rounded-xl hover:bg-surface-50 transition touch-target"
                        >
                          Track
                        </Link>
                        <button
                          type="button"
                          onClick={() => setInvoiceOrder(order)}
                          className="border border-surface-200 text-surface-700 hover:text-brand-600 font-black text-xs px-3 py-2 rounded-xl hover:bg-surface-50 transition touch-target flex items-center space-x-1"
                        >
                          <Receipt className="w-3.5 h-3.5 text-brand-500" />
                          <span>Invoice</span>
                        </button>
                        {order.status === 'Pending' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(order._id, 'Confirmed')}
                            className="bg-blue-600 text-white font-black text-xs px-3.5 py-2 rounded-xl hover:bg-blue-700 touch-target"
                          >
                            Accept Order
                          </button>
                        )}
                        {order.status === 'Confirmed' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(order._id, 'Preparing')}
                            className="bg-amber-500 text-white font-black text-xs px-3.5 py-2 rounded-xl hover:bg-amber-600 touch-target"
                          >
                            Start Cooking
                          </button>
                        )}
                        {order.status === 'Preparing' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(order._id, 'Out for Delivery')}
                            className="bg-purple-600 text-white font-black text-xs px-3.5 py-2 rounded-xl hover:bg-purple-700 touch-target"
                          >
                            Dispatch with Rider
                          </button>
                        )}
                        {order.status === 'Out for Delivery' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(order._id, 'Delivered')}
                            className="bg-emerald-600 text-white font-black text-xs px-3.5 py-2 rounded-xl hover:bg-emerald-700 touch-target"
                          >
                            Mark Delivered
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SAVED ADDRESSES (Customer) */}
      {activeTab === 'addresses' && !isOwnerOrAdmin && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-surface-200/80 shadow-sm max-w-2xl">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black text-surface-900">Saved Delivery Locations</h3>
            <button
              type="button"
              onClick={() => setShowAddressForm(!showAddressForm)}
              className="text-xs font-black text-brand-600 hover:text-brand-700 flex items-center space-x-1 touch-target"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddressForm ? 'Cancel' : 'Add Address'}</span>
            </button>
          </div>

          {showAddressForm && (
            <form onSubmit={handleAddAddress} className="mb-6 p-4 bg-surface-50 rounded-2xl space-y-3 border border-surface-200">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Label (Home, Work)"
                  value={newAddress.label}
                  onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                  className="p-2.5 border border-surface-200 rounded-xl text-xs sm:text-sm bg-white"
                  required
                />
                <input
                  type="text"
                  placeholder="City"
                  value={newAddress.city}
                  onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                  className="p-2.5 border border-surface-200 rounded-xl text-xs sm:text-sm bg-white"
                  required
                />
              </div>
              <input
                type="text"
                placeholder="Street Address, House / Flat No."
                value={newAddress.street}
                onChange={(e) => setNewAddress({ ...newAddress, street: e.target.value })}
                className="w-full p-2.5 border border-surface-200 rounded-xl text-xs sm:text-sm bg-white"
                required
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="ZIP / Postal Code"
                  value={newAddress.zipCode}
                  onChange={(e) => setNewAddress({ ...newAddress, zipCode: e.target.value })}
                  className="p-2.5 border border-surface-200 rounded-xl text-xs sm:text-sm bg-white"
                />
                <input
                  type="text"
                  placeholder="Phone"
                  value={newAddress.phone}
                  onChange={(e) => setNewAddress({ ...newAddress, phone: e.target.value })}
                  className="p-2.5 border border-surface-200 rounded-xl text-xs sm:text-sm bg-white"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-brand-500 hover:bg-brand-600 text-white font-black text-xs rounded-xl shadow-sm touch-target"
              >
                Save Delivery Address
              </button>
            </form>
          )}

          {addressesToShow.length > 0 ? (
            <div className="space-y-3">
              {addressesToShow.map((addr) => (
                <div key={addr._id} className="p-4 rounded-2xl border border-surface-200 flex justify-between items-start">
                  <div>
                    <span className="text-xs font-black uppercase tracking-wider text-brand-600">
                      {addr.label}
                    </span>
                    <p className="text-xs text-surface-700 mt-1 font-medium">{addr.street}, {addr.city} {addr.zipCode}</p>
                    {addr.phone && <p className="text-[11px] text-surface-400 mt-0.5 font-semibold">📞 {addr.phone}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.delete(`/auth/address/${addr._id}`);
                        dispatch(setSavedAddresses(res.data));
                        dispatch(addToast({ message: 'Address removed', type: 'info' }));
                      } catch (_err) {
                        dispatch(addToast({ message: 'Failed to delete address', type: 'error' }));
                      }
                    }}
                    className="text-surface-300 hover:text-rose-500 p-2 touch-target"
                    aria-label="Delete address"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-surface-500">No saved address yet. Click "+ Add Address" above to save one.</p>
          )}
        </div>
      )}

      {/* TAB 3: RESTAURANT MENU MANAGER (Owner / Admin) */}
      {activeTab === 'menu' && isOwnerOrAdmin && selectedRestaurant && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Add Dish Form */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-surface-200/80 shadow-sm">
            {managedRestaurants.length > 1 && (
              <div className="mb-5 pb-4 border-b border-surface-100">
                <label className="block text-xs font-black text-surface-700 mb-1.5">Select Restaurant</label>
                <select
                  value={selectedRestaurant._id}
                  onChange={(e) => setSelectedRestaurantId(e.target.value)}
                  className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-bold"
                >
                  {managedRestaurants.map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.name} ({r.location})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <h3 className="text-base font-black text-surface-900 mb-4">Add Dish to {selectedRestaurant.name}</h3>
            <form onSubmit={handleAddMenuItem} className="space-y-4">
              <div>
                <label className="block text-xs font-black text-surface-700 mb-1">Dish Name</label>
                <input
                  type="text"
                  placeholder="e.g. Paneer Butter Masala"
                  value={menuForm.name}
                  onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                  className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-black text-surface-700 mb-1">Description</label>
                <textarea
                  rows="2"
                  placeholder="Fresh ingredients, spices, accompaniments..."
                  value={menuForm.description}
                  onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })}
                  className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
                ></textarea>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-black text-surface-700 mb-1">Price (₹)</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="299"
                    value={menuForm.price}
                    onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })}
                    className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-black text-surface-700 mb-1">Category</label>
                  <select
                    value={menuForm.category}
                    onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                    className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
                  >
                    <option value="Starters">Starters</option>
                    <option value="Main Course">Main Course</option>
                    <option value="Biryani">Biryani</option>
                    <option value="Breads">Breads</option>
                    <option value="Desserts">Desserts</option>
                    <option value="Beverages">Beverages</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-black text-surface-700 mb-1">Image URL</label>
                <input
                  type="text"
                  placeholder="https://images.unsplash.com/..."
                  value={menuForm.image}
                  onChange={(e) => setMenuForm({ ...menuForm, image: e.target.value })}
                  className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
                />
              </div>
              <div className="flex items-center space-x-6">
                <label className="flex items-center space-x-2 text-xs font-bold cursor-pointer touch-target">
                  <input
                    type="checkbox"
                    checked={menuForm.isVeg}
                    onChange={(e) => setMenuForm({ ...menuForm, isVeg: e.target.checked })}
                  />
                  <span>Pure Veg</span>
                </label>
                <label className="flex items-center space-x-2 text-xs font-bold cursor-pointer touch-target">
                  <input
                    type="checkbox"
                    checked={menuForm.isBestseller}
                    onChange={(e) => setMenuForm({ ...menuForm, isBestseller: e.target.checked })}
                  />
                  <span>Mark as Bestseller</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={menuSaving}
                className="w-full py-3 bg-brand-500 hover:bg-brand-600 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition touch-target"
              >
                {menuSaving ? 'Adding...' : 'Add Dish to Menu'}
              </button>
            </form>
          </div>

          {/* Current Menu Items List */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-surface-200/80 shadow-sm">
            <h3 className="text-base font-black text-surface-900 mb-4">
              Current Menu ({selectedRestaurant.menu?.length || 0} dishes)
            </h3>
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {(selectedRestaurant.menu || []).map((item) => (
                <div
                  key={item._id}
                  className="p-3.5 rounded-2xl border border-surface-200 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-surface-900 truncate">{item.name}</p>
                    <p className="text-xs text-surface-500 font-medium">
                      ₹{item.price} • {item.category} • {item.isVeg ? 'Veg' : 'Non-Veg'}
                    </p>
                  </div>
                  <div className="flex items-center space-x-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleMenuItem(item)}
                      className={`text-[11px] font-black px-2.5 py-1.5 rounded-lg transition ${
                        item.isAvailable === false
                          ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                          : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      }`}
                    >
                      {item.isAvailable === false ? 'Unavailable' : 'In Stock'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMenuItem(item._id)}
                      className="text-surface-400 hover:text-rose-500 p-1.5 touch-target"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PROFILE SETTINGS */}
      {activeTab === 'profile' && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-surface-200/80 shadow-sm max-w-xl">
          <h3 className="text-base font-black text-surface-900 mb-4">Account Profile</h3>

          {profileMessage && (
            <div className="mb-4 p-3 bg-emerald-50 text-emerald-800 rounded-2xl text-xs font-bold">
              {profileMessage}
            </div>
          )}

          <form onSubmit={handleProfileSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-black text-surface-700 mb-1">Full Name</label>
              <input
                type="text"
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-black text-surface-700 mb-1">Email Address</label>
              <input
                type="email"
                value={user?.email || ''}
                disabled
                className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-100 text-surface-400 font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-black text-surface-700 mb-1">Contact Phone</label>
              <input
                type="text"
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-black text-surface-700 mb-1">Default Address</label>
              <input
                type="text"
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                placeholder="Street, Locality, City"
                className="w-full p-3 border border-surface-200 rounded-xl text-xs sm:text-sm bg-surface-50 font-medium"
              />
            </div>
            <button
              type="submit"
              disabled={profileSaving}
              className="w-full py-3 bg-brand-500 hover:bg-brand-600 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition touch-target"
            >
              {profileSaving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </form>
        </div>
      )}

      {/* Tax Invoice Modal */}
      <InvoiceModal
        order={invoiceOrder}
        isOpen={!!invoiceOrder}
        onClose={() => setInvoiceOrder(null)}
      />
    </div>
  );
};

export default Dashboard;
