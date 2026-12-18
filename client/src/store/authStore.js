import { create } from 'zustand';
import api from '../services/api.js';

function normalizeUser(user) {
  if (!user) return null;
  const id = user._id || user.id;
  return { ...user, _id: id, id };
}

function persistSession({ token, refreshToken, user }) {
  const cleanUser = normalizeUser(user);
  if (token) localStorage.setItem('interviewhub_token', token);
  if (refreshToken) localStorage.setItem('interviewhub_refresh_token', refreshToken);
  if (cleanUser) localStorage.setItem('interviewhub_user', JSON.stringify(cleanUser));
  return cleanUser;
}

function clearSessionStorage() {
  localStorage.removeItem('interviewhub_token');
  localStorage.removeItem('interviewhub_refresh_token');
  localStorage.removeItem('interviewhub_user');
}

export const useAuthStore = create((set) => ({
  user: null,
  token: localStorage.getItem('interviewhub_token') || null,
  isAuthenticated: false,
  isInitializing: true,
  isSubmitting: false,
  error: null,

  setUser: (user) => {
    const normalized = normalizeUser(user);
    if (normalized) {
      localStorage.setItem('interviewhub_user', JSON.stringify(normalized));
    }
    set({ user: normalized });
  },

  initAuth: async () => {
    const token = localStorage.getItem('interviewhub_token');
    if (!token || token === 'null' || token === 'undefined') {
      clearSessionStorage();
      set({ user: null, token: null, isAuthenticated: false, isInitializing: false });
      return;
    }

    try {
      const res = await api.get('/auth/me');
      const user = normalizeUser(res.data?.data?.user);
      if (!user) throw new Error('Invalid session');
      localStorage.setItem('interviewhub_user', JSON.stringify(user));
      set({
        user,
        token: localStorage.getItem('interviewhub_token') || token,
        isAuthenticated: true,
        isInitializing: false,
        error: null
      });
    } catch {
      clearSessionStorage();
      set({
        user: null,
        token: null,
        isAuthenticated: false,
        isInitializing: false
      });
    }
  },

  login: async (email, password) => {
    set({ isSubmitting: true, error: null });
    try {
      const res = await api.post('/auth/login', { email, password });
      const { token, refreshToken, user } = res.data?.data || {};
      if (!token || !user) {
        throw new Error(res.data?.message || 'Invalid server response');
      }
      const cleanUser = persistSession({ token, refreshToken, user });
      set({ user: cleanUser, token, isAuthenticated: true, isSubmitting: false, error: null });
      return { success: true };
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Invalid email or password.';
      set({ error: msg, isSubmitting: false });
      return { success: false, error: msg };
    }
  },

  demoLogin: async (role = 'interviewer') => {
    set({ isSubmitting: true, error: null });
    try {
      const res = await api.post('/auth/demo-login', { role });
      const { token, refreshToken, user } = res.data?.data || {};
      if (!token || !user) {
        throw new Error(res.data?.message || 'Demo login unavailable');
      }
      const cleanUser = persistSession({ token, refreshToken, user });
      set({ user: cleanUser, token, isAuthenticated: true, isSubmitting: false, error: null });
      return { success: true };
    } catch (err) {
      const msg = err.response?.data?.message || 'Demo login is unavailable.';
      set({ error: msg, isSubmitting: false });
      return { success: false, error: msg };
    }
  },

  googleLogin: async ({ credential }) => {
    set({ isSubmitting: true, error: null });
    try {
      const res = await api.post('/auth/google', { credential });
      const { token, refreshToken, user } = res.data?.data || {};
      if (!token || !user) {
        throw new Error(res.data?.message || 'Google login failed');
      }
      const cleanUser = persistSession({ token, refreshToken, user });
      set({ user: cleanUser, token, isAuthenticated: true, isSubmitting: false, error: null });
      return { success: true };
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Google authentication failed.';
      set({ error: msg, isSubmitting: false });
      return { success: false, error: msg };
    }
  },

  completeOAuthToken: async (token) => {
    if (!token) return { success: false, error: 'Missing authentication token.' };
    localStorage.setItem('interviewhub_token', token);
    try {
      const res = await api.get('/auth/me');
      const user = normalizeUser(res.data?.data?.user);
      if (!user) throw new Error('Invalid OAuth session');
      localStorage.setItem('interviewhub_user', JSON.stringify(user));
      set({ user, token, isAuthenticated: true, isInitializing: false, isSubmitting: false, error: null });
      return { success: true };
    } catch (err) {
      clearSessionStorage();
      const msg = err.response?.data?.message || 'Failed to verify OAuth session.';
      set({ user: null, token: null, isAuthenticated: false, error: msg });
      return { success: false, error: msg };
    }
  },

  register: async (userData) => {
    set({ isSubmitting: true, error: null });
    try {
      const res = await api.post('/auth/register', userData);
      const { token, refreshToken, user } = res.data?.data || {};
      if (!token || !user) {
        throw new Error(res.data?.message || 'Registration failed');
      }
      const cleanUser = persistSession({ token, refreshToken, user });
      set({ user: cleanUser, token, isAuthenticated: true, isSubmitting: false, error: null });
      return { success: true };
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Registration failed.';
      set({ error: msg, isSubmitting: false });
      return { success: false, error: msg };
    }
  },

  requestRegisterOtp: async (userData) => {
    set({ isSubmitting: true, error: null });
    try {
      const res = await api.post('/auth/register-otp', userData);
      set({ isSubmitting: false });
      return { success: true, message: res.data?.message };
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to dispatch verification code.';
      set({ error: msg, isSubmitting: false });
      return { success: false, error: msg };
    }
  },

  verifyRegisterOtp: async ({ email, otp }) => {
    set({ isSubmitting: true, error: null });
    try {
      const res = await api.post('/auth/verify-otp', { email, otp });
      const { token, refreshToken, user } = res.data?.data || {};
      if (!token || !user) {
        throw new Error(res.data?.message || 'Verification failed');
      }
      const cleanUser = persistSession({ token, refreshToken, user });
      set({ user: cleanUser, token, isAuthenticated: true, isSubmitting: false, error: null });
      return { success: true };
    } catch (err) {
      const msg = err.response?.data?.message || 'Invalid or expired verification code.';
      set({ error: msg, isSubmitting: false });
      return { success: false, error: msg };
    }
  },

  resendOtp: async (email, purpose = 'registration') => {
    try {
      const res = await api.post('/auth/resend-otp', { email, purpose });
      return { success: true, message: res.data?.message };
    } catch (err) {
      return { success: false, error: err.response?.data?.message || 'Failed to resend code.' };
    }
  },

  logout: async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Clear local session regardless
    }
    clearSessionStorage();
    set({ user: null, token: null, isAuthenticated: false, error: null });
  }
}));
