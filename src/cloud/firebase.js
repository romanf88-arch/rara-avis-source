// The only file that talks to Firebase. It is loaded after the first screen is drawn.
// connect(config) returns the same small set of functions as the stand-in in fake.js:
//   onUser(fn) signIn() finishReturn(idToken) signOut() remote(uid) generate(request)
//
// This file cannot run in the test suite. It was written from the SDK's type files (firebase 13.4.0)
// and is checked against a real project.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithCredential, onAuthStateChanged, signOut } from 'firebase/auth';
import {
  initializeFirestore, memoryLocalCache, collection, doc, query, where, orderBy, onSnapshot, writeBatch, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { getAI, getGenerativeModel, GoogleAIBackend, ResponseModality, Schema, ThinkingLevel } from 'firebase/ai';
import { inBatches } from '../sync/batches.js';

/** The plain schema from src/ai/*.js in the form the SDK wants. */
function toSchema(plain) {
  if (plain.type === 'object') {
    const required = plain.required || [];
    return Schema.object({
      properties: Object.fromEntries(Object.entries(plain.properties).map(([key, value]) => [key, toSchema(value)])),
      optionalProperties: Object.keys(plain.properties).filter((key) => !required.includes(key)),
    });
  }
  if (plain.type === 'array') return Schema.array({ items: toSchema(plain.items) });
  if (plain.type === 'boolean') return Schema.boolean();
  if (plain.type === 'integer') return Schema.integer();
  if (plain.enum) return Schema.enumString({ enum: plain.enum });
  return Schema.string();
}

/**
 * Which limit a refused request hit: 'day' when the error names a daily quota, 'minute' for any other
 * "too many requests" answer, null when the error is something else.
 */
function limitHit(error) {
  const status = error && error.customErrorData && error.customErrorData.status;
  const text = `${(error && error.message) || ''} ${JSON.stringify((error && error.customErrorData) || {})}`;
  if (status !== 429 && !/RESOURCE_EXHAUSTED|quota/i.test(text)) return null;
  return /per ?day|daily/i.test(text) ? 'day' : 'minute';
}

export async function connect(config) {
  // On this computer's preview, App Check accepts a debug token that is registered by hand in the console.
  // The SDK prints the token in the browser console. It is never written to a file.
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (local) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  // Test switches for the local preview only, read from localStorage key "rara-avis:debug" as JSON:
  // sameApp (Gemini through the signed-in app), noLimited (ordinary App Check tokens).
  let test = {};
  if (local) {
    try {
      test = JSON.parse(localStorage.getItem('rara-avis:debug') || '{}') || {};
    } catch {
      test = {};
    }
  }
  // With a debug token the provider is never asked, but the SDK still wants one, so the preview gets a
  // stand-in key when the real one is not set yet. Without any key App Check is left off, and Gemini,
  // which requires it, refuses requests.
  const siteKey = config.recaptchaSiteKey || (local ? 'preview-only' : '');
  const checked = (app) => {
    if (siteKey) initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
    return app;
  };

  const app = checked(initializeApp(config.firebase));
  const auth = getAuth(app);
  // The browser database is this app's local copy, so Firestore keeps nothing on the device.
  const db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });

  // Gemini is reached through a second app instance that has no sign-in attached. The SDK adds the
  // signed-in person's ID token (uid, email, name) to every request of an app that has one, and
  // requests to Gemini must carry no account details.
  const quiet = test.sameApp ? app : checked(initializeApp(config.firebase, 'gemini'));
  // Limited-use tokens let replay protection be switched on in the console, so one token serves one request.
  const ai = getAI(quiet, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: !test.noLimited });

  return {
    onUser(fn) {
      return onAuthStateChanged(auth, (user) => fn(user ? { uid: user.uid, email: user.email || '', name: user.displayName || '' } : null));
    },
    /** Must be called straight from a tap, or the browser blocks the popup. */
    signIn() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return signInWithPopup(auth, provider);
    },
    /** Finish a sign-in that went to Google with the whole page and came back with an ID token. */
    finishReturn(idToken) {
      return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    },
    signOut() {
      return signOut(auth);
    },

    /** The account's storage, in the shape sync/engine.js expects. Each document holds one JSON text. */
    remote(uid) {
      const home = doc(db, 'users', uid);
      const places = { entries: collection(home, 'entries'), log: collection(home, 'log') };
      const packed = (value) => ({ json: JSON.stringify(value), syncedAt: serverTimestamp() });
      return {
        listen({ cursor, onBatch, onError }) {
          const seen = { entries: false, log: false, profile: false };
          let announced = false;
          const deliver = (part, batch) => {
            seen[part] = true;
            if (!announced && seen.entries && seen.log && seen.profile) {
              announced = true;
              batch.ready = true;
            }
            onBatch(batch);
          };
          // Metadata changes are included so that going online is reported even when the result is empty.
          // Without them, an app opened offline with nothing new in the account would never learn that
          // the server has answered, and would never start sending.
          const options = { includeMetadataChanges: true };
          const watch = (part) => {
            const from = cursor && cursor[part] ? new Timestamp(cursor[part].s, cursor[part].n) : new Timestamp(0, 0);
            return onSnapshot(query(places[part], where('syncedAt', '>=', from), orderBy('syncedAt')), options, (snapshot) => {
              const items = [];
              let last = null;
              snapshot.docChanges().forEach((change) => {
                // A document this device is still sending comes back again once the server has it.
                if (change.type === 'removed' || change.doc.metadata.hasPendingWrites) return;
                const data = change.doc.data();
                try {
                  items.push(JSON.parse(data.json));
                } catch {
                  return;
                }
                if (data.syncedAt && (!last || data.syncedAt.toMillis() >= last.toMillis())) last = data.syncedAt;
              });
              const batch = { [part]: items };
              if (last) batch.cursor = { [part]: { s: last.seconds, n: last.nanoseconds } };
              // Until the server has answered, a result is only what this page already holds.
              if (snapshot.metadata.fromCache) {
                if (items.length) onBatch(batch);
                return;
              }
              if (items.length || !seen[part]) deliver(part, batch);
            }, onError);
          };
          let lastProfile = null;
          const stops = [
            watch('entries'),
            watch('log'),
            onSnapshot(home, options, (snapshot) => {
              if (snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return;
              const json = snapshot.exists() ? snapshot.data().json : null;
              if (seen.profile && json === lastProfile) return;
              lastProfile = json;
              let profile = null;
              try {
                profile = json ? JSON.parse(json) : null;
              } catch {
                profile = null;
              }
              deliver('profile', { profile });
            }, onError),
          ];
          return () => stops.forEach((stop) => stop());
        },

        /** Resolves when the server holds everything. While offline it waits. */
        async push({ entries = [], gone = [], log = [], profile = null }) {
          const writes = [
            ...[...entries, ...gone].map((entry) => [doc(places.entries, entry.id), packed(entry)]),
            ...log.map((record) => [doc(places.log, record.id), packed(record)]),
          ];
          if (profile) writes.push([home, packed(profile)]);
          // One request holds at most 500 writes and 10 MiB. An entry with his own photo is large.
          for (const part of inBatches(writes, { count: 400, bytes: 4000000, size: ([, data]) => data.json.length })) {
            const batch = writeBatch(db);
            part.forEach(([ref, data]) => batch.set(ref, data));
            await batch.commit();
          }
        },
      };
    },

    /**
     * Ask one Gemini model for one JSON answer. `which` is { id, thinking } from the config.
     * `images`, when given, are pictures for it to look at: [{ mimeType, data }] with the data as base64.
     * When Google refuses for too many requests, the error gets error.quota = 'day' or 'minute'.
     */
    async generate({ system, user, schema, images = [] }, which) {
      const generationConfig = { responseMimeType: 'application/json', responseSchema: toSchema(schema), temperature: 0.4 };
      if (which.thinking) generationConfig.thinkingConfig = { thinkingLevel: ThinkingLevel[which.thinking] };
      const model = getGenerativeModel(ai, { model: which.id, systemInstruction: system, generationConfig });
      try {
        // Each picture comes after its number, so the number in the answer can only mean that picture.
        const parts = images.flatMap((image, i) => [{ text: `Picture ${i + 1}:` }, { inlineData: { mimeType: image.mimeType, data: image.data } }]);
        const result = await model.generateContent(parts.length ? [{ text: user }, ...parts] : user);
        return JSON.parse(result.response.text());
      } catch (error) {
        const limit = limitHit(error);
        if (limit) error.quota = limit;
        throw error;
      }
    },

    /**
     * Ask one Gemini speech model to say a text. `which` is { id } from the config, `voice` a voice name.
     * Resolves to { mimeType, data }, the sound as base64. The model speaks the text exactly as written,
     * so the text holds only the word. The error gets error.quota as in generate().
     */
    async speak(text, which, voice) {
      const generationConfig = { responseModalities: [ResponseModality.AUDIO] };
      if (voice) generationConfig.speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } };
      const model = getGenerativeModel(ai, { model: which.id, generationConfig });
      try {
        const result = await model.generateContent(text);
        const parts = result.response.inlineDataParts() || [];
        const sound = parts.find((part) => part.inlineData && /^audio\//i.test(part.inlineData.mimeType || ''));
        if (!sound) throw new Error('The answer held no sound.');
        return { mimeType: sound.inlineData.mimeType, data: sound.inlineData.data };
      } catch (error) {
        const limit = limitHit(error);
        if (limit) error.quota = limit;
        throw error;
      }
    },
  };
}
