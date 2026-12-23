import assert from "node:assert/strict";
import test from "node:test";

// Lightweight browser global mocks for client-side storage helpers.
function installBrowserMock() {
  const store = new Map();
  const listeners = new Map();
  const dataset = {};
  const win = {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => {
        store.set(key, String(value));
      },
      removeItem: (key) => {
        store.delete(key);
      },
    },
    addEventListener: (name, cb) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(cb);
    },
    removeEventListener: (name, cb) => {
      listeners.get(name)?.delete(cb);
    },
    dispatchEvent: (event) => {
      for (const cb of listeners.get(event.type) ?? []) cb(event);
      return true;
    },
  };
  const doc = { documentElement: { dataset } };
  globalThis.window = win;
  globalThis.document = doc;
  if (typeof globalThis.Event !== "function") {
    globalThis.Event = class MockEvent {
      constructor(type) {
        this.type = type;
      }
    };
  }
  return { store, dataset };
}

test("visual style defaults to vivid and persists minimal/vivid updates with events", async () => {
  const { store, dataset } = installBrowserMock();
  const mod = await import("../lib/visual-style.ts");

  assert.equal(mod.readVisualStyle(), "vivid");

  let notifications = 0;
  const unsub = mod.subscribeVisualStyle(() => {
    notifications += 1;
  });

  mod.setVisualStyle("minimal");
  assert.equal(store.get(mod.VISUAL_STYLE_STORAGE_KEY), "minimal");
  assert.equal(dataset.visualStyle, "minimal");
  assert.equal(mod.readVisualStyle(), "minimal");
  assert.equal(notifications, 1);

  mod.setVisualStyle("vivid");
  assert.equal(store.get(mod.VISUAL_STYLE_STORAGE_KEY), "vivid");
  assert.equal(dataset.visualStyle, "vivid");
  assert.equal(mod.readVisualStyle(), "vivid");
  assert.equal(notifications, 2);

  unsub();
  mod.setVisualStyle("minimal");
  assert.equal(notifications, 2);
});

test("sidebar collapsed state defaults to false and persists toggled state", async () => {
  const { store, dataset } = installBrowserMock();
  const mod = await import("../lib/visual-style.ts");

  assert.equal(mod.readSidebarCollapsed(), false);

  let notifications = 0;
  const unsub = mod.subscribeSidebarCollapsed(() => {
    notifications += 1;
  });

  mod.setSidebarCollapsed(true);
  assert.equal(store.get(mod.SIDEBAR_COLLAPSED_KEY), "1");
  assert.equal(dataset.sidebar, "collapsed");
  assert.equal(mod.readSidebarCollapsed(), true);
  assert.equal(notifications, 1);

  mod.setSidebarCollapsed(false);
  assert.equal(store.get(mod.SIDEBAR_COLLAPSED_KEY), "0");
  assert.equal(dataset.sidebar, "expanded");
  assert.equal(mod.readSidebarCollapsed(), false);
  assert.equal(notifications, 2);

  unsub();
});
