import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';

expect.extend(matchers);

// Isolate BroadcastChannel per Vitest worker/file so vmThreads do not leak
// cross-file AUTH_LOGOUT / PERMISSIONS_UPDATED events across parallel tests.
const channelRegistry = new Map();

class IsolatedBroadcastChannel {
    constructor(name) {
        this.name = String(name);
        this.onmessage = null;
        this.onmessageerror = null;
        this._listeners = new Set();
        this._closed = false;
        if (!channelRegistry.has(this.name)) {
            channelRegistry.set(this.name, new Set());
        }
        channelRegistry.get(this.name).add(this);
    }

    postMessage(data) {
        if (this._closed) return;
        const peers = channelRegistry.get(this.name);
        if (!peers) return;
        for (const peer of peers) {
            if (peer === this || peer._closed) continue;
            const event = { data, origin: '', target: peer, currentTarget: peer };
            if (typeof peer.onmessage === 'function') {
                peer.onmessage(event);
            }
            for (const listener of peer._listeners) {
                listener(event);
            }
        }
    }

    addEventListener(type, listener) {
        if (type === 'message' && typeof listener === 'function') {
            this._listeners.add(listener);
        }
    }

    removeEventListener(type, listener) {
        if (type === 'message') {
            this._listeners.delete(listener);
        }
    }

    close() {
        this._closed = true;
        channelRegistry.get(this.name)?.delete(this);
        this._listeners.clear();
    }
}

globalThis.BroadcastChannel = IsolatedBroadcastChannel;
if (typeof window !== 'undefined') {
    window.BroadcastChannel = IsolatedBroadcastChannel;
}

afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
});
