// The Firebase project this app talks to. Until the values below are filled in, CLOUD is null and the app
// runs without sign-in, sync, or AI: everything stays in the browser, and entries come only from the free
// dictionaries. SETUP.md says where each value comes from.
//
// These values are public identifiers, not passwords. Firebase's own documentation says the web config may
// be published. Who may read or write is decided by the Firestore rules (firestore.rules) and by App Check
// in the Firebase console.
const PROJECT = {
  // Firebase console > Project settings > Your apps > the web app > SDK setup and configuration > Config.
  firebase: {
    apiKey: 'PASTE-API-KEY',
    authDomain: 'PASTE-PROJECT-ID.firebaseapp.com',
    projectId: 'PASTE-PROJECT-ID',
    storageBucket: 'PASTE-PROJECT-ID.firebasestorage.app',
    messagingSenderId: 'PASTE-SENDER-ID',
    appId: 'PASTE-APP-ID',
  },
  // The reCAPTCHA Enterprise site key registered in App Check for your site's domain. A site key is public:
  // it is sent to every visitor's browser.
  recaptchaSiteKey: 'PASTE-RECAPTCHA-SITE-KEY',
  // The "Web client" OAuth client id (Google Cloud console > APIs and Services > Credentials), used for
  // sign-in from the home-screen app. Its allowed return addresses must include your site's address.
  googleClientId: 'PASTE-OAUTH-CLIENT-ID',
  // The models to ask, in order. The next one is tried when one is busy, refuses, or does not answer.
  // These worked on the free plan in December 2026; check the models and limits AI Studio lists for your
  // project. thinking: 'LOW' asks for less deliberation; null leaves the setting out. timeoutMs is how long
  // to wait for a full entry; shorter requests wait a third as long.
  models: [
    { id: 'gemini-3.5-flash-lite', thinking: null, timeoutMs: 20000 },
    { id: 'gemini-4-hydrogen', thinking: 'LOW', timeoutMs: 45000 },
  ],
  // Requests per day for the first model on the free plan (AI Studio shows your project's limits).
  dailyLimit: 500,
  // Speech for a word that has no recording on Wiktionary, asked in turn like the models above. voice is one
  // of Google's ready-made voices.
  speech: {
    models: [
      { id: 'gemini-3.8-flash-tts', timeoutMs: 20000 },
      { id: 'gemini-3.8-flash-lite-tts', timeoutMs: 20000 },
    ],
    voice: 'Charon',
    dailyLimit: 20,
  },
};

// Sign-in, sync, and AI stay off until the project's values are filled in.
export const CLOUD = PROJECT.firebase.apiKey.startsWith('PASTE') ? null : PROJECT;
