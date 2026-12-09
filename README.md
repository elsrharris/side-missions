# Side Missions

A little web app for sending real-life "side missions" to someone: a title, a message,
a heart reward and a pin on a real map. They get a mission notification, see the pin and
distance from where they are, tap Directions, and hit **Mission complete** to earn the hearts.

Works on phones (add it to the home screen) and on desktop. No build step: plain HTML/JS.

## What's in it
- `index.html`, `styles.css`, `app.js` – the app
- `store.js` – saving missions: Firebase Firestore when configured, otherwise demo mode (this browser only)
- `firebase-config.js` – paste your Firebase web config here
- `firestore.rules`, `firebase.json` – Firebase security rules and hosting setup
- `lib/leaflet` – the map library (Leaflet 1.9.4, BSD-2 licence)

Maps: OpenStreetMap data with CARTO tiles. Place search: OpenStreetMap Nominatim. Both free, no key.

## How sharing works
The first person opens the app, types their name and leaves the crew code empty: a new
crew is made. Tap your initial (top right) to see the crew code and **Copy invite link**.
The other person opens that link, types their name, and you're both in the same crew.
Either of you can send missions; the person who didn't create a mission gets the
**Mission complete** button for it.

## Setting up Firebase (one time, about 10 minutes)
1. Go to https://console.firebase.google.com and open your existing project or create one (free Spark plan is plenty).
2. **Build > Authentication > Get started > Sign-in method > Anonymous > Enable.**
3. **Build > Firestore Database > Create database** (production mode, a location near you).
4. **Project settings (cog) > Your apps > Web (</>)**, register an app, copy the `firebaseConfig` object
   into `firebase-config.js` as `window.FIREBASE_CONFIG = {...}`.
5. Publish the rules and the site:
   ```
   npm install -g firebase-tools
   firebase login
   firebase use --add            # pick your project
   firebase deploy               # uploads the site + firestore.rules
   ```
   You'll get a link like `https://your-project.web.app`. Open it on both phones.

## Try it locally
```
python3 -m http.server 8000
```
then open http://localhost:8000 (location only works on localhost or https).
