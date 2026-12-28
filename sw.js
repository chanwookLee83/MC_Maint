// 알림 클릭 → 해당 탭으로 이동 (의뢰 알림이면 의뢰 탭)
// Firebase SDK 보다 먼저 등록 : SDK 가 직접 띄운 알림(data.FCM_MSG)도 여기서 처리해
// 이미 열려 있는(백그라운드) 앱으로 복귀 · 새 창 중복 열림 방지
self.addEventListener('notificationclick', e => {
  e.stopImmediatePropagation();
  e.notification.close();
  const nd = e.notification.data || {};
  const tab = nd.tab || (nd.FCM_MSG && nd.FCM_MSG.data && nd.FCM_MSG.data.tab) || null;
  const targetUrl = tab ? './?tab=' + tab : './';

  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      if (list.length > 0) {
        const client = list.find(c => c.focused) || list[0];
        // 앱이 이미 열려 있으면 메시지로 탭 이동 지시
        if (tab) client.postMessage({ type: 'GOTO_TAB', tab });
        return client.focus();
      }
      // 앱이 닫혀 있으면 URL 파라미터로 열기
      return clients.openWindow(targetUrl);
    })
  );
});

// Firebase Messaging compat (백그라운드 FCM 수신용)
importScripts('https://www.gstatic.com/firebasejs/12.13.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.13.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyAaqbae8isyjMsCbO7mhPjQSI0DlBwJ_Sk",
  authDomain: "maintenance-app-3632e.firebaseapp.com",
  projectId: "maintenance-app-3632e",
  storageBucket: "maintenance-app-3632e.firebasestorage.app",
  messagingSenderId: "678083184973",
  appId: "1:678083184973:web:fdee29ea69f1161b204f04"
});

const messaging = firebase.messaging();

// 푸시로 띄운 알림 tag 를 열려 있는(백그라운드) 앱에 알림 → 앱의 폴링 폴백 알림이 같은 의뢰를 또 띄우지 않음
function notifyClientsShown(tag) {
  return clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(list => list.forEach(c => c.postMessage({ type: 'PUSH_SHOWN', tag })))
    .catch(() => {});
}

// 앱이 백그라운드(화면에 안 보임)일 때 FCM 메시지 수신 → OS 알림 표시
// 서버는 data 전용 메시지로 보냄 → 여기서만 1번 표시 (tag 같으면 이전 알림 대체 + renotify 로 다시 울림)
messaging.onBackgroundMessage(payload => {
  const n = payload.notification || {};
  const d = payload.data || {};
  const title = d.title || n.title || '설비 알림';
  const body  = d.body  || n.body  || '';
  const tag   = d.tag || 'mms-push';
  return Promise.all([
    self.registration.showNotification(title, {
      body: body,
      icon: './icon-192.png',
      badge: './badge-96.png',
      vibrate: [200, 100, 200],
      tag,
      renotify: true,
      data: d
    }),
    notifyClientsShown(tag)
  ]);
});

// 페이지에서 직접 알림 요청 처리 (클라이언트 사이드 스케줄러용)
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const tag = event.data.tag || 'mms-scheduled';
    event.waitUntil(
      self.registration.showNotification(event.data.title, {
        body: event.data.body,
        icon: './icon-192.png',
        badge: './badge-96.png',
        vibrate: [200, 100, 200],
        tag,
        renotify: !!event.data.renotify,
        data: event.data.notifData || {}
      })
    );
  }
});

// ── 캐시 (버전 올림) ──
const CACHE = 'mms-v194';
const ASSETS = [
  './index.html',
  './manifest.json',
  './icon-192.png',
  './badge-96.png',
  './icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = req.url;

  // 외부 API/SDK는 항상 네트워크
  if (url.includes('firestore.googleapis.com') ||
      url.includes('firebase') ||
      url.includes('gstatic.com') ||
      url.includes('googleapis.com')) {
    e.respondWith(fetch(req));
    return;
  }

  // HTML/네비게이션은 네트워크 우선 → 최신 화면을 항상 반영
  // (오프라인일 때만 캐시로 폴백)
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put('./index.html', copy));
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // 정적 자원은 캐시 우선
  e.respondWith(
    caches.match(req).then(r => r || fetch(req))
  );
});
