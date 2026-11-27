/* global process */
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

if (!getApps().length) {
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
}

const db = getFirestore();
const STATE = db.doc('domine_data/global_state');
const META = db.doc('domine_data/push_meta');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (v) => String(v ?? '').slice(0, 40);

// Klijent upise partiju u bazu tek pri slanju zahteva, pa par puta pokusamo da je procitamo
const findStartedGame = async (deviceId, startTime) => {
  for (let i = 0; i < 4; i++) {
    const game = (await STATE.get()).data()?.currentGame;
    if (game && game.hostId === deviceId && game.startTime === startTime) return game;
    await sleep(600);
  }
  return null;
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { deviceId, startTime, player1, player2 } = req.body || {};
  if (!deviceId || !Number.isFinite(startTime)) return res.status(400).json({ error: 'bad request' });
  // Samo sveze pokrenute partije
  if (Math.abs(Date.now() - startTime) > 2 * 60 * 1000) return res.status(400).json({ error: 'stale' });

  const game = await findStartedGame(deviceId, startTime);
  if (!game) return res.status(403).json({ error: 'game not found' });

  // Jedna notifikacija po partiji
  const meta = (await META.get()).data();
  if (meta?.lastStart === startTime) return res.status(200).json({ skipped: 'already sent' });
  await META.set({ lastStart: startTime }, { merge: true });

  const tokenDocs = (await STATE.collection('push_tokens').get()).docs.filter(
    (d) => d.data().deviceId !== deviceId
  );
  if (!tokenDocs.length) return res.status(200).json({ sent: 0 });

  const response = await getMessaging().sendEachForMulticast({
    tokens: tokenDocs.map((d) => d.id),
    data: {
      title: 'Nova partija!',
      body: `${clean(player1)} VS ${clean(player2)} — do ${Number(game.maxScore) || 150}`,
      url: '/'
    },
    webpush: { headers: { Urgency: 'high', TTL: '3600' } }
  });

  // Brisemo tokene koji vise ne vaze
  const dead = [];
  response.responses.forEach((r, i) => {
    const code = r.error?.code;
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
      dead.push(tokenDocs[i].ref.delete());
    }
  });
  await Promise.all(dead);

  return res.status(200).json({ sent: response.successCount, failed: response.failureCount });
}
