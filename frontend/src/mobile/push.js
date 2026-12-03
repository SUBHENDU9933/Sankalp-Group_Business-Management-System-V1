// Background push notifications for the mobile app (/m).
// The phone subscribes through the /m service worker; the server (send-push Edge
// Function) delivers every new notification even when the app is closed.
import { supabase } from "@/lib/supabase";

// Public half of the VAPID key pair (safe to ship; the private half lives in Supabase Vault).
const VAPID_PUBLIC_KEY = "BJyGon1oMy5irRscTDogfghW8gy5Wy4JKWNWIoL-ZLUXTZd5jS4SwjYtiO57rToR8H1bcFsq0i8SPDsNeDcd-DE";

const toBytes = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export const pushPermission = () => (pushSupported() ? Notification.permission : "unsupported");

const registration = async () => {
  const reg = (await navigator.serviceWorker.getRegistration("/m/")) || (await navigator.serviceWorker.register("/m-sw.js", { scope: "/m/" }));
  await navigator.serviceWorker.ready;
  return reg;
};

const save = async (sub) => {
  const j = sub.toJSON();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent.slice(0, 200),
  });
  if (error) throw error;
};

// Ask permission (must be called from a tap) and register this phone.
export const enablePush = async () => {
  if (!pushSupported()) throw new Error("This browser does not support notifications. Use Chrome and install the app.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them in Chrome → Site settings → Notifications.");
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC_KEY) });
  await save(sub);
  return true;
};

// Already allowed: make sure this phone's subscription is saved for the current user
// (e.g. after a different person signs in on the same phone).
export const syncPush = async () => {
  try {
    if (pushPermission() !== "granted") return false;
    const reg = await registration();
    const sub = await reg.pushManager.getSubscription();
    if (!sub) { await enablePush(); return true; }
    await save(sub);
    return true;
  } catch (_) { return false; }
};

// Stop pushes to this phone (used on sign-out so the next person doesn't get them).
export const disablePush = async () => {
  try {
    if (!pushSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration("/m/");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  } catch (_) { /* ignore */ }
};
