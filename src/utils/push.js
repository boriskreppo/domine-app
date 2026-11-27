import { getMessaging, getToken, deleteToken, isSupported } from 'firebase/messaging';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { app, db } from './firebase';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;
const TOKEN_KEY = 'domine_push_token';

const tokenRef = (token) => doc(db, 'domine_data', 'global_state', 'push_tokens', token);

// Da li ovaj uredjaj/browser uopste moze da prima push (na iOS-u samo instalirana PWA)
export const isPushAvailable = async () => {
  if (!VAPID_KEY) return false;
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return false;
  try {
    return await isSupported();
  } catch {
    return false;
  }
};

export const getPushStatus = () => {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY)) return 'enabled';
  return 'off';
};

export const enablePush = async (deviceId) => {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';

  const registration = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration
  });
  if (!token) throw new Error('FCM nije vratio token');

  await setDoc(tokenRef(token), { deviceId, createdAt: Date.now() });
  localStorage.setItem(TOKEN_KEY, token);
  return 'enabled';
};

export const disablePush = async () => {
  const token = localStorage.getItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_KEY);
  if (!token) return;
  try {
    await deleteDoc(tokenRef(token));
    await deleteToken(getMessaging(app));
  } catch (e) {
    console.warn('Push disable error:', e);
  }
};

// Pri startu osvezava token: FCM ume da ga promeni, a server brise nevazece.
// Ponovni upis vraca i dokument koji je server u medjuvremenu obrisao.
export const syncPushToken = async (deviceId) => {
  const oldToken = localStorage.getItem(TOKEN_KEY);
  if (!oldToken || !(await isPushAvailable()) || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(app), {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration
    });
    if (!token) {
      localStorage.removeItem(TOKEN_KEY);
      return;
    }
    await setDoc(tokenRef(token), { deviceId, createdAt: Date.now() }, { merge: true });
    if (token !== oldToken) await deleteDoc(tokenRef(oldToken));
    localStorage.setItem(TOKEN_KEY, token);
  } catch (e) {
    console.warn('Push sync error:', e);
  }
};

// Javlja serveru da je partija pokrenuta; server proverava u bazi da je to stvarno tacno
export const notifyGameStarted = (deviceId, startTime, pair, maxScore) => {
  fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceId,
      startTime,
      maxScore,
      player1: pair.player1,
      player2: pair.player2
    })
  }).catch((e) => console.warn('Push notify error:', e));
};
