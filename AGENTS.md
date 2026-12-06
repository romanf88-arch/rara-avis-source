# For AI coding agents

You are helping a person set up their own copy of Rara Avis, a dictionary and vocabulary study app.

1. Read [README.md](README.md) to learn what the app is, then follow [SETUP.md](SETUP.md) with the person, one step at a time.
2. Ask first whether they want Part A only (no accounts but GitHub) or Part B too (their own Firebase project with sign-in, sync, and Gemini).
3. Steps marked "You" happen in websites where the person is signed in. Tell them exactly what to click and what to give you, then wait. Steps marked "Agent" are yours.
4. Keep the rules at the end of SETUP.md. Never handle passwords or the App Check debug token, and never turn on billing. Ask before creating a repository, pushing, or publishing rules.
5. Run `npm test` after every change to the code or settings.

Commands: `npm install`, `npm test`, `npm run build -- --minify` (the site, into `dist/`), `npm run build -- --minify --demo` (a demo with no Firebase project), `npm run build -- --fake` (a stand-in for Firebase and Gemini, for testing screens).
