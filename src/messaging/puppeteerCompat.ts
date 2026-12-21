import { createRequire } from 'node:module';

interface BrowserPrototype {
    connected?: boolean;
    isConnected?: () => boolean;
}

/**
 * whatsapp-web.js 1.34 calls `browser.isConnected()`, which Puppeteer 26 replaced with the
 * `connected` getter. Without it, `destroy()` never closes Chromium (so a reconnect starts a
 * second browser on the same profile) and `logout()` throws. Puppeteer is overridden to 26
 * because 24 pulls in packages with open advisories, so this restores the old method on the
 * copy of Puppeteer that whatsapp-web.js loads (the CommonJS build, not the ESM one).
 */
export function installPuppeteerCompat(
    load: (id: string) => unknown = createRequire(import.meta.resolve('whatsapp-web.js')),
): boolean {
    const puppeteer = load('puppeteer') as { Browser?: { prototype: BrowserPrototype } };
    const prototype = puppeteer.Browser?.prototype;
    if (!prototype || typeof prototype.isConnected === 'function') return false;
    prototype.isConnected = function (this: BrowserPrototype) {
        return this.connected === true;
    };
    return true;
}
