/**
 * Service Worker für echten Offline-Betrieb über GitHub Pages
 * Strategie: Network-first mit automatischem Cache-Fallback
 */
var CACHE_NAME = "musik-ag-studie-v3";

var CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./config.js",
  "./scoring.js",
  "./audio_engine.js",
  "./app.js"
];

var OPTIONAL_AUDIO = [
  "./audio/instrumental.mp3",
  "./audio/vokal.mp3"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CORE_ASSETS).then(function () {
        return Promise.all(
          OPTIONAL_AUDIO.map(function (url) {
            return fetch(url)
              .then(function (res) {
                if (res && res.ok) {
                  return cache.put(url, res);
                }
                return null;
              })
              .catch(function () {
                return null;
              });
          })
        );
      });
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") {
    return;
  }

  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(req)
      .then(function (networkRes) {
        if (networkRes && networkRes.ok) {
          var clone = networkRes.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, clone);
          });
        }
        return networkRes;
      })
      .catch(function () {
        return caches.match(req).then(function (cachedRes) {
          if (cachedRes) {
            return cachedRes;
          }
          if (req.mode === "navigate") {
            return caches.match("./index.html");
          }
          return new Response("Offline – Ressource nicht im Cache.", {
            status: 503,
            statusText: "Service Unavailable"
          });
        });
      })
  );
});
