import { createSlice } from '@reduxjs/toolkit';

const safeParseJSON = (key) => {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch (_e) {
    localStorage.removeItem(key);
    return null;
  }
};

const userFromStorage = safeParseJSON('user');
const tokenFromStorage = localStorage.getItem('token') || null;

const initialState = {
  user: userFromStorage,
  token: tokenFromStorage,
  isAuthenticated: !!tokenFromStorage,
  favorites: (userFromStorage?.favorites || []).map(f => typeof f === 'object' && f !== null ? f._id : f),
  savedAddresses: userFromStorage?.savedAddresses || [],
  selectedCity: localStorage.getItem('selectedCity') || 'Bangalore',
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    loginSuccess: (state, action) => {
      state.user = action.payload.user;
      state.token = action.payload.token;
      state.isAuthenticated = true;
      state.savedAddresses = action.payload.user?.savedAddresses || [];
      state.favorites = (action.payload.user?.favorites || []).map(f => typeof f === 'object' && f !== null ? f._id : f);
      localStorage.setItem('user', JSON.stringify(action.payload.user));
      localStorage.setItem('token', action.payload.token);
    },
    logout: (state) => {
      state.user = null;
      state.token = null;
      state.isAuthenticated = false;
      state.favorites = [];
      state.savedAddresses = [];
      localStorage.removeItem('user');
      localStorage.removeItem('token');
    },
    updateUserProfile: (state, action) => {
      state.user = { ...state.user, ...action.payload };
      localStorage.setItem('user', JSON.stringify(state.user));
    },
    setSavedAddresses: (state, action) => {
      state.savedAddresses = action.payload;
      if (state.user) {
        state.user.savedAddresses = action.payload;
        localStorage.setItem('user', JSON.stringify(state.user));
      }
    },
    setFavorites: (state, action) => {
      state.favorites = action.payload;
      if (state.user) {
        state.user.favorites = action.payload;
        localStorage.setItem('user', JSON.stringify(state.user));
      }
    },
    toggleFavoriteLocal: (state, action) => {
      const restId = action.payload;
      const index = state.favorites.indexOf(restId);
      if (index > -1) {
        state.favorites.splice(index, 1);
      } else {
        state.favorites.push(restId);
      }
      if (state.user) {
        state.user.favorites = [...state.favorites];
        localStorage.setItem('user', JSON.stringify(state.user));
      }
    },
    setSelectedCity: (state, action) => {
      state.selectedCity = action.payload;
      localStorage.setItem('selectedCity', action.payload);
    }
  },
});

export const {
  loginSuccess,
  logout,
  updateUserProfile,
  setSavedAddresses,
  setFavorites,
  toggleFavoriteLocal,
  setSelectedCity
} = authSlice.actions;

export default authSlice.reducer;
