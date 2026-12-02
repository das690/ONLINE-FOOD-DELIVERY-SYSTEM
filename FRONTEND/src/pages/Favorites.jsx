import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import api from '../utils/api';
import { setFavorites } from '../redux/authSlice';
import RestaurantCard from '../components/RestaurantCard';
import { Heart } from 'lucide-react';

const Favorites = () => {
  const dispatch = useDispatch();
  const { isAuthenticated, favorites } = useSelector((state) => state.auth);
  const [favoriteRestaurants, setFavoriteRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchFavorites = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/auth/me');
      const favList = Array.isArray(response.data?.favorites) ? response.data.favorites : [];
      setFavoriteRestaurants(favList);
      dispatch(setFavorites(favList.map((f) => (typeof f === 'object' && f !== null ? f._id : f))));
    } catch (err) {
      console.error('Failed to load favorites', err);
      setError('Could not load saved favorites. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchFavorites();
    } else {
      setLoading(false);
    }
  }, [isAuthenticated, fetchFavorites]);

  const visibleFavorites = favoriteRestaurants.filter((r) => favorites.includes(r._id));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-32">
      <div className="flex items-center space-x-2 text-rose-500 mb-2">
        <Heart className="w-5 h-5 fill-rose-500" />
        <span className="text-xs font-black uppercase tracking-wider">Your Curated Collection</span>
      </div>
      <h1 className="text-2xl sm:text-3xl font-black text-surface-900 tracking-tight mb-8">
        Saved Favorite Restaurants
      </h1>

      {loading ? (
        <div className="py-20 text-center">
          <div className="w-10 h-10 border-4 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-xs text-surface-500 font-bold">Loading favorites...</p>
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 p-8 rounded-3xl text-center max-w-md mx-auto my-12 shadow-sm">
          <p className="font-bold text-sm mb-4">{error}</p>
          <button
            type="button"
            onClick={fetchFavorites}
            className="bg-rose-600 text-white px-5 py-2.5 rounded-xl text-xs font-bold hover:bg-rose-700 transition touch-target"
          >
            Retry
          </button>
        </div>
      ) : visibleFavorites.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-surface-200 shadow-sm max-w-md mx-auto my-12">
          <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-4">
            <Heart className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-black text-surface-900 mb-1">No favorite restaurants yet</h3>
          <p className="text-xs sm:text-sm text-surface-500 mb-6 font-medium leading-relaxed">
            Tap the heart icon on any restaurant card to save your top craving destinations for lightning one-tap access!
          </p>
          <Link
            to="/"
            className="inline-flex items-center space-x-2 bg-brand-500 text-white font-black text-xs px-6 py-3 rounded-2xl shadow-md shadow-brand-500/25 hover:bg-brand-600 transition touch-target"
          >
            <span>Explore Restaurants</span>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {visibleFavorites.map((restaurant) => (
            <RestaurantCard key={restaurant._id} restaurant={restaurant} />
          ))}
        </div>
      )}
    </div>
  );
};

export default Favorites;
