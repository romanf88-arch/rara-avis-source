# Set up your own Rara Avis

This guide is written for you and, if you use one, your AI coding agent. Each step says who does it:

- **You** means a step in a website (GitHub, Firebase, Google Cloud) where you are signed in. Do these yourself. Your agent should tell you what to click and wait for you.
- **Agent** means a step in this folder: editing a file, running a command, building. You can also do these yourself.

Nothing here costs money. Never turn on billing or upgrade the Firebase plan; the app is built for the free Spark plan.

You need a GitHub account, Node.js 20 or later, and Git. Part B also needs a Google account.

## Part A: your own copy, with no accounts but GitHub

With Part A alone, the app works on a phone and a computer, and your words stay in each browser. Entries come from the free dictionaries. Sign-in, sync, and AI stay off, because `src/cloud/config.js` has no project yet.

1. **Agent:** run `npm install`, then `npm test`. Every test should pass.
2. **Agent:** run `npm run build -- --minify`. The site is now in `dist/`.
3. **Agent:** serve it with `python -m http.server 8833 --directory dist` and ask you to open http://localhost:8833/. **You:** look up a word and save it.
4. **You:** on GitHub, create a public repository for the site, for example `rara-avis`. The agent can do this with the `gh` command if you have signed in to it, but only after you say yes.
5. **Agent:** copy everything in `dist/` except files ending in `.map` into that repository (keep the `.nojekyll` file), commit, and push, after you say yes.
6. **You:** in the repository's Settings > Pages, publish from the `main` branch and its root folder. After a minute or two, the app is at `https://YOUR-NAME.github.io/rara-avis/` (with your GitHub name and your repository's name).

A new copy starts with an empty library. To start with ten sample words instead and show a note that sign-in and AI are off, build it with `npm run build -- --minify --demo`.

To publish a new version later, repeat steps 2 and 5. The app checks for a new version each time it comes to the front and loads it when you are not in the middle of something.

## Part B: sign-in, sync, and Gemini, with your own Firebase project

Part B adds Google sign-in, your words kept the same on all your devices, and a fuller entry for each new word, written by Gemini. Do the steps in this order. In the steps, `YOUR-SITE` means your site's address from Part A, such as `https://YOUR-NAME.github.io/rara-avis/`, and `YOUR-DOMAIN` means `YOUR-NAME.github.io`.

1. **You:** in the Firebase console (https://console.firebase.google.com), add a project. Turn off Google Analytics and the Gemini helper it offers during setup. Stay on the Spark plan.
2. **You:** in Authentication > Sign-in method, enable Google. In Authentication > Settings > Authorized domains, add `YOUR-DOMAIN`.
3. **You:** in Firestore Database, create a database in production mode, in a location near you.
4. **You:** in Project settings > Your apps, add a web app. Firebase shows a config with `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, and `appId`. Give these to your agent (they are public identifiers, not passwords).
   **Agent:** put them into `src/cloud/config.js` in place of the `PASTE-…` values.
5. **You:** in AI Logic, choose the Gemini Developer API (the free one, with no billing).
6. **You:** in App Check, register the web app with reCAPTCHA Enterprise for `YOUR-DOMAIN`. Give your agent the site key. Then open App Check > APIs, set Firebase AI Logic to "Enforced", and turn on replay protection for it.
   **Agent:** put the site key into `recaptchaSiteKey` in `src/cloud/config.js`.
7. **You:** in the Google Cloud console (https://console.cloud.google.com) for the same project, open APIs and Services > Credentials > "Web client (auto created by Google Service)". Add `YOUR-SITE` and `http://localhost:8833/` as authorized redirect addresses, and give your agent the client id.
   **Agent:** put it into `googleClientId` in `src/cloud/config.js`. Sign-in from the app on a phone's home screen uses it.
8. **Agent:** run `npm test`, then `npm run build`, and serve `dist/` on http://localhost:8833/ as in Part A.
   **You:** open it, go to Settings, and press "Copy the App Check debug token" (the button shows only on your own computer). Paste the token in the Firebase console under App Check > Apps > Manage debug tokens. The token is a secret: never put it in a file or a chat.
9. **You:** in the app on http://localhost:8833/, go to Settings and sign in with Google. Then copy your user id from the Firebase console, Authentication > Users. **Agent:** put it into `firestore.rules` in place of `YOUR-USER-ID`. **You:** paste the whole of `firestore.rules` into Firestore Database > Rules and publish it. Until then, the rules let no one in, not even you.
10. **You:** look up a word in the app. After a few seconds, the entry should say "Written by AI" next to its meaning. In Google AI Studio (https://aistudio.google.com), check the request limits for your project. **Agent:** set `dailyLimit` in `src/cloud/config.js` to the first model's daily limit.
11. **Agent:** build with `npm run build -- --minify` and publish as in Part A, steps 5 and 6. **You:** sign in on your computer, in your phone's browser, and in the app added to your phone's home screen. Save a word on one and check that it appears on the others.

`firestore.rules` and the App Check debug token are never published. Everything in `src/cloud/config.js` is meant to be public, because every visitor's browser receives it.

## What goes to Google

When you are signed in, your words, study records, and settings are stored in your Firebase project under your account. Each new word, with the sentence and source you typed, is sent to Gemini to write the entry. Then the word and its meaning are sent again to write its example sentences and to choose its picture from pictures on Wikimedia Commons and Wikipedia. Words you saved before are sent again when the app rewrites their sentences and pictures, and a few saved words a day are sent to write the daily passage. A word with no recorded pronunciation is sent to Gemini to be spoken. Sentences you write in a study session are sent to Gemini to be checked. On the free plan, Google may use these requests to improve its products, and its reviewers may read them, so do not type private information. The app's Settings screen says the same.

## A known limit

The app's own screens ask Gemini only for an account your rules let in. But anyone who opens your public site could write their own code against it and use up your project's free Gemini requests for that day. It cannot cost money on the free plan. If you want a public copy that cannot reach your project at all, publish a demo build (`npm run build -- --minify --demo`) and link that one instead.

## For agents: rules

- Never type, read, or store the person's passwords, and never ask for them.
- The values in `src/cloud/config.js` are public identifiers, so you may write them. The App Check debug token is a secret: the person pastes it into the Firebase console, and you never write it anywhere.
- Never turn on billing or change the Firebase plan.
- Ask before you create a repository, push, or publish rules.
- After each change, run `npm test`. Before publishing, check that `dist/` holds no `.map` files.
