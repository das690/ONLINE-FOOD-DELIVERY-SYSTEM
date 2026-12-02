import { io } from 'socket.io-client';
import { getActiveApiOrigin } from './api';

const rawSocketUrl =
  import.meta.env.VITE_SOCKET_URL ||
  import.meta.env.VITE_API_URL ||
  'https://online-food-delivery-system-i0ik.onrender.com';

// Sockets connect to root server, not the /api route
const configuredSocketUrl = rawSocketUrl.replace(/\/api\/?$/, '').replace(/\/+$/, '');

let socket = null;
let currentSocketUrl = null;

/**
 * Get or create a singleton Socket.io connection.
 * Prevents multiple connections across components.
 */
export const getSocket = () => {
  const targetUrl = getActiveApiOrigin() || configuredSocketUrl;

  if (socket && currentSocketUrl !== targetUrl) {
    socket.disconnect();
    socket = null;
  }

  if (!socket) {
    currentSocketUrl = targetUrl;
    socket = io(targetUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
      timeout: 15000,
      autoConnect: true,
    });

    socket.on('connect', () => {
      console.log('Socket.io connected:', socket.id);
    });

    socket.on('connect_error', (err) => {
      console.warn('Socket.io connection error:', err.message);
    });

    socket.on('disconnect', (reason) => {
      console.log('Socket.io disconnected:', reason);
    });
  }

  return socket;
};

/**
 * Disconnect and cleanup the socket connection.
 */
export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentSocketUrl = null;
  }
};

export default getSocket;
