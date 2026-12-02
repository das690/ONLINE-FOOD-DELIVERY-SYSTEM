import React, { useState, useEffect } from 'react';
import { Bike, ShieldCheck, Navigation } from 'lucide-react';
import api from '../utils/api';

const LiveMapSimulator = ({ order, currentStatus, socket }) => {
  const [progress, setProgress] = useState(order?.deliveryCoordinates?.progressPercent ?? 35);

  useEffect(() => {
    if (order?.deliveryCoordinates?.progressPercent !== undefined) {
      setProgress(order.deliveryCoordinates.progressPercent);
    }
  }, [order?.deliveryCoordinates?.progressPercent]);

  // Listen for real-time driver GPS updates via Socket.io
  useEffect(() => {
    if (!socket || !order?._id) return;

    const handleLocationUpdate = (data) => {
      if (data?.orderId && data.orderId.toString() !== order._id.toString()) return;
      if (data?.coordinates?.progressPercent !== undefined) {
        setProgress(Math.min(100, Math.max(0, Number(data.coordinates.progressPercent))));
      }
    };

    socket.on('locationUpdate', handleLocationUpdate);
    return () => {
      socket.off('locationUpdate', handleLocationUpdate);
    };
  }, [socket, order?._id]);

  // Adjust progress automatically when status changes
  useEffect(() => {
    if (currentStatus === 'Delivered') {
      setProgress(100);
    } else if (currentStatus === 'Out for Delivery') {
      setProgress((prev) => (prev < 40 ? 60 : prev));
    } else if (currentStatus === 'Preparing') {
      setProgress((prev) => (prev < 20 ? 25 : prev));
    }
  }, [currentStatus]);

  // Compute bike SVG position along the exact cubic Bezier route:
  // M 50 160 C 130 70, 240 240, 350 100
  const t = Math.min(1, Math.max(0, progress / 100));
  const oneMinusT = 1 - t;
  const bikeX =
    oneMinusT ** 3 * 50 +
    3 * oneMinusT ** 2 * t * 130 +
    3 * oneMinusT * t ** 2 * 240 +
    t ** 3 * 350;
  const bikeY =
    oneMinusT ** 3 * 160 +
    3 * oneMinusT ** 2 * t * 70 +
    3 * oneMinusT * t ** 2 * 240 +
    t ** 3 * 100;

  // Simulated live driver movement (persisted + broadcasted)
  const handleSimulateStep = async () => {
    const nextProgress = Math.min(100, progress + 15);
    const nextLat = Number((12.9716 + (nextProgress / 100) * 0.015).toFixed(5));
    const nextLng = Number((77.5946 + (nextProgress / 100) * 0.018).toFixed(5));
    setProgress(nextProgress);

    if (order?._id) {
      try {
        await api.put(`/orders/${order._id}/location`, {
          lat: nextLat,
          lng: nextLng,
          progressPercent: nextProgress
        });
      } catch (_err) {
        if (socket) {
          socket.emit('sendDriverLocation', {
            orderId: order._id,
            lat: nextLat,
            lng: nextLng,
            progressPercent: nextProgress
          });
        }
      }
    }
  };

  return (
    <div className="bg-gradient-to-br from-surface-950 via-surface-900 to-surface-950 rounded-3xl p-5 sm:p-7 text-white shadow-2xl overflow-hidden relative border border-surface-800">
      {/* Background Matrix/Grid Pattern */}
      <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#f97316_1px,transparent_1px)] [background-size:16px_16px]"></div>

      {/* Header Info */}
      <div className="relative z-10 flex flex-wrap justify-between items-center gap-4 mb-4">
        <div className="flex items-center space-x-3">
          <div className="w-11 h-11 rounded-2xl bg-brand-500/20 border border-brand-500/40 flex items-center justify-center text-brand-400 shadow-inner">
            <Bike className="w-6 h-6 animate-bounce" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-[11px] uppercase tracking-wider text-brand-400 font-extrabold flex items-center space-x-1">
                <Navigation className="w-3 h-3" />
                <span>Live GPS Radar</span>
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            </div>
            <h4 className="text-base sm:text-lg font-black text-white">
              {progress >= 100 ? 'Rider has Arrived!' : `${Math.max(4, Math.round((100 - progress) * 0.3))} mins away`}
            </h4>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSimulateStep}
          disabled={progress >= 100}
          className="text-xs bg-brand-500 hover:bg-brand-600 disabled:opacity-40 text-white font-extrabold px-4 py-2 rounded-xl transition shadow-md shadow-brand-500/30 active:scale-95 touch-target"
        >
          {progress >= 100 ? 'Delivered' : 'Simulate Partner Movement ➔'}
        </button>
      </div>

      {/* Interactive Map Visual (SVG Canvas) */}
      <div className="relative z-10 w-full h-56 sm:h-64 bg-surface-950/80 rounded-2xl border border-surface-800 p-2 overflow-hidden flex items-center justify-center">
        <svg viewBox="0 0 400 240" className="w-full h-full select-none">
          <defs>
            <linearGradient id="routeGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#f97316" />
              <stop offset="50%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3.5" result="glow" />
              <feComposite in="SourceGraphic" in2="glow" operator="over" />
            </filter>
          </defs>

          {/* Road Network Background Lines */}
          <path d="M 10 70 L 390 70" stroke="#334155" strokeWidth="2" strokeDasharray="4 4" opacity="0.3" />
          <path d="M 10 180 L 390 180" stroke="#334155" strokeWidth="2" strokeDasharray="4 4" opacity="0.3" />
          <path d="M 120 10 L 120 230" stroke="#334155" strokeWidth="2" strokeDasharray="4 4" opacity="0.3" />
          <path d="M 280 10 L 280 230" stroke="#334155" strokeWidth="2" strokeDasharray="4 4" opacity="0.3" />

          {/* Delivery Route Path */}
          <path
            d="M 50 160 C 130 70, 240 240, 350 100"
            fill="none"
            stroke="#1e293b"
            strokeWidth="9"
            strokeLinecap="round"
          />
          <path
            d="M 50 160 C 130 70, 240 240, 350 100"
            fill="none"
            stroke="url(#routeGradient)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray="6 6"
            className="animate-pulse"
          />

          {/* Restaurant Pin */}
          <g transform="translate(50, 160)">
            <circle r="14" fill="#f97316" filter="url(#glow)" />
            <circle r="7" fill="#ffffff" />
            <text x="0" y="28" textAnchor="middle" fill="#fdba74" fontSize="10" fontWeight="bold">
              {order?.restaurant?.name ? order.restaurant.name.slice(0, 12) : 'Kitchen'}
            </text>
          </g>

          {/* Customer Home Pin */}
          <g transform="translate(350, 100)">
            <circle r="14" fill="#10b981" filter="url(#glow)" />
            <circle r="7" fill="#ffffff" />
            <text x="0" y="28" textAnchor="middle" fill="#6ee7b7" fontSize="10" fontWeight="bold">
              Home
            </text>
          </g>

          {/* Moving Delivery Partner Marker */}
          <g transform={`translate(${bikeX}, ${bikeY})`} style={{ transition: 'all 0.6s ease-out' }}>
            <circle r="18" fill="#f97316" opacity="0.3" className="animate-ping" />
            <circle r="14" fill="#f97316" filter="url(#glow)" />
            <circle r="11" fill="#0f172a" />
            <text x="0" y="4" textAnchor="middle" fill="#ffffff" fontSize="10">🛵</text>
          </g>
        </svg>

        {/* Live Status Badge overlay on Map */}
        <div className="absolute bottom-3 left-3 bg-surface-950/85 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-surface-700/60 flex items-center space-x-2 text-xs">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-surface-300 font-medium">Contactless Safe Delivery • Live Transit</span>
        </div>
      </div>

      {/* Progress Bar & Stages */}
      <div className="relative z-10 mt-5">
        <div className="w-full bg-surface-800 h-2.5 rounded-full overflow-hidden shadow-inner">
          <div
            className="bg-gradient-to-r from-brand-500 via-amber-400 to-emerald-500 h-full rounded-full transition-all duration-700 ease-out shadow-glow-brand"
            style={{ width: `${progress}%` }}
          ></div>
        </div>
        <div className="flex justify-between items-center text-xs text-surface-400 mt-2.5 font-bold">
          <span>Kitchen Pick-up</span>
          <span className={progress >= 50 ? 'text-brand-400 font-extrabold' : ''}>On Road</span>
          <span className={progress >= 95 ? 'text-emerald-400 font-extrabold' : ''}>Your Doorstep</span>
        </div>
      </div>
    </div>
  );
};

export default LiveMapSimulator;
